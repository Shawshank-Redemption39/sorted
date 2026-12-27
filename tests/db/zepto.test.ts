// Zepto ordering on a real database, against a stand-in Zepto: a home signs in, Sorted fills the
// cart from the list, the family swaps a brand, sees Zepto's bill, and pays. Plus the rules that
// matter most: nothing is ordered without a tap on Pay, Sorted touches only its own cart lines,
// the sign-in is locked and unreadable by any app, and no home reads another home's rows.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { anon, as, freshDatabase, newPhone, refused, rpcAdapter, service } from "./helpers.ts";
import { FakeZepto } from "./fake-zepto.ts";
import { fillCart, finishSignIn, handleZepto, PASTE_REDIRECT, zeptoSweep, type Member, type ZeptoDeps } from "../../supabase/functions/_shared/zepto.ts";
import { addDays, ist } from "../../packages/engines/src/days/days.ts";

let db: pg.Client;
const priya = newPhone(); // admin, Sharma ghar
const anil = newPhone(); // admin, Mehta ghar
let sharma: string;
let mehta: string;
let priyaM: Member;
let anilM: Member;
const zepto = new FakeZepto();
let clock = new Date();
let deps: ZeptoDeps;
const KEY = "test-key-test-key-test-key-test-key-1234";

const facts = async (who = priya, id = sharma) => (await as(db, who, "select public.zepto_facts($1) as f", [id]))[0].f;
const tap = (body: Record<string, unknown>, who = priyaM, home = sharma) => handleZepto(deps, home, who, body) as Promise<any>;
const events = async (id = sharma) => (await db.query("select title, body from public.home_events where household_id = $1 and kind = 'zepto' order by created_at", [id])).rows;

beforeAll(async () => {
  db = await freshDatabase("sorted_zepto");
  // The database's clock is the real one; the fill and reminder times are tested through the SQL below.
  deps = { rpc: rpcAdapter(db), fetch: zepto.fetch, tokenKey: KEY, redirectUri: PASTE_REDIRECT, mcpUrl: "https://mcp.zepto.test/mcp", now: () => clock };
  sharma = (await as(db, priya, "select public.create_household('Sharma ghar', 'Priya') as r"))[0].r.household_id;
  mehta = (await as(db, anil, "select public.create_household('Mehta ghar', 'Anil') as r"))[0].r.household_id;
  priyaM = (await as(db, service, "select public.zepto_srv_member($1, $2) as m", [(priya as any).uid, sharma]))[0].m;
  anilM = (await as(db, service, "select public.zepto_srv_member($1, $2) as m", [(anil as any).uid, mehta]))[0].m;
  const tomorrow = addDays(ist(new Date()).date, 1);
  await as(db, priya, `select public.add_to_list($1, '[{"item_id":"onion"},{"item_id":"paneer"},{"item_id":"tomato"},{"name":"Dragon fruit"}]')`, [sharma]);
  await db.query("update public.shopping_items set for_date = $1 where household_id = $2 and item_id = 'onion'", [tomorrow, sharma]);
  await db.query("update public.shopping_items set for_date = $1 where household_id = $2 and item_id = 'tomato'", [addDays(tomorrow, 3), sharma]);
}, 60_000);

afterAll(async () => {
  await db?.end();
});

describe("connecting a home", () => {
  it("a phone only speaks for a home it belongs to", async () => {
    expect((await as(db, service, "select public.zepto_srv_member($1, $2) as m", [(anil as any).uid, sharma]))[0].m).toBeNull();
  });

  it("signs in on Zepto's page and comes back with a one-time code", async () => {
    expect((await facts()).connected).toBe(false);
    const start = await tap({ action: "start" });
    expect(start).toMatchObject({ ok: true, paste: true });
    const pasted = zepto.signIn(start.url);
    // Another home cannot finish a sign-in this home started.
    expect(await tap({ action: "finish", url: pasted }, anilM, mehta)).toMatchObject({ ok: false });
    // ...and trying used it up: a sign-in works once.
    expect(await tap({ action: "finish", url: pasted })).toMatchObject({ ok: false });
    const again = await tap({ action: "start" });
    expect(await tap({ action: "finish", url: "hello" })).toMatchObject({ ok: false });
    expect(await tap({ action: "finish", url: zepto.signIn(again.url) })).toEqual({ ok: true });
    expect(await facts()).toMatchObject({ connected: true, needs_signin: false, has_address: false, connected_by: "Priya" });
    expect((await events()).at(-1).title).toBe("Zepto connected");
  });

  it("the hosted way: Zepto returns straight to Sorted's server once it allows the address", async () => {
    const hosted = { ...deps, redirectUri: "https://sorted.example/functions/v1/zepto/return" };
    const start = (await handleZepto(hosted, mehta, anilM, { action: "start" })) as any;
    expect(start.paste).toBe(false);
    const back = new URL(zepto.signIn(start.url));
    expect(await finishSignIn(hosted, back.searchParams.get("state")!, back.searchParams.get("code")!)).toBe(mehta);
    expect((await facts(anil, mehta)).connected).toBe(true);
    // An address Zepto has not allowed is refused in plain words.
    const not = (await handleZepto({ ...deps, redirectUri: "https://elsewhere.example/return" }, mehta, anilM, { action: "start" })) as any;
    expect(not).toMatchObject({ ok: false });
  });

  it("keeps the sign-in locked, and where no app can read it", async () => {
    const row = (await db.query("select sealed from private.zepto_connections where household_id = $1", [sharma])).rows[0];
    expect(row.sealed).toMatch(/^v1\./);
    expect(row.sealed).not.toMatch(/at-\d|rt-\d/);
    for (const t of zepto.tokens) expect(row.sealed).not.toContain(t);
    expect(await refused(db, priya, "select * from private.zepto_connections")).toMatch(/permission denied/);
    expect(await refused(db, priya, "select public.zepto_srv_connection($1)", [sharma])).toMatch(/permission denied/);
    expect(await refused(db, anon, "select public.zepto_facts($1)", [sharma])).toMatch(/permission denied/);
    // One home's locked sign-in cannot be opened as another home's.
    await db.query("begin");
    await db.query("update private.zepto_connections set sealed = (select sealed from private.zepto_connections where household_id = $1) where household_id = $2", [sharma, mehta]);
    expect(await tap({ action: "addresses" }, anilM, mehta)).toMatchObject({ ok: false });
    await db.query("rollback");
  });

  it("picks one of the person's saved Zepto addresses", async () => {
    expect(await tap({ action: "search", q: "onion" })).toMatchObject({ ok: false, error: "Choose a delivery address first" });
    const a = await tap({ action: "addresses" });
    expect(a.addresses.map((x: any) => x.label)).toEqual(["Home", "Office"]);
    expect(await tap({ action: "set_address", id: "nope" })).toMatchObject({ ok: false });
    expect(await tap({ action: "set_address", id: "addr-home" })).toEqual({ ok: true, took_over: false });
    expect(await facts()).toMatchObject({ has_address: true, address_label: "Home" });
  });
});

describe("the cart", () => {
  it("the 7 pm fill adds what tomorrow needs, tells the home once, and orders nothing", async () => {
    // Only tomorrow's rows and rows with no day: onion, paneer, dragon fruit. Tomato is for later.
    const r = await fillCart(deps, sharma, "Sorted", false);
    expect(r).toEqual({ added: 2, total_paise: 3900 + 9900, not_found: ["Dragon fruit"], names: ["Onion", "Milky Mist Paneer"] });
    const f = await facts();
    expect(f.lines.map((l: any) => [l.wanted, l.variant_id, l.added_by])).toEqual([["Onion", "v-onion-1kg", "Sorted"], ["Paneer", "v-paneer-mm", "Sorted"]]); // Milky Mist: bought before
    expect(zepto.cart.get("v-onion-1kg")).toBe(1);
    expect(zepto.cart.get("v-own-chips")).toBe(2); // the person's own things are untouched
    expect(zepto.orders).toEqual([]);
    expect(zepto.calls).not.toContain("create_online_payment_order:confirm");
    // Running it again adds nothing twice.
    expect((await fillCart(deps, sharma, "Sorted", false)).added).toBe(0);
  });

  it("the worker runs the fill once a day, after 7 pm India time, only for homes with something short", async () => {
    await db.query("update public.zepto_cart_lines set removed_at = now() where household_id = $1", [sharma]);
    for (const v of ["v-onion-1kg", "v-paneer-mm"]) zepto.cart.delete(v);
    const due = async () => (await as(db, service, "select * from public.zepto_srv_homes_due()")).filter((h: any) => h.kind === "fill").map((h: any) => h.household_id);
    // Whatever the time is now, the rule is "from 7 pm India time": before then no home is due.
    if (ist(new Date()).time < "19:00") expect(await due()).toEqual([]);
    // Make it evening for the database, then let the worker run. Mehta ghar has nothing on its list.
    const sql = (await db.query("select pg_get_functiondef('public.zepto_srv_homes_due()'::regprocedure) as d")).rows[0].d as string;
    expect(sql).toContain("t.clock >= time '19:00'");
    await db.query(sql.replaceAll("t.clock >= time '19:00'", "true"));
    expect(await due()).toEqual([sharma]);
    const s = await zeptoSweep(deps);
    expect(s.filled).toBe(1);
    expect(await due()).toEqual([]);
    expect((await zeptoSweep(deps)).filled).toBe(0);
    const told = (await events()).filter((e: any) => e.title.startsWith("Tomorrow is ready to stock"));
    expect(told).toHaveLength(1);
    expect(told[0].title).toBe("Tomorrow is ready to stock: 2 items in your Zepto cart, about ₹138");
    expect(told[0].body).toContain("Couldn't find on Zepto: Dragon fruit.");
    expect(told[0].body).toContain("Sorted added: Onion, Milky Mist Paneer."); // the notice names what was added
    expect(zepto.orders).toEqual([]);
  });

  it("after the fill, what the home approves later that evening goes in within a minute, once", async () => {
    const tomorrow = addDays(ist(new Date()).date, 1);
    const kinds = async () => (await as(db, service, "select * from public.zepto_srv_homes_due()")).filter((h: any) => h.household_id === sharma).map((h: any) => h.kind);
    // The cook says curd is out for tomorrow: nothing happens until someone OKs it.
    await db.query("insert into public.shopping_items (household_id, item_id, name, for_date, source, status) values ($1, 'curd', 'Curd', $2, 'cook', 'out')", [sharma, tomorrow]);
    expect(await kinds()).toEqual([]);
    await as(db, priya, "select public.approve_cook_items($1, null)", [sharma]);
    expect(await kinds()).toEqual(["topup"]);
    const s = await zeptoSweep(deps);
    expect(s.topped).toBe(1);
    expect((await facts()).lines.map((l: any) => l.wanted)).toContain("Curd");
    expect((await events()).at(-1).title).toBe("Added to your Zepto cart: Milky Mist Curd");
    expect(await kinds()).toEqual([]);
    expect((await zeptoSweep(deps)).topped).toBe(0);
    expect(zepto.orders).toEqual([]);
    // Leave the cart as it was for the tests after this one.
    const curd = (await facts()).lines.find((l: any) => l.wanted === "Curd");
    expect(await tap({ action: "remove", line: curd.id })).toEqual({ ok: true });
    await db.query("delete from public.shopping_items where household_id = $1 and item_id = 'curd'", [sharma]);
  });

  it("what was added by hand, or is in an order waiting for payment, is not bought a second time", async () => {
    const kinds = async () => (await as(db, service, "select * from public.zepto_srv_homes_due()")).filter((h: any) => h.household_id === sharma).map((h: any) => h.kind);
    const due = async () => (await as(db, service, "select public.zepto_srv_list_due($1, false) as r", [sharma]))[0].r.map((x: any) => x.name);
    // Finished puts curd on the list; someone adds curd from there, so the cart line doesn't know the row.
    await as(db, priya, "select public.kitchen_say($1, 'curd', null, 'out')", [sharma]);
    expect(await due()).toContain("Curd");
    expect(await kinds()).toEqual(["topup"]);
    const curd = (await tap({ action: "search", q: "curd" })).products[0];
    expect(await tap({ action: "put", product: curd, quantity: 1, wanted: "Curd", item_id: "curd" })).toEqual({ ok: true });
    expect(await due()).not.toContain("Curd");
    expect(await kinds()).toEqual([]);
    // The same while that cart waits for payment, and not once the order is over.
    const order = (await db.query("insert into public.zepto_orders (household_id, zepto_order_id, total_paise) values ($1, 'o-curd', 4200) returning id", [sharma])).rows[0].id;
    const status = (st: string) => db.query("update public.zepto_orders set status = $2 where id = $1", [order, st]);
    await db.query("update public.zepto_cart_lines set order_id = $2 where household_id = $1 and variant_id = 'v-curd' and removed_at is null", [sharma, order]);
    expect(await due()).not.toContain("Curd");
    expect(await kinds()).toEqual([]);
    await status("failed");
    expect(await due()).toContain("Curd");
    expect(await kinds()).toEqual(["topup"]);
    await db.query("delete from public.zepto_cart_lines where order_id = $1", [order]);
    await db.query("delete from public.zepto_orders where id = $1", [order]);
    // The person put curd in the cart in Zepto's own app: the evening top-up leaves their number alone.
    zepto.cart.set("v-curd", 3);
    await zeptoSweep(deps);
    expect(zepto.cart.get("v-curd")).toBe(3);
    zepto.cart.delete("v-curd");
    await db.query("delete from public.shopping_items where household_id = $1 and item_id = 'curd'", [sharma]);
  });

  it("what someone takes out of the cart is not put back that evening", async () => {
    const kinds = async () => (await as(db, service, "select * from public.zepto_srv_homes_due()")).filter((h: any) => h.household_id === sharma).map((h: any) => h.kind);
    const due = async (all: boolean) => (await as(db, service, "select public.zepto_srv_list_due($1, $2) as r", [sharma, all]))[0].r.map((x: any) => x.name);
    await as(db, priya, "select public.kitchen_say($1, 'curd', null, 'out')", [sharma]);
    const curd = (await tap({ action: "search", q: "curd" })).products[0];
    // Added by hand, for the thing or for its row on the list, then taken out: it stays out both ways.
    const row = (await db.query("select id from public.shopping_items where household_id = $1 and item_id = 'curd' and removed_at is null", [sharma])).rows[0].id;
    for (const more of [{ item_id: "curd" }, { item_id: "curd", list_row: row }]) {
      expect(await tap({ action: "put", product: curd, quantity: 1, wanted: "Curd", ...more })).toEqual({ ok: true });
      expect(await tap({ action: "remove", variant: "v-curd" })).toEqual({ ok: true });
      expect(await due(false)).not.toContain("Curd");
      expect(await kinds()).toEqual([]);
      await zeptoSweep(deps);
      expect(zepto.cart.has("v-curd")).toBe(false);
      await db.query("update public.shopping_items set cart_out_at = null where id = $1", [row]);
      expect(await kinds()).toEqual(["topup"]); // without that note it would go straight back in
    }
    // The same for the day's first fill, which is how potato came back in 3397.
    await tap({ action: "put", product: curd, quantity: 1, wanted: "Curd", item_id: "curd" });
    await tap({ action: "remove", variant: "v-curd" });
    const fill = (await db.query("delete from private.zepto_daily where household_id = $1 and kind = 'fill' returning day, created_at, last_fill_at", [sharma])).rows[0];
    const others = (await db.query("update public.shopping_items set removed_at = now() where household_id = $1 and removed_at is null and item_id is distinct from 'curd' returning id", [sharma])).rows.map((r) => r.id);
    expect(await kinds()).toEqual([]);
    await db.query("update public.shopping_items set removed_at = null where id = any ($1)", [others]);
    await db.query("insert into private.zepto_daily (household_id, day, kind, created_at, last_fill_at) values ($1, $2, 'fill', $3, $4)", [sharma, fill.day, fill.created_at, fill.last_fill_at]);
    // It is still on the list, and a person's own "Build cart" takes it.
    expect(await due(true)).toContain("Curd");
    // The cook then needs it for tomorrow: that is new, so it goes in again.
    await db.query("select private.add_needed($1, 'curd', null, 'out', private.today_ist() + 1, '{dinner}', now(), 'cook', 'Rekha')", [sharma]);
    expect(await due(false)).toContain("Curd");
    // Only the server can say so.
    await refused(db, priya, "select public.zepto_srv_line_taken_out($1, $2)", [sharma, row]);
    await db.query("delete from public.shopping_items where household_id = $1 and item_id = 'curd'", [sharma]);
  });

  it("anyone at home can build the cart for the whole list", async () => {
    const r = await tap({ action: "build" });
    expect(r).toMatchObject({ ok: true, added: 1, not_found: ["Dragon fruit"] }); // tomato: the 500 g is out of stock, so the 1 kg
    expect((await facts()).lines.map((l: any) => [l.variant_id, l.added_by])).toContainEqual(["v-tomato-1kg", "Priya"]);
  });

  it("shows Zepto's whole list for a thing, and swaps the brand", async () => {
    const f = await facts();
    const paneer = f.lines.find((l: any) => l.wanted === "Paneer");
    const s = await tap({ action: "search", line: paneer.id });
    expect(s.products.map((p: any) => [p.variantId, p.fits])).toEqual([["v-paneer-mm", true], ["v-paneer-amul", true], ["v-paneer-tikka", false]]);
    const amul = s.products[1];
    expect(await tap({ action: "put", line: paneer.id, product: amul, quantity: 2 })).toEqual({ ok: true });
    const after = (await facts()).lines.find((l: any) => l.wanted === "Paneer");
    expect(after).toMatchObject({ variant_id: "v-paneer-amul", quantity: 2, product_name: "Amul Fresh Paneer", pack: "200 g", price_paise: 9500, added_by: "Priya" });
    expect(after.list_row).toBe(paneer.list_row); // still covers the same row of the list
    expect(zepto.cart.has("v-paneer-mm")).toBe(false);
    expect(zepto.cart.get("v-paneer-amul")).toBe(2);
  });

  it("remembers 'always buy this brand' for this home only, and the next fill uses it", async () => {
    const paneer = (await facts()).lines.find((l: any) => l.wanted === "Paneer");
    const s = await tap({ action: "search", line: paneer.id });
    expect(s.always).toBeNull();
    const amul = s.products.find((p: any) => p.variantId === "v-paneer-amul");
    expect(await tap({ action: "put", line: paneer.id, product: amul, quantity: 2, always: true })).toEqual({ ok: true });
    expect((await tap({ action: "search", line: paneer.id })).always).toBe("v-paneer-amul");
    expect((await facts()).lines.find((l: any) => l.wanted === "Paneer").usual).toBe(true);
    // Kept for paneer, and for the kind of paneer it is.
    expect((await facts()).usuals).toEqual({ paneer: "v-paneer-amul", "paneer:regular": "v-paneer-amul" });
    // Another home cannot read it, and no member can write it directly.
    expect((await as(db, priya, "select distinct variant_id from public.zepto_usuals")).map((r: any) => r.variant_id)).toEqual(["v-paneer-amul"]);
    expect(await as(db, anil, "select * from public.zepto_usuals")).toEqual([]);
    expect(await refused(db, anon, "select * from public.zepto_usuals")).toMatch(/permission denied/);
    expect(await refused(db, priya, "update public.zepto_usuals set variant_id = 'x'")).toMatch(/permission denied/);
    expect(await refused(db, priya, "select public.zepto_srv_usual_put($1, 'paneer', 'x', 'x', 'x')", [sharma])).toMatch(/permission denied/);
    // Take paneer out and fill again: Sorted now picks Amul, not Milky Mist.
    await tap({ action: "remove", line: paneer.id });
    await db.query("update public.shopping_items set cart_out_at = null where household_id = $1", [sharma]); // the next time it is needed
    await fillCart(deps, sharma, "Sorted", false);
    const again = (await facts()).lines.find((l: any) => l.wanted === "Paneer");
    expect(again).toMatchObject({ variant_id: "v-paneer-amul", usual: true });
    expect(await tap({ action: "put", line: again.id, product: amul, quantity: 2 })).toEqual({ ok: true }); // two packs, as before
  });

  it("plain 'Chicken' is the kind this home buys: once boneless is its usual, the cart gets boneless, not curry cut", async () => {
    await as(db, priya, `select public.add_to_list($1, '[{"item_id":"chicken"}]')`, [sharma]);
    const row = (await as(db, priya, "select id from public.shopping_items where household_id = $1 and item_id = 'chicken'", [sharma]))[0].id;
    const line = async () => (await facts()).lines.find((l: any) => l.item_id === "chicken");
    await tap({ action: "build", rows: [row] });
    expect((await line()).variant_id).toBe("v-chicken-curry"); // nothing known yet: the usual cut
    // On the swap screen: opened on the kind in the cart, and typed words find another kind.
    expect((await tap({ action: "search", line: (await line()).id })).kind).toBe("curry_cut");
    const typed = await tap({ action: "search", line: (await line()).id, q: "chicken boneless" });
    const boneless = typed.products.find((p: any) => p.variantId === "v-chicken-boneless");
    expect(boneless.fits).toBe(true);
    expect(await tap({ action: "put", line: (await line()).id, product: boneless, quantity: 1, always: true })).toEqual({ ok: true });
    expect(await line()).toMatchObject({ variant_id: "v-chicken-boneless", list_row: row });
    expect((await facts()).lines.filter((l: any) => l.item_id === "chicken")).toHaveLength(1); // replaced, not added beside
    await tap({ action: "remove", line: (await line()).id });
    await tap({ action: "build", rows: [row] });
    expect((await line()).variant_id).toBe("v-chicken-boneless");
    // Turned off again: back to the usual cut.
    await tap({ action: "put", line: (await line()).id, product: boneless, quantity: 1, always: false });
    await tap({ action: "remove", line: (await line()).id });
    await tap({ action: "build", rows: [row] });
    expect((await line()).variant_id).toBe("v-chicken-curry");
    await tap({ action: "remove", line: (await line()).id });
    await db.query("delete from public.shopping_items where id = $1", [row]);
  });

  it("the Groceries shelf: an aisle or a search in Zepto's order without adverts, buy-again with nothing typed, and looking changes nothing", async () => {
    const cartBefore = new Map(zepto.cart);
    const veg = await tap({ action: "shop", q: "vegetables" });
    expect(veg.products.map((p: any) => p.variantId)).toEqual(["v-onion-1kg", "v-tomato-1kg", "v-potato-1kg", "v-gobi"]); // the advert is left out
    const again = await tap({ action: "shop" });
    expect(again.products.map((p: any) => [p.variantId, p.bought])).toEqual([["v-paneer-mm", true]]);
    expect((await tap({ action: "shop", q: "paneer" })).products.map((p: any) => p.variantId)).toContain("v-paneer-mm"); // the app marks "You buy this" on a search itself
    // Aisles fetched ahead: several shelves in one trip to Zepto, each with its own search words.
    const calls = zepto.calls.length;
    const many = await tap({ action: "shop", qs: ["vegetables", "paneer", "milk"] });
    expect(many.shelves.map((s: any) => [s.q, s.products.length > 0])).toEqual([["vegetables", true], ["paneer", true], ["milk", true]]);
    expect(many.shelves[0].products.map((p: any) => p.variantId)).not.toContain("v-onion-ad");
    expect(zepto.calls.slice(calls).filter((c) => c === "search_multiple_products")).toHaveLength(1);
    expect(zepto.cart).toEqual(cartBefore);
    expect(zepto.orders).toEqual([]);
    expect(await tap({ action: "shop", q: "milk" }, anilM, mehta)).toMatchObject({ ok: false }); // a home that isn't connected sees no shelf
  });

  it("plus and minus change how many, in Zepto's cart too, and keep the line", async () => {
    const onion = (await facts()).lines.find((l: any) => l.wanted === "Onion");
    expect(await tap({ action: "qty", line: onion.id, quantity: 3 })).toEqual({ ok: true });
    const after = (await facts()).lines.find((l: any) => l.wanted === "Onion");
    expect(after).toMatchObject({ id: onion.id, quantity: 3, list_row: onion.list_row, added_by: onion.added_by });
    expect(zepto.cart.get("v-onion-1kg")).toBe(3);
    expect(await tap({ action: "qty", line: onion.id, quantity: 0 })).toMatchObject({ ok: false });
    expect(await tap({ action: "qty", line: onion.id, quantity: 1 })).toEqual({ ok: true });
    expect(zepto.cart.get("v-onion-1kg")).toBe(1);
    await tap({ action: "qty", line: onion.id, quantity: 5 }, anilM, mehta); // another home's tap does nothing
    expect(zepto.cart.get("v-onion-1kg")).toBe(1);
    expect(zepto.orders).toEqual([]);
  });

  it("adds something that isn't on the list, and removes a line", async () => {
    const s = await tap({ action: "search", q: "ketchup" });
    expect(await tap({ action: "put", product: s.products[0], quantity: 1, wanted: "Ketchup" })).toEqual({ ok: true });
    const line = (await facts()).lines.find((l: any) => l.wanted === "Ketchup");
    expect(zepto.cart.get("v-ketchup")).toBe(1);
    expect(await tap({ action: "remove", line: line.id })).toEqual({ ok: true });
    expect(zepto.cart.has("v-ketchup")).toBe(false);
    expect((await facts()).lines.map((l: any) => l.wanted).sort()).toEqual(["Onion", "Paneer", "Tomato"]);
    expect(zepto.cart.get("v-own-chips")).toBe(2);
  });

  it("adds several things in one go, or none when one of them isn't a real product", async () => {
    const [ketchup, potato] = await Promise.all(["ketchup", "potato"].map(async (q) => (await tap({ action: "search", q })).products[0]));
    const items = [{ product: ketchup, quantity: 1, wanted: "Ketchup" }, { product: potato, quantity: 2, wanted: "Potato" }];
    expect(await tap({ action: "put_many", items: [...items, { product: { name: "Nothing" }, quantity: 1 }] })).toMatchObject({ ok: false });
    expect(zepto.cart.has("v-ketchup")).toBe(false);
    expect(await tap({ action: "put_many", items })).toEqual({ ok: true });
    const added = (await facts()).lines.filter((l: any) => ["Ketchup", "Potato"].includes(l.wanted));
    expect(added.map((l: any) => [l.wanted, l.quantity, l.added_by]).sort()).toEqual([["Ketchup", 1, "Priya"], ["Potato", 2, "Priya"]]);
    expect(zepto.orders).toEqual([]);
    for (const l of added) await tap({ action: "remove", line: l.id });
    expect(zepto.cart.get("v-own-chips")).toBe(2);
  });

  it("one thing Zepto refuses doesn't hold up the rest, and is named", async () => {
    const [ketchup, potato, milk] = await Promise.all(["ketchup", "potato", "milk"].map(async (q) => (await tap({ action: "search", q })).products.find((p: any) => ["v-ketchup", "v-potato-1kg", "v-milk"].includes(p.variantId))));
    const items = [ketchup, potato, milk].map((product) => ({ product, quantity: 1 }));
    const has = async () => (await facts()).lines.map((l: any) => l.variant_id).filter((v: string) => ["v-ketchup", "v-potato-1kg", "v-milk"].includes(v)).sort();
    zepto.refuse.add("v-potato-1kg");
    expect(await tap({ action: "put_many", items })).toEqual({ ok: true, failed: [{ variant: "v-potato-1kg", error: "Out of stock" }] });
    expect(await has()).toEqual(["v-ketchup", "v-milk"]);
    expect([zepto.cart.get("v-ketchup"), zepto.cart.get("v-milk"), zepto.cart.has("v-potato-1kg")]).toEqual([1, 1, false]);
    for (const v of await has()) await tap({ action: "remove", variant: v });
    // All refused, or Zepto down: nothing went in, and it says so.
    for (const v of ["v-ketchup", "v-milk"]) zepto.refuse.add(v);
    expect(await tap({ action: "put_many", items })).toMatchObject({ ok: false, error: "Out of stock" });
    zepto.refuse.clear();
    zepto.broken = "update_cart";
    expect(await tap({ action: "put_many", items })).toMatchObject({ ok: false });
    zepto.broken = null;
    // Too many is refused, not cut short.
    expect(await tap({ action: "put_many", items: Array.from({ length: 41 }, () => items[0]) })).toMatchObject({ ok: false, error: expect.stringContaining("40") });
    expect(await has()).toEqual([]);
  });

  it("a pack chosen for a list item links to that item, so paying it off clears it from the list", async () => {
    // Potato is on the list but the fill put nothing in the cart for it, like okra waiting for a pack choice.
    await as(db, priya, `select public.add_to_list($1, '[{"name":"Potato"}]')`, [sharma]);
    const row = (await db.query("select id from public.shopping_items where household_id = $1 and name = 'Potato' and bought_at is null and removed_at is null", [sharma])).rows[0];
    expect((await facts()).lines.some((l: any) => l.list_row === row.id)).toBe(false); // nothing covers it yet
    const homeRow = async () => ((await as(db, priya, "select public.home_facts($1) as f", [sharma]))[0].f.list as any[]).find((r) => r.id === row.id);
    expect((await homeRow()).in_cart).toBe(false); // the Groceries tab counts it as still to buy
    const s = await tap({ action: "search", q: "potato" });
    const pack = s.products.find((p: any) => p.variantId === "v-potato-1kg");
    // The Groceries screen sends the list row the chosen pack is for.
    expect(await tap({ action: "put", product: pack, quantity: 1, wanted: "Potato", list_row: row.id, item_id: null })).toEqual({ ok: true });
    const line = (await facts()).lines.find((l: any) => l.variant_id === "v-potato-1kg");
    expect(line.list_row).toBe(row.id); // the new cart line now covers the list row, so it leaves the "still to buy" box
    expect((await homeRow()).in_cart).toBe(true); // ...and the tab's number stops counting it
    // Clean up fully: back to exactly the list and cart the next tests expect.
    await tap({ action: "remove", line: line.id });
    await db.query("delete from public.zepto_cart_lines where household_id = $1 and variant_id = 'v-potato-1kg'", [sharma]);
    await db.query("delete from public.shopping_items where id = $1", [row.id]);
  });

  it("a bought item leaves the list even under a different Zepto name (Lady Finger = Okra)", async () => {
    // Okra is on the list; the family searched "lady finger" and added that, so the cart line
    // is named "Lady Finger" with no catalog item id and no link to the Okra row.
    await as(db, priya, `select public.add_to_list($1, '[{"item_id":"okra"}]')`, [sharma]);
    const row = (await db.query("select id from public.shopping_items where household_id = $1 and item_id = 'okra' and bought_at is null and removed_at is null", [sharma])).rows[0];
    const homeRow = async () => ((await as(db, priya, "select public.home_facts($1) as f", [sharma]))[0].f.list as any[]).find((r) => r.id === row.id);
    expect((await homeRow()).in_cart).toBe(false); // nothing covers it yet
    await db.query(
      `insert into public.zepto_cart_lines (household_id, list_row, item_id, wanted, variant_id, store_product_id, product_name, price_paise, added_by)
       values ($1, null, null, 'Lady Finger', 'v-lf-250', 'sp-lf', 'Fresh Lady Finger (Bhindi) 250 g', 2300, 'Priya')`,
      [sharma],
    );
    // The okra row is covered through the catalog's "lady finger" name, so it leaves the "still to buy" box.
    expect((await homeRow()).in_cart).toBe(true);
    // And paying an order that holds that line ticks okra off the list.
    const order = (await db.query("insert into public.zepto_orders (household_id, zepto_order_id, total_paise, placed_by, placed_by_name, status) values ($1, 'o-lf', 2300, $2, 'Priya', 'awaiting_payment') returning id", [sharma, (priyaM as any).id])).rows[0];
    await db.query("update public.zepto_cart_lines set order_id = $2 where household_id = $1 and variant_id = 'v-lf-250'", [sharma, order.id]);
    await as(db, service, "select public.zepto_srv_order_status($1, 'paid', 'Order placed')", [order.id]);
    expect((await db.query("select bought_at from public.shopping_items where id = $1", [row.id])).rows[0].bought_at).not.toBeNull();
    // Clean up fully.
    await db.query("delete from public.zepto_cart_lines where household_id = $1 and variant_id = 'v-lf-250'", [sharma]);
    await db.query("delete from public.zepto_orders where id = $1", [order.id]);
    await db.query("delete from public.shopping_items where id = $1", [row.id]);
  });

  it("another home can neither see nor change this cart", async () => {
    expect(await refused(db, anil, "select public.zepto_facts($1)", [sharma])).toBeTruthy();
    expect(await as(db, anil, "select * from public.zepto_cart_lines")).toEqual([]);
    expect(await as(db, anil, "select * from public.zepto_orders")).toEqual([]);
    expect((await as(db, priya, "select * from public.zepto_cart_lines")).length).toBeGreaterThan(0);
    expect(await refused(db, priya, "update public.zepto_cart_lines set quantity = 9")).toMatch(/permission denied/);
    expect(await refused(db, priya, "insert into public.zepto_orders (household_id, zepto_order_id, total_paise) values ($1, 'x', 1)", [sharma])).toMatch(/permission denied/);
    const line = (await facts()).lines[0];
    await tap({ action: "remove", line: line.id }, anilM, mehta); // a line id from another home does nothing
    expect((await facts()).lines).toHaveLength(3);
  });
});

describe("paying", () => {
  it("nothing can be paid without a fresh bill for exactly this cart", async () => {
    expect(await tap({ action: "pay" })).toMatchObject({ ok: false, code: "quote_old" });
    const q = await tap({ action: "quote" });
    // Zepto's bill covers its whole cart: Sorted's three lines, the person's own chips, and the delivery fee.
    expect(q.items_paise).toBe(3900 + 2 * 9500 + 4400);
    expect(q.quote.total_paise).toBe(q.items_paise + 2 * 2000 + 3000);
    expect(q.quote.bill).toContainEqual({ label: "Delivery fee", paise: 3000 });
    // The chips are named on the bill, not hidden in the total.
    expect(q.quote.others).toMatchObject([{ variantId: "v-own-chips", name: "Chips", quantity: 2 }]);
    expect((await facts()).quote.total_paise).toBe(q.quote.total_paise);
    // The cart changes: the bill no longer counts.
    const onion = (await facts()).lines.find((l: any) => l.wanted === "Onion");
    await tap({ action: "put", line: onion.id, product: { variantId: onion.variant_id, storeProductId: onion.store_product_id, name: onion.product_name, pricePaise: onion.price_paise, pack: onion.pack }, quantity: 2 });
    expect((await facts()).quote).toBeNull();
    expect(await tap({ action: "pay" })).toMatchObject({ ok: false, code: "quote_old" });
    // Ten minutes pass: the bill no longer counts.
    await tap({ action: "quote" });
    clock = new Date(clock.getTime() + 11 * 60_000);
    expect(await tap({ action: "pay" })).toMatchObject({ ok: false, code: "quote_old" });
    // Zepto's price moves between the bill and the tap: the person sees the new bill first.
    await tap({ action: "quote" });
    zepto.deliveryFee = 3500;
    expect(await tap({ action: "pay" })).toMatchObject({ ok: false, code: "quote_old" });
    expect(zepto.orders).toEqual([]);
  });

  it("a tap on Pay places the order with a UPI link; paying it takes the things off the list", async () => {
    const q = await tap({ action: "quote" });
    const paid = await tap({ action: "pay" });
    expect(paid).toMatchObject({ ok: true, status: "awaiting_payment", pay_link: expect.stringMatching(new RegExp("^upi://pay\\?.*tr=" + zepto.orders[0].id + "$")) });
    expect(zepto.orders).toHaveLength(1);
    let f = await facts();
    expect(f.lines).toEqual([]);
    expect(f.order).toMatchObject({ status: "awaiting_payment", total_paise: q.quote.total_paise, placed_by: "Priya" });
    expect(f.order.items).toHaveLength(3);
    // A second tap, or a second person, does not make a second order.
    expect(await tap({ action: "pay" })).toMatchObject({ ok: true, already: true, order_id: paid.order_id });
    expect(zepto.orders).toHaveLength(1);
    expect(await tap({ action: "check", order: paid.order_id })).toMatchObject({ status: "awaiting_payment" });
    // The person pays in their UPI app; Zepto confirms.
    zepto.orders[0].status = "SUCCESS";
    expect(await tap({ action: "check", order: paid.order_id })).toMatchObject({ status: "paid" });
    f = await facts();
    expect(f.order.status).toBe("paid");
    expect(f.orders).toHaveLength(1);
    const list = (await db.query("select name, bought_at is not null as bought from public.shopping_items where household_id = $1 order by name", [sharma])).rows;
    expect(list).toEqual([{ name: "Dragon fruit", bought: false }, { name: "Onion", bought: true }, { name: "Paneer", bought: true }, { name: "Tomato", bought: true }]);
    const e = (await events()).at(-1);
    expect(e.title).toBe("Paid: Zepto is bringing 3 items");
    expect(e.body).toContain("Priya paid ₹");
  });

  it("a paid order is quietly remembered as purchase history, private to the home and unreadable by the app", async () => {
    // A home of its own, with an order of two lines still awaiting payment.
    const maya = newPhone();
    const eden = (await as(db, maya, "select public.create_household('Eden ghar', 'Maya') as r"))[0].r.household_id;
    const oid = (await db.query("insert into public.zepto_orders (household_id, zepto_order_id, total_paise, status, placed_by_name) values ($1, 'hist-1', 7800, 'awaiting_payment', 'Maya') returning id", [eden])).rows[0].id;
    for (const [v, name, brand, pack, price, qty] of [["v-eggs", "Farm Eggs 6 pcs", "Farm", "6 pcs", 6600, 1], ["v-milk", "Amul Taaza Toned Milk", "Amul", "500 ml", 2900, 2]] as const) {
      await db.query("insert into public.zepto_cart_lines (household_id, wanted, variant_id, store_product_id, product_name, brand, pack, price_paise, quantity, added_by, order_id) values ($1,$2,$3,$3,$4,$5,$6,$7,$8,'Maya',$9)", [eden, name, v, name, brand, pack, price, qty, oid]);
    }
    const forOrder = async () => (await db.query("select product_name, brand, quantity from private.zepto_purchases where order_id = $1 order by product_name", [oid])).rows;
    // Nothing is remembered while the order is only awaiting payment.
    expect(await forOrder()).toEqual([]);
    // Zepto confirms payment: the lines are copied into the history, once.
    await db.query("select public.zepto_srv_order_status($1, 'paid', 'SUCCESS')", [oid]);
    expect(await forOrder()).toEqual([
      { product_name: "Amul Taaza Toned Milk", brand: "Amul", quantity: 2 },
      { product_name: "Farm Eggs 6 pcs", brand: "Farm", quantity: 1 },
    ]);
    // A second confirmation does not record the same order twice.
    await db.query("select public.zepto_srv_order_status($1, 'paid', 'SUCCESS')", [oid]);
    expect(await forOrder()).toHaveLength(2);
    // Every row belongs to this home, and a signed-in person cannot read the table at all.
    expect((await db.query("select count(*)::int as n from private.zepto_purchases where order_id = $1 and household_id <> $2", [oid, eden])).rows[0].n).toBe(0);
    expect(await refused(db, priya, "select * from private.zepto_purchases")).toMatch(/permission denied/);
  });

  it("the bill puts right a Zepto cart that has drifted from Sorted's, and removes the extras only when asked", async () => {
    await as(db, priya, `select public.add_to_list($1, '[{"item_id":"tomato"}]')`, [sharma]);
    await fillCart(deps, sharma, "Sorted", true);
    const mine = (await facts()).lines;
    expect(mine.length).toBeGreaterThan(0);
    // Zepto's cart loses one of Sorted's things and gains two that Sorted knows nothing about.
    zepto.cart.delete(mine[0].variant_id);
    zepto.cart.set("v-own-chips", 2);
    zepto.cart.set("v-onion-5kg", 1);
    // The cart screen can ask what is left in Zepto from before, without changing anything.
    expect((await tap({ action: "extras" })).others.map((o: any) => o.variantId).sort()).toEqual(["v-onion-5kg", "v-own-chips"]);
    expect(zepto.cart.get("v-onion-5kg")).toBe(1);
    const q = await tap({ action: "quote" });
    expect(zepto.cart.get(mine[0].variant_id)).toBe(mine[0].quantity);
    expect(q.quote.others.map((o: any) => o.variantId).sort()).toEqual(["v-onion-5kg", "v-own-chips"]);
    expect(zepto.cart.get("v-onion-5kg")).toBe(1); // still there: only a tap removes it
    // One at a time, then the rest. Sorted's own lines are never touched by this.
    expect(await tap({ action: "clear_others", variant: "v-onion-5kg" })).toEqual({ ok: true });
    expect(zepto.cart.has("v-onion-5kg")).toBe(false);
    expect(zepto.cart.get("v-own-chips")).toBe(2);
    expect(await tap({ action: "clear_others" })).toEqual({ ok: true });
    expect(zepto.cart.has("v-own-chips")).toBe(false);
    expect(zepto.cart.get(mine[0].variant_id)).toBe(mine[0].quantity);
    expect((await facts()).quote).toBeNull();
    expect((await tap({ action: "quote" })).quote.others).toEqual([]);
    // Undo takes out everything Sorted added by itself, in Zepto's cart too.
    expect(await tap({ action: "undo_fill" })).toEqual({ ok: true, removed: mine.length });
    expect((await facts()).lines).toEqual([]);
    for (const l of mine) expect(zepto.cart.has(l.variant_id)).toBe(false);
    await db.query("update public.shopping_items set removed_at = now() where household_id = $1 and item_id = 'tomato' and bought_at is null", [sharma]);
  });

  it("an order nobody pays goes back to the cart", async () => {
    await as(db, priya, `select public.add_to_list($1, '[{"item_id":"onion"}]')`, [sharma]);
    await tap({ action: "build" });
    await tap({ action: "quote" });
    const o = await tap({ action: "pay" });
    expect((await facts()).lines).toEqual([]);
    await db.query("update public.zepto_orders set created_at = now() - interval '31 minutes' where id = $1", [o.order_id]);
    await zeptoSweep(deps);
    const f = await facts();
    expect(f.lines.map((l: any) => l.wanted)).toEqual(["Onion"]);
    expect(f.orders).toHaveLength(1);
    expect((await db.query("select bought_at from public.shopping_items where household_id = $1 and item_id = 'onion' and bought_at is null", [sharma])).rowCount).toBe(1);
  });

  it("adds only the list rows it is asked for, such as the ones the cook added", async () => {
    await as(db, priya, `select public.add_to_list($1, '[{"item_id":"potato"},{"item_id":"cauliflower"}]')`, [sharma]);
    const row = (await db.query("select id from public.shopping_items where household_id = $1 and item_id = 'potato' and bought_at is null and removed_at is null", [sharma])).rows[0].id;
    expect(await tap({ action: "build", rows: [row] })).toMatchObject({ ok: true, added: 1 });
    const wanted = (await facts()).lines.map((l: any) => l.wanted);
    expect(wanted).toContain("Potato");
    expect(wanted).not.toContain("Cauliflower");
  });

  it("an unpaid order can be dropped at once, and its things go back to the cart", async () => {
    await tap({ action: "quote" });
    const o = await tap({ action: "pay" });
    expect((await facts()).lines).toEqual([]);
    expect(await tap({ action: "drop", order: o.order_id })).toEqual({ ok: true, status: "failed" });
    const f = await facts();
    expect(f.lines.map((l: any) => l.wanted).sort()).toEqual(["Onion", "Potato"]);
    expect(f.order?.status).not.toBe("awaiting_payment");
  });
});

describe("two phones, and answers that never come", () => {
  const orders = () => zepto.orders.length;
  const waiting = async () => (await db.query("select id from public.zepto_orders where household_id = $1 and status = 'awaiting_payment'", [sharma])).rows.map((r) => r.id);
  const open = async () => (await facts()).lines.map((l: any) => l.wanted).sort();

  it("two phones holding Pay together make one order", async () => {
    // Each phone's tap runs on its own connection, as it does live.
    const other = new pg.Client({ host: "localhost", port: Number(process.env.SORTED_PG_PORT ?? 54329), user: "postgres", database: "sorted_zepto" });
    await other.connect();
    try {
      for (let i = 0; i < 5; i++) {
        await tap({ action: "quote" });
        const before = orders();
        const both = (await Promise.all([tap({ action: "pay" }), handleZepto({ ...deps, rpc: rpcAdapter(other) }, sharma, priyaM, { action: "pay" })])) as any[];
        expect(orders()).toBe(before + 1);
        const [id] = await waiting();
        const first = both.find((r) => r.pay_link);
        const second = both.find((r) => r !== first);
        expect(first).toMatchObject({ ok: true, order_id: id });
        expect(second.ok ? second : { ...second, order_id: id, already: true }).toMatchObject({ order_id: id, already: true });
        if (!second.ok) expect(second).toEqual({ ok: false, code: "paying", error: "Someone at home is paying right now." });
        // Dropped: Pay is free again at once.
        expect(await tap({ action: "drop", order: id })).toMatchObject({ status: "failed" });
      }
    } finally {
      await other.end();
    }
  });

  it("a refusal frees Pay at once; no clear answer keeps it for a few minutes", async () => {
    await tap({ action: "quote" });
    zepto.deliveryFee += 100;
    expect(await tap({ action: "pay" })).toMatchObject({ ok: false, code: "quote_old" });
    expect(await tap({ action: "pay" })).toMatchObject({ ok: true, status: "awaiting_payment" }); // the new bill, straight away
    await tap({ action: "drop", order: (await waiting())[0] });
    // Zepto takes the order but its answer is lost: a second tap must not make another.
    await tap({ action: "quote" });
    const before = orders();
    zepto.silent = true;
    expect(await tap({ action: "pay" })).toMatchObject({ ok: false, code: "pay_unsure" });
    zepto.silent = false;
    expect(orders()).toBe(before + 1);
    expect(await tap({ action: "pay" })).toMatchObject({ ok: false, code: "paying" });
    expect(orders()).toBe(before + 1);
    // Nor may a new bill put the ordered things back in Zepto's cart meanwhile.
    expect(await tap({ action: "quote" })).toMatchObject({ ok: false, code: "paying" });
    await db.query("update private.zepto_connections set paying_at = now() - interval '4 minutes' where household_id = $1", [sharma]);
    await tap({ action: "quote" });
    expect(await tap({ action: "pay" })).toMatchObject({ ok: true, status: "awaiting_payment" });
    await tap({ action: "drop", order: (await waiting())[0] });
    expect(await refused(db, priya, "select public.zepto_srv_pay_claim($1, gen_random_uuid())", [sharma])).toMatch(/permission denied/);
  });

  it("an order Zepto took but Sorted couldn't write down is never called 'not ordered'", async () => {
    await tap({ action: "quote" });
    const before = orders();
    const rpc: ZeptoDeps["rpc"] = (fn, args) => (fn === "zepto_srv_order_placed" ? Promise.reject(new Error("database away")) : deps.rpc(fn, args));
    expect(await handleZepto({ ...deps, rpc }, sharma, priyaM, { action: "pay" })).toMatchObject({ ok: false, code: "pay_unsure" });
    expect(orders()).toBe(before + 1);
    expect(await tap({ action: "pay" })).toMatchObject({ ok: false, code: "paying" });
    await db.query("update private.zepto_connections set paying_key = null, paying_at = null where household_id = $1", [sharma]);
  });

  it("taken off the list and put back, a thing already in the cart isn't bought again", async () => {
    const [ketchup] = (await tap({ action: "search", q: "ketchup" })).products;
    const row = async () => (await db.query("select id from public.shopping_items where household_id = $1 and name = 'Ketchup' and removed_at is null and bought_at is null", [sharma])).rows[0].id;
    const due = async () => (await as(db, service, "select public.zepto_srv_list_due($1, true) as r", [sharma]))[0].r.map((x: any) => x.name);
    const add = () => as(db, priya, "select public.add_to_list($1, $2::jsonb)", [sharma, JSON.stringify([{ item_id: null, name: "Ketchup" }])]);
    for (const l of (await facts()).lines.filter((l: any) => l.variant_id === "v-ketchup")) await tap({ action: "remove", line: l.id });
    await add();
    expect(await due()).toContain("Ketchup");
    await tap({ action: "put", product: ketchup, quantity: 1, wanted: "Ketchup", list_row: await row() });
    await as(db, priya, "select public.remove_from_list($1)", [await row()]);
    await add();
    expect(await due()).not.toContain("Ketchup");
    await as(db, priya, "select public.remove_from_list($1)", [await row()]);
  });

  it("an unpaid order runs out only after Zepto was asked, so a late payment still counts", async () => {
    const age = (id: string, t: string) => db.query("update public.zepto_orders set created_at = now() - $2::interval where id = $1", [id, t]);
    const cart = await open();
    await tap({ action: "quote" });
    let id = (await tap({ action: "pay" })).order_id;
    await age(id, "31 minutes");
    // Zepto can't be asked: it waits, up to two hours.
    zepto.broken = "check_payment_status";
    await zeptoSweep(deps);
    expect(await waiting()).toEqual([id]);
    await age(id, "121 minutes");
    await zeptoSweep(deps);
    expect(await waiting()).toEqual([]);
    expect(await open()).toEqual(expect.arrayContaining(cart));
    zepto.broken = null;
    // Paid at the last minute: it is paid, not dropped.
    await tap({ action: "quote" });
    id = (await tap({ action: "pay" })).order_id;
    await age(id, "31 minutes");
    zepto.orders[0].status = "SUCCESS";
    await zeptoSweep(deps);
    expect((await db.query("select status from public.zepto_orders where id = $1", [id])).rows[0].status).toBe("paid");
    // Something in the cart again for the tests after this one.
    await tap({ action: "put", product: (await tap({ action: "search", q: "ketchup" })).products[0], quantity: 1 });
  });
});

describe("the sign-in over time", () => {
  it("renews itself quietly", async () => {
    const before = (await db.query("select sealed from private.zepto_connections where household_id = $1", [sharma])).rows[0].sealed;
    clock = new Date(clock.getTime() + 2 * 3600_000);
    expect(await tap({ action: "addresses" })).toMatchObject({ ok: true });
    expect((await db.query("select sealed from private.zepto_connections where household_id = $1", [sharma])).rows[0].sealed).not.toBe(before);
  });

  it("stays connected when two taps renew it at once, or when Zepto is down for a moment", async () => {
    clock = new Date(clock.getTime() + 2 * 3600_000);
    zepto.tokenDown = true;
    expect(await tap({ action: "addresses" })).toMatchObject({ ok: false, code: "zepto" });
    expect((await facts()).needs_signin).toBe(false);
    zepto.tokenDown = false;
    for (const r of await Promise.all([1, 2, 3].map(() => tap({ action: "addresses" })))) expect(r).toMatchObject({ ok: true });
    expect((await facts()).needs_signin).toBe(false);
  });

  it("when Zepto ends it, the home is asked to sign in again, once", async () => {
    zepto.tokens.clear();
    expect(await tap({ action: "addresses" })).toMatchObject({ ok: false, code: "needs_signin" });
    expect(await tap({ action: "addresses" })).toMatchObject({ ok: false, code: "needs_signin" });
    expect((await facts()).needs_signin).toBe(true);
    expect((await events()).filter((e: any) => e.title === "Zepto needs you to sign in again")).toHaveLength(1);
    expect((await events()).at(-1).body).toContain("Open Groceries");
    expect((await as(db, service, "select * from public.zepto_srv_homes_due()")).map((h: any) => h.household_id)).not.toContain(sharma);
    // Signing in again brings it back, with the same address.
    const start = await tap({ action: "start" });
    await tap({ action: "finish", url: zepto.signIn(start.url) });
    expect(await facts()).toMatchObject({ connected: true, needs_signin: false, address_label: "Home" });
  });

  it("before disconnecting, what Sorted added comes out of the Zepto cart", async () => {
    const before = (await facts()).lines;
    expect(before.length).toBeGreaterThan(0);
    expect(await tap({ action: "empty" })).toEqual({ ok: true, removed: before.length });
    for (const l of before) expect(zepto.cart.has(l.variant_id)).toBe(false);
    expect((await facts()).lines).toEqual([]);
  });

  it("one tap disconnects: the sign-in is deleted", async () => {
    await as(db, priya, "select public.disconnect_zepto($1)", [sharma]);
    expect((await db.query("select 1 from private.zepto_connections where household_id = $1", [sharma])).rowCount).toBe(0);
    expect(await facts()).toMatchObject({ connected: false, lines: [] });
    expect(await tap({ action: "build" })).toMatchObject({ ok: false, code: "not_connected" });
    expect(await tap({ action: "addresses" })).toMatchObject({ ok: false, code: "not_connected" });
    expect(await refused(db, anil, "select public.disconnect_zepto($1)", [sharma])).toBeTruthy();
  });
});

describe("one Zepto account serves one home", () => {
  it("the home that connects an account later keeps it; the earlier home is disconnected and its things leave the shared cart", async () => {
    // Mehta ghar is on the Zepto account, with an address and something in the cart.
    const first = await tap({ action: "start" }, anilM, mehta);
    expect(await tap({ action: "finish", url: zepto.signIn(first.url) }, anilM, mehta)).toEqual({ ok: true });
    expect(await tap({ action: "set_address", id: "addr-office" }, anilM, mehta)).toEqual({ ok: true, took_over: false });
    const found = await tap({ action: "search", q: "onion" }, anilM, mehta);
    const onion = found.products.find((p: any) => p.variantId === "v-onion-1kg");
    await tap({ action: "put", product: onion, quantity: 1 }, anilM, mehta);
    expect(zepto.cart.get("v-onion-1kg")).toBe(1);
    // Sharma ghar signs in to the same Zepto account and picks an address.
    const start = await tap({ action: "start" });
    expect(await tap({ action: "finish", url: zepto.signIn(start.url) })).toEqual({ ok: true });
    expect(await tap({ action: "set_address", id: "addr-home" })).toEqual({ ok: true, took_over: true });
    // Mehta ghar is disconnected, told why without naming the other home, and its onion is out of the shared cart.
    expect(await facts(anil, mehta)).toMatchObject({ connected: false, lines: [] });
    expect(zepto.cart.has("v-onion-1kg")).toBe(false);
    const told = (await db.query("select title, body from public.home_events where household_id = $1 order by created_at desc limit 1", [mehta])).rows[0];
    expect(told.title).toBe("Zepto disconnected here");
    expect(told.body).not.toContain("Sharma");
    expect(await facts()).toMatchObject({ connected: true, has_address: true });
    expect((await events()).at(-1).title).toBe("This Zepto account is now used only here");
    // The evening fill has nothing to do for a home with no connection.
    expect((await db.query("select household_id from public.zepto_srv_homes_due() where household_id = $1", [mehta])).rowCount).toBe(0);
  });

  it("only the server can claim or release an account", async () => {
    expect(await refused(db, priya, "select public.zepto_srv_claim($1, array['addr-home'])", [sharma])).toBeTruthy();
    expect(await refused(db, priya, "select public.zepto_srv_release($1)", [sharma])).toBeTruthy();
  });
});
