// The WhatsApp bot end to end on a real database: webhook in, replies out,
// stock changed only after "haan", and the cook web view login.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { as, freshDatabase, newPhone, refused, service } from "./helpers.ts";
import { flushOutgoing, processQueue, saveWebhook, type BotDeps, type CatalogItem } from "../../supabase/functions/_shared/bot.ts";

let db: pg.Client;
const anita = newPhone();
let home: { household_id: string; house_code: string };
const sent: { phone: string; body: string }[] = [];
let waSeq = 0;
let transcript = "";

function rpcAdapter(client: pg.Client): BotDeps["rpc"] {
  return async (fn, args) => {
    const keys = Object.keys(args);
    const params = keys.map((k) => {
      const v = args[k];
      return v !== null && typeof v === "object" && !Array.isArray(v) ? JSON.stringify(v) : Array.isArray(v) && v.length && typeof v[0] === "object" ? JSON.stringify(v) : v;
    });
    const rows = await as(client, service, `select * from public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")})`, params);
    if (rows.length === 1 && Object.keys(rows[0]).length === 1 && fn in rows[0]) return rows[0][fn];
    return rows as never;
  };
}

let deps: BotDeps;
const SUNITA = "+919800000001";

function hook(text: string | null, opts: { phone?: string; id?: string; voice?: boolean } = {}) {
  const from = (opts.phone ?? SUNITA).slice(1);
  const id = opts.id ?? `wamid.${++waSeq}`;
  const message = opts.voice
    ? { from, id, timestamp: "1765700000", type: "audio", audio: { id: "media-1", mime_type: "audio/ogg; codecs=opus" } }
    : { from, id, timestamp: "1765700000", type: "text", text: { body: text } };
  return { object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: { contacts: [{ wa_id: from, profile: { name: "Sunita" } }], messages: [message] } }] }] };
}

async function say(text: string, opts: { phone?: string; voice?: boolean } = {}): Promise<string[]> {
  const before = sent.length;
  await saveWebhook(deps, hook(text, opts));
  await processQueue(deps);
  return sent.slice(before).map((s) => s.body);
}

beforeAll(async () => {
  db = await freshDatabase("sorted_test_bot");
  const [{ r }] = await as(db, anita, "select public.create_household('Mehta ghar', 'Anita', 4) as r");
  home = r;
  const items = (await as(db, service, "select id, name, names, tracked_as from public.items")) as CatalogItem[];
  deps = {
    rpc: rpcAdapter(db),
    items: async () => items,
    send: async (phone, body) => {
      sent.push({ phone, body });
      return { ok: true, wa_id: `out.${sent.length}` };
    },
    downloadAudio: async () => ({ bytes: new Uint8Array([1, 2, 3]), mime: "audio/ogg" }),
    transcribe: async () => transcript,
    appUrl: "https://sorted.example",
    now: () => new Date("2026-12-15T05:00:00Z"),
  };
});
afterAll(() => db.end());

describe("the WhatsApp bot", () => {
  it("tells a new phone how to join", async () => {
    expect((await say("namaste"))[0]).toContain("JOIN");
  });

  it("joins a home after she confirms, and tells her when the family approves", async () => {
    expect((await say(`JOIN ${home.house_code}`))[0]).toBe("Namaste Sunita ji. Aap *Mehta ghar* se judna chahti hain?\n1 Haan · 2 Nahi");
    expect((await say("1"))[0]).toContain("*Mehta ghar* ko bata diya");
    const [link] = await as(db, anita, "select id, status from public.links");
    expect(link.status).toBe("waiting");

    await as(db, anita, "select public.set_cook_link_details($1, '{lunch,dinner}', '10:00', '11:30', true)", [link.id]);
    await as(db, anita, "select public.set_cook_link_status($1, 'active')", [link.id]);
    const before = sent.length;
    await flushOutgoing(deps);
    expect(sent.slice(before).map((s) => s.body)).toEqual(["Mehta ghar ne aapko jod diya. Aapka menu roz subah yahin aayega."]);
  });

  it("reads back a note and changes nothing until haan", async () => {
    expect((await say("tamatar khatam, atta kam"))[0]).toBe("Maine samjha: *Mehta ghar* mein tamatar khatam, atta kam.\nSahi hai?\n1 Haan · 2 Nahi");
    expect(await as(db, anita, "select * from public.stock_changes")).toHaveLength(0);

    expect((await say("haan"))[0]).toBe("Theek hai. Mehta ghar ko bata diya, list mein daal diya.");
    const stock = await as(db, anita, "select item_id, count, gauge from public.current_stock order by item_id");
    expect(stock).toEqual([
      { item_id: "atta", count: null, gauge: 20 },
      { item_id: "tomato", count: "0", gauge: null },
    ]);
    const changes = await as(db, anita, "select reason, by_name, link_id is not null as via_link from public.stock_changes");
    expect(changes.every((c) => c.reason === "cook_said" && c.by_name === "Sunita" && c.via_link)).toBe(true);
    const list = await as(db, anita, "select item_id, source from public.shopping_items order by item_id");
    expect(list).toEqual([
      { item_id: "atta", source: "cook" },
      { item_id: "tomato", source: "cook" },
    ]);
  });

  it("ignores WhatsApp delivering the same message twice", async () => {
    await saveWebhook(deps, hook("doodh aa gaya", { id: "wamid.dup" }));
    await saveWebhook(deps, hook("doodh aa gaya", { id: "wamid.dup" }));
    const before = sent.length;
    await processQueue(deps);
    expect(sent.length - before).toBe(1);
    await say("nahi");
    expect(await as(db, anita, "select * from public.current_stock where item_id = 'milk'")).toHaveLength(0);
  });

  it("understands a voice note and says what it heard", async () => {
    transcript = "पनीर ख़त्म";
    expect((await say("", { voice: true }))[0]).toMatch(/^Maine suna: \*Mehta ghar\* mein paneer khatam/);
    await say("1");
    const [p] = await as(db, anita, "select count from public.current_stock where item_id = 'paneer'");
    expect(Number(p.count)).toBe(0);
    const [msg] = await as(db, anita, "select body, confirmed, read_by from public.messages where type = 'voice'");
    expect(msg).toEqual({ body: "पनीर ख़त्म", confirmed: "yes", read_by: "rules" });
  });

  it("sends a login link that opens her web view, which shows only kitchen data", async () => {
    const reply = (await say("link"))[0]!;
    const token = decodeURIComponent(reply.match(/t=([^\s]+)/)![1]!);
    const phone = newPhone();
    const [{ r }] = await as(db, phone, "select public.cook_claim_login($1) as r", [token]);
    expect(r).toMatchObject({ status: "signed_in", name: "Sunita" });
    expect(await as(db, phone, "select name from public.cook_homes()")).toEqual([{ name: "Mehta ghar" }]);
    expect((await as(db, phone, "select * from public.current_stock")).length).toBeGreaterThan(0);
    expect(await as(db, phone, "select * from public.shopping_items")).toHaveLength(0); // never the family's list or money
    const [h] = await as(db, phone, "select count(*)::int as n from public.households");
    expect(h.n).toBe(0); // no budget or settings
    expect((await as(db, newPhone(), "select public.cook_claim_login('nonsense') as r"))[0].r).toEqual({ status: "expired" });
  });

  it("chhutti asks first, then the family sees it", async () => {
    await say("chhutti");
    await say("haan");
    const notes = await as(db, anita, "select body from public.messages where type = 'system' and direction = 'in'");
    expect(notes).toEqual([{ body: "Sunita aaj nahi aayengi (chhutti)." }]);
  });

  it("keeps bot functions away from apps", async () => {
    expect(await refused(db, anita, "select public.bot_cook_facts('+919800000001')")).toMatch(/permission denied/);
    expect(await refused(db, anita, "select public.bot_apply_changes($1, $2, '[]'::jsonb)", [home.household_id, home.household_id])).toMatch(/permission denied/);
  });
});
