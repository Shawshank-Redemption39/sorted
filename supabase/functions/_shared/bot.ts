// The WhatsApp bot's plumbing: gather facts, ask the engines, carry out what they decide.
// Runtime-neutral (Deno in Supabase, Node in tests): everything outside comes in through BotDeps.
// Every database write goes through a bot_* function, so this file never writes a table directly.

import { decide, homeMenuText, parseQuick, pickedReply, pickMealQuestion, QUESTION_LIFETIME_MS, type BotAction, type BotFacts, type HomeMenu, type OpenQuestion } from "../../../packages/engines/src/conversation/index.ts";
import { cookFallback, ENGINE_VERSION, type PlanningFacts } from "../../../packages/engines/src/suggest/index.ts";
import { readNote, type ReadChange, type Reading } from "../../../packages/engines/src/voice/index.ts";
import { cookSaid } from "../../../packages/engines/src/ledger/changes.ts";
import { parseWebhook } from "../../../packages/connectors/src/whatsapp/cloudApi.ts";

export interface CatalogItem {
  id: string;
  name: string;
  names: string[];
  tracked_as: "count" | "level";
}

export interface BotDeps {
  rpc<T = unknown>(fn: string, args: Record<string, unknown>): Promise<T>;
  items(): Promise<CatalogItem[]>;
  send(phone: string, body: string): Promise<{ ok: boolean; wa_id?: string }>;
  downloadAudio?(mediaId: string): Promise<{ bytes: Uint8Array; mime: string }>;
  transcribe?(audio: Uint8Array, mime: string, hints: string[]): Promise<string>;
  readWithAi?(note: string, items: { id: string; names: string[] }[]): Promise<ReadChange[]>;
  appUrl: string; // where the cook web view lives, for her login link
  now?(): Date;
  log?(...args: unknown[]): void;
}

interface CookFacts {
  cook: { id: string; name: string; language: string } | null;
  open_question: OpenQuestion | null;
  homes: { link_id: string; household_id: string; name: string; slot_start: string | null; slot_end: string | null; can_edit_stock: boolean }[];
  waiting_homes: string[];
}

/** The word a cook would use for an item: "tamatar" for tomato, "paneer", "jeera", "atta". */
export function spokenName(item: CatalogItem): string {
  const id = item.id.replace(/_/g, " ");
  // Items already named in Hindi in the catalog: "Paneer", "Cumin seeds (jeera)", "Wheat flour (atta)".
  const inBrackets = item.name.toLowerCase().match(/\(([^)]+)\)/)?.[1];
  if (inBrackets === id) return id;
  const roman = item.names.find((n) => /^[a-z][a-z ]*$/i.test(n));
  if (!item.id.includes("_") && item.name.toLowerCase() === id && (!roman || roman.includes(" "))) return id;
  if (roman && roman.split(" ").length <= 2) return roman.toLowerCase();
  return id;
}

function indiaTime(d: Date): string {
  const ist = new Date(d.getTime() + 5.5 * 3600 * 1000);
  return ist.toISOString().slice(11, 16);
}

// ---------- 1. The webhook: save and answer at once ----------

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
      p_profile_name: m.profile_name,
      p_audio_path: m.audio_media_id ? `wa-media:${m.audio_media_id}` : null,
      p_audio_seconds: null,
    });
    if (r.duplicate) duplicates++;
    else saved++;
  }
  return { saved, duplicates };
}

// ---------- 2. The worker: understand and reply ----------

interface Incoming {
  id: string;
  cook_id: string;
  phone: string;
  type: string;
  body: string | null;
  audio_path: string | null;
  attempts: number;
}

export async function processQueue(deps: BotDeps): Promise<number> {
  const rows = await deps.rpc<Incoming[]>("bot_take_incoming", { p_limit: 10 });
  const items = rows.length ? await deps.items() : [];
  for (const m of rows) {
    try {
      await processOne(deps, m, items);
    } catch (e) {
      deps.log?.("message failed", m.id, e);
      await deps.rpc("bot_finish_incoming", { p_message: m.id, p_status: "failed" });
      if (m.attempts === 1 && m.type === "voice") {
        await deps.rpc("bot_queue_out", { p_cook: m.cook_id, p_body: "Aapka voice note mil gaya. Thodi der mein samajh kar batate hain." });
      }
    }
  }
  await flushOutgoing(deps);
  return rows.length;
}

async function processOne(deps: BotDeps, m: Incoming, items: CatalogItem[]) {
  const now = deps.now?.() ?? new Date();
  let text = m.body ?? "";
  const isVoice = m.type === "voice";
  if (isVoice && m.audio_path?.startsWith("wa-media:")) {
    if (!deps.downloadAudio || !deps.transcribe) throw new Error("voice notes are not set up yet");
    const audio = await deps.downloadAudio(m.audio_path.slice("wa-media:".length));
    text = await deps.transcribe(audio.bytes, audio.mime, items.map(spokenName));
  }

  const facts = await deps.rpc<CookFacts>("bot_cook_facts", { p_phone: m.phone });
  const quick = parseQuick(text);
  let join: BotFacts["join"] = null;
  if (quick.kind === "join") join = await deps.rpc("bot_peek_code", { p_phone: m.phone, p_code: quick.code });

  const homeWords = facts.homes.flatMap((h) => h.name.toLowerCase().split(/\s+/));
  const reading: Reading = readNote(text, items, homeWords);
  const itemNames = Object.fromEntries(items.map((i) => [i.id, spokenName(i)]));
  const base: BotFacts = {
    cook: facts.cook,
    profile_name: null,
    homes: facts.homes,
    waiting_homes: facts.waiting_homes,
    open: facts.open_question,
    text,
    is_voice: isVoice,
    message_id: m.id,
    now,
    local_time: indiaTime(now),
    join,
    reading,
    ai_reading: null,
    ai_available: Boolean(deps.readWithAi),
    item_names: itemNames,
  };

  let d = decide(base);
  let readBy: "rules" | "ai" = "rules";
  if (d.needs_ai && deps.readWithAi) {
    const changes = await deps.readWithAi(text, items.map((i) => ({ id: i.id, names: [i.name, ...i.names] })));
    d = decide({ ...base, ai_reading: { changes, unclear_items: [], leftover_words: false } });
    readBy = "ai";
  }

  const replies = [...d.replies];
  for (const a of d.actions) {
    const r = await carryOut(deps, m, facts, a, items, now);
    if (Array.isArray(r)) replies.push(...r);
    else {
      replies.push(...r.replies);
      d = { ...d, question: r.question };
    }
  }
  if (d.question !== "keep") await deps.rpc("bot_set_open_question", { p_cook: m.cook_id, p_question: d.question });
  for (const r of replies) await deps.rpc("bot_queue_out", { p_cook: m.cook_id, p_body: r, p_household: d.household_id, p_type: r.includes("Sahi hai?") ? "read_back" : "text" });

  const understood = d.question !== "keep" && d.question?.type === "stock" ? d.question.changes : reading.changes.length ? reading.changes : null;
  await deps.rpc("bot_finish_incoming", {
    p_message: m.id,
    p_status: "done",
    p_household: d.household_id,
    p_body: isVoice ? text : null,
    p_understood: understood,
    p_read_by: understood ? readBy : null,
  });
}

async function carryOut(deps: BotDeps, m: Incoming, facts: CookFacts, a: BotAction, items: CatalogItem[], now: Date): Promise<string[] | { replies: string[]; question: OpenQuestion }> {
  switch (a.type) {
    case "home_menu":
      return homeMenu(deps, m, facts, a, now);
    case "request_join": {
      const r = await deps.rpc<{ status: string }>("bot_request_join", { p_phone: m.phone, p_code: a.code, p_name: a.name });
      if (r.status === "wrong_code") return ["Yeh code ab kaam nahi kar raha. Ghar walon se naya code maangiye."];
      if (r.status === "too_many_tries") return ["Bahut baar galat code aaya. Ek ghante baad dobara bhejiye."];
      return [];
    }
    case "apply_stock": {
      const home = facts.homes.find((h) => h.link_id === a.link_id);
      if (home && !home.can_edit_stock) return [`${home.name} ne stock badalne ki permission nahi di hai. Unhe seedha bata dijiye.`];
      const byId = new Map(items.map((i) => [i.id, i]));
      const planned = a.changes
        .filter((c) => byId.has(c.item_id))
        .map((c) => {
          const p = cookSaid(c.item_id, byId.get(c.item_id)!.tracked_as, c.action, c.amount, "cook said on WhatsApp");
          return { item: p.item_id, delta_count: p.delta_count, delta_gauge: p.delta_gauge, set_count: p.set_count, set_gauge: p.set_gauge, reason: p.reason, note: p.note, to_list: p.to_list };
        });
      await deps.rpc("bot_apply_changes", { p_cook: m.cook_id, p_household: a.household_id, p_changes: planned, p_message: a.message_id });
      return [];
    }
    case "mark_message":
      await deps.rpc("bot_mark_message", { p_message: a.message_id, p_confirmed: a.confirmed });
      return [];
    case "send_link": {
      const token = await deps.rpc<string>("bot_issue_login", { p_cook: m.cook_id });
      return [`Aapka Sorted page:\n${deps.appUrl.replace(/\/$/, "")}/cook?t=${encodeURIComponent(token)}\n\nIsme har ghar ka aaj ka menu, recipe aur saamaan dikhega.`];
    }
    case "pick_meal": {
      const r = await deps.rpc<{ status: string; lines?: string[] }>("bot_pick_for_cook", {
        p_cook: m.cook_id,
        p_household: a.household_id,
        p_date: a.date,
        p_meal: a.meal,
        p_recipe: a.recipe_id,
        p_shown: a.shown_id,
      });
      if (r.status === "already_planned") return [`Ghar walon ne pehle hi tay kar diya hai:\n${(r.lines ?? []).join("\n")}`];
      return [pickedReply(a)];
    }
    case "leave_today": {
      const name = facts.cook?.name ?? "Cook";
      await deps.rpc("bot_note_for_homes", { p_cook: m.cook_id, p_households: a.household_ids, p_body: `${name} aaj nahi aayengi (chhutti).` });
      return [];
    }
  }
}

/** She typed a home's name: today's menu, and if a meal is still undecided, the family is nudged and she may choose. */
async function homeMenu(deps: BotDeps, m: Incoming, facts: CookFacts, a: Extract<BotAction, { type: "home_menu" }>, now: Date): Promise<string[] | { replies: string[]; question: OpenQuestion }> {
  const cookName = facts.cook?.name && facts.cook.name !== "Cook" ? facts.cook.name : "ji";
  const menu = await deps.rpc<HomeMenu | null>("bot_home_menu", { p_cook: m.cook_id, p_household: a.household_id });
  if (!menu) return [`Aap abhi *${a.household_name}* se judi nahi hain.`];
  const text = homeMenuText(cookName, menu);
  if (menu.status !== "active" || !menu.undecided.length) return [text];

  await deps.rpc("bot_menu_asked", { p_cook: m.cook_id, p_household: a.household_id });
  const meal = menu.undecided[0]!;
  const date = indiaDate(now);
  const planning = await deps.rpc<PlanningFacts>("planning_facts", { p_household: a.household_id, p_date: date });
  const options = cookFallback(planning, { date, meal, now });
  const decidedAny = menu.lines.some((l) => !l.endsWith("abhi tay nahi"));
  if (!options.length) return decidedAny ? [text] : [`${text} Tab tak ghar mein jo hai, usse kuch bana lijiye.`];

  const shownId = await deps.rpc<string>("sched_record_shown", {
    p_household: a.household_id,
    p_date: date,
    p_meal: meal,
    p_shown_to: "cook",
    p_options: options.map((o) => ({ recipe_id: o.recipe_id, dish_id: o.dish_id, score: o.score, missing: o.missing, reason: o.reason, engine: ENGINE_VERSION })),
  });
  const question: Extract<OpenQuestion, { type: "pick_meal" }> = {
    type: "pick_meal",
    household_id: a.household_id,
    household_name: menu.name,
    date,
    meal,
    day_word: "aaj",
    options: options.map((o, i) => ({ number: i + 1, recipe_id: o.recipe_id, name: o.name })),
    shown_id: shownId,
    expires_at: new Date(now.getTime() + QUESTION_LIFETIME_MS).toISOString(),
  };
  const ask = pickMealQuestion(question, menu.eaters);
  return { replies: decidedAny ? [text, ask] : [`Namaste ${cookName}! ${ask}`], question };
}

function indiaDate(now: Date): string {
  return new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}

// ---------- 3. Sending: everything queued goes out, failures are retried ----------

export async function flushOutgoing(deps: BotDeps): Promise<number> {
  const rows = await deps.rpc<{ id: string; phone: string; body: string }[]>("bot_take_outgoing", { p_limit: 30 });
  for (const r of rows) {
    let ok = false;
    let wa: string | undefined;
    try {
      const res = await deps.send(r.phone, r.body);
      ok = res.ok;
      wa = res.wa_id;
    } catch (e) {
      deps.log?.("send failed", r.id, e);
    }
    await deps.rpc("bot_finish_outgoing", { p_message: r.id, p_ok: ok, p_wa_id: wa ?? null });
  }
  return rows.length;
}
