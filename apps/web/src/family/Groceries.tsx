// Groceries: the home's own shop, on Zepto's live shelf. Search anything or open an aisle, see every
// pack with its price, tap Add, and the cart at the bottom fills up. Zepto is connected first, in
// three steps. Looking never orders: nothing is bought until someone holds Pay on Zepto's bill.
//
// Zepto's connection has a search and nothing else, so an "aisle" is a search Sorted runs for you.
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ErrorNote, Spinner, Top, useToast } from "../components/ui";
import { useCatalog, useFacts } from "../lib/data";
import { dayLabel, ist, kindOf, kindsFor, kindsForWord, nameWithKind, paiseText, type HomeFacts, type Kind, type ZeptoFacts, type ZeptoLine, type ZeptoProduct } from "../lib/engines";
import { useSession } from "../lib/session";
import { friendlyError } from "../lib/supabase";
import { savedShelf, saveShelf, useRefreshZepto, useZepto, zeptoTap } from "../lib/zepto";
import { FamilyNav, useRun } from "./common";
import { Address, Connect, IconSearch, Thumb, lineTotal, perUnit, useTap } from "./Zepto";
import { ProductCard } from "./ProductCard";
import { ListBody, ListCircle, rowStatus } from "./List";
import { Ing } from "../components/Plate";
import { Dock } from "../components/Cutout";
import { ZeptoBag } from "./ZeptoBag";
import "./zepto.css";
import "./shop.css";

// `rating` (0 to 5) and `ratingCount` are there only when Zepto sends them.
type ShopProduct = ZeptoProduct & { bought: boolean };
const SHELF_FRESH = 10 * 60_000;

type Sort = "zepto" | "rated" | "low" | "high" | "value" | "offer";
const SORTS: [Sort, string][] = [
  ["rated", "Top rated"],
  ["zepto", "Zepto's order"],
  ["low", "Price: low to high"],
  ["high", "Price: high to low"],
  ["value", "Best value per kg or litre"],
  ["offer", "Biggest discount"],
];
const stars = (p: ShopProduct) => (typeof p.rating === "number" && p.rating > 0 ? p.rating : null);
/** Enough people rated it for the stars to mean something, when Zepto says how many. */
const trusted = (p: ShopProduct) => stars(p) !== null && (p.ratingCount == null || p.ratingCount >= 20);
const byRating = (a: ShopProduct, b: ShopProduct) => Number(trusted(b)) - Number(trusted(a)) || (stars(b) ?? 0) - (stars(a) ?? 0) || (b.ratingCount ?? 0) - (a.ratingCount ?? 0);
const off = (p: ShopProduct) => (p.mrpPaise && p.mrpPaise > p.pricePaise ? (p.mrpPaise - p.pricePaise) / p.mrpPaise : 0);
const countText = (n: number) => (n >= 1000 ? `${Math.round(n / 100) / 10}k` : String(n));

/** The aisles, and what Sorted types into Zepto's search for each. "" is what this home bought before. */
const AISLES: [label: string, query: string][] = [
  ["Buy again", ""],
  ["Vegetables", "fresh vegetables"],
  ["Fruits", "fresh fruits"],
  ["Milk & curd", "milk curd"],
  ["Atta & rice", "atta rice"],
  ["Dal", "dal"],
  ["Oil & ghee", "cooking oil ghee"],
  ["Masala", "masala"],
  ["Eggs", "eggs"],
  ["Bread", "bread"],
  ["Snacks", "snacks"],
  ["Cleaning", "cleaning"],
];
const plain = (name: string) => name.replace(/ \(.*\)$/, "");
/** What to search Zepto for, for a row of the list: its kind's words when the home chose one ("Chicken, boneless"). */
const rowQuery = (r: { item_id: string | null; name: string }) => kindOf(r)?.q ?? plain(r.name).toLowerCase();
/** Zepto reads "Paneer" and "paneer" the same, so one search serves both. */
const asQuery = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
/** " Zepto has no spinach near you. It stays on your list: tap it above to search." Empty when all were found. */
const missWords = (names: string[]) =>
  names.length ? ` Zepto has no ${names.map((n) => plain(n).toLowerCase()).join(", ").replace(/, ([^,]*)$/, " or $1")} near you. ${names.length === 1 ? "It stays" : "They stay"} on your list: tap ${names.length === 1 ? "it" : "one"} above to search for another pack.` : "";
const cap = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s);

// Every home is offered Zepto ordering. Setting VITE_ZEPTO=0 at build time hides the offer again
// (a connected home still sees its shop).
const INVITE = import.meta.env.VITE_ZEPTO !== "0";

export function Groceries() {
  const { householdId } = useSession();
  const f = useFacts(householdId).data;
  const zq = useZepto(householdId);
  const z = zq.data;
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const [changingAddress, setChangingAddress] = useState(false);
  // Back from Zepto's sign-in: ask for the connection afresh (a copy kept from before would still say
  // "not connected"), and tidy the address bar.
  useEffect(() => {
    if (params.get("zepto") !== "done") return;
    void zq.refetch();
    setParams({}, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!f)
    return (
      <div className="page">
        <Spinner />
        <FamilyNav />
      </div>
    );
  const failed = params.get("zepto") === "failed";
  // Without Zepto (not connected, signed out, or Zepto can't be reached right now) the tab is the
  // shopping list itself, with Zepto offered in one small card. The tab's number counts this list.
  if (!z || ((!z.connected || z.needs_signin) && !failed))
    return (
      <div className="page shop-page">
        <Top back />
        {z || zq.error ? (
          <ListBody
            f={f}
            cart={false}
            invite={
              zq.error ? (
                <div className="note">
                  Zepto can't be reached right now, so here is your list.{" "}
                  <button className="link" onClick={() => void zq.refetch()}>
                    Try Zepto again
                  </button>
                </div>
              ) : z ? (
                <ZeptoInvite f={f} z={z} />
              ) : null
            }
          />
        ) : (
          <Spinner />
        )}
        <FamilyNav />
      </div>
    );
  const purple = failed || !z.has_address || changingAddress;
  return (
    <div className={`page${purple ? " zp-purple zp-nonav" : " shop-page"}`}>
      <div className="zp">
        {failed ? (
          <Connect f={f} z={z} failed onBack={() => setParams({}, { replace: true })} onDone={() => setParams({}, { replace: true })} />
        ) : !z.has_address || changingAddress ? (
          <Address f={f} first={!z.has_address} current={z.address_label} onBack={() => (z.has_address ? setChangingAddress(false) : nav("/list"))} onClose={() => setChangingAddress(false)} />
        ) : (
          <Shop f={f} z={z} onAddress={() => setChangingAddress(true)} />
        )}
      </div>
      <FamilyNav />
    </div>
  );
}

/** Zepto, offered on the list in one small card. "Not now" folds it to a line; it never nags. */
function ZeptoInvite({ f, z }: { f: HomeFacts; z: ZeptoFacts }) {
  const key = `sorted-zepto-later-${f.household.id}`;
  const [later, setLater] = useState(() => localStorage.getItem(key) === "1");
  if (!INVITE && !z.needs_signin) return null;
  if (z.needs_signin)
    return (
      <div className="zp-invite" role="region" aria-label="Zepto">
        <ZeptoBag size={36} float={false} />
        <span className="grow">
          <strong>Zepto needs you to sign in again</strong>
          <span className="zp-sub">Your Zepto sign-in ran out. Sign in once more to keep ordering.</span>
        </span>
        <Link className="zp-add" to="/zepto">
          Sign in
        </Link>
      </div>
    );
  if (later)
    return (
      <p className="zp-cap" style={{ textAlign: "left", padding: "0 2px" }}>
        Want things delivered in minutes?{" "}
        <Link className="zp-link" to="/zepto">
          Connect Zepto
        </Link>
      </p>
    );
  return (
    <div className="zp-invite" role="region" aria-label="Zepto">
      <ZeptoBag size={36} float={false} />
      <span className="grow">
        <strong>Order this list on Zepto</strong>
        <span className="zp-sub">Sorted fills your Zepto cart. You see the bill and pay Zepto yourself.</span>
      </span>
      <span className="acts">
        <Link className="zp-add" to="/zepto">
          Connect
        </Link>
        <button
          className="zp-link"
          style={{ fontSize: 13, color: "var(--muted)", padding: "8px 4px 0" }}
          onClick={() => {
            localStorage.setItem(key, "1");
            setLater(true);
          }}
        >
          Not now
        </button>
      </span>
    </div>
  );
}

function Shop({ f, z, onAddress }: { f: HomeFacts; z: ZeptoFacts; onAddress: () => void }) {
  const household = f.household.id;
  const { tap, error: tapError } = useTap(household);
  const refresh = useRefreshZepto();
  const qc = useQueryClient();
  const toast = useToast();
  const { run, busy, error: runError, toast: runToast } = useRun();
  const [typing, setTyping] = useState("");
  // `base`: the thing a kind belongs to ("Chicken"), so "Which chicken?" stays while its kinds are tried.
  const [term, setTerm] = useState<{ label: string; q: string; base?: { itemId: string; name: string }; row?: { id: string; itemId: string | null } }>({ label: "Buy again", q: "" });
  const [card, setCard] = useState<ShopProduct | null>(null);
  // Suggestions drop down while the person types; the one they tap goes first on the shelf.
  const [hint, setHint] = useState("");
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const box = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const t = setTimeout(() => setHint(asQuery(typing)), 300);
    return () => clearTimeout(t);
  }, [typing]);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);
  const [sort, setSort] = useState<Sort | null>(null); // null: top rated when Zepto sends ratings, else Zepto's order
  const [only, setOnly] = useState<{ stock: boolean; offer: boolean; four: boolean; mine: boolean; brand: string }>({ stock: false, offer: false, four: false, mine: false, brand: "" });
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const ask = (q: string) => async () => {
    const r = await zeptoTap<{ products: ShopProduct[] }>(household, "shop", { q });
    if (!r.ok) throw new Error(r.error);
    saveShelf(household, q, r.products);
    return r.products;
  };
  // A shelf the phone kept from last time shows at once; it is asked for again when it is over 10 minutes old.
  const kept = (q: string) => {
    const k = savedShelf<ShopProduct>(household, q);
    return k ? { initialData: k.products, initialDataUpdatedAt: k.at } : {};
  };
  // Things on shelves this phone fetched in the last ten minutes that match every word typed: shown at once, while Zepto is asked.
  const held = (q: string): ShopProduct[] => {
    const ws = asQuery(q).split(" ").filter(Boolean);
    if (!ws.length) return [];
    const found = new Map<string, ShopProduct>();
    for (const s of qc.getQueryCache().findAll({ queryKey: ["zepto-shop", household] })) {
      if (Date.now() - s.state.dataUpdatedAt >= SHELF_FRESH) continue;
      for (const p of (s.state.data as ShopProduct[] | undefined) ?? []) {
        const name = ` ${p.name.toLowerCase()}`;
        if (p.inStock && ws.every((w) => name.includes(` ${w}`))) found.set(p.variantId, p);
      }
    }
    return [...found.values()];
  };
  // What the home bought before: the first shelf, and what marks "You buy this" on every other one.
  const past = useQuery({ queryKey: ["zepto-shop", household, ""], staleTime: SHELF_FRESH, queryFn: ask(""), ...kept("") });
  // The shelf on screen stays while the next one loads, so nothing blanks between aisles.
  const shelf = useQuery({ queryKey: ["zepto-shop", household, term.q], staleTime: SHELF_FRESH, placeholderData: (prev: ShopProduct[] | undefined) => {
      const have = held(term.q);
      return have.length ? have : prev;
    }, queryFn: ask(term.q), ...kept(term.q) });
  // The same search the shelf runs, so tapping a suggestion shows its shelf at once.
  const suggest = useQuery({ queryKey: ["zepto-shop", household, hint], staleTime: 10 * 60_000, enabled: open && hint.length >= 2, queryFn: ask(hint), ...kept(hint) });
  // A home that has bought nothing through Zepto yet starts in the vegetable aisle.
  useEffect(() => {
    if (term.q === "" && past.data && past.data.length === 0) setTerm({ label: AISLES[1]![0], q: AISLES[1]![1] });
  }, [term.q, past.data]);
  useEffect(() => setOnly((o) => ({ ...o, brand: "" })), [term.q]);

  // ---- The cart: a tap shows at once; Zepto is told a moment later, once for however many taps. ----
  const [want, setWant] = useState<Record<string, { n: number; p: ShopProduct; row?: { id: string; itemId: string | null } }>>({}); // how many of a product the person has asked for, not yet confirmed; row is the list item it fulfils
  const wantRef = useRef(want);
  wantRef.current = want;
  const linesRef = useRef(z.lines);
  linesRef.current = z.lines;
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const sending = useRef<Promise<unknown>>(Promise.resolve());
  const send = (id: string) => {
    sending.current = sending.current.then(async () => {
      const w = wantRef.current[id];
      if (!w) return;
      const line = linesRef.current.find((l) => l.variant_id === id);
      const { bought: _b, ...product } = w.p;
      const r = w.n > 0 ? await zeptoTap(household, "put", { product, quantity: w.n, wanted: line?.wanted ?? w.p.name, list_row: w.row?.id, item_id: w.row?.itemId ?? null }) : await zeptoTap(household, "remove", { line: line?.id, variant: id });
      if (!r.ok) setError(r.error);
      await refresh();
      // Nothing newer was tapped meanwhile: the cart Zepto confirmed is the one to show.
      if (wantRef.current[id]?.n === w.n) {
        delete timers.current[id];
        setWant(({ [id]: _done, ...rest }) => rest);
      }
    });
  };
  const setQty = (p: ShopProduct, n: number) => {
    setError(null);
    setWant((w) => ({ ...w, [p.variantId]: { n, p, row: term.row } }));
    clearTimeout(timers.current[p.variantId]);
    timers.current[p.variantId] = setTimeout(() => send(p.variantId), 300);
  };
  // Leaving the page (View cart) sends whatever is still waiting, straight away.
  useEffect(
    () => () => {
      for (const id of Object.keys(timers.current)) {
        clearTimeout(timers.current[id]);
        if (wantRef.current[id]) send(id);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const lineOf = new Map(z.lines.map((l) => [l.variant_id, l]));
  const qty = (id: string) => want[id]?.n ?? lineOf.get(id)?.quantity ?? 0;
  const changed = Object.entries(want);
  const total = lineTotal(z.lines) + changed.reduce((sum, [id, w]) => sum + w.n * w.p.pricePaise - (lineOf.get(id) ? lineOf.get(id)!.quantity * lineOf.get(id)!.price_paise : 0), 0);
  const count = z.lines.reduce((n, l) => n + l.quantity, 0) + changed.reduce((n, [id, w]) => n + w.n - (lineOf.get(id)?.quantity ?? 0), 0);

  const covered = new Set(z.lines.map((l) => l.list_row));
  const notInCart = f.list.filter((r) => !r.bought_at && !covered.has(r.id) && !r.in_cart && !r.ordered);
  // What the cook asked for on WhatsApp waits for a family member's OK, in its own box. The rest is the list.
  const asked = notInCart.filter((r) => r.waiting);
  const toBuy = notInCart.filter((r) => !r.waiting);
  // The list as dishes: what is still to buy first (tap one for its shelf), then what is already on Zepto.
  const onZeptoRows = f.list.filter((r) => !r.bought_at && !r.waiting && !toBuy.includes(r));
  const onZepto = onZeptoRows.length;
  const listed = [...toBuy.slice(0, 12), ...onZeptoRows.slice(0, 6)];
  const cook = f.cook?.name ?? asked[0]?.added_by ?? "Your cook";
  // Approve here is the OK and the tap on "add" at once: approved, then straight into the Zepto cart.
  const approve = async (rows: typeof asked) => {
    setAdding(true);
    const ok = await run("approve_cook_items", { p_household: f.household.id, p_rows: rows.map((x) => x.id) });
    const r = ok ? await tap<{ added: number; not_found: string[] }>("build", { rows: rows.map((x) => x.id) }) : null;
    setAdding(false);
    if (!r) return;
    const miss = missWords(r.not_found);
    toast.show({ text: r.added ? `Approved. Added ${r.added === 1 ? "1 thing" : `${r.added} things`} to your Zepto cart.${miss}` : `Approved.${miss || " It was already in your cart."}` });
  };
  const [building, setBuilding] = useState(false);
  const buildAll = async () => {
    setBuilding(true);
    const r = await tap<{ added: number; not_found: string[] }>("build", { rows: toBuy.map((x) => x.id) });
    setBuilding(false);
    if (!r) return;
    const miss = missWords(r.not_found);
    toast.show({ text: r.added ? `Added ${r.added === 1 ? "1 thing" : `${r.added} things`} to your Zepto cart.${miss}` : miss.trim() || "It's all in your cart already." });
  };
  const waiting = z.order?.status === "awaiting_payment" ? z.order : null;
  const auto = z.lines.filter((l) => l.added_by === "Sorted");

  // ---- The next shelves, fetched ahead: once the first shelf is up, the aisles and the list's things
  // come five to a trip to Zepto, so tapping one shows it at once. Shelves still fresh are skipped. ----
  const ahead = useRef(false);
  useEffect(() => {
    if (ahead.current || !shelf.isSuccess || shelf.isPlaceholderData || shelf.isFetching) return;
    ahead.current = true;
    const fresh = (q: string) => {
      const k = savedShelf<ShopProduct>(household, q);
      // A shelf this phone kept under ten minutes ago needs no new trip.
      if (k && Date.now() - k.at < SHELF_FRESH && !qc.getQueryState(["zepto-shop", household, q])) qc.setQueryData(["zepto-shop", household, q], k.products, { updatedAt: k.at });
      const st = qc.getQueryState(["zepto-shop", household, q]);
      return st?.data !== undefined && Date.now() - st.dataUpdatedAt < SHELF_FRESH;
    };
    const qs = [...new Set([...AISLES.map(([, q]) => q), ...toBuy.slice(0, 5).map(rowQuery)])].filter((q) => q && !fresh(q)).slice(0, 15);
    void (async () => {
      for (let i = 0; i < qs.length; i += 5) {
        const r = await zeptoTap<{ shelves: { q: string; products: ShopProduct[] }[] }>(household, "shop", { qs: qs.slice(i, i + 5) });
        if (!r.ok || !Array.isArray(r.shelves)) return;
        for (const sh of r.shelves) {
          if (!fresh(sh.q)) qc.setQueryData(["zepto-shop", household, sh.q], sh.products);
          saveShelf(household, sh.q, sh.products);
        }
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shelf.isSuccess, shelf.isPlaceholderData, shelf.isFetching]);

  const search = () => {
    const label = typing.trim();
    const q = asQuery(label);
    setOpen(false);
    setPicked(null);
    if (q.length < 2) return;
    const k = kindsForWord(q, catalog.data?.items ?? []);
    setTerm({ label, q, ...(k ? { base: { itemId: k.itemId, name: catalog.data?.items.find((i) => i.id === k.itemId)?.name ?? cap(q) } } : {}) });
  };
  const pick = (p: ShopProduct) => {
    setOpen(false);
    setPicked(p.variantId);
    setTerm({ label: p.name, q: asQuery(typing) });
    (document.activeElement as HTMLElement | null)?.blur();
  };
  // Words Sorted already knows ("milk", "tomato") show the instant a letter is typed; tapping one is the search.
  const catalog = useCatalog();
  const words = useMemo(() => {
    const t = typing.trim().toLowerCase();
    if (t.length < 2) return [];
    const names = (catalog.data?.items ?? []).map((i) => i.name);
    const starts = names.filter((n) => n.toLowerCase().startsWith(t));
    const inside = names.filter((n) => !n.toLowerCase().startsWith(t) && n.toLowerCase().split(/[\s(,]+/).some((w) => w.startsWith(t)));
    return [...starts, ...inside].slice(0, 3);
  }, [typing, catalog.data]);
  const items = catalog.data?.items ?? [];
  const pickWord = (name: string) => {
    setOpen(false);
    setPicked(null);
    setTyping(name);
    const k = kindsForWord(name, items);
    setTerm({ label: name, q: asQuery(name), ...(k ? { base: { itemId: k.itemId, name } } : {}) });
    (document.activeElement as HTMLElement | null)?.blur();
  };
  // "Chicken" has kinds (boneless, curry cut…): they show in the dropdown under it, and above the shelf.
  const typedKinds = useMemo(() => {
    const first = words[0] ?? typing.trim();
    const k = kindsForWord(first, items) ?? kindsForWord(typing.trim(), items);
    return k ? { ...k, name: items.find((i) => i.id === k.itemId)?.name ?? cap(first) } : null;
  }, [words, typing, items]);
  const pickKind = (base: { itemId: string; name: string }, kind: Kind) => {
    setOpen(false);
    setPicked(null);
    const label = nameWithKind(base.name, kind);
    setTyping(label);
    setTerm({ label, q: kind.q, base, ...(term.row ? { row: term.row } : {}) });
    (document.activeElement as HTMLElement | null)?.blur();
  };
  const shelfKinds = term.base ? kindsFor(term.base.itemId) : null;
  const shownKind = shelfKinds?.kinds.find((k) => k.q === term.q) ?? null;
  const waitingHint = asQuery(typing) !== hint || suggest.isPending;
  const hints = (waitingHint ? (open ? held(typing) : []) : (suggest.data ?? []).filter((p) => p.inStock)).slice(0, 6);
  // The word Sorted knows for what is being typed ("pane" -> Paneer) is asked for too, so tapping it finds its shelf ready.
  // It goes out while the person is still typing, not after they stop.
  const typed = asQuery(typing);
  const next = typed.length >= 4 && asQuery(words[0] ?? "").startsWith(typed) ? asQuery(words[0]!) : "";
  useEffect(() => {
    if (!open || !next) return;
    void qc.prefetchQuery({ queryKey: ["zepto-shop", household, next], staleTime: SHELF_FRESH, queryFn: ask(next) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, next, household]);
  const kindRows = typedKinds ? typedKinds.kinds.kinds.slice(0, 4) : [];
  const room = Math.max(2, 6 - words.length - kindRows.length);

  // ---- What is on the shelf, as sorted and filtered ----
  const boughtIds = useMemo(() => new Set((past.data ?? []).map((p) => p.variantId)), [past.data]);
  const all = useMemo(() => (shelf.data ?? []).map((p) => ({ ...p, bought: p.bought || boughtIds.has(p.variantId) })), [shelf.data, boughtIds]);
  const rated = all.some((p) => stars(p) !== null);
  const brands = useMemo(() => [...new Set(all.map((p) => p.brand).filter((b): b is string => Boolean(b)))].sort(), [all]);
  const sorting: Sort = sort === "rated" && !rated ? "zepto" : sort ?? (rated && term.q !== "" ? "rated" : "zepto");
  const best = useMemo(() => (rated ? [...all].filter((p) => p.inStock && trusted(p)).sort(byRating)[0]?.variantId : undefined), [all, rated]);
  const products = useMemo(() => {
    const list = all.filter((p) => (!only.stock || p.inStock) && (!only.offer || off(p) > 0) && (!only.four || (stars(p) ?? 0) >= 4) && (!only.mine || p.bought) && (!only.brand || p.brand === only.brand));
    const value = (p: ShopProduct) => perUnit(p)?.value ?? Infinity;
    const sorts: Record<Sort, ((a: ShopProduct, b: ShopProduct) => number) | null> = {
      zepto: null,
      rated: byRating,
      low: (a, b) => a.pricePaise - b.pricePaise,
      high: (a, b) => b.pricePaise - a.pricePaise,
      value: (a, b) => value(a) - value(b),
      offer: (a, b) => off(b) - off(a),
    };
    const by = sorts[sorting];
    // Out of stock always goes last, whatever the order.
    // The one the person tapped in the dropdown goes first.
    return (by ? [...list].sort(by) : list).sort((a, b) => Number(b.inStock) - Number(a.inStock)).sort((a, b) => Number(b.variantId === picked) - Number(a.variantId === picked));
  }, [all, only, sorting, picked]);
  const filtering = only.stock || only.offer || only.four || only.mine || only.brand !== "";
  const loading = shelf.isPending || shelf.isPlaceholderData;
  const toggle = (k: "stock" | "offer" | "four" | "mine") => setOnly((o) => ({ ...o, [k]: !o[k] }));

  return (
    <>
      <Top back right={<ListCircle count={toBuy.length || undefined} />} />
      <header className="shop-head">
        <h1 className="hl-big">{toBuy.length ? "What's missing?" : count ? "In the bag." : "All sorted."}</h1>
        <p className="hl-sub">
          {toBuy.length ? (
            <>
              <b>{toBuy.length} to buy</b>
              {onZepto ? ` · ${onZepto} on Zepto` : ""}.{" "}
            </>
          ) : null}
          Zepto's live prices, delivered in minutes to {z.address_label ?? "your Zepto address"}.{" "}
          <button className="zp-link" onClick={onAddress}>
            Change
          </button>
        </p>
      </header>
      {waiting && (
        <Link className="zp-banner" to="/zepto?order=waiting" style={{ textDecoration: "none", color: "inherit" }}>
          <b>An order of {paiseText(waiting.total_paise)} is waiting for payment.</b> Tap to pay Zepto.
        </Link>
      )}
      {auto.length > 0 && (
        <Link className="zp-banner" to="/zepto" style={{ textDecoration: "none", color: "inherit" }}>
          <b>
            Sorted added {auto.length === 1 ? "1 thing" : `${auto.length} things`} to your cart, not you:
          </b>{" "}
          {auto.map((l) => l.product_name).join(", ")}. Tap to review or undo.
        </Link>
      )}
      {asked.length > 0 && (
        <div className="zp-banner zp-asked">
          <span className="zp-lbl">Waiting for your OK</span>
          <b>
            {cook} asked for {asked.length === 1 ? "1 thing" : `${asked.length} things`} on WhatsApp
          </b>
          {asked.map((r) => (
            <div key={r.id} className="zp-askrow">
              <Ing id={r.item_id} name={plain(r.name)} size={48} />
              <span className="grow">
                {plain(r.name)}
                <span className="zp-sub" style={{ display: "block", fontSize: 13 }}>
                  {[r.for_date ? `For ${dayLabel(r.for_date, ist(new Date()).date).replace("Today", "today")}` : null, r.status === "low" ? "running low" : "ran out"].filter(Boolean).join(" · ")}
                </span>
              </span>
              <button className="zp-link" disabled={adding || busy} onClick={() => run("remove_from_list", { p_row: r.id }, `Removed ${plain(r.name)}`)} aria-label={`Remove ${plain(r.name)}`}>
                Remove
              </button>
              <button className={`zp-add${asked.length === 1 && count === 0 ? " solid" : ""}`} disabled={adding || busy} onClick={() => approve([r])} aria-label={`Approve ${plain(r.name)}`}>
                Approve
              </button>
            </div>
          ))}
          {asked.length > 1 && (
            <button className={`zp-add wide${count === 0 ? " solid" : ""}`} disabled={adding || busy} onClick={() => approve(asked)}>
              {adding ? "Adding…" : `Approve all ${asked.length} and add to cart`}
            </button>
          )}
          <span className="zp-cap">Approve puts it straight into your Zepto cart.</span>
          <ErrorNote error={runError} />
        </div>
      )}
      {listed.length > 0 && (
        <section className="stack">
          <div className="section-title">On your list · tap one to choose its pack</div>
          <div className="dish-strip">
            {listed.map((r) => {
              const st = rowStatus(r);
              const free = toBuy.includes(r);
              const body = (
                <>
                  <Ing id={r.item_id} name={plain(r.name)} size={72} />
                  <b>{plain(r.name)}</b>
                  <span className={`st ${st.cls}`}>{st.word}</span>
                </>
              );
              return free ? (
                <button
                  key={r.id}
                  aria-pressed={term.q === rowQuery(r)}
                  className={`dish-cell${term.q === rowQuery(r) ? " on" : ""}`}
                  onClick={() => {
                    setTyping("");
                    const k = !kindOf(r) && kindsFor(r.item_id);
                    setTerm({ label: plain(r.name), q: rowQuery(r), row: { id: r.id, itemId: r.item_id }, ...(k && r.item_id ? { base: { itemId: r.item_id, name: plain(r.name) } } : {}) });
                  }}
                >
                  {body}
                </button>
              ) : (
                <span key={r.id} className="dish-cell">
                  {body}
                </span>
              );
            })}
          </div>
          {/* One tap puts the whole list in the cart, in the packs this home usually buys. It is the
              orange pill while the cart is empty; after that the cart is, and this is a white button. */}
          {toBuy.length > 0 && (count > 0 || asked.length > 0) && (
            <button className="btn secondary" disabled={building || adding || busy} onClick={buildAll}>
              {building ? "Looking on Zepto…" : `Put ${toBuy.length === 1 ? "it" : `all ${toBuy.length}`} in the cart`}
            </button>
          )}
        </section>
      )}
      <div className="section-title">Shop Zepto</div>
      {open && typing.trim().length >= 2 && <div className="zp-veil" aria-hidden="true" />}
      <form
        ref={box}
        className="zp-search big"
        onSubmit={(e) => {
          e.preventDefault();
          search();
          (document.activeElement as HTMLElement | null)?.blur();
        }}
      >
        <IconSearch />
        <input
          placeholder="Search Zepto: milk, atta, Maggi…"
          value={typing}
          onChange={(e) => {
            setTyping(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
          aria-label="Search Zepto"
          enterKeyHint="search"
          role="combobox"
          aria-expanded={open && typing.trim().length >= 2}
          aria-controls="zp-hints"
          autoComplete="off"
        />
        {typing !== "" && (
          <button
            type="button"
            className="zp-clear"
            aria-label="Clear search"
            onClick={() => {
              setTyping("");
              setOpen(false);
            }}
          >
            <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" aria-hidden="true">
              <path d="M5 5l14 14M19 5 5 19" />
            </svg>
          </button>
        )}
        {open && typing.trim().length >= 2 && (
          <div className="zp-hints" id="zp-hints" role="listbox" aria-label="Suggestions from Zepto">
            {words.map((w) => (
              <button type="button" key={w} role="option" aria-selected={false} className="zp-hint word" onClick={() => pickWord(w)}>
                <span className="glass">
                  <IconSearch />
                </span>
                <span className="what">
                  <strong>{w}</strong>
                </span>
              </button>
            ))}
            {typedKinds && (
              <>
                <span className="zp-hint kindhead">{typedKinds.kinds.ask}</span>
                {kindRows.map((k) => (
                  <button type="button" key={k.key} role="option" aria-selected={false} className="zp-hint word kind" onClick={() => pickKind({ itemId: typedKinds.itemId, name: typedKinds.name }, k)}>
                    <span className="glass">
                      <IconSearch />
                    </span>
                    <span className="what">
                      <strong>
                        {plain(typedKinds.name)} · {k.label}
                      </strong>
                    </span>
                  </button>
                ))}
              </>
            )}
            {waitingHint && hints.length === 0 ? (
              <span className="zp-hint none">Looking on Zepto…</span>
            ) : !waitingHint && suggest.error ? (
              <span className="zp-hint none">{friendlyError(suggest.error)}</span>
            ) : hints.length === 0 ? (
              <span className="zp-hint none">Zepto has nothing for "{typing.trim()}" near you.</span>
            ) : (
              <>
                {hints.slice(0, room).map((p, n) => (
                  <div key={p.variantId} className="zp-hint withpic">
                    <Thumb src={p.image} n={n} label={p.name} onOpen={() => setCard({ ...p, bought: boughtIds.has(p.variantId) })} />
                    <button type="button" role="option" aria-selected={false} className="zp-hintbtn" onClick={() => pick(p)}>
                      <span className="what">
                        <strong>{p.name}</strong>
                        <i>{p.pack}</i>
                      </span>
                      <b>{paiseText(p.pricePaise)}</b>
                    </button>
                  </div>
                ))}
                {waitingHint ? (
                  <span className="zp-hint none">Looking for more on Zepto…</span>
                ) : (
                  <button type="submit" className="zp-hint all">
                    See everything for "{typing.trim()}"
                  </button>
                )}
              </>
            )}
          </div>
        )}
      </form>
      <div className="zp-aisles" role="tablist" aria-label="Aisles">
        {AISLES.map(([label, q]) => (
          <button
            key={label}
            role="tab"
            aria-selected={term.q === q}
            className={`zp-chip${term.q === q ? " on" : ""}`}
            onClick={() => {
              setTyping("");
              setPicked(null);
              setTerm({ label, q });
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {shelfKinds && term.base && (
        <label className="zp-kind">
          <span>
            <b>{shelfKinds.ask}</b>
            <br />
            <span className="zp-sub">Pick one so you get the right thing.</span>
          </span>
          <select
            className={`zp-chip${shownKind ? " on" : ""}`}
            aria-label={shelfKinds.ask}
            value={shownKind?.key ?? ""}
            onChange={(e) => {
              const k = shelfKinds.kinds.find((x) => x.key === e.target.value);
              if (k) pickKind(term.base!, k);
              else setTerm({ label: term.base!.name, q: term.base!.name.toLowerCase(), base: term.base, ...(term.row ? { row: term.row } : {}) });
            }}
          >
            <option value="">Any kind</option>
            {shelfKinds.kinds.map((k) => (
              <option key={k.key} value={k.key}>
                {k.label}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="zp-shelfhead">
        <span className="zp-lbl" aria-live="polite">
          {loading
            ? `Asking Zepto for ${term.label.toLowerCase()}…`
            : term.q === ""
              ? "What you bought from Zepto before"
              : `${term.label} · ${filtering ? `${products.length} of ${all.length}` : all.length} on Zepto now`}
        </span>
        {all.length > 1 && (
          <div className="zp-aisles zp-filters" aria-label="Sort and filter">
            <select className="zp-chip" aria-label="Sort by" value={sorting} onChange={(e) => setSort(e.target.value as Sort)}>
              {SORTS.filter(([k]) => k !== "rated" || rated).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
            {rated && (
              <button className={`zp-chip${only.four ? " on" : ""}`} aria-pressed={only.four} onClick={() => toggle("four")}>
                4★ and up
              </button>
            )}
            <button className={`zp-chip${only.offer ? " on" : ""}`} aria-pressed={only.offer} onClick={() => toggle("offer")}>
              On offer
            </button>
            <button className={`zp-chip${only.stock ? " on" : ""}`} aria-pressed={only.stock} onClick={() => toggle("stock")}>
              In stock
            </button>
            {term.q !== "" && all.some((p) => p.bought) && (
              <button className={`zp-chip${only.mine ? " on" : ""}`} aria-pressed={only.mine} onClick={() => toggle("mine")}>
                You buy this
              </button>
            )}
            {brands.length > 1 && (
              <select className={`zp-chip${only.brand ? " on" : ""}`} aria-label="Brand" value={only.brand} onChange={(e) => setOnly((o) => ({ ...o, brand: e.target.value }))}>
                <option value="">All brands</option>
                {brands.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            )}
          </div>
        )}
      </div>
      {shelf.error ? (
        <div className="zp-card pad zp-empty">
          <span className="error" style={{ alignSelf: "stretch" }}>
            {friendlyError(shelf.error)}
          </span>
          <button className="zp-add" onClick={() => void shelf.refetch()}>
            Ask Zepto again
          </button>
        </div>
      ) : null}
      {shelf.isPending && (
        <div className="zp-grid" aria-hidden="true">
          {[0, 1, 2, 3].map((n) => (
            <div key={n} className="zp-prod ghost" />
          ))}
        </div>
      )}
      {!loading && !shelf.error && all.length === 0 && (
        <div className="zp-card pad zp-empty">
          <span className="zp-sub">
            Zepto has nothing for "{term.label}" near you right now. Try another word, or an aisle above.
            {term.row ? " Buying it at the market instead? Tick it off on the shopping list once it's home." : ""}
          </span>
          {term.q !== AISLES[1]![1] && (
            <button
              className="zp-add"
              onClick={() => {
                setTyping("");
                setPicked(null);
                setTerm({ label: AISLES[1]![0], q: AISLES[1]![1] });
              }}
            >
              Show vegetables
            </button>
          )}
        </div>
      )}
      {!loading && all.length > 0 && products.length === 0 && (
        <div className="zp-card pad zp-empty">
          <span className="zp-sub">Nothing here matches those filters.</span>
          <button className="zp-add" onClick={() => setOnly({ stock: false, offer: false, four: false, mine: false, brand: "" })}>
            Clear filters
          </button>
        </div>
      )}
      <div className={`zp-grid${shelf.isPlaceholderData ? " stale" : ""}`}>
        {products.map((p, n) => {
          const have = qty(p.variantId);
          const per = perUnit(p);
          const star = stars(p);
          return (
            <div key={p.variantId} className={`zp-prod${p.inStock ? "" : " out"}`}>
              <Thumb src={p.image} n={n} lg label={p.name} onOpen={() => setCard(p)} />
              <strong>{p.name}</strong>
              <span className="zp-sub">{[p.pack, per?.text].filter(Boolean).join(" · ")}</span>
              {star !== null && (
                <span className="zp-stars" aria-label={`Rated ${star.toFixed(1)} out of 5`}>
                  ★ {star.toFixed(1)}
                  {p.ratingCount ? <i> ({countText(p.ratingCount)})</i> : null}
                </span>
              )}
              {p.bought ? <span className="zp-badge">You buy this</span> : p.variantId === best ? <span className="zp-badge top">Top rated</span> : null}
              <div className="foot">
                <span className="zp-price">
                  {paiseText(p.pricePaise)}
                  {p.mrpPaise && p.mrpPaise > p.pricePaise ? <s>{paiseText(p.mrpPaise)}</s> : null}
                </span>
                {!p.inStock ? (
                  <span className="zp-sub">Out of stock</span>
                ) : have > 0 ? (
                  <span className="zp-qty" role="group" aria-label={`How many ${p.name}`}>
                    <button onClick={() => setQty(p, have - 1)} aria-label={have > 1 ? "One less" : `Remove ${p.name}`}>
                      −
                    </button>
                    <b>{have}</b>
                    <button disabled={have >= 20} onClick={() => setQty(p, have + 1)} aria-label="One more">
                      +
                    </button>
                  </span>
                ) : (
                  <button className="zp-add" onClick={() => setQty(p, 1)} aria-label={`Add ${p.name}`}>
                    Add
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <ErrorNote error={error ?? tapError} />
      {count === 0 && (
        <p className="zp-cap">
          Your Zepto cart is empty. Tap Add on anything above. Every evening at 7, Sorted also adds what tomorrow's food is short of.
        </p>
      )}
      <Dock>
        {count > 0 ? (
          <>
            <Link className="btn" to="/zepto">
              View cart · {count} item{count === 1 ? "" : "s"} · {paiseText(total)}
            </Link>
            <span className="dock-hint">Nothing is ordered until you hold Pay</span>
          </>
        ) : toBuy.length > 0 && asked.length === 0 ? (
          <>
            <button className="btn" disabled={building || adding || busy} onClick={buildAll}>
              {building ? "Looking on Zepto…" : `Put ${toBuy.length === 1 ? "it" : `all ${toBuy.length}`} in the Zepto cart`}
            </button>
            <Link className="btn ghost" to="/list">
              Open the shopping list
            </Link>
          </>
        ) : (
          <Link className="btn ghost" to="/list">
            Open the shopping list
          </Link>
        )}
      </Dock>
      {card && (
        <ProductCard
          p={card}
          onClose={() => setCard(null)}
          note={card.bought ? <span className="zp-badge" style={{ alignSelf: "flex-start" }}>You buy this</span> : null}
          action={
            qty(card.variantId) > 0 ? (
              <span className="zp-qty" role="group" aria-label={`How many ${card.name}`}>
                <button onClick={() => setQty(card, qty(card.variantId) - 1)} aria-label={qty(card.variantId) > 1 ? "One less" : `Remove ${card.name}`}>
                  −
                </button>
                <b>{qty(card.variantId)}</b>
                <button disabled={qty(card.variantId) >= 20} onClick={() => setQty(card, qty(card.variantId) + 1)} aria-label="One more">
                  +
                </button>
              </span>
            ) : (
              <button className="zp-add" onClick={() => setQty(card, 1)} aria-label={`Add ${card.name}`}>
                Add
              </button>
            )
          }
        />
      )}
      {toast.node}
      {runToast.node}
    </>
  );
}
