// The WhatsApp bot's plumbing: gather facts, ask the engines, carry out what they decide.
// Runtime-neutral (Deno in Supabase, Node in tests): everything outside comes in through BotDeps.
// Every database write goes through a bot_* function, so this file never writes a table directly.

import { CONSENT_VERSION, LOGIN_LINK_SLOT, decideCook, spokenName, sweepHome, arrivalAsk, type CookAction, type CookDecision, type CookInput, type OpenQuestion, type Out } from "../../../packages/engines/src/conversation/index.ts";
import { readNote } from "../../../packages/engines/src/voice/index.ts";
import { parseWebhook, type WhatsAppList } from "../../../packages/connectors/src/whatsapp/cloudApi.ts";
import type { HomeFacts } from "../../../packages/shared/src/index.ts";

export interface CatalogItem {
  id: string;
  name: string;
  names: string[];
}

export interface BotDeps {
  rpc<T = unknown>(fn: string, args: Record<string, unknown>): Promise<T>;
  items(): Promise<CatalogItem[]>;
  send(phone: string, body: string, buttons: string[] | null, list?: WhatsAppList | { video: string } | null): Promise<{ ok: boolean; wa_id?: string; error?: string }>;
  downloadAudio?(mediaId: string): Promise<{ bytes: Uint8Array; mime: string }>;
  transcribe?(audio: Uint8Array, mime: string, hints: string[]): Promise<string>;
  /** The cook's short welcome video, a public .mp4 for each language. Left out: no video is sent. */
  welcomeVideo?: CookInput["welcome_video"];
  /** Where the app lives, for her one-time login link. */
  appUrl?: string;
  now?(): Date;
  log?(...args: unknown[]): void;
}

export const DEFAULT_APP_URL = "https://bigcapllco24-spec.github.io/sorted/";

/** The link she taps to open the app signed in. The secret sits after the #, so it is never sent to a server or a link preview. */
export function loginUrl(appUrl: string | undefined, token: string): string {
  const base = (appUrl || DEFAULT_APP_URL).replace(/#.*$/, "");
  return `${base.endsWith("/") ? base : base + "/"}#cook-login=${token}`;
}

export interface CookRow {
  cook: { id: string; stopped?: boolean } | null;
  open_question: OpenQuestion | null;
  last_home: { household_id: string; at: string } | null;
  household_ids: string[];
}

// ---------- 1. The webhook: save at once ----------

export async function saveWebhook(deps: BotDeps, body: unknown): Promise<{ saved: number; duplicates: number }> {
  const { messages, statuses } = parseWebhook(body);
  let saved = 0;
  let duplicates = 0;
  for (const s of statuses) await deps.rpc("bot_message_status", { p_wa_id: s.wa_id, p_status: s.status });
  for (const m of messages) {
    const r = await deps.rpc<{ duplicate: boolean }>("bot_save_incoming", {
      p_phone: m.phone,
      p_wa_id: m.wa_id,
      p_type: m.type === "voice" ? "voice" : m.type === "button" ? "button" : "text",
      p_body: m.type === "other" ? "" : m.text,
      p_audio_path: m.audio_media_id ? `wa-media:${m.audio_media_id}` : null,
    });
    if (r.duplicate) duplicates++;
    else saved++;
  }
  return { saved, duplicates };
}

// ---------- 2. The worker: understand and reply ----------

interface Incoming {
  id: string;
  phone: string;
  type: string;
  body: string | null;
  audio_path: string | null;
  attempts: number;
}

export async function loadHomes(deps: Pick<BotDeps, "rpc">, ids: string[]): Promise<HomeFacts[]> {
  return Promise.all(ids.map((id) => deps.rpc<HomeFacts>("home_facts", { p_household: id })));
}

// Each round takes at most one message per cook (the oldest), so her messages are
// handled one at a time and in order, even when two workers run at once.
const MAX_ROUNDS = 10;

export async function processQueue(deps: BotDeps): Promise<number> {
  let total = 0;
  let items: CatalogItem[] | null = null;
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const rows = await deps.rpc<Incoming[]>("bot_take_incoming", { p_limit: 10 });
    if (!rows.length) break;
    items ??= await deps.items();
    for (const m of rows) {
      try {
        await processOne(deps, m, items);
      } catch (e) {
        deps.log?.("message failed", m.id, e);
        await deps.rpc("bot_finish_incoming", { p_message: m.id, p_status: "failed", p_error: String((e as Error)?.message ?? e).slice(0, 500) });
        if (m.attempts === 1 && m.type === "voice") {
          const home = await homeNameFor(deps, m.phone);
          const body = home?.language === "en"
            ? `${home.name ? `*${home.name}*: g` : "G"}ot your voice note. I'll understand it and reply in a little while.`
            : `${home?.name ? `*${home.name}*: aapka` : "Aapka"} voice note mil gaya. Thodi der mein samajh kar batate hain.`;
          await deps.rpc("bot_queue_out", { p_phone: m.phone, p_body: body });
        }
      }
    }
    total += rows.length;
    // Her replies go out before her next message is read.
    await flushOutgoing(deps);
  }
  return total;
}

/** The home she last wrote about, or her only home, for a message that has to go out before her note is read. */
async function homeNameFor(deps: BotDeps, phone: string): Promise<{ name: string | null; language: string | null } | null> {
  try {
    const who = await deps.rpc<CookRow>("bot_cook", { p_phone: phone });
    const id = who.last_home?.household_id ?? (who.household_ids.length === 1 ? who.household_ids[0] : null);
    const [f] = await loadHomes(deps, id ? [id] : who.household_ids.slice(0, 1));
    if (!f) return null;
    return { name: id ? f.household.name : null, language: f.cook?.language ?? null };
  } catch {
    return null;
  }
}

/** Things a cook often says are low that may not be in today's dishes, so speech to text hears "anda" or "egg". */
const EVERYDAY_WORDS = ["anda", "egg", "doodh", "milk", "dahi", "bread", "atta", "chawal", "dal", "pyaz", "tamatar", "aloo", "tel", "namak", "chini", "chai patti", "less", "khatam"];

async function processOne(deps: BotDeps, m: Incoming, items: CatalogItem[]) {
  const now = deps.now?.() ?? new Date();
  const who = await deps.rpc<CookRow>("bot_cook", { p_phone: m.phone });
  const homes = who.cook ? await loadHomes(deps, who.household_ids) : [];

  let text = m.body ?? "";
  const isVoice = m.type === "voice";
  if (isVoice && m.audio_path?.startsWith("wa-media:")) {
    if (!deps.downloadAudio || !deps.transcribe) throw new Error("voice notes are not set up yet (SARVAM_API_KEY)");
    const audio = await deps.downloadAudio(m.audio_path.slice("wa-media:".length));
    // Her homes' names and the ingredients she was asked about help it hear "Sharma" and "tamatar".
    const hints = [...homes.map((h) => h.household.name), ...homes.flatMap((h) => h.meals.flatMap((x) => x.dishes.flatMap((d) => d.ingredients.map(spokenName)))), ...EVERYDAY_WORDS];
    text = await deps.transcribe(audio.bytes, audio.mime, hints);
  }

  const homeWords = homes.flatMap((h) => h.household.name.toLowerCase().split(/\s+/));
  const reading = readNote(text, items, homeWords);
  const input = {
    cook: who.cook,
    homes,
    open: who.open_question,
    last_home: who.last_home,
    text,
    now,
    reading,
    voice: isVoice,
    welcome_video: deps.welcomeVideo,
  };
  const d: CookDecision = decideCook(input);

  const done = await carryOut(deps, who.cook?.id ?? null, d.actions);
  if (who.cook && d.question !== "keep") await deps.rpc("bot_set_open_question", { p_cook: who.cook.id, p_question: d.question });
  // The login link goes only to her own number, in a message no home can read (household_id is null).
  const replies = d.replies
    .filter((r) => !r.body.includes(LOGIN_LINK_SLOT) || done.login_url)
    .map((r) => (done.login_url ? { ...r, body: r.body.replace(LOGIN_LINK_SLOT, done.login_url) } : r));
  await queueReplies(deps, m.phone, replies);

  // What was read as missing, saved on the message for checking how well her notes are understood.
  const found = d.actions.flatMap((a) => (a.type === "check_answer" || a.type === "report_missing" ? a.missing.map(({ item_id, name, status }) => ({ item_id, name, status })) : []));
  const understood = found.length ? found : null;
  await deps.rpc("bot_finish_incoming", {
    p_message: m.id,
    p_status: "done",
    p_household: d.household_id,
    p_body: isVoice ? text : null,
    p_understood: understood,
    p_read_by: understood ? "rules" : null,
  });
}

async function queueReplies(deps: BotDeps, phone: string, replies: Out[]) {
  for (const r of replies) {
    await deps.rpc("bot_queue_out", { p_phone: phone, p_body: r.body, p_household: r.household_id, p_buttons: r.buttons ?? null, p_list: r.video ? { video: r.video } : r.list ?? null });
  }
}

/** Carries out what the rules decided. Used for her WhatsApp messages and for her taps in the app. */
export async function carryOut(deps: Pick<BotDeps, "rpc" | "appUrl">, cookId: string | null, actions: CookAction[]): Promise<{ login_url: string | null }> {
  let login_url: string | null = null;
  for (const a of actions) {
    switch (a.type) {
      case "consent":
        if (cookId) await deps.rpc("bot_set_consent", { p_cook: cookId, p_version: CONSENT_VERSION, p_households: a.household_ids });
        break;
      case "last_home":
        if (cookId) await deps.rpc("bot_set_last_home", { p_cook: cookId, p_household: a.household_id });
        break;
      case "menu_given":
        await deps.rpc("bot_menu_given", { p_household: a.household_id, p_meal_ids: a.meal_ids.filter(Boolean) });
        break;
      case "check_sent":
        await deps.rpc("bot_check_sent", { p_household: a.household_id, p_meal_ids: a.meal_ids.filter(Boolean) });
        break;
      case "check_answer":
        await deps.rpc("bot_check_answer", { p_household: a.household_id, p_date: a.date, p_meal_ids: a.meal_ids.filter(Boolean), p_missing: a.missing, p_needed_by: a.needed_by });
        break;
      case "report_missing":
        await deps.rpc("bot_report_missing", { p_household: a.household_id, p_date: a.date, p_missing: a.missing });
        break;
      case "started":
        await deps.rpc("bot_started", { p_household: a.household_id, p_meal_ids: a.meal_ids.filter(Boolean) });
        break;
      case "cooked":
        await deps.rpc("bot_cooked", { p_household: a.household_id, p_meal_ids: a.meal_ids.filter(Boolean) });
        if (a.made?.length) await deps.rpc("bot_made", { p_household: a.household_id, p_made: a.made });
        break;
      case "swap":
        await deps.rpc("bot_swap_meals", { p_household: a.household_id, p_today: a.today_id, p_other: a.other_id });
        break;
      case "dish_confirmed":
        await deps.rpc("bot_dish_confirmed", { p_household: a.household_id, p_meal: a.meal_id, p_position: a.position, p_confirmed: true });
        break;
      case "login_link":
        if (cookId) login_url = loginUrl(deps.appUrl, await deps.rpc<string>("bot_login_link", { p_cook: cookId }));
        break;
      case "leave":
        if (cookId) await deps.rpc("bot_leave", { p_cook: cookId, p_households: a.household_ids, p_date: a.date });
        break;
      case "language":
        if (cookId) await deps.rpc("bot_set_language", { p_cook: cookId, p_language: a.language });
        break;
      case "asking_ok":
        if (cookId) await deps.rpc("bot_asking_ok", { p_cook: cookId });
        break;
      case "no_asking":
        if (cookId) await deps.rpc("bot_no_asking", { p_cook: cookId });
        break;
      case "event":
        await deps.rpc("bot_add_event", { p_household: a.household_id, p_kind: a.kind, p_title: a.title, p_body: a.body, p_dedupe: a.dedupe });
        break;
    }
  }
  return { login_url };
}

// ---------- 3. Every minute: picks made while she is here, and menu changes ----------

/** "Have you reached the home?", once a visit, to cooks who haven't written by 15 minutes after their time. */
async function askArrivals(deps: BotDeps, now: Date): Promise<number> {
  let sent = 0;
  for (const r of await deps.rpc<{ household_id: string; phone: string }[]>("bot_arrivals_to_ask", { p_now: now.toISOString() })) {
    try {
      const who = await deps.rpc<CookRow>("bot_cook", { p_phone: r.phone });
      const [f] = who.cook ? await loadHomes(deps, [r.household_id]) : [];
      const a = f ? arrivalAsk(f, who.open_question, now, who.last_home) : null;
      if (!a || !(await deps.rpc<boolean>("bot_claim_ask", { p_household: r.household_id, p_key: a.key }))) continue;
      await deps.rpc("bot_set_open_question", { p_cook: who.cook!.id, p_question: a.question });
      await queueReplies(deps, r.phone, [a.reply]);
      sent++;
    } catch (e) {
      deps.log?.("arrival ask failed", r.household_id, e);
    }
  }
  return sent;
}

export async function sweep(deps: BotDeps): Promise<number> {
  const now = deps.now?.() ?? new Date();
  const rows = await deps.rpc<{ household_id: string; phone: string }[]>("bot_homes_to_sweep", {});
  let sent = 0;
  for (const r of rows) {
    try {
      const who = await deps.rpc<CookRow>("bot_cook", { p_phone: r.phone });
      if (!who.cook) continue;
      const [f] = await loadHomes(deps, [r.household_id]);
      if (!f) continue;
      const s = sweepHome(f, who.open_question, now, who.last_home);
      const remind = s.once && (await deps.rpc<boolean>("bot_claim_ask", { p_household: r.household_id, p_key: s.once.key })) ? [s.once.reply] : [];
      if (remind.length) await queueReplies(deps, r.phone, remind);
      sent += remind.length;
      if (!s.replies.length && !s.actions.length) continue;
      await carryOut(deps, who.cook.id, s.actions);
      if (s.question !== "keep") await deps.rpc("bot_set_open_question", { p_cook: who.cook.id, p_question: s.question });
      await queueReplies(deps, r.phone, s.replies);
      sent += s.replies.length;
    } catch (e) {
      deps.log?.("sweep failed", r.household_id, e);
    }
  }
  sent += await askArrivals(deps, now).catch((e) => (deps.log?.("arrival asks failed", e), 0));
  if (sent) await flushOutgoing(deps);
  return sent;
}

// ---------- 4. Sending: everything queued goes out, failures are retried ----------

// Each round sends at most one message per phone (the oldest), so replies arrive in order.
export async function flushOutgoing(deps: BotDeps): Promise<number> {
  let total = 0;
  for (let round = 0; round < MAX_ROUNDS * 2; round++) {
    const sent = await flushRound(deps);
    if (!sent) break;
    total += sent;
  }
  return total;
}

async function flushRound(deps: BotDeps): Promise<number> {
  const rows = await deps.rpc<{ id: string; phone: string; body: string; buttons: string[] | null; list: WhatsAppList | { video: string } | null }[]>("bot_take_outgoing", { p_limit: 30 });
  for (const r of rows) {
    let ok = false;
    let wa: string | undefined;
    let error: string | undefined;
    try {
      const res = await deps.send(r.phone, r.body, r.buttons, r.list);
      ok = res.ok;
      wa = res.wa_id;
      error = res.error;
    } catch (e) {
      error = String((e as Error)?.message ?? e);
      deps.log?.("send failed", r.id, e);
    }
    await deps.rpc("bot_finish_outgoing", { p_message: r.id, p_ok: ok, p_wa_id: wa ?? null, p_error: error?.slice(0, 500) ?? null });
  }
  return rows.length;
}
