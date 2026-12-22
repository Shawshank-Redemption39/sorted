// Kitchen: what's to buy, and what Sorted can honestly say is at home, with where it heard it.
// Nothing to count or keep up. The Zepto card opens the cart Sorted fills from the list.
import { Link } from "react-router-dom";
import { Top } from "../components/ui";
import { Ing } from "../components/Plate";
import { useFacts } from "../lib/data";
import { kitchenLines, type KitchenStatus } from "../lib/engines";
import { useSession } from "../lib/session";
import { FamilyNav } from "./common";
import { ZeptoCard } from "./Zepto";

const TAG: Record<KitchenStatus, string> = { out: "Ran out", low: "Low", needed: "Needed", have: "Have" };
const plain = (name: string) => name.replace(/ \(.*\)$/, "");

export function Kitchen() {
  const { householdId } = useSession();
  const f = useFacts(householdId).data;
  if (!f) return <div className="page" />;
  const open = f.list.filter((r) => !r.bought_at);
  // Counted as the Groceries tab counts it: in the Zepto cart or an unpaid order is not "to buy" any more.
  const toBuy = open.filter((r) => !r.in_cart && !r.ordered);
  const onZepto = open.length - toBuy.length;
  const lines = kitchenLines(f, new Date());
  return (
    <div className="page">
      <Top back={true} title="Kitchen" />
      <Link className="card link-card" to="/list">
        <div className="row between">
          <h3>Shopping list</h3>
          <span className="go-link">Open</span>
        </div>
        {open.length ? (
          <div className="row" style={{ gap: 6 }}>
            {open.slice(0, 5).map((r) => (
              <Ing key={r.id} id={r.item_id} name={plain(r.name)} size={34} />
            ))}
            <span className="line" style={{ marginLeft: 6 }}>
              {[toBuy.length ? `${toBuy.length} to buy` : "Nothing left to buy", onZepto ? `${onZepto} on Zepto` : ""].filter(Boolean).join(" · ")}
            </span>
          </div>
        ) : (
          <span className="line">Nothing to buy right now</span>
        )}
      </Link>

      <ZeptoCard f={f} />

      <div className="section-title">What Sorted knows so far</div>
      <p className="small muted">Filled in by itself from the list, what {f.cook?.name ?? "your cook"} checked, and what was cooked. Every line says where it came from.</p>
      {lines.length ? (
        <div className="card list">
          {lines.slice(0, 40).map((l) => (
            <div key={l.key} className="kline" style={{ alignItems: "center" }}>
              <Ing id={l.key} name={plain(l.name)} size={34} />
              <div className="grow stack tight">
                <span className="name">{plain(l.name)}</span>
                <span className="small muted">{l.source}</span>
              </div>
              <span className={`tag ${l.status}`}>{TAG[l.status]}</span>
            </div>
          ))}
        </div>
      ) : (
        <div className="card">
          <h3>Nothing yet</h3>
          <p className="muted">Pick a few meals and this fills in by itself, from what {f.cook?.name ?? "your cook"} checks and what gets cooked.</p>
          <Link className="btn sm secondary" style={{ alignSelf: "flex-start" }} to="/pick">
            Pick food
          </Link>
        </div>
      )}
      <FamilyNav />
    </div>
  );
}
