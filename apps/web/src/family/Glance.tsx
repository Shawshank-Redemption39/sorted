// Today, "This week at a glance": calories a day per person with a small chart and protein,
// and this week's food spend against the budget. Each half opens its full screen.
import { Link } from "react-router-dom";
import { addDays, ist, shortDay, weekStart, type HomeFacts } from "../lib/engines";
import { nutritionSummary, rupees, useFood, useFoodBudget, useMealsBetween, weekSpend } from "../lib/food";

export function Glance({ f }: { f: HomeFacts }) {
  const today = ist(new Date()).date;
  const start = weekStart(today);
  const from = addDays(today, -6) < start ? addDays(today, -6) : start;
  const food = useFood(f.household.id).data;
  const meals = useMealsBetween(f.household.id, from, addDays(start, 6)).data;
  const budget = useFoodBudget(f.household.id).data ?? null;
  if (!food || !meals) return null;
  const people = f.household.eaters;
  const n = nutritionSummary(food, meals, people, today);
  const s = weekSpend(food, meals.filter((m) => m.date >= start), people, today);
  // Nothing real to show in the first week: no "about ₹0" cards. They appear once meals are cooked.
  if (!s.cooked) return null;
  const top = Math.max(n.need.kcal * 1.25, ...n.days.map((d) => d.kcal));
  const pct = budget ? Math.min(100, (s.done.rupees / budget) * 100) : 0;
  const plannedPct = budget ? Math.min(100 - pct, (s.planned.rupees / budget) * 100) : 0;

  return (
    <>
      <div className="section-title">This week at a glance</div>
      <Link className="card link-card" to="/eat">
        <div className="row between">
          <span className="label">Food · per person a day</span>
          <span className="go-link">Details ›</span>
        </div>
        {n.avg ? (
          <>
            <div className="glance-row">
              <div className="stack tight">
                <span className="amount">{n.avg.kcal.toLocaleString("en-IN")}</span>
                <span className="small muted">kcal a day, goal {n.need.kcal.toLocaleString("en-IN")}</span>
              </div>
              <div className="mini-bars" aria-hidden>
                <div className="goal" style={{ bottom: `${(n.need.kcal / top) * 100}%` }} />
                {n.week.map((d) => {
                  const day = n.days.find((x) => x.date === d);
                  return (
                    <div key={d} className="bar-col">
                      <div className="bar" style={{ height: `${day ? Math.max(5, (day.kcal / top) * 100) : 0}%` }} />
                      <span>{shortDay(d)[0]}</span>
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="balance">
              <div className="row between">
                <b>Protein</b>
                <span className="small">
                  <b>{n.avg.protein} g</b> of {n.need.protein} g a day
                </span>
              </div>
              <div className="meter">
                <i className={n.lowProtein >= 3 ? "low" : ""} style={{ width: `${Math.min(100, (n.avg.protein / n.need.protein) * 100)}%` }} />
              </div>
              {n.lowProtein >= 3 && <span className="small warn-line">Low on {n.lowProtein} of the last 7 days</span>}
            </div>
            <span className="small muted">Estimated from each dish's recipe and India's food tables, for the {n.which} planned in Sorted.</span>
          </>
        ) : (
          <span className="small muted">After a few meals planned in Sorted are eaten, calories and protein per person show here.</span>
        )}
      </Link>

      <Link className="card link-card" to="/money">
        <div className="row between">
          <span className="label">Food spend this week</span>
          <span className="go-link">Details ›</span>
        </div>
        <div className="row" style={{ alignItems: "baseline", gap: 8 }}>
          <span className="amount">about {rupees(s.done.rupees)}</span>
          <span className="small muted">{budget ? `of ${rupees(budget)} budget` : "no budget set yet"}</span>
        </div>
        {budget ? (
          <div className="budget-bar">
            <i className={s.done.rupees > budget ? "over" : ""} style={{ width: `${pct}%` }} />
            <i style={{ width: `${plannedPct}%`, background: "var(--peach)" }} />
          </div>
        ) : null}
        <span className="small muted">
          {s.cooked} {s.cooked === 1 ? "meal" : "meals"} cooked{s.planned.rupees ? ` · about ${rupees(s.planned.rupees)} more planned` : ""}. Estimated from recipes and prices.
        </span>
      </Link>
    </>
  );
}
