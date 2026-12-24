// Kitchen: "What's in stock?" What Sorted can honestly say is at home, with where it heard it, as a
// grid of ingredient dishes: sorted, or not sorted (what ran out is greyed). Nothing to count or keep
// up. The Zepto line opens the cart Sorted fills from the list; the pill opens the shopping list.
import { Link } from "react-router-dom";
import { Top } from "../components/ui";
import { Ing } from "../components/Plate";
import { Dock } from "../components/Cutout";
import { useFacts } from "../lib/data";
import { kitchenLines, type KitchenStatus } from "../lib/engines";
import { useSession } from "../lib/session";
import { FamilyNav } from "./common";
import { ZeptoCard } from "./Zepto";
import { ListCircle } from "./List";
import "./shop.css";

const TAG: Record<KitchenStatus, { word: string; cls: "ok" | "no" }> = {
  have: { word: "Sorted", cls: "ok" },
  low: { word: "Running low", cls: "no" },
  needed: { word: "Not sorted", cls: "no" },
  out: { word: "Ran out", cls: "no" },
};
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
  const cook = f.cook?.name ?? "your cook";
  const sorted = lines.filter((l) => l.status === "have").length;
  return (
    <div className="page shop-page">
      <Top back="/settings" right={<ListCircle count={toBuy.length || undefined} />} />
      <header className="shop-head">
        <h1 className="hl-big">What's in stock?</h1>
        <p className="hl-sub">
          {lines.length ? (
            <>
              <b>
                {sorted} sorted · {lines.length - sorted} not
              </b>
              . Filled in by itself from the list, what {cook} checked, and what was cooked.
            </>
          ) : (
            <>Filled in by itself from the list, what {cook} checked, and what was cooked. Nothing to count.</>
          )}
        </p>
      </header>

      <ZeptoCard f={f} />

      {lines.length ? (
        <section className="stack">
          <div className="section-title">What Sorted knows so far</div>
          <div className="ing-grid">
            {lines.slice(0, 40).map((l) => (
              <div key={l.key} className={`dish-cell${l.status === "out" ? " out" : ""}`}>
                <Ing id={l.key} name={plain(l.name)} size={64} />
                <b>{plain(l.name)}</b>
                <span className={`st ${TAG[l.status].cls}`}>{TAG[l.status].word}</span>
                <small>{l.source}</small>
              </div>
            ))}
          </div>
        </section>
      ) : (
        <section className="stack">
          <h3>Nothing yet</h3>
          <p className="muted">Pick a few meals and this fills in by itself, from what {cook} checks and what gets cooked.</p>
          <Link className="btn secondary" to="/pick">
            Pick food
          </Link>
        </section>
      )}
      <Dock>
        <Link className="btn" to="/list">
          {open.length ? `Shopping list · ${toBuy.length ? `${toBuy.length} to buy` : "nothing left to buy"}` : "Open the shopping list"}
        </Link>
        {onZepto > 0 && <span className="dock-hint">{onZepto} on Zepto already</span>}
      </Dock>
      <FamilyNav />
    </div>
  );
}
