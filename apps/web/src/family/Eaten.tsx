// What we ate: calories a day per person over the last 7 days, and protein, carbs, fat and
// vegetables against a day's need. Every number is an estimate from Sorted's recipes and how
// many people ate, and the screen says so. Only meals planned in Sorted count.
import { Link } from "react-router-dom";
import { Top } from "../components/ui";
import { useFacts } from "../lib/data";
import { DAY_NEEDS, addDays, average, eatenDays, ist, shortDay, type EatenMeal } from "../lib/engines";
import { pastPlates, useFood, useMealsBetween } from "../lib/food";
import { useSession } from "../lib/session";
import { FamilyNav } from "./common";

/** Lunch and dinner together are about two thirds of a day's food (ICMR-NIN meal pattern). */
const SHARE: Record<string, number> = { breakfast: 0.25, lunch: 0.35, dinner: 0.3 };

export function Eaten() {
  const { householdId } = useSession();
  const f = useFacts(householdId).data;
  const today = ist(new Date()).date;
  const from = addDays(today, -6);
  const food = useFood(householdId).data;
  const past = useMealsBetween(householdId, from, today).data;
  if (!f || !food || !past) return <div className="page" />;

  const people = f.household.eaters;
  const eaten = past.filter((m) => m.dishes.length && (m.date < today || m.cooked));
  const meals: EatenMeal[] = eaten.map((m) => ({ date: m.date, meal: m.meal, people, plates: pastPlates(food, m, people) }));
  const days = eatenDays(meals);
  const avg = average(days);
  const mealKinds = ["breakfast", "lunch", "dinner"].filter((k) => eaten.some((m) => m.meal === k));
  const share = mealKinds.reduce((s, k) => s + (SHARE[k] ?? 0.3), 0) || 0.65;
  const need = { kcal: Math.round((DAY_NEEDS.kcal * share) / 50) * 50, protein: Math.round(DAY_NEEDS.protein * share), carbs: Math.round(DAY_NEEDS.carbs * share), fat: Math.round(DAY_NEEDS.fat * share) };
  const lowProtein = days.filter((d) => d.protein < need.protein * 0.8).length;
  const veg = new Set<string>();
  for (const m of meals) for (const p of m.plates) for (const l of p.lines) if (food.items.get(l.item_id)?.shelf === "vegetables" && l.role === "main") veg.add(l.item_id);
  const week = Array.from({ length: 7 }, (_, i) => addDays(from, i));
  const top = Math.max(need.kcal * 1.25, ...days.map((d) => d.kcal));
  const which = mealKinds.length ? mealKinds.map((k) => k).join(" and ") : "lunch and dinner";

  return (
    <div className="page">
      <Top back="/" title="What we ate" />
      {!days.length ? (
        <div className="card">
          <h3>Nothing to add up yet</h3>
          <span className="small muted">Once meals planned in Sorted are eaten, this shows calories and protein per person for the last 7 days.</span>
        </div>
      ) : (
        <>
          <div className="card">
            <span className="label">Calories a day, per person · last 7 days</span>
            <div className="row" style={{ alignItems: "baseline", gap: 8 }}>
              <span className="amount">{avg!.kcal.toLocaleString("en-IN")}</span>
              <span className="small muted">
                average from {which}, goal {need.kcal.toLocaleString("en-IN")}
              </span>
            </div>
            <div className="bars" role="img" aria-label={`Calories per person each day; goal ${need.kcal}`}>
              <div className="goal" style={{ bottom: `${(need.kcal / top) * 100}%` }}>
                <span>Goal</span>
              </div>
              {week.map((d) => {
                const day = days.find((x) => x.date === d);
                return (
                  <div key={d} className="bar-col">
                    <div className={`bar${d === today ? " today" : ""}`} style={{ height: `${day ? Math.max(4, (day.kcal / top) * 100) : 0}%` }} title={day ? `${day.kcal} kcal` : "nothing planned"} />
                    <span className="small muted">{shortDay(d)}</span>
                  </div>
                );
              })}
            </div>
            <span className="small muted">Days with no meal in Sorted show no bar.</span>
          </div>

          <div className="card">
            <span className="label">Balance this week, per person a day</span>
            <Balance name="Protein" value={avg!.protein} need={need.protein} unit="g" warn={lowProtein >= 3 ? `Low on ${lowProtein} days` : null} />
            <Balance name="Carbs" value={avg!.carbs} need={need.carbs} unit="g" />
            <Balance name="Fat" value={avg!.fat} need={need.fat} unit="g" />
            <Balance name="Vegetables" value={veg.size} need={12} unit="kinds" week />
          </div>

          {lowProtein >= 3 && (
            <div className="card tip">
              <h3>Protein was low on {lowProtein} days</h3>
              <span className="small">Dal, paneer, chana, rajma or eggs at dinner would fix most of it.</span>
              <Link className="btn" to="/pick">
                Pick a protein dish
              </Link>
            </div>
          )}
        </>
      )}
      <p className="small muted">
        Estimates from each dish's recipe and {people} people eating, using Indian food tables (IFCT 2017, ICMR-NIN). Only meals planned in Sorted count, so breakfast and snacks
        outside it are not in these numbers. Goals are the share of a moderately active adult's day (ICMR-NIN 2020) for {which}.
      </p>
      <FamilyNav />
    </div>
  );
}

function Balance({ name, value, need, unit, warn, week }: { name: string; value: number; need: number; unit: string; warn?: string | null; week?: boolean }) {
  const pct = Math.min(100, (value / need) * 100);
  return (
    <div className="balance">
      <div className="row between">
        <b>{name}</b>
        <span className="small">
          <b>
            {value} {unit === "kinds" ? "kinds" : unit}
          </b>{" "}
          of {need} {unit === "kinds" ? "kinds" : unit} {week ? "a week" : "a day"}
        </span>
      </div>
      <div className="meter">
        <i className={warn ? "low" : ""} style={{ width: `${pct}%` }} />
      </div>
      {warn && <span className="small warn-line">{warn}</span>}
    </div>
  );
}
