// Zepto ordering: the plumbing between the database, the rules (packages/engines/src/zepto) and
// Zepto's connection (packages/connectors/src/zepto). Used by the `zepto` function (the family's
// taps) and by the every-minute worker (the 7 pm fill, the morning reminder, watching for payment).
//
// The rules that keep it safe:
//   - Each home's sign-in is unlocked only here, on the server, for that home's own request.
//   - Sorted changes only the cart lines it added itself.
//   - An order is placed only inside `pay`, which runs only when a signed-in member of the home
//     taps Pay on a bill Zepto quoted in the last 10 minutes for exactly this cart.
import {
  asUsualKind,
  cartKey,
  cartTotalPaise,
  fillNotice,
  topUpNotice,
  kindOf,
  kindOfProduct,
  nameWithKind,
  pickProduct,
  quoteGood,
  rankProducts,
  readOrderStatus,
  reminderNotice,
  usualKey,
  zeptoQuery,
  type Quote,
  type Ranked,
  type Wanted,
  type ZeptoProduct,
} from "../../../packages/engines/src/zepto/index.ts";
import { authorizeUrl, challengeFor, discover, exchangeCode, randomText, refresh, register, resourceOf, SignInExpired, ZEPTO_MCP_URL, type AuthServer, type Tokens } from "../../../packages/connectors/src/zepto/oauth.ts";
import { McpError, McpSession } from "../../../packages/connectors/src/zepto/mcp.ts";
import { Zepto, type CartChange, type ZeptoCartRow } from "../../../packages/connectors/src/zepto/client.ts";
import { seal, unseal } from "../../../packages/connectors/src/zepto/seal.ts";

export interface ZeptoDeps {
  rpc<T = unknown>(fn: string, args: Record<string, unknown>): Promise<T>;
  fetch: typeof fetch;
  tokenKey: string; // ZEPTO_TOKEN_KEY: locks every home's sign-in. Server secret only.
  redirectUri: string; // where Zepto sends the person back after sign-in
  mcpUrl?: string;
  now?: () => Date;
  log?: (...a: unknown[]) => void;
}

/** Zepto allows a return to "localhost" for everyone. Until it allows Sorted's own address, the person copies that address back into Sorted. */
export const PASTE_REDIRECT = "http://localhost/callback";
export const isPaste = (redirectUri: string) => /^http:\/\/(localhost|127\.0\.0\.1)(\/|$)/.test(redirectUri);

interface SignIn {
  client_id: string;
  verifier: string;
  server: AuthServer;
  redirect_uri: string;
}
interface Connection extends Tokens {
  client_id: string;
  server: AuthServer;
  device_id: string;
}
interface ConnRow {
  sealed: string;
  address_id: string | null;
  address_label: string | null;
  needs_signin: boolean;
  quote: (Quote & { bill: { label: string; paise: number; said?: string }[]; methods: string[] }) | null;
}
export interface Line {
  id: string;
  list_row: string | null;
  item_id: string | null;
  wanted: string;
  variant_id: string;
  store_product_id: string;
  product_name: string;
  brand: string | null;
  pack: string | null;
  price_paise: number;
  image: string | null;
  quantity: number;
  added_by: string;
}
export interface Member {
  id: string;
  name: string;
  role: string;
}

/** Something to tell the person, in words they can act on. */
export class Sorry extends Error {
  constructor(message: string, readonly code = "sorry") {
    super(message);
  }
}

const now = (d: ZeptoDeps) => d.now?.() ?? new Date();
const mcpUrl = (d: ZeptoDeps) => d.mcpUrl ?? ZEPTO_MCP_URL;
const asCart = (lines: Line[]) => lines.map((l) => ({ variantId: l.variant_id, quantity: l.quantity, pricePaise: l.price_paise }));

// ---------- Signing in ----------

export async function startSignIn(d: ZeptoDeps, household: string, member: Member): Promise<{ url: string; paste: boolean }> {
  const server = await discover(d.fetch, mcpUrl(d));
  const client_id = await register(d.fetch, server, d.redirectUri);
  const verifier = randomText(48);
  const state = randomText(24);
  const blob: SignIn = { client_id, verifier, server, redirect_uri: d.redirectUri };
  await d.rpc("zepto_srv_signin_save", { p_state: state, p_household: household, p_member: member.id, p_sealed: await seal(d.tokenKey, state, blob) });
  const url = authorizeUrl(server, { clientId: client_id, redirectUri: d.redirectUri, state, challenge: await challengeFor(verifier), resource: resourceOf(mcpUrl(d)) });
  return { url, paste: isPaste(d.redirectUri) };
}

/** Zepto sent the person back with a one-time code. `onlyFor`: the home that must have started this sign-in (the paste way). */
export async function finishSignIn(d: ZeptoDeps, state: string, code: string, onlyFor?: { household: string; member: string }): Promise<string> {
  const row = await d.rpc<{ household_id: string; member_id: string | null; sealed: string } | null>("zepto_srv_signin_take", { p_state: state });
  if (!row) throw new Sorry("That sign-in took too long. Tap Connect Zepto and try again.");
  if (onlyFor && (row.household_id !== onlyFor.household || row.member_id !== onlyFor.member)) throw new Sorry("That sign-in was started by someone else. Tap Connect Zepto and try again.");
  const s = await unseal<SignIn>(d.tokenKey, state, row.sealed);
  let tokens: Tokens;
  try {
    tokens = await exchangeCode(d.fetch, s.server, { clientId: s.client_id, redirectUri: s.redirect_uri, code, verifier: s.verifier, resource: resourceOf(mcpUrl(d)) }, now(d).getTime());
  } catch {
    throw new Sorry("Zepto did not accept that sign-in. Tap Connect Zepto and try again.");
  }
  const conn: Connection = { ...tokens, client_id: s.client_id, server: s.server, device_id: crypto.randomUUID() };
  await d.rpc("zepto_srv_connect", { p_household: row.household_id, p_member: row.member_id, p_sealed: await seal(d.tokenKey, row.household_id, conn) });
  return row.household_id;
}

/** The address the person copied from their browser after signing in: pull the code and state out of it. */
export function readPasted(text: string): { code: string; state: string } | null {
  const t = text.trim();
  const q = t.includes("?") ? t.slice(t.indexOf("?") + 1) : t;
  const p = new URLSearchParams(q.replace(/#.*$/, ""));
  const code = p.get("code");
  const state = p.get("state");
  return code && state ? { code, state } : null;
}

// ---------- Talking to Zepto as one home ----------

async function open(d: ZeptoDeps, household: string): Promise<{ zepto: Zepto; row: ConnRow }> {
  let row = await d.rpc<ConnRow | null>("zepto_srv_connection", { p_household: household });
  if (!row) throw new Sorry("Connect Zepto first.", "not_connected");
  if (row.needs_signin) throw new Sorry("Zepto needs you to sign in again.", "needs_signin");
  let conn: Connection;
  try {
    conn = await unseal<Connection>(d.tokenKey, household, row.sealed);
  } catch {
    return lost(d, household); // the server's key changed: the saved sign-in can no longer be opened
  }
  if (conn.expires_at != null && conn.expires_at < now(d).getTime() + 60_000) {
    if (!conn.refresh_token) return lost(d, household);
    try {
      conn = { ...conn, ...(await refresh(d.fetch, conn.server, { clientId: conn.client_id, refreshToken: conn.refresh_token, resource: resourceOf(mcpUrl(d)) }, now(d).getTime())) };
      await d.rpc("zepto_srv_update", { p_household: household, p_sealed: await seal(d.tokenKey, household, conn) });
    } catch (e) {
      if (e instanceof McpError) throw new Sorry(e.message, "zepto");
      if (!(e instanceof SignInExpired)) throw e;
      // Two taps at once both renew, and Zepto takes each renewal only once: use the one that got through.
      const renewed = await renewedMeanwhile(d, household, row.sealed);
      if (!renewed) return lost(d, household);
      row = renewed;
      conn = await unseal<Connection>(d.tokenKey, household, row.sealed);
    }
  }
  return { zepto: talk(d, household, conn, row.address_id), row };
}

/**
 * The home's open conversation with Zepto, kept while this server instance is warm. Opening one
 * costs three trips to Zepto (hello, hello again, which address); with it kept, a search is one.
 * A new sign-in, a refreshed token or a new address starts a fresh one, and Zepto dropping it is
 * handled where the question is asked.
 */
const TALKS = new Map<string, { zepto: Zepto; fetch: typeof fetch; at: number }>();
const TALK_FOR = 10 * 60_000;
function talk(d: ZeptoDeps, household: string, conn: Connection, address: string | null): Zepto {
  const key = `${mcpUrl(d)}|${household}|${conn.access_token}|${conn.device_id}|${address ?? ""}`;
  const t = Date.now();
  const have = TALKS.get(key);
  if (have && have.fetch === d.fetch && t - have.at < TALK_FOR) return have.zepto;
  for (const [k, v] of TALKS) if (t - v.at >= TALK_FOR || k.startsWith(`${mcpUrl(d)}|${household}|`)) TALKS.delete(k);
  const zepto = new Zepto(new McpSession(mcpUrl(d), conn.access_token, d.fetch), conn.device_id, address);
  TALKS.set(key, { zepto, fetch: d.fetch, at: t });
  return zepto;
}

/** The home's sign-in as another request saved it a moment ago, if one did. */
async function renewedMeanwhile(d: ZeptoDeps, household: string, was: string): Promise<ConnRow | null> {
  for (let i = 0; i < 4; i++) {
    if (i) await new Promise((r) => setTimeout(r, 400));
    const row = await d.rpc<ConnRow | null>("zepto_srv_connection", { p_household: household });
    if (!row || row.needs_signin) return null;
    if (row.sealed !== was) return row;
  }
  return null;
}

async function lost(d: ZeptoDeps, household: string): Promise<never> {
  await d.rpc("zepto_srv_update", { p_household: household, p_needs_signin: true });
  throw new Sorry("Zepto needs you to sign in again.", "needs_signin");
}

/** Run something against Zepto; if Zepto says the sign-in is over, remember that and say so. */
async function withZepto<T>(d: ZeptoDeps, household: string, run: (z: Zepto, row: ConnRow) => Promise<T>): Promise<T> {
  const { zepto, row } = await open(d, household);
  try {
    return await run(zepto, row);
  } catch (e) {
    if (e instanceof McpError && (e.status === 401 || e.status === 403)) {
      // Another request renewed the sign-in while this one was asking: nothing is lost.
      if (await renewedMeanwhile(d, household, row.sealed)) throw new Sorry("Zepto isn't answering right now. Try again.", "zepto");
      return lost(d, household);
    }
    if (e instanceof McpError) throw new Sorry(e.message, "zepto");
    throw e;
  }
}

/** Zepto itself said no, in words (not a lost sign-in, an outage or no answer). */
const saidNo = (e: unknown): e is McpError => e instanceof McpError && e.status === undefined;
/** Asked to place the order, Zepto answered in a way that leaves it open whether it did. */
const unsure = (e: unknown) =>
  !(e instanceof McpError) || (e.status !== undefined ? e.status >= 500 || e.status === 408 : /did not confirm|could not read|time.?d?.?out|internal|unavailable|went wrong/i.test(e.message));

const PAY_UNSURE = "Zepto didn't say whether it took the order. Look in the Zepto app before you pay again.";

/** A cart line, as Zepto wants it back when the line changes. */
const change = (l: Line, quantity: number): CartChange => ({ variantId: l.variant_id, storeProductId: l.store_product_id, pricePaise: l.price_paise, name: l.product_name, image: l.image, pack: l.pack, quantity });
const changeTo = (p: ZeptoProduct, quantity: number): CartChange => ({ variantId: p.variantId, storeProductId: p.storeProductId, pricePaise: p.pricePaise, name: p.name, mrpPaise: p.mrpPaise, image: p.image, pack: p.pack, quantity });

/** A thing on the list named with the kind of the product picked for it: "Chicken" and boneless cubes → "Chicken, boneless". */
const asKindOf = <T extends { item_id: string | null; name: string }>(w: T, productName: string): T => {
  const kind = kindOfProduct(w.item_id, productName);
  return kind ? { ...w, name: nameWithKind(w.name.split(",")[0]!, kind) } : w;
};
/** Kept per kind (boneless and curry cut each have their own) and, when the list only said "Chicken", under the plain name too: next time plain "Chicken" means this one. */
async function keepUsual(d: ZeptoDeps, household: string, member: Member, asked: { item_id: string | null; name: string }, p: { variantId: string; name: string }, on: boolean): Promise<void> {
  for (const key of new Set([usualKey(asKindOf(asked, p.name)), usualKey(asked)]))
    await d.rpc("zepto_srv_usual_put", { p_household: household, p_key: key, p_variant: on ? p.variantId : null, p_name: p.name, p_by: member.name });
}
const usuals = (d: ZeptoDeps, household: string) => d.rpc<Record<string, string>>("zepto_srv_usuals", { p_household: household });

const lineRow = (p: ZeptoProduct & { why?: string }, extra: Record<string, unknown>) => ({
  variant_id: p.variantId,
  store_product_id: p.storeProductId,
  product_name: p.name,
  brand: p.brand,
  pack: p.pack,
  price_paise: p.pricePaise,
  image: p.image,
  // Zepto's stars and why it came first, so the cart can say "Top rated on Zepto · 4.4★".
  rating: typeof p.rating === "number" ? p.rating : null,
  rating_count: typeof p.ratingCount === "number" ? Math.round(p.ratingCount) : null,
  why: typeof p.why === "string" ? p.why.slice(0, 40) : null,
  ...extra,
});

// ---------- Filling the cart ----------

export interface FillResult {
  added: number;
  total_paise: number;
  not_found: string[];
  /** What went in, by Zepto's product name. */
  names?: string[];
}

/**
 * Put what the list is short of into the home's Zepto cart: for each thing, search, take the pack
 * that fits (what the home bought before first), add one. Things already in the cart are left alone.
 * `all`: every open list row (someone tapped "Build cart"); otherwise only what tomorrow needs.
 */
export async function fillCart(d: ZeptoDeps, household: string, by: string, all: boolean, only?: string[]): Promise<FillResult> {
  let due = await d.rpc<(Wanted & { id: string })[]>("zepto_srv_list_due", { p_household: household, p_all: all });
  // Only these rows of the home's own list, such as the ones its cook added.
  if (only) due = due.filter((w) => only.includes(w.id));
  if (!due.length) return { added: 0, total_paise: 0, not_found: [] };
  return withZepto(d, household, async (z) => {
    const [bought, always, inCart, inZepto] = await Promise.all([z.boughtBefore(), usuals(d, household), d.rpc<Line[]>("zepto_srv_lines", { p_household: household }), all ? null : z.cart()]);
    const before = bought.ids;
    // The evening fill also leaves alone what the person already put in the cart in Zepto's own app.
    const have = new Set([...inCart.map((l) => l.variant_id), ...(inZepto ?? []).map((r) => r.variantId)]);
    const out: FillResult = { added: 0, total_paise: 0, not_found: [], names: [] };
    // "Chicken" with no kind named is bought as the kind this home buys.
    const wanted = due.slice(0, 30).map((w) => asUsualKind(w, always, bought.products));
    const found = await z.searchMany(wanted.map(zeptoQuery));
    const picks: { w: Wanted & { id: string }; p: Ranked }[] = [];
    wanted.forEach((w, i) => {
      const row = due[i]!; // as the list has it
      // "Always buy this brand" wins when Zepto has it in stock; otherwise what the home bought before, then pack and price.
      const usual = always[usualKey(w)] ?? always[usualKey(row)];
      const p = pickProduct(w, found[i] ?? [], usual && (found[i] ?? []).some((x) => x.variantId === usual && x.inStock) ? new Set([usual]) : before);
      if (!p) out.not_found.push(w.name);
      else if (!have.has(p.variantId)) {
        have.add(p.variantId);
        picks.push({ w: row, p });
      }
    });
    // One change to the cart for all of them; the lines are written down only once Zepto has taken it.
    await z.setCart(picks.map(({ p }) => changeTo(p, 1)));
    for (const { w, p } of picks) {
      await d.rpc("zepto_srv_line_put", { p_household: household, p_line: null, p_row: lineRow(p, { list_row: w.id, item_id: w.item_id, wanted: w.name, quantity: 1, usual: p.why === "Bought before" }), p_added_by: by });
      out.added++;
      out.total_paise += p.pricePaise;
      out.names!.push(p.name);
    }
    return out;
  });
}

// ---------- The family's taps ----------

type Body = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : "");

export async function handleZepto(d: ZeptoDeps, household: string, member: Member, body: Body): Promise<Record<string, unknown>> {
  try {
    return { ok: true, ...(await act(d, household, member, body)) };
  } catch (e) {
    if (e instanceof Sorry) return { ok: false, error: e.message, code: e.code };
    if (e instanceof McpError) return { ok: false, error: e.message, code: "zepto" };
    d.log?.("zepto", str(body.action), e);
    return { ok: false, error: "Zepto isn't answering right now. Try again in a minute.", code: "server" };
  }
}

async function act(d: ZeptoDeps, household: string, member: Member, body: Body): Promise<Record<string, unknown>> {
  const lines = () => d.rpc<Line[]>("zepto_srv_lines", { p_household: household });
  switch (str(body.action)) {
    case "start":
      return startSignIn(d, household, member);

    case "finish": {
      const p = readPasted(str(body.url));
      if (!p) throw new Sorry("That doesn't look like the address from Zepto's sign-in. Copy the whole address from the top of the browser and paste it here.");
      await finishSignIn(d, p.state, p.code, { household, member: member.id });
      return {};
    }

    case "addresses":
      return { addresses: await withZepto(d, household, (z) => z.addresses()) };

    case "set_address": {
      const all = await withZepto(d, household, (z) => z.addresses());
      const a = all.find((x) => x.id === str(body.id));
      if (!a) throw new Sorry("That address is no longer saved in Zepto. Pick another.");
      await d.rpc("zepto_srv_update", { p_household: household, p_address_id: a.id, p_address_label: a.label === "Address" && a.line ? a.line.slice(0, 40) : a.label, p_clear_quote: true });
      // One Zepto account serves one home: any other home on this account is disconnected, and
      // what it had put in the shared Zepto cart is taken out, so this home starts clean.
      const claim = await d.rpc<{ homes: number; lines: Line[] }>("zepto_srv_claim", { p_household: household, p_addresses: all.map((x) => x.id) });
      if (claim.lines.length) {
        try {
          await withZepto(d, household, (z) => z.setCart(claim.lines.map((l) => change(l, 0))));
        } catch (e) {
          d.log?.("zepto: could not clear the other home's lines", e instanceof Error ? e.message : e);
        }
      }
      if (claim.homes > 0) {
        await d.rpc("zepto_srv_tell", {
          p_household: household,
          p_title: "This Zepto account is now used only here",
          p_body: "It was connected to another Sorted home before. That home has been disconnected, and what it had put in the Zepto cart was taken out.",
          p_dedupe: null,
        });
      }
      return { took_over: claim.homes > 0 };
    }

    case "build":
      return { ...(await fillCart(d, household, member.name, true, Array.isArray(body.rows) ? body.rows.map(String).slice(0, 40) : undefined)) };

    // Zepto's whole list for one thing, best first, so the home can pick the brand.
    case "search": {
      const line = (await lines()).find((l) => l.id === str(body.line));
      const q = str(body.q).trim().slice(0, 60);
      if (!line && q.length < 2) throw new Sorry("Type what you're looking for.");
      // A line for plain "Chicken" is looked up as the kind that is in the cart now. Words typed for a
      // line ("chicken keema") are matched as typed, not against what the line was for.
      const wanted: Wanted = line && !q ? asKindOf({ item_id: line.item_id, name: line.wanted }, line.product_name) : { item_id: null, name: q };
      const kept = await usuals(d, household);
      const always = kept[usualKey(wanted)] ?? (line ? kept[usualKey({ item_id: line.item_id, name: line.wanted })] : null) ?? null;
      const products = await withZepto(d, household, async (z) => {
        // Both questions go to Zepto together: one wait, not two.
        const [before, found] = await Promise.all([z.boughtBefore(), z.search(q || zeptoQuery(wanted))]);
        if (always) before.ids.add(always);
        return rankProducts(wanted, found, before.ids);
      });
      return { products, always, kind: kindOf(wanted)?.key ?? null };
    }

    // The Groceries tab: Zepto's own shelf for a search or an aisle, in Zepto's order, adverts left
    // out. With nothing typed, what this home bought before. Looking never changes the cart.
    case "shop": {
      // Several shelves in one go (`qs`, up to five: the aisles the app fetches ahead), or one (`q`).
      const many = Array.isArray(body.qs) ? body.qs.map((x) => str(x).trim().slice(0, 60)).filter(Boolean).slice(0, 5) : null;
      const q = str(body.q).trim().slice(0, 60);
      const t0 = Date.now();
      const clean = (found: ZeptoProduct[], bought: boolean) => found.filter((p) => !p.isAd).slice(0, 60).map((p) => ({ ...p, bought }));
      const out = await withZepto(d, household, async (z) => {
        // One trip to Zepto either way: a search (five at a time), or what the home bought before.
        // The app marks "bought before" on a search itself, from the Buy again shelf it already holds.
        if (many) return { shelves: (await z.searchMany(many)).map((found, i) => ({ q: many[i]!, products: clean(found, false) })) };
        return { products: clean(q ? await z.search(q) : await z.pastItems(), !q) };
      });
      d.log?.("zepto shop", many ? `${many.length} shelves` : q ? "search" : "buy again", `${Date.now() - t0} ms`);
      return out;
    }

    // Add something, swap a line for another pack, or change how many.
    case "put": {
      const p = body.product as ZeptoProduct | undefined;
      const quantity = Math.round(Number(body.quantity ?? 1));
      if (!p?.variantId || !p.storeProductId || !p.name || !Number.isFinite(p.pricePaise) || !(quantity >= 1 && quantity <= 20)) throw new Sorry("Pick something from Zepto's list.");
      const old = (await lines()).find((l) => l.id === str(body.line));
      await withZepto(d, household, async (z) => {
        await z.setCart([...(old && old.variant_id !== p.variantId ? [change(old, 0)] : []), changeTo(p, quantity)]);
      });
      // "Always buy this brand": remembered for this thing, or forgotten, when the person says so.
      const asked = { item_id: old?.item_id ?? null, name: str(body.wanted) || old?.wanted || p.name };
      const wantedName = asKindOf(asked, p.name).name;
      if (typeof body.always === "boolean") {
        await keepUsual(d, household, member, asked, p, body.always);
      }
      const usual = body.always === true || (body.always !== false && (p as { why?: string }).why === "Bought before");
      await d.rpc("zepto_srv_line_put", { p_household: household, p_line: old?.id ?? null, p_row: lineRow(p, { wanted: str(body.wanted) || undefined, quantity, usual, list_row: str(body.list_row) || old?.list_row || undefined, item_id: str(body.item_id) || old?.item_id || undefined }), p_added_by: old?.added_by === "Sorted" && old.variant_id === p.variantId ? "Sorted" : member.name });
      return {};
    }

    // The same said on its own, for something that may not be in the cart yet. No trip to Zepto.
    case "always": {
      const [variantId, name, wanted] = [str(body.variant), str(body.name), str(body.wanted)];
      if (!variantId || !name || !wanted || typeof body.on !== "boolean") throw new Sorry("Pick something from Zepto's list.");
      await keepUsual(d, household, member, { item_id: str(body.item_id) || null, name: wanted }, { variantId, name }, body.on);
      return {};
    }

    // "Add all": several things the person tapped at once, in one trip to Zepto. If Zepto refuses
    // the lot, they go one by one, and `failed` names the ones that didn't go in.
    case "put_many": {
      const items = (Array.isArray(body.items) ? body.items : []) as { product: ZeptoProduct & { why?: string }; quantity: number; wanted?: string; list_row?: string; item_id?: string }[];
      const good = (x: (typeof items)[number]) => x?.product?.variantId && x.product.storeProductId && x.product.name && Number.isFinite(x.product.pricePaise) && Number.isInteger(x.quantity) && x.quantity >= 1 && x.quantity <= 20;
      if (!items.length || !items.every(good)) throw new Sorry("Pick something from Zepto's list.");
      if (items.length > 40) throw new Sorry("That's more than 40 things at once. Add up to 40 at a time.");
      const failed = await withZepto(d, household, async (z) => {
        const out: { variant: string; error: string }[] = [];
        const put = (xs: typeof items) => z.setCart(xs.map((x) => changeTo(x.product, x.quantity)));
        try {
          await put(items);
          return out;
        } catch (e) {
          if (!saidNo(e) || items.length === 1) throw e;
        }
        let gone: string | null = null; // Zepto stopped answering part way: what went in is still saved below
        for (const x of items) {
          try {
            if (!gone) await put([x]);
          } catch (e) {
            if (saidNo(e)) {
              out.push({ variant: x.product.variantId, error: e.message });
              continue;
            }
            d.log?.("zepto put_many", e instanceof Error ? e.message : e);
            gone = "Zepto isn't answering right now. Try again in a minute.";
          }
          if (gone) out.push({ variant: x.product.variantId, error: gone });
        }
        if (out.length === items.length) throw new Sorry(out[0]!.error, "zepto");
        return out;
      });
      const no = new Set(failed.map((f) => f.variant));
      for (const { product: p, quantity, ...x } of items.filter((x) => !no.has(x.product.variantId))) {
        const wanted = asKindOf({ item_id: x.item_id ?? null, name: x.wanted || p.name }, p.name).name;
        await d.rpc("zepto_srv_line_put", { p_household: household, p_line: null, p_row: lineRow(p, { wanted, quantity, usual: p.why === "Bought before", list_row: x.list_row || undefined, item_id: x.item_id || undefined }), p_added_by: member.name });
      }
      return failed.length ? { failed } : {};
    }

    // Plus or minus on a cart line: the same product, a different number.
    case "qty": {
      const old = (await lines()).find((l) => l.id === str(body.line));
      const quantity = Math.round(Number(body.quantity));
      if (!(quantity >= 1 && quantity <= 20)) throw new Sorry("Choose between 1 and 20.");
      if (!old || old.quantity === quantity) return {};
      await withZepto(d, household, (z) => z.setCart([change(old, quantity)]));
      await d.rpc("zepto_srv_line_put", {
        p_household: household,
        p_line: old.id,
        p_row: { variant_id: old.variant_id, store_product_id: old.store_product_id, product_name: old.product_name, pack: old.pack, price_paise: old.price_paise, image: old.image, quantity },
        p_added_by: old.added_by,
      });
      return {};
    }

    case "remove": {
      // By its line, or by the product itself (the shelf knows the product before it knows the line).
      const old = (await lines()).find((l) => l.id === str(body.line) || (body.variant && l.variant_id === str(body.variant)));
      if (!old) return {};
      await withZepto(d, household, (z) => z.setCart([change(old, 0)]));
      await d.rpc("zepto_srv_line_taken_out", { p_household: household, p_line: old.id });
      return {};
    }

    // Zepto's own bill for the cart as it is now. Good for 10 minutes, and only for this cart.
    case "quote": {
      const cart = await lines();
      if (!cart.length) throw new Sorry("The cart is empty.");
      // While an order is being placed its things may already have left Zepto's cart: putting them back would buy them twice.
      if (await d.rpc<boolean>("zepto_srv_paying", { p_household: household })) throw new Sorry("Someone at home is paying right now.", "paying");
      const { bill, others } = await withZepto(d, household, async (z) => {
        // Look in the real Zepto cart first. Sorted's own things must be there in the same numbers
        // (put right if not), and anything else in it is named on the bill, never hidden in the total.
        const inZepto = await z.cart();
        const mine = new Set(cart.map((l) => l.variant_id));
        const fix = inZepto ? cart.filter((l) => (inZepto.find((r) => r.variantId === l.variant_id)?.quantity ?? 0) !== l.quantity) : [];
        if (fix.length) await z.setCart(fix.map((l) => change(l, l.quantity)));
        return { bill: await z.bill(), others: (inZepto ?? []).filter((r) => !mine.has(r.variantId)) };
      });
      const quote = { cart_key: cartKey(asCart(cart)), total_paise: bill.totalPaise, at: now(d).toISOString(), bill: bill.lines, methods: bill.methods, others };
      await d.rpc("zepto_srv_update", { p_household: household, p_quote: quote });
      return { quote, items_paise: cartTotalPaise(asCart(cart)) };
    }

    // What is in the real Zepto cart that Sorted didn't put there: left from an earlier cart, or
    // added in the Zepto app. Read-only; the cart screen shows it before the bill does.
    case "extras": {
      const mine = new Set((await lines()).map((l) => l.variant_id));
      const inZepto = await withZepto(d, household, (z) => z.cart());
      return { others: (inZepto ?? []).filter((r) => !mine.has(r.variantId)), read: inZepto !== null };
    }

    // The person taps "Remove" under the things that are not from this order. Zepto's cart is read
    // again here, and only what is in it and is not Sorted's leaves: one thing when the tap names
    // it, otherwise all of them.
    case "clear_others": {
      const mine = new Set((await lines()).map((l) => l.variant_id));
      await withZepto(d, household, async (z, row) => {
        const inZepto = (await z.cart()) ?? (row.quote as { others?: ZeptoCartRow[] } | null)?.others ?? [];
        const others = inZepto.filter((o) => !mine.has(o.variantId) && (!body.variant || o.variantId === str(body.variant))).slice(0, 40);
        await z.setCart(others.map((o) => ({ variantId: o.variantId, storeProductId: o.storeProductId ?? o.variantId, pricePaise: o.pricePaise ?? 0, name: o.name, pack: o.pack, quantity: 0 })));
      });
      await d.rpc("zepto_srv_update", { p_household: household, p_clear_quote: true });
      return {};
    }

    // "Undo" on the notice that Sorted added things: everything Sorted itself put in the cart
    // comes out, in one go. What people added stays.
    case "undo_fill": {
      const auto = (await lines()).filter((l) => l.added_by === "Sorted");
      if (auto.length) await withZepto(d, household, (z) => z.setCart(auto.map((l) => change(l, 0))));
      for (const l of auto) await d.rpc("zepto_srv_line_taken_out", { p_household: household, p_line: l.id });
      return { removed: auto.length };
    }

    // Before disconnecting: what Sorted put in the Zepto cart comes out of it, so nothing is left
    // there that Sorted no longer shows. The person's own things stay.
    case "empty": {
      const cart = await lines();
      if (cart.length) await withZepto(d, household, (z) => z.setCart(cart.map((l) => change(l, 0))));
      for (const l of cart) await d.rpc("zepto_srv_line_remove", { p_household: household, p_line: l.id });
      return { removed: cart.length };
    }

    // A person tapped Pay. The only place an order is ever created.
    case "pay": {
      // One phone at a time: whoever is first has the home's Pay for a few minutes, and everything
      // below (the cart, the bill) is read after that, so two phones never make two orders.
      const key = crypto.randomUUID();
      const claim = await d.rpc<{ busy: boolean; order: string | null }>("zepto_srv_pay_claim", { p_household: household, p_key: key });
      if (claim.order) return { order_id: claim.order, already: true };
      if (claim.busy) throw new Sorry("Someone at home is paying right now.", "paying");
      let asked = false; // from here Zepto may have the order even if its answer never came
      try {
        const cart = await lines();
        if (!cart.length) throw new Sorry("The cart is empty.");
        return await withZepto(d, household, async (z, row) => {
          if (!quoteGood(row.quote, asCart(cart), now(d))) throw new Sorry("The cart or the time has moved on since Zepto's bill. Look at the new bill, then pay.", "quote_old");
          const bill = await z.bill();
          if (bill.totalPaise !== row.quote!.total_paise) {
            const quote = { cart_key: row.quote!.cart_key, total_paise: bill.totalPaise, at: now(d).toISOString(), bill: bill.lines, methods: bill.methods };
            await d.rpc("zepto_srv_update", { p_household: household, p_quote: quote });
            throw new Sorry("Zepto's price changed just now. Look at the new bill, then pay.", "quote_old");
          }
          asked = true;
          const order = await z.placeOrder().catch((e) => {
            asked = unsure(e);
            if (!asked) throw e;
            d.log?.("zepto pay: no clear answer", e instanceof Error ? e.message : e);
            throw new Sorry(PAY_UNSURE, "pay_unsure");
          });
          const status = readOrderStatus(order.status);
          const save = () => d.rpc<string>("zepto_srv_order_placed", {
            p_household: household, p_member: member.id, p_zepto_order: order.id, p_status: status, p_zepto_status: order.status,
            p_total_paise: order.totalPaise ?? bill.totalPaise, p_bill: bill.lines, p_pay_link: order.payLink,
          });
          // The order exists now: writing it down is worth a second try, and saving twice is one order.
          const id = await save().catch(save).catch((e) => {
            d.log?.("zepto pay: placed but not saved", order.id, e instanceof Error ? e.message : e);
            throw new Sorry(PAY_UNSURE, "pay_unsure");
          });
          asked = false;
          return { order_id: id, pay_link: order.payLink, status };
        });
      } finally {
        // Not while we can't tell: then the claim runs out by itself.
        if (!asked) await d.rpc("zepto_srv_pay_release", { p_household: household, p_key: key }).catch((e) => d.log?.("zepto pay: release", e));
      }
    }

    // Has the payment gone through? The app asks every few seconds while the pay screen is open.
    case "check": {
      const o = (await d.rpc<{ id: string; household_id: string; zepto_order_id: string }[]>("zepto_srv_orders_waiting", {})).find((x) => x.household_id === household && x.id === str(body.order));
      if (!o) return { status: "settled" };
      return { status: await checkOrder(d, o) };
    }

    // "Not paying now": the unpaid order is dropped at once and its things go back to the cart,
    // the same as when nobody pays for 30 minutes. If Zepto already has the money, it is paid.
    case "drop": {
      const o = (await d.rpc<{ id: string; household_id: string; zepto_order_id: string }[]>("zepto_srv_orders_waiting", {})).find((x) => x.household_id === household && x.id === str(body.order));
      if (!o) return { status: "settled" };
      let status = "awaiting_payment";
      try {
        status = await checkOrder(d, o);
      } catch {
        /* Zepto didn't answer: the order is still dropped here */
      }
      if (status === "awaiting_payment") {
        await d.rpc("zepto_srv_order_status", { p_order: o.id, p_status: "failed", p_zepto_status: `Dropped by ${member.name}` });
        status = "failed";
      }
      return { status };
    }

    // For checking what Zepto offers after a change on its side. Admins only; no one's details.
    case "inspect": {
      if (member.role !== "admin") throw new Sorry("Only an admin can do that.");
      return withZepto(d, household, async (z) => ({ tools: await z.describe(), search: await z.searchShape("onion") }));
    }

    default:
      throw new Sorry("Sorted doesn't know that button yet. Update the app and try again.");
  }
}

async function checkOrder(d: ZeptoDeps, o: { id: string; household_id: string; zepto_order_id: string }): Promise<string> {
  const z = await withZepto(d, o.household_id, (zepto) => zepto.order(o.zepto_order_id));
  const status = readOrderStatus(z.status);
  if (status !== "awaiting_payment") await d.rpc("zepto_srv_order_status", { p_order: o.id, p_status: status, p_zepto_status: z.status });
  return status;
}

// ---------- The every-minute worker ----------

/**
 * The 7 pm fill, topping it up through the evening (what the home approves later, such as the
 * cook's voice note, goes in within a minute), the reminder before the cook comes, and watching
 * orders that wait for payment.
 */
export async function zeptoSweep(d: ZeptoDeps): Promise<{ filled: number; topped: number; reminded: number; checked: number }> {
  const out = { filled: 0, topped: 0, reminded: 0, checked: 0 };
  const due = await d.rpc<{ household_id: string; kind: "fill" | "topup" | "reminder"; cook: string | null }[]>("zepto_srv_homes_due", {});
  for (const h of due.slice(0, 10)) {
    try {
      if (h.kind === "topup") {
        // Taken first too, so a row Zepto can't find is not tried again every minute.
        if (!(await d.rpc<boolean>("zepto_srv_topup_take", { p_household: h.household_id }))) continue;
        const r = await fillCart(d, h.household_id, "Sorted", false);
        if (r.added || r.not_found.length) {
          const cart = await d.rpc<Line[]>("zepto_srv_lines", { p_household: h.household_id });
          const n = topUpNotice(r.names ?? [], cart.length, cartTotalPaise(asCart(cart)), r.not_found);
          await d.rpc("zepto_srv_tell", { p_household: h.household_id, p_title: n.title, p_body: n.body, p_dedupe: `zepto-topup-${new Date().toISOString().slice(0, 16)}` });
        }
        out.topped++;
        continue;
      }
      // Once a day each: taken before the work, so a failure is not repeated every minute.
      if (!(await d.rpc<boolean>("zepto_srv_daily_take", { p_household: h.household_id, p_kind: h.kind }))) continue;
      if (h.kind === "fill") {
        const r = await fillCart(d, h.household_id, "Sorted", false);
        const cart = await d.rpc<Line[]>("zepto_srv_lines", { p_household: h.household_id });
        if (r.added) {
          const n = fillNotice(cart.length, cartTotalPaise(asCart(cart)), r.not_found, cart.filter((l) => l.added_by === "Sorted").map((l) => l.product_name));
          await d.rpc("zepto_srv_tell", { p_household: h.household_id, p_title: n.title, p_body: n.body, p_dedupe: "zepto-fill" });
        }
        out.filled++;
      } else {
        const cart = await d.rpc<Line[]>("zepto_srv_lines", { p_household: h.household_id });
        const n = reminderNotice(cart.length, h.cook ?? "Your cook");
        await d.rpc("zepto_srv_tell", { p_household: h.household_id, p_title: n.title, p_body: n.body, p_dedupe: "zepto-reminder" });
        out.reminded++;
      }
    } catch (e) {
      d.log?.("zepto sweep failed", h.household_id, h.kind, e instanceof Error ? e.message : e);
    }
  }
  // Zepto is asked first, so an order paid at the last minute is never called unpaid.
  const looked: string[] = [];
  for (const o of (await d.rpc<{ id: string; household_id: string; zepto_order_id: string }[]>("zepto_srv_orders_waiting", {})).slice(0, 10)) {
    try {
      await checkOrder(d, o);
      looked.push(o.id);
      out.checked++;
    } catch (e) {
      d.log?.("zepto order check failed", o.id, e instanceof Error ? e.message : e);
    }
  }
  await d.rpc("zepto_srv_expire_orders", { p_checked: looked });
  return out;
}
