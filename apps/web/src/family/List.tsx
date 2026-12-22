// The shopping list. It lives in the Groceries tab: for a home without Zepto it is what the tab
// shows, and /list opens the same list on its own (old links, and Today's "Open the list").
// Grouped by when each thing is needed; one tap marks it bought, with Undo.
import { useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Chip, Top, useToast } from "../components/ui";
import { Ing } from "../components/Plate";
import "./zepto.css";
import { rpc, useCatalog, useFacts, useRefreshFacts } from "../lib/data";
import { dayLabel, ist, kindsFor, nameWithKind, normalizeName, whenLabel, type HomeFacts, type ListRow } from "../lib/engines";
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
    <div className="page">
      <Top back="/groceries" title="Shopping list" />
      <ListBody f={f} cart={cart} />
      <FamilyNav />
    </div>
  );
}

/** The list itself: what to buy, adding to it, and what was bought lately. `cart`: the home can order on Zepto. */
export function ListBody({ f, cart }: { f: HomeFacts; cart: boolean }) {
  const refresh = useRefreshFacts();
  const catalog = useCatalog();
  const toast = useToast();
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

  return (
    <>
      {!open.length ? (
        <div className="card">
          <h3>Nothing to buy</h3>
          <p className="muted">When {cook} says something is missing, it shows up here the same minute. Running low on something yourself? Add it below.</p>
          <button className="btn sm secondary" style={{ alignSelf: "flex-start" }} onClick={() => addBox.current?.focus()}>
            Add something
          </button>
        </div>
      ) : (
        <>
          {[...groups.entries()].map(([label, rows]) => (
            <div key={label} className="stack">
              <div className="section-title">
                {label} · {rows.length}
              </div>
              <div className="card list">
                {rows.map((r) => (
                  <div key={r.id} className="item">
                    <Ing id={r.item_id} name={plain(r.name)} size={36} />
                    <div className="grow stack tight">
                      <span className="name">
                        {plain(r.name)}
                        {r.status === "low" && <span className="small muted"> · running low</span>}
                      </span>
                      <span className="sub">{why(r, today)}</span>
                    </div>
                    <button className="btn sm secondary" onClick={() => act("mark_bought", r, "unmark_bought")} aria-label={`Mark ${plain(r.name)} bought`}>
                      Bought
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ))}
          <div className="zp" style={{ gap: 10 }}>
            <div className="zp-two">
              {cart && (
                <Link className="zp-btn half" style={{ flex: 1.6, whiteSpace: "nowrap", paddingLeft: 16, paddingRight: 16 }} to="/zepto">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M3 4h2.5l2.2 10.5h9.8L20 7H7" />
                    <circle cx="9.5" cy="19" r="1.4" />
                    <circle cx="16.5" cy="19" r="1.4" />
                  </svg>
                  Order on Zepto
                </Link>
              )}
              <a className="zp-btn ghost half" href={`https://wa.me/?text=${encodeURIComponent(`To buy:\n${text}`)}`} target="_blank" rel="noreferrer">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 15V4M8 7.5L12 4l4 3.5M5 13v6h14v-6" />
                </svg>
                {cart ? "Send" : "Send the list on WhatsApp"}
              </a>
            </div>
            <span className="zp-cap">
              {cart ? "Order on Zepto builds the cart from this list, in the packs you usually buy. " : ""}Send shares it with whoever is going to the market.{" "}
              <button className="zp-link" onClick={copy}>
                Copy list
              </button>
            </span>
          </div>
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
        <div className="card">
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
          <div className="card list">
            {bought.map((r) => (
              <div key={r.id} className="item done">
                <Ing id={r.item_id} name={plain(r.name)} size={32} />
                <span className="grow stack tight">
                  <span className="name">{plain(r.name)}</span>
                  {r.bought_by && <span className="sub">Bought by {r.bought_by}</span>}
                </span>
                <button className="link" onClick={() => act("unmark_bought", r)}>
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

function why(r: ListRow, today: string): string {
  // "Running low" is already beside the name; "ran out" is said here, for what the cook reported.
  const who = r.source === "cook" ? `Added by ${r.added_by ?? "your cook"}${r.status === "out" ? " · ran out" : ""}` : `Added by ${r.added_by ?? "family"}`;
  // Where it is on Zepto, so nobody buys it twice.
  const zepto = r.in_cart ? " · in your Zepto cart" : r.ordered ? " · ordered on Zepto, not paid yet" : "";
  if (!r.for_date) return who + zepto;
  const day = dayLabel(r.for_date, today);
  return `For ${day === "Today" ? "today's" : `${day}'s`} ${r.for_meals.length && r.for_meals.length < 3 ? r.for_meals.join(" and ") : "food"} · ${who}${zepto}`;
}
