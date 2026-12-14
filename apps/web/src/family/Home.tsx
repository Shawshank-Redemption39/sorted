import { Link } from "react-router-dom";
import { BottomNav, LEVEL_LABEL } from "../components/ui";
import { useCookLinks, useItems, usePeople, useStock } from "../lib/data";
import { viewStock } from "../lib/engines";
import { useSession } from "../lib/session";

function greeting(): string {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

export function Home() {
  const { home, active, isAdmin } = useSession();
  const people = usePeople(home?.id);
  const cooks = useCookLinks(home?.id);
  const items = useItems();
  const stock = useStock(home?.id);
  if (!home || !active) return null;

  const waitingPeople = (people.data ?? []).filter((p) => p.status === "waiting").length;
  const waitingCooks = (cooks.data ?? []).filter((c) => c.status === "waiting").length;
  const activeCook = (cooks.data ?? []).find((c) => c.status === "active");
  const byId = new Map((items.data ?? []).map((i) => [i.id, i]));
  const now = new Date();
  const low = (stock.data ?? [])
    .map((r) => {
      const item = byId.get(r.item_id);
      return item ? { item, view: viewStock(r, item, now) } : null;
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x && (x.view.level === "out" || x.view.level === "running_out")))
    .slice(0, 6);

  return (
    <div className="page">
      <div className="stack tight" style={{ paddingTop: 8 }}>
        <span className="small muted" style={{ fontWeight: 700 }}>
          {home.name}
        </span>
        <h2>
          {greeting()}, {active.username}
        </h2>
      </div>

      {isAdmin && waitingPeople + waitingCooks > 0 && (
        <Link to="/settings" className="card warn" style={{ textDecoration: "none", color: "inherit" }}>
          <h3>
            {waitingPeople + waitingCooks} {waitingPeople + waitingCooks === 1 ? "person is" : "people are"} waiting to join
          </h3>
          <p className="small">Tap to approve them in Settings.</p>
        </Link>
      )}

      <div className="card green">
        <h3>Today's meals</h3>
        <p className="small">
          Meal suggestions and the menu your cook gets on WhatsApp are coming in the next update.
          {activeCook ? ` ${activeCook.cook?.name} is connected.` : " Invite your cook from Settings so she's ready."}
        </p>
      </div>

      <div className="card">
        <div className="row between">
          <h3>Running low</h3>
          <Link to="/kitchen" className="small" style={{ fontWeight: 700 }}>
            Kitchen ›
          </Link>
        </div>
        {low.length === 0 ? (
          <p className="small muted">{(stock.data ?? []).length ? "Nothing is running low." : "Add what's in your kitchen to see what's running low."}</p>
        ) : (
          <div className="wrap">
            {low.map(({ item, view }) => (
              <span key={item.id} className={`pill ${view.level}`}>
                {item.name} · {LEVEL_LABEL[view.level]}
              </span>
            ))}
          </div>
        )}
      </div>
      <BottomNav />
    </div>
  );
}
