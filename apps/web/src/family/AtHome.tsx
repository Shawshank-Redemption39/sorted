// At home: what's to buy, and what Sorted can honestly say is at home, with where it heard it.
// Nothing to count or keep up. The Zepto card opens the cart Sorted fills from the list.
import { Link } from "react-router-dom";
import { Top } from "../components/ui";
import { useFacts, useKitchen } from "../lib/data";
import { kitchenLines, type KitchenStatus } from "../lib/engines";
import { useSession } from "../lib/session";
import { FamilyNav } from "./common";
import { ZeptoCard } from "./Zepto";

const TAG: Record<KitchenStatus, string> = { out: "Ran out", low: "Low", needed: "Needed", have: "Have", not_sure: "Not sure" };

export function AtHome() {
  const { householdId } = useSession();
  const f = useFacts(householdId).data;
  const kitchen = useKitchen(householdId);
  if (!f) return <div className="page" />;
  const open = f.list.filter((r) => !r.bought_at);
  const lines = kitchen.data ? kitchenLines(f, kitchen.data, new Date()) : [];
  return (
    <div className="page">
      <Top back="/groceries" title="At home" />
      <Link className="card" to="/list" style={{ textDecoration: "none", color: "inherit" }}>
        <div className="row between">
          <h3>Shopping list</h3>
          <span className="go-link">Open</span>
        </div>
        <span className="line">{open.length ? `${open.length} to buy: ${open.slice(0, 4).map((r) => r.name.replace(/ \(.*\)$/, "")).join(", ")}${open.length > 4 ? "…" : ""}` : "Nothing to buy right now"}</span>
      </Link>

      <ZeptoCard f={f} />

      <div className="section-title">What Sorted knows so far</div>
      <p className="small muted">Filled in by itself from the list, Zepto, what {f.cook?.name ?? "your cook"} checked, and what was cooked. Every line says where it came from.</p>
      <div className="card">
        {lines.length ? (
          lines.map((l) => (
            <div key={l.key} className="kline">
              <div className="grow stack tight">
                <span className="name">{l.name}</span>
                <span className="small muted">{l.source}</span>
              </div>
              <span className={`tag ${l.status}`}>{TAG[l.status]}</span>
            </div>
          ))
        ) : (
          <p className="muted">{kitchen.isPending ? "Looking…" : kitchen.isError ? "Couldn't load this. Try again in a minute." : "Nothing yet. Pick a few meals and this fills in."}</p>
        )}
      </div>
      <FamilyNav />
    </div>
  );
}
