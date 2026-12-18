import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Chip, Icon, Top, useToast } from "../components/ui";
import { rpc, useCatalog, useFacts, useRefreshFacts } from "../lib/data";
import { dayLabel, ist, normalizeName, whenLabel, type ListRow } from "../lib/engines";
import { useSession } from "../lib/session";
import { FamilyNav } from "./common";
import { friendlyError } from "../lib/supabase";

// Zepto is ordered inside Sorted (the button below). These two open the shop's own site.
const SHOPS = [
  { name: "Blinkit", url: "https://blinkit.com/" },
  { name: "Instamart", url: "https://www.swiggy.com/instamart" },
];

export function List() {
  const { householdId } = useSession();
  const f = useFacts(householdId).data;
  const refresh = useRefreshFacts();
  const catalog = useCatalog();
  const toast = useToast();
  const [q, setQ] = useState("");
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
    await refresh();
  };
  const text = open.map((r) => `• ${r.name}${r.status === "low" ? " (running low)" : ""}`).join("\n");

  return (
    <div className="page">
      <Top back="/kitchen" title="Shopping list" />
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
        <div className="stack">
          <div className="row wrap">
            <button className="btn sm secondary" onClick={() => navigator.clipboard?.writeText(text).then(() => toast.show({ text: "List copied" }))}>
              <Icon name="copy" /> Copy list
            </button>
            <a className="btn sm secondary" href={`https://wa.me/?text=${encodeURIComponent(`To buy:\n${text}`)}`} target="_blank" rel="noreferrer">
              <Icon name="whatsapp" /> Share
            </a>
          </div>
          <Link className="btn" to="/zepto">
            Order these on Zepto
          </Link>
          <span className="small muted">Sorted fills your Zepto cart from this list. You check it, see Zepto's bill and pay by UPI, all here.</span>
          <div className="shops">
            {SHOPS.map((s) => (
              <a key={s.name} className="chip" href={s.url} target="_blank" rel="noreferrer">
                Open {s.name}
              </a>
            ))}
          </div>
        </div>
      )}

      <div className="section-title">Add something</div>
      <input className="input" placeholder="Milk, dhaniya…" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && q.trim() && add({ name: q.trim() })} />
      {q.trim() && (
        <div className="chips">
          {matches.map((i) => (
            <Chip key={i.id} onClick={() => add({ item_id: i.id, name: i.name })}>
              + {i.name}
            </Chip>
          ))}
          {!matches.some((m) => normalizeName(m.name) === normalizeName(q)) && <Chip onClick={() => add({ name: q.trim() })}>+ "{q.trim()}"</Chip>}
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
  const who = r.source === "cook" ? `${r.added_by ?? "Cook"} said it's ${r.status === "low" ? "running low" : "out"}` : `Added by ${r.added_by ?? "family"}`;
  if (!r.for_date) return who;
  const day = dayLabel(r.for_date, today);
  return `For ${day === "Today" ? "today's" : `${day}'s`} ${r.for_meals.length && r.for_meals.length < 3 ? r.for_meals.join(" and ") : "food"} · ${who}`;
}
