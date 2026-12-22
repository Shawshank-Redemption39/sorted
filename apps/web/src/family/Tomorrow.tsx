// "Approve {Day}?": the last step after picking (or the short way, approving Sorted's idea as it
// is). The day's meals with roughly how much to make, and one Approve. Picking never approves;
// nothing is final until this tap (if nobody approves in time, the cook still gets the food).
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ErrorNote, Top, flash } from "../components/ui";
import "./more.css";
import { Ing, Plate } from "../components/Plate";
import { useFacts } from "../lib/data";
import { checkDeadline, cookCanCheck, dayLabel, dayName, needsApproval, dishWithAmounts, ingredientAmount, isCookDay, ist, mealsOfDay, neededBy, planDays, pronouns, whenLabel, type HomeFacts, type Ingredient, type Meal, type MealRow } from "../lib/engines";
import { useSession } from "../lib/session";
import { useZepto } from "../lib/zepto";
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
  const nav = useNavigate();
  const { run, error, busy } = useRun();
  const z = useZepto(householdId).data;
  if (!f) return <div className="page" />;
  const today = ist(new Date()).date;
  const goesTo = z?.connected && !z.needs_signin ? "your Zepto cart" : "your list";
  const cook = f.cook?.name ?? "your cook";
  const p = pronouns(f.cook?.gender);
  const meals = mealsOfDay(f, date).filter((m) => (f.schedule?.meals ?? ["lunch", "dinner"]).includes(m.meal));
  const suggested = meals.some(needsApproval);
  // Nothing on any meal yet: there is nothing to approve, so the way on is to pick.
  const empty = !meals.some((m) => m.dishes.length || m.no_cooking);
  const onWa = Boolean(f.cook?.phone);
  const day = dayName(date);
  const label = dayLabel(date, today);
  const open = openDays(f);
  const step = open.length > 1 && open.includes(date) ? `Day ${open.indexOf(date) + 1} of ${open.length} · ` : "";
  const hers = cookCanCheck(f, date, new Date());
  const deadline = f.schedule ? checkDeadline(date, f.schedule) : null;

  return (
    <div className="page no-nav">
      <Top back="/" title={suggested ? `Approve ${day}?` : `${label}'s meals`} />
      <p className="muted">
        {step}
        {empty
          ? `Nothing is picked for ${label} yet. Pick each meal, then approve the day.`
          : suggested
            ? `Nothing is final until someone approves. After that, only the person who approved can change it; others ask them.`
            : onWa
              ? `Approved. ${capital(cook)} gets these on WhatsApp.`
              : `Approved. ${capital(cook)} isn't on Sorted's WhatsApp yet, so share the menu yourself.`}
      </p>
      {suggested && (
        <p className="small note">
          {hers && deadline
            ? `${capital(cook)} checks what these need on ${whenLabel(deadline)} and tells Sorted what's missing. You OK it and it goes in ${goesTo}.`
            : onWa
              ? `${capital(cook)} has no visit before ${label}, so after this you tick what's already at home and the rest goes in ${goesTo}.`
              : `${capital(cook)} isn't on Sorted's WhatsApp yet, so after this you tick what's already at home and the rest goes in ${goesTo}.`}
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
              <Link to={`/pick/${date}/${m.meal}`}>Change</Link>
            </div>
            {m.no_cooking ? (
              <p className="muted">No cooking.</p>
            ) : m.dishes.length ? (
              <>
                <div className="meal-hero" aria-hidden="true">
                  {m.dishes.slice(0, 3).map((d, i) => (
                    <span key={d.position} className="mh-plate" style={{ zIndex: 3 - i }}>
                      <Plate name={d.name} size={m.dishes.length > 1 ? 96 : 120} />
                    </span>
                  ))}
                </div>
                {m.dishes.map((d) => {
                  const amt = amountOf(m, d, people);
                  return (
                    <div key={d.position} className="tdish stack tight">
                      <span className="name">{capital(d.name)}</span>
                      {amt && <span className="small muted">About {amt}</span>}
                    </div>
                  );
                })}
              </>
            ) : (
              <Link className="btn secondary" to={`/pick/${date}/${m.meal}`}>
                Pick {m.meal}
              </Link>
            )}
          </div>
        );
      })}
      {!empty && <p className="small muted">Amounts are rough, for the number eating.{onWa ? ` ${capital(cook)} sees the same on WhatsApp.` : ""}</p>}
      <ErrorNote error={error} />
      <div className="bottom-bar">
        {suggested ? (
          <button
            className="btn"
            disabled={busy}
            onClick={async () => {
              const toast = hers && deadline ? `${day} approved. ${capital(cook)} checks it on ${whenLabel(deadline)}.` : onWa ? `${day} approved. ${capital(cook)} gets it when ${p.they} message${p.s}.` : `${day} approved. Now tick what's at home.`;
              if (!(await run("confirm_day", { p_household: f.household.id, p_date: date }))) return;
              flash(toast);
              // A day the cook checks needs nothing more now: what the cook says is missing comes to Today.
              nav(hers ? "/" : `/tomorrow/${date}/needs`, { replace: true });
            }}
          >
            Approve {day}
          </button>
        ) : null}
        {empty ? (
          <Link className="btn" to={`/pick/${date}/${meals[0]?.meal ?? "lunch"}?flow=1`}>
            Pick {label}'s food
          </Link>
        ) : suggested ? (
          <Link className="btn ghost" to={`/pick/${date}/${meals[0]?.meal ?? "lunch"}?flow=1`}>
            {meals.some((m) => m.suggested) ? "Pick instead" : "Change a meal"}
          </Link>
        ) : (
          <Link className="btn" to="/">
            Done
          </Link>
        )}
      </div>
    </div>
  );
}

/** After Looks good: what the day's dishes need, going in the cart. "We have it" takes a thing out. */
export function TomorrowNeeds() {
  const { date } = useParams() as { date: string };
  const { householdId } = useSession();
  const f = useFacts(householdId).data;
  const nav = useNavigate();
  const { run, error, busy } = useRun();
  const [have, setHave] = useState<string[]>([]);
  const z = useZepto(householdId).data;
  if (!f) return <div className="page" />;
  const cook = f.cook?.name ?? "your cook";
  // With Zepto connected the list goes into the Zepto cart; without it, it is the shopping list.
  const cart = Boolean(z?.connected && !z.needs_signin);
  const where = cart ? "cart" : "list";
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
    const added = `${keep.length} added to your ${where} for ${dayLabel(date, ist(new Date()).date)}`;
    // With no visit before the day, this list is the day's check: the meals count as checked by the family.
    if (yoursToCheck) {
      if (!(await run("family_check", { p_household: f.household.id, p_date: date, p_missing: items.map((x) => ({ ...x, status: "out" })), p_needed_by: by }))) return;
      flash(keep.length ? added : "Everything is at home");
    } else if (keep.length) {
      if (!(await run("add_for_day", { p_household: f.household.id, p_date: date, p_items: items, p_needed_by: by }))) return;
      flash(added);
    }
    // On day 1 the second day is still to pick: back to Today, which shows it next.
    nav(openDays(f).some((d) => d > date) || !keep.length ? "/" : "/groceries", { replace: true });
  };
  return (
    <div className="page no-nav">
      <Top back={`/tomorrow/${date}`} title={cart ? "Going in your cart" : "Going on your list"} />
      <p className="muted">
        What these dishes need. Tap We have it on anything already in the kitchen.{" "}
        {!yoursToCheck ? `${capital(cook)} still checks on the next visit.` : f.cook?.phone ? `${capital(cook)} has no visit before then, so this is the check.` : `${capital(cook)} isn't on Sorted's WhatsApp yet, so this is the check.`}
      </p>
      {items.length ? (
        <div className="card list">
          {items.map((r) => {
            const h = have.includes(key(r.i));
            return (
              <div key={key(r.i)} className={`item check-row${h ? " off" : ""}`}>
                <Ing id={r.i.item_id} name={r.i.name} size={36} />
                <span className="grow stack tight">
                  <span className="name">{capital(r.i.name)}</span>
                  {r.amount && <span className="sub">about {r.amount}</span>}
                </span>
                <button className={`btn sm have-btn${h ? " on" : " secondary"}`} aria-pressed={h} onClick={() => setHave((x) => (h ? x.filter((k) => k !== key(r.i)) : [...x, key(r.i)]))}>
                  {h ? "Have it ✓" : "We have it"}
                </button>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="card approved">
          <span className="tick" aria-hidden="true">✓</span>
          <span>Everything these dishes need is already on your list. Tap Done.</span>
        </div>
      )}
      <ErrorNote error={error} />
      <div className="bottom-bar">
        <button className="btn" disabled={busy} onClick={done}>
          {keep.length ? `Done: add ${keep.length} to the ${where}` : "Done"}
        </button>
      </div>
    </div>
  );
}
