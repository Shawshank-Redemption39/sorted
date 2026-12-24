import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Chip, Top, useToast } from "../components/ui";
import "./zepto.css";
import { rpc, useCatalog, useFacts, useRefreshFacts } from "../lib/data";
import { dayLabel, ist, kindsFor, nameWithKind, normalizeName, whenLabel, type ListRow } from "../lib/engines";
import { useSession } from "../lib/session";
import { FamilyNav } from "./common";
import { friendlyError } from "../lib/supabase";

export function List() {
  const { householdId } = useSession();
  const f = useFacts(householdId).data;
  const refresh = useRefreshFacts();
  const catalog = useCatalog();
  const toast = useToast();
  const [q, setQ] = useState("");
  // Things where the kind matters (chicken: boneless or curry cut…) ask which, in a dropdown, before going on the list.
  const [which, setWhich] = useState<{ id: string; name: string; kind: string } | null>(null);
  const items = catalog.data?.items ?? [];
  const matches = useMemo(() => {
    const k = normalizeName(q);
    return k ? items.filter((i) => normalizeName([i.name, ...i.names].join(" ")).includes(k)).slice(0, 5) : [];
  }, [q, items]);
  if (!f) return <div className="page" />;
  const now = new Date();
  const today = ist(now).date;
  const open = f.list.filter((r) => !r.bought_at);
  const bought = f.list.filter((r) => r.bought_at).sort((a, b) => b.bought_at!.localeCompare(a.bought_at!));

  // Grouped by when it is needed: the cook's arrival on the cooking day.
  const groups = new Map<string, ListRow[]>();
  for (const r of open) {
    const label = !r.needed_by ? "Whenever you shop" : Date.parse(r.needed_by) <= now.getTime() + 15 * 60_000 ? "Needed now" : `Needed by ${whenLabel(new Date(r.needed_by))}`;
    groups.set(label, [...(groups.get(label) ?? []), r]);
  }

  const act = async (fn: string, id: string, undo?: string) => {
    try {
      await rpc(fn, { p_row: id });
      await refresh();
      if (undo) toast.show({ text: "Marked bought", action: { label: "Undo", run: () => act(undo, id) } });
    } catch (e) {
      toast.show({ text: friendlyError(e) });
    }
  };
  const add = async (x: { item_id?: string; name: string }) => {
    await rpc("add_to_list", { p_household: f.household.id, p_items: [x] });
    setQ("");
    setWhich(null);
    await refresh();
  };
  const text = open.map((r) => `• ${r.name}${r.status === "low" ? " (running low)" : ""}`).join("\n");

  return (
    <div className="page">
      <Top back="/groceries" title="Shopping list" />
      {!open.length && (
        <div className="card flat">
          <h3>Nothing to buy</h3>
          <p className="muted">When {f.cook?.name ?? "your cook"} says something is missing, it shows up here the same minute.</p>
        </div>
      )}
      {[...groups.entries()].map(([label, rows]) => (
        <div key={label} className="stack">
          <div className="section-title">{label}</div>
          <div className="card">
            {rows.map((r) => (
              <div key={r.id} className="item">
                <div className="grow stack tight">
                  <span className="name">
                    {r.name}
                    {r.status === "low" && <span className="small muted"> · running low</span>}
                  </span>
                  <span className="sub">{why(r, today)}</span>
                </div>
                <button className="btn sm go" onClick={() => act("mark_bought", r.id, "unmark_bought")}>
                  Bought
                </button>
              </div>
            ))}
          </div>
        </div>
      ))}
      {open.length > 0 && (
        <div className="zp" style={{ gap: 10 }}>
          <div className="zp-two">
            <Link className="zp-btn half" to="/zepto">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3 4h2.5l2.2 10.5h9.8L20 7H7" />
                <circle cx="9.5" cy="19" r="1.4" />
                <circle cx="16.5" cy="19" r="1.4" />
              </svg>
              Zepto cart
            </Link>
            <a className="zp-btn ghost half" href={`https://wa.me/?text=${encodeURIComponent(`To buy:\n${text}`)}`} target="_blank" rel="noreferrer">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 15V4M8 7.5L12 4l4 3.5M5 13v6h14v-6" />
              </svg>
              Send
            </a>
          </div>
          <span className="zp-sub" style={{ padding: "0 4px" }}>
            Zepto cart builds the order from this list, in the packs you usually buy. Send shares it on WhatsApp with whoever is going to the market.{" "}
            <button className="zp-link" onClick={() => navigator.clipboard?.writeText(text).then(() => toast.show({ text: "List copied" }))}>
              Copy list
            </button>
          </span>
        </div>
      )}

      <div className="section-title">Add something</div>
      <input className="input" placeholder="Milk, dhaniya…" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && q.trim() && add({ name: q.trim() })} />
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
        <div className="card flat zp-scope" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <label htmlFor="which-kind">
            <b>{kindsFor(which.id)!.ask}</b>
          </label>
          <select id="which-kind" className="input" value={which.kind} onChange={(e) => setWhich({ ...which, kind: e.target.value })}>
            {kindsFor(which.id)!.kinds.map((k) => (
              <option key={k.key} value={k.key}>
                {k.label}
              </option>
            ))}
            <option value="">Any kind</option>
          </select>
          <div style={{ display: "flex", gap: 10 }}>
            <button
              className="btn"
              onClick={() => {
                const k = kindsFor(which.id)!.kinds.find((x) => x.key === which.kind);
                void add({ item_id: which.id, name: k ? nameWithKind(which.name, k) : which.name });
              }}
            >
              Add to list
            </button>
            <button className="btn ghost" onClick={() => setWhich(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {bought.length > 0 && (
        <>
          <div className="section-title">Bought lately</div>
          <div className="card">
            {bought.map((r) => (
              <div key={r.id} className="item done">
                <span className="grow name">{r.name}</span>
                <span className="small muted">{r.bought_by}</span>
                <button className="link" onClick={() => act("unmark_bought", r.id)}>
                  Undo
                </button>
              </div>
            ))}
          </div>
        </>
      )}
      {toast.node}
      <FamilyNav />
    </div>
  );
}

function why(r: ListRow, today: string): string {
  const who = r.source === "cook" ? `Added by ${r.added_by ?? "your cook"} · ${r.status === "low" ? "running low" : "ran out"}` : `Added by ${r.added_by ?? "family"}`;
  if (!r.for_date) return who;
  const day = dayLabel(r.for_date, today);
  return `For ${day === "Today" ? "today's" : `${day}'s`} ${r.for_meals.length && r.for_meals.length < 3 ? r.for_meals.join(" and ") : "food"} · ${who}`;
}
