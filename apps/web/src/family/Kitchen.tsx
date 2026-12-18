// Kitchen: what's to buy, and what Sorted can honestly say is at home, with where it heard it.
// Nothing to count or keep up. Ordering from Zepto will sit in the marked place below (part 3).
import { Link } from "react-router-dom";
import { Top } from "../components/ui";
import { useFacts } from "../lib/data";
import { kitchenLines, type HomeFacts, type KitchenStatus } from "../lib/engines";
import { useSession } from "../lib/session";
import { FamilyNav } from "./common";

const TAG: Record<KitchenStatus, string> = { out: "Ran out", low: "Low", needed: "Needed", have: "Have" };

export function Kitchen() {
  const { householdId } = useSession();
  const f = useFacts(householdId).data;
  if (!f) return <div className="page" />;
  const open = f.list.filter((r) => !r.bought_at);
  const lines = kitchenLines(f, new Date());
  return (
    <div className="page">
      <Top title="Kitchen" />
      <Link className="card" to="/list" style={{ textDecoration: "none", color: "inherit" }}>
        <div className="row between">
          <h3>Shopping list</h3>
          <span className="go-link">Open</span>
        </div>
        <span className="line">{open.length ? `${open.length} to buy: ${open.slice(0, 4).map((r) => r.name.replace(/ \(.*\)$/, "")).join(", ")}${open.length > 4 ? "…" : ""}` : "Nothing to buy right now"}</span>
      </Link>

      <OrderSlot facts={f} />

      <div className="section-title">What Sorted knows so far</div>
      <p className="small muted">Filled in by itself from the list, what {f.cook?.name ?? "your cook"} checked, and what was cooked. Every line says where it came from.</p>
      <div className="card">
        {lines.length ? (
          lines.slice(0, 40).map((l) => (
            <div key={l.key} className="kline">
              <div className="grow stack tight">
                <span className="name">{l.name}</span>
                <span className="small muted">{l.source}</span>
              </div>
              <span className={`tag ${l.status}`}>{TAG[l.status]}</span>
            </div>
          ))
        ) : (
          <p className="muted">Nothing yet. Pick a few meals and this fills in.</p>
        )}
      </div>
      <FamilyNav />
    </div>
  );
}

/**
 * The place for ordering groceries (Zepto, part 3). It shows nothing until ordering is built:
 * the cart card ("5 items in your Zepto cart, ₹410, here by 8 am") goes here, fed by the list above.
 */
function OrderSlot(_: { facts: HomeFacts }) {
  return null;
}
