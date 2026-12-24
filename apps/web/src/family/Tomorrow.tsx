// "Approve {Day}?": the last step after picking (or the short way, approving Sorted's idea as it
// is). The day's meals with roughly how much to make, and one Approve. Picking never approves;
// nothing is final until this tap (if nobody approves in time, the cook still gets the food).
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { flash } from "../components/Flash";
import { ErrorNote, Top } from "../components/ui";
import { Plate } from "../components/Plate";
import { useFacts } from "../lib/data";
import { checkDeadline, cookCanCheck, dayLabel, dayName, needsApproval, dishWithAmounts, ingredientAmount, isCookDay, ist, mealsOfDay, neededBy, planDays, pronouns, whenLabel, type HomeFacts, type Ingredient, type Meal, type MealRow } from "../lib/engines";
import { useTrail } from "../lib/back";
import { useSession } from "../lib/session";
import { capital, useRun } from "./common";

const say = (i: Ingredient) => i.name.toLowerCase();

/** "Rajma: 1 cup rajma" becomes the amount part only: "1 cup rajma". */
export function amountOf(m: MealRow, d: MealRow["dishes"][number], people: number): string | null {
  const line = dishWithAmounts(d, people, say);
  const i = line.indexOf(": ");
  return i > 0 ? line.slice(i + 2) : null;
}

/** The days still waiting for an Approve, in order (two on the first day, then one). */
function openDays(f: HomeFacts, now = new Date()): string[] {
  return planDays(f, now).filter((d) => f.meals.some((m) => m.date === d && needsApproval(m)));
}

export function Tomorrow() {
  const { date } = useParams() as { date: string };
  const { householdId } = useSession();
  const f = useFacts(householdId).data;
  const trail = useTrail();
  const { run, error, busy } = useRun();
  if (!f) return <div className="page" />;
  const today = ist(new Date()).date;
  const cook = f.cook?.name ?? "your cook";
  const p = pronouns(f.cook?.gender);
  const meals = mealsOfDay(f, date).filter((m) => (f.schedule?.meals ?? ["lunch", "dinner"]).includes(m.meal));
  const suggested = meals.some(needsApproval);
  const approved = meals.some((m) => m.approved_by_id && m.dishes.length && !m.no_cooking);
  const noFood = meals.every((m) => m.no_cooking);
  const day = dayName(date);
  const label = date === addOne(today) ? "Tomorrow" : dayLabel(date, today);
  const open = openDays(f);
  const step = open.length > 1 && open.includes(date) ? `Day ${open.indexOf(date) + 1} of ${open.length} · ` : "";
  const hers = cookCanCheck(f, date, new Date());
  const deadline = f.schedule ? checkDeadline(date, f.schedule) : null;

  return (
    <div className="page no-nav">
      <Top back title={suggested ? `Approve ${day}?` : `${label}'s meals`} />
      <p className="muted">
        {step}
        {suggested ? `Nothing is final until someone approves. After that, only the person who approved can change it; others ask them.` : approved ? `Approved. ${capital(cook)} gets these on WhatsApp.` : noFood ? "No cooking, so there is nothing to approve." : "Nothing is waiting for an approval."}
      </p>
      {suggested && (
        <p className="small note">
          {hers && deadline
            ? `${capital(cook)} checks what these need on ${whenLabel(deadline)} and tells Sorted what's missing. You OK it and it goes in your Zepto cart.`
            : `${capital(cook)} has no visit before ${label === "Tomorrow" ? "tomorrow" : label}, so after this you tick what's already at home and the rest goes in your cart.`}
        </p>
      )}
      {meals.map((m) => {
        const people = m.people ?? f.household.eaters;
        return (
          <div key={m.meal} className="card">
            <div className="card-head">
              <span className="label">
                {capital(m.meal)} · for {people}
                {m.approved_by ? ` · approved by ${capital(m.approved_by)}` : m.suggested ? " · Sorted's idea" : m.picked_by && m.dishes.length ? ` · picked by ${capital(m.picked_by)}` : ""}
              </span>
              <Link to={`/pick/${date}/${m.meal}`} state={{ ...trail.next, fromApprove: true }}>
                Change
              </Link>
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
              <Link className="btn secondary" to={`/pick/${date}/${m.meal}`} state={{ ...trail.next, fromApprove: true }}>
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
          <button
            className="btn"
            disabled={busy}
            onClick={async () => {
              const toast = hers && deadline ? `${day} approved. ${capital(cook)} checks it on ${whenLabel(deadline)}.` : `${day} approved. ${capital(cook)} gets it when ${p.they} message${p.s}.`;
              if (!(await run("confirm_day", { p_household: f.household.id, p_date: date }))) return;
              // A day the cook checks needs nothing more now: what the cook says is missing comes to Today.
              if (!hers) return trail.swapTo(`/tomorrow/${date}/needs`);
              flash(toast);
              trail.finish();
            }}
          >
            Approve {day}
          </button>
        ) : null}
        {suggested ? (
          <Link className="btn ghost" to={`/pick/${date}/${meals[0]?.meal ?? "lunch"}?flow=1`} state={trail.next}>
            {meals.some((m) => m.suggested) ? "Pick instead" : "Change a meal"}
          </Link>
        ) : (
          <button className="btn" onClick={() => trail.finish()}>
            Done
          </button>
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

/** After Looks good: what the day's dishes need, going in the cart. "Have" takes a thing out; the
 *  same Have and Need words as the ingredient check, so one choice reads one way everywhere. */
export function TomorrowNeeds() {
  const { date } = useParams() as { date: string };
  const { householdId } = useSession();
  const f = useFacts(householdId).data;
  const trail = useTrail();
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
  const yoursToCheck = !cookCanCheck(f, date, new Date());
  const done = async () => {
    const items = keep.map((r) => ({ item_id: r.i.item_id, name: r.i.name, for_meals: r.meals }));
    const added = `${keep.length} added to your list for ${date === addOne(ist(new Date()).date) ? "tomorrow" : "that day"}`;
    // With no visit before the day, this list is the day's check: the meals count as checked by the family.
    if (yoursToCheck) {
      if (!(await run("family_check", { p_household: f.household.id, p_date: date, p_missing: items.map((x) => ({ ...x, status: "out" })), p_needed_by: by }))) return;
    } else if (keep.length) {
      if (!(await run("add_for_day", { p_household: f.household.id, p_date: date, p_items: items, p_needed_by: by }))) return;
    }
    flash(keep.length ? added : `${capital(dayName(date))} is approved. Everything is at home.`);
    trail.finish();
  };
  return (
    <div className="page no-nav">
      <Top back title="Going in your cart" />
      <p className="muted">
        What these dishes need. Tap Have on anything already in the kitchen.{" "}
        {yoursToCheck ? `${capital(cook)} has no visit before then, so this is the check.` : `${capital(cook)} still checks on the next visit.`}
      </p>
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
                <div className="toggle2" role="group" aria-label={r.i.name}>
                  <button className={`have${h ? " on" : ""}`} aria-pressed={h} onClick={() => setHave((x) => (h ? x : [...x, key(r.i)]))}>
                    Have
                  </button>
                  <button className={`need${!h ? " on" : ""}`} aria-pressed={!h} onClick={() => setHave((x) => x.filter((k) => k !== key(r.i)))}>
                    Need
                  </button>
                </div>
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
