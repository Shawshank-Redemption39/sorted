// Checking the next day's meals: what Sorted suggested, with roughly how much to make for the
// number eating. Change a dish or the whole meal, or tap Looks good. Nothing is final until then
// (if nobody checks in time, the cook still gets the suggestion so the day is never empty).
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ErrorNote, Top } from "../components/ui";
import { Plate } from "../components/Plate";
import { useFacts } from "../lib/data";
import { dayLabel, dishWithAmounts, ingredientAmount, isCookDay, ist, mealsOfDay, neededBy, pronouns, type Ingredient, type Meal, type MealRow } from "../lib/engines";
import { useSession } from "../lib/session";
import { capital, useRun } from "./common";

const say = (i: Ingredient) => i.name.toLowerCase();

/** "Rajma: 1 cup rajma" becomes the amount part only: "1 cup rajma". */
function amountOf(m: MealRow, d: MealRow["dishes"][number], people: number): string | null {
  const line = dishWithAmounts(d, people, say);
  const i = line.indexOf(": ");
  return i > 0 ? line.slice(i + 2) : null;
}

export function Tomorrow() {
  const { date } = useParams() as { date: string };
  const { householdId } = useSession();
  const f = useFacts(householdId).data;
  const nav = useNavigate();
  const { run, error, busy } = useRun();
  if (!f) return <div className="page" />;
  const today = ist(new Date()).date;
  const cook = f.cook?.name ?? "your cook";
  const p = pronouns(f.cook?.gender);
  const meals = mealsOfDay(f, date).filter((m) => (f.schedule?.meals ?? ["lunch", "dinner"]).includes(m.meal));
  const suggested = meals.some((m) => m.suggested);
  const label = date === addOne(today) ? "Tomorrow" : dayLabel(date, today);

  return (
    <div className="page no-nav">
      <Top back="/" title={`${label}'s meals`} />
      <p className="muted">{suggested ? `Suggested by Sorted. Nothing is final until you check them.` : `You've checked these. ${capital(cook)} gets them on WhatsApp.`}</p>
      {meals.map((m) => {
        const people = m.people ?? f.household.eaters;
        return (
          <div key={m.meal} className="card">
            <div className="card-head">
              <span className="label">
                {capital(m.meal)} · for {people}
                {m.suggested ? " · Suggested" : ""}
              </span>
              <Link to={`/pick/${date}/${m.meal}`}>Change</Link>
            </div>
            {m.no_cooking ? (
              <p className="muted">No cooking.</p>
            ) : m.dishes.length ? (
              m.dishes.map((d) => {
                const amt = amountOf(m, d, people);
                return (
                  <div key={d.position} className="row tdish">
                    <Plate name={d.name} size={48} />
                    <div className="grow stack tight">
                      <span className="name">{capital(d.name)}</span>
                      {amt && <span className="small muted">About {amt}</span>}
                    </div>
                  </div>
                );
              })
            ) : (
              <Link className="btn secondary" to={`/pick/${date}/${m.meal}`}>
                Pick {m.meal}
              </Link>
            )}
          </div>
        );
      })}
      <p className="small muted">Amounts are rough, for the number eating. {capital(cook)} sees the same on WhatsApp.</p>
      <ErrorNote error={error} />
      <div className="bottom-bar">
        {suggested ? (
          <button className="btn" disabled={busy} onClick={async () => (await run("confirm_day", { p_household: f.household.id, p_date: date }, `${label} is set. ${capital(cook)} gets it when ${p.they} message${p.s}.`)) && nav(`/tomorrow/${date}/needs`, { replace: true })}>
            Looks good
          </button>
        ) : (
          <Link className="btn" to="/">
            Done
          </Link>
        )}
      </div>
    </div>
  );
}

function addOne(d: string): string {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + 1);
  return x.toISOString().slice(0, 10);
}

/** After Looks good: what the day's dishes need, going in the cart. "We have it" takes a thing out. */
export function TomorrowNeeds() {
  const { date } = useParams() as { date: string };
  const { householdId } = useSession();
  const f = useFacts(householdId).data;
  const nav = useNavigate();
  const { run, error, busy } = useRun();
  const [have, setHave] = useState<string[]>([]);
  if (!f) return <div className="page" />;
  const cook = f.cook?.name ?? "your cook";
  const meals = mealsOfDay(f, date).filter((m) => m.dishes.length && !m.no_cooking);
  const onList = new Set(f.list.filter((r) => !r.bought_at).map((r) => (r.item_id ?? r.name).toLowerCase()));
  const key = (i: Ingredient) => (i.item_id ?? i.name).toLowerCase();
  const rows = new Map<string, { i: Ingredient; meals: Meal[]; amount: string | null }>();
  for (const m of meals)
    for (const d of m.dishes)
      for (const i of d.ingredients) {
        if (onList.has(key(i))) continue;
        const r = rows.get(key(i));
        if (r) {
          if (!r.meals.includes(m.meal)) r.meals.push(m.meal);
        } else rows.set(key(i), { i, meals: [m.meal], amount: ingredientAmount(i, m.people ?? f.household.eaters, say, d.dish_id) });
      }
  const items = [...rows.values()];
  const keep = items.filter((r) => !have.includes(key(r.i)));
  const by = f.schedule && isCookDay(date, f.schedule) ? neededBy(date, f.schedule).toISOString() : null;
  const done = async () => {
    if (keep.length) {
      const ok = await run("add_for_day", { p_household: f.household.id, p_date: date, p_items: keep.map((r) => ({ item_id: r.i.item_id, name: r.i.name, for_meals: r.meals })), p_needed_by: by }, `${keep.length} added for ${date === addOne(ist(new Date()).date) ? "tomorrow" : "that day"}`);
      if (!ok) return;
    }
    nav(keep.length ? "/groceries" : "/", { replace: true });
  };
  return (
    <div className="page no-nav">
      <Top back={`/tomorrow/${date}`} title="Going in your cart" />
      <p className="muted">What these dishes need. Tap We have it on anything already in the kitchen. {capital(cook)} still checks on the next visit.</p>
      {items.length ? (
        <div className="card list">
          {items.map((r) => {
            const h = have.includes(key(r.i));
            return (
              <div key={key(r.i)} className={`item${h ? " off" : ""}`}>
                <span className="grow stack tight">
                  <span className="name">{capital(r.i.name)}</span>
                  {r.amount && <span className="sub">about {r.amount}</span>}
                </span>
                <button className={`btn sm ${h ? "secondary" : "ghost"}`} aria-pressed={h} onClick={() => setHave((x) => (h ? x.filter((k) => k !== key(r.i)) : [...x, key(r.i)]))}>
                  {h ? "Have it ✓" : "We have it"}
                </button>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="muted">Everything these dishes need is already on your list.</p>
      )}
      <ErrorNote error={error} />
      <div className="bottom-bar">
        <button className="btn" disabled={busy} onClick={done}>
          {keep.length ? `Done: add ${keep.length} to the cart` : "Done"}
        </button>
      </div>
    </div>
  );
}
