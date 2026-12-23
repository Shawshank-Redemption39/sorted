// The shopping list. It lives in the Groceries tab: for a home without Zepto it is what the tab
// shows, and /list opens the same list on its own (old links, and Today's "Open the list").
// Grouped by when each thing is needed; one tap marks it bought, with Undo.
// Drawn in the cut-out look: every thing to buy is a big stoneware dish with its name, amount,
// who needs it for which meal, and a status word. The one pill sends the list on.
import { useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Chip, Top, useToast } from "../components/ui";
import { Ing } from "../components/Plate";
import { Dock, StackRow } from "../components/Cutout";
import "./zepto.css";
import "./shop.css";
import { rpc, useCatalog, useFacts, useRefreshFacts } from "../lib/data";
import { amountText, dayLabel, ist, kindsFor, nameWithKind, normalizeName, peopleFor, whenLabel, type HomeFacts, type ListRow } from "../lib/engines";
import { plateFor, useFood } from "../lib/food";
import { useSession } from "../lib/session";
import { useZepto } from "../lib/zepto";
import { FamilyNav } from "./common";
import { friendlyError } from "../lib/supabase";

const plain = (name: string) => name.replace(/ \(.*\)$/, "");

export function List() {
  const { householdId } = useSession();
  const f = useFacts(householdId).data;
  const z = useZepto(householdId).data;
  if (!f) return <div className="page" />;
  const cart = Boolean(z?.connected && !z.needs_signin && z.has_address);
  return (
    <div className="page shop-page">
      <Top back="/groceries" backLabel="Back to Groceries" />
      <ListBody f={f} cart={cart} />
      <FamilyNav />
    </div>
  );
}

/** A small round button with a list icon, for the top of a screen (Groceries, Kitchen). */
export function ListCircle({ count }: { count?: number }) {
  return (
    <Link className="circle" to="/list" aria-label={count ? `Shopping list, ${count} to buy` : "Shopping list"}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M9 6.5h11M9 12h11M9 17.5h11M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01" />
      </svg>
      {count ? <span className="badge">{count}</span> : null}
    </Link>
  );
}

/** How much of each list row tomorrow's (or that day's) dishes need: "250 g", from Sorted's recipes. */
export function useNeedAmounts(f: HomeFacts): Map<string, string> {
  const food = useFood(f.household.id).data;
  return useMemo(() => {
    const out = new Map<string, string>();
    if (!food) return out;
    for (const r of f.list) {
      if (r.bought_at || !r.item_id || !r.for_date) continue;
      let grams = 0;
      let pieces: number | null = null;
      let found = false;
      for (const m of f.meals) {
        if (m.date !== r.for_date || !r.for_meals.includes(m.meal) || m.no_cooking) continue;
        for (const d of m.dishes) {
          const l = plateFor(food, { dish_id: d.dish_id, ingredients: d.ingredients }, peopleFor(f, m)).lines.find((x) => x.item_id === r.item_id);
          if (!l || l.grams == null) continue;
          found = true;
          grams += l.grams;
          if (l.pieces != null) pieces = (pieces ?? 0) + l.pieces;
        }
      }
      if (found && grams > 0) out.set(r.id, amountText({ grams, pieces }));
    }
    return out;
  }, [f, food]);
}

/** A list row's status, as a word with a dot. */
export function rowStatus(r: ListRow): { cls: "no" | "way" | "ok"; word: string } {
  if (r.bought_at) return { cls: "ok", word: "Bought" };
  if (r.in_cart) return { cls: "way", word: "In the cart" };
  if (r.ordered) return { cls: "way", word: "Ordered" };
  if (r.waiting) return { cls: "no", word: "Needs your OK" };
  if (r.status === "low") return { cls: "no", word: "Running low" };
  return { cls: "no", word: "To buy" };
}

/** The list itself: what to buy, adding to it, and what was bought lately. `cart`: the home can order on Zepto.
 *  `invite`: shown under the headline (Zepto's offer, on the Groceries tab). */
export function ListBody({ f, cart, invite }: { f: HomeFacts; cart: boolean; invite?: ReactNode }) {
  const refresh = useRefreshFacts();
  const catalog = useCatalog();
  const toast = useToast();
  const amounts = useNeedAmounts(f);
  const [q, setQ] = useState("");
  const addBox = useRef<HTMLInputElement>(null);
  // Things where the kind matters (chicken: boneless or curry cut…) ask which, in a dropdown, before going on the list.
  const [which, setWhich] = useState<{ id: string; name: string; kind: string } | null>(null);
  const items = catalog.data?.items ?? [];
  const matches = useMemo(() => {
    const k = normalizeName(q);
    return k ? items.filter((i) => normalizeName([i.name, ...i.names].join(" ")).includes(k)).slice(0, 5) : [];
  }, [q, items]);
  const now = new Date();
  const today = ist(now).date;
  const open = f.list.filter((r) => !r.bought_at);
  const bought = f.list
    .filter((r) => r.bought_at)
    .sort((a, b) => b.bought_at!.localeCompare(a.bought_at!))
    .slice(0, 12);
  const cook = f.cook?.name ?? "your cook";
  const onZepto = open.filter((r) => r.in_cart || r.ordered).length;
  const toBuy = open.length - onZepto;

  // Grouped by when it is needed: the cook's arrival on the cooking day.
  const groups = new Map<string, ListRow[]>();
  for (const r of open) {
    const label = !r.needed_by ? "Whenever you shop" : Date.parse(r.needed_by) <= now.getTime() + 15 * 60_000 ? "Needed now" : `Needed by ${whenLabel(new Date(r.needed_by))}`;
    groups.set(label, [...(groups.get(label) ?? []), r]);
  }

  const act = async (fn: string, r: ListRow, undo?: string) => {
    try {
      await rpc(fn, { p_row: r.id });
      await refresh();
      if (undo) toast.show({ text: `${plain(r.name)}: bought`, action: { label: "Undo", run: () => act(undo, r) } });
      else toast.show({ text: `${plain(r.name)} is back on the list` });
    } catch (e) {
      toast.show({ text: friendlyError(e) });
    }
  };
  const add = async (x: { item_id?: string; name: string }) => {
    try {
      await rpc("add_to_list", { p_household: f.household.id, p_items: [x] });
      setQ("");
      setWhich(null);
      await refresh();
      toast.show({ text: `Added ${plain(x.name)}` });
    } catch (e) {
      toast.show({ text: friendlyError(e) });
    }
  };
  const text = open.map((r) => `• ${r.name}${r.status === "low" ? " (running low)" : ""}`).join("\n");
  const copy = () =>
    navigator.clipboard
      ?.writeText(`To buy:\n${text}`)
      .then(() => toast.show({ text: "List copied" }))
      .catch(() => toast.show({ text: "Couldn't copy. Use Send instead." }));
  const wa = `https://wa.me/?text=${encodeURIComponent(`To buy:\n${text}`)}`;

  return (
    <>
      <header className="shop-head">
        <h1 className="hl-big">{open.length ? "What's missing?" : "All sorted."}</h1>
        <p className="hl-sub">
          {open.length ? (
            <>
              <b>
                {toBuy ? `${toBuy} to buy` : "Nothing left to buy"}
                {onZepto ? ` · ${onZepto} on Zepto` : ""}
              </b>
              . Tap Bought when it's home.
            </>
          ) : (
            <>Nothing to buy. When {cook} says something is missing, it shows up here the same minute.</>
          )}
        </p>
      </header>
      {invite}
      {!open.length ? (
        <button className="btn secondary" onClick={() => addBox.current?.focus()}>
          Add something
        </button>
      ) : (
        <>
          {[...groups.entries()].map(([label, rows]) => (
            <section key={label} className="stack">
              <div className="section-title">
                {label} · {rows.length}
              </div>
              <div className="stack-list need-list">
                {rows.map((r) => {
                  const st = rowStatus(r);
                  return (
                    <StackRow
                      key={r.id}
                      id={r.item_id}
                      name={plain(r.name)}
                      amt={amounts.get(r.id)}
                      side={
                        <>
                          <span className={`st ${st.cls}`}>{st.word}</span>
                          <button className="mini" onClick={() => act("mark_bought", r, "unmark_bought")} aria-label={`Mark ${plain(r.name)} bought`}>
                            Bought
                          </button>
                        </>
                      }
                    >
                      <span className="amt">{why(r, today)}</span>
                    </StackRow>
                  );
                })}
              </div>
            </section>
          ))}
          <p className="list-links">
            {cart && (
              <a className="zp-link" href={wa} target="_blank" rel="noreferrer">
                Send on WhatsApp
              </a>
            )}
            <button className="zp-link" onClick={copy}>
              Copy list
            </button>
            {cart && <span>Zepto's cart is built from this list, in the packs you usually buy.</span>}
          </p>
          <Dock>
            {cart ? (
              <Link className="btn" to="/zepto">
                Order on Zepto
              </Link>
            ) : (
              <a className="btn" href={wa} target="_blank" rel="noreferrer">
                Send the list on WhatsApp
              </a>
            )}
            <span className="dock-hint">{cart ? "Nothing is ordered until you hold Pay" : "Whoever goes to the market gets it in one message"}</span>
          </Dock>
        </>
      )}

      <div className="section-title">Add something</div>
      <input ref={addBox} className="input search" placeholder="Milk, dhaniya, atta…" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && q.trim() && add({ name: q.trim() })} enterKeyHint="done" aria-label="Add something to the list" />
      {q.trim() && (
        <div className="chips">
          {matches.map((i) => (
            <Chip key={i.id} onClick={() => (kindsFor(i.id) ? setWhich({ id: i.id, name: i.name, kind: kindsFor(i.id)!.kinds[0]!.key }) : add({ item_id: i.id, name: i.name }))}>
              + {i.name}
            </Chip>
          ))}
          {!matches.some((m) => normalizeName(m.name) === normalizeName(q)) && <Chip onClick={() => add({ name: q.trim() })}>+ "{q.trim()}"</Chip>}
        </div>
      )}
      {which && (
        <div className="card float kind-ask">
          <label htmlFor="which-kind">
            <h3>{kindsFor(which.id)!.ask}</h3>
          </label>
          <select id="which-kind" className="input" value={which.kind} onChange={(e) => setWhich({ ...which, kind: e.target.value })}>
            {kindsFor(which.id)!.kinds.map((k) => (
              <option key={k.key} value={k.key}>
                {k.label}
              </option>
            ))}
            <option value="">Any kind</option>
          </select>
          <div className="row two">
            <button
              className="btn"
              onClick={() => {
                const k = kindsFor(which.id)!.kinds.find((x) => x.key === which.kind);
                void add({ item_id: which.id, name: k ? nameWithKind(which.name, k) : which.name });
              }}
            >
              Add to list
            </button>
            <button className="btn secondary" onClick={() => setWhich(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {bought.length > 0 && (
        <>
          <div className="section-title">Bought lately</div>
          <div className="ing-grid">
            {bought.map((r) => (
              <div key={r.id} className="dish-cell">
                <Ing id={r.item_id} name={plain(r.name)} size={60} />
                <b>{plain(r.name)}</b>
                <span className="st ok">Bought</span>
                {r.bought_by && <small>by {r.bought_by}</small>}
                <button className="undo" onClick={() => act("unmark_bought", r)} aria-label={`Undo: ${plain(r.name)} not bought`}>
                  Undo
                </button>
              </div>
            ))}
          </div>
        </>
      )}
      {toast.node}
    </>
  );
}

/** Who needs it, for which meal: "Thursday's lunch and dinner · Asha asked". */
function why(r: ListRow, today: string): string {
  // "Running low" is the status word; "ran out" is said here, for what the cook reported.
  const who = r.source === "cook" ? `${r.added_by ?? "Your cook"} asked${r.status === "out" ? " · ran out" : ""}` : `Added by ${r.added_by ?? "family"}`;
  if (!r.for_date) return who;
  const day = dayLabel(r.for_date, today);
  return `${day === "Today" ? "Today's" : `${day}'s`} ${r.for_meals.length && r.for_meals.length < 3 ? r.for_meals.join(" and ") : "food"} · ${who}`;
}
