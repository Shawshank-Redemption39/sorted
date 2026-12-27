// "Approve {Day}?": the last step after picking (or the short way, approving Sorted's idea as it
// is). The day's meals, one tap to everything they need, and one Approve. Picking never approves;
// nothing is final until this tap (if nobody approves in time, the cook still gets the food).
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { flash } from "../components/Flash";
import { ErrorNote, Sheet, Top } from "../components/ui";
import { Sign } from "../components/Sign";
import { Plate } from "../components/Plate";
import { useFacts } from "../lib/data";
import { checkDeadline, cookCanCheck, dayIngredients, dayLabel, dayName, needsApproval, isCookDay, ist, mealsOfDay, neededBy, peopleFor, planDays, pronouns, type HomeFacts, type Ingredient, type MealRow } from "../lib/engines";
import { useTrail } from "../lib/back";
import { useSession } from "../lib/session";
import { capital, useRun } from "./common";

/** The days still waiting for an Approve, in order (two on the first day, then one). */
function openDays(f: HomeFacts, now = new Date()): string[] {
  return planDays(f, now).filter((d) => f.meals.some((m) => m.date === d && needsApproval(m)));
}

/** Everything these meals need, for the people eating each. */
const needsOf = (f: HomeFacts, meals: MealRow[]) => dayIngredients(meals.filter((m) => !m.no_cooking).map((m) => ({ meal: m.meal, dishes: m.dishes, people: peopleFor(f, m) })));

export function Tomorrow() {
  const { date } = useParams() as { date: string };
  const { householdId } = useSession();
  const f = useFacts(householdId).data;
  const trail = useTrail();
  const { run, error, busy } = useRun();
  const [list, setList] = useState(false);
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
  const step = open.length > 1 && open.includes(date) ? `Day ${open.indexOf(date) + 1} of ${open.length}` : "";
  const hers = cookCanCheck(f, date, new Date());
  const deadline = f.schedule ? checkDeadline(date, f.schedule) : null;
  const checkDay = deadline ? ist(deadline).date : null;
  /** The visit the cook checks on, before the day itself; null when the family checks. */
  const checks = hers && checkDay ? (checkDay === today ? "today" : `on ${dayName(checkDay)}`) : null;
  const needs = needsOf(f, meals);
  // What the pop-up and the line say once it is approved: who checks what is at home.
  const before = label === "Tomorrow" ? "tomorrow" : label;

  return (
    <div className="page no-nav approve">
      <Top back title={suggested ? `Approve ${day}?` : `${label}'s meals`} />
      {suggested ? step && <p className="small muted">{step}</p> : <p className="muted">{approved ? `Approved. ${capital(cook)} gets these on WhatsApp.` : noFood ? "No cooking, so there is nothing to approve." : "Nothing is waiting for an approval."}</p>}
      {meals.map((m) => (
        <section key={m.meal} className="ap-meal">
          <div className="ap-head">
            <span>
              {capital(m.meal)} for {peopleFor(f, m)}
              {m.approved_by ? ` · approved by ${capital(m.approved_by)}` : m.suggested ? " · Sorted's idea" : ""}
            </span>
            <Link className="link" to={`/pick/${date}/${m.meal}`} state={{ ...trail.next, fromApprove: true }}>
              Change
            </Link>
          </div>
          {m.no_cooking ? (
            <p className="muted">No cooking.</p>
          ) : m.dishes.length ? (
            m.dishes.map((d) => (
              <div key={d.position} className="row tdish">
                <Plate name={d.name} size={48} />
                <span className="grow name">{capital(d.name)}</span>
              </div>
            ))
          ) : (
            <Link className="btn secondary" to={`/pick/${date}/${m.meal}`} state={{ ...trail.next, fromApprove: true }}>
              Pick {m.meal}
            </Link>
          )}
        </section>
      ))}
      {needs.length > 0 && (
        <button className="card ap-all" onClick={() => setList(true)}>
          <span className="grow stack tight">
            <b>{needs.length === 1 ? "See the 1 ingredient" : `See all ${needs.length} ingredients`}</b>
            <span className="small muted">{checks ? `${capital(cook)} will check ${needs.length === 1 ? "it" : "them"} ${checks}` : approved && !suggested ? `For everyone eating on ${day}` : "You check these yourself"}</span>
          </span>
          <Sign of="next" />
        </button>
      )}
      {list && (
        <Sheet onClose={() => setList(false)}>
          <h3>Ingredients for {day}</h3>
          <span className="small muted">
            {checks ? `${capital(cook)} will check these at home ${checks}. You'll only be asked about what's missing.` : suggested ? `${capital(cook)} has no visit before ${before}. You tick what you have after you approve.` : "Amounts are rough, for everyone eating."}
          </span>
          <div className="plain-list needs-list">
            {needs.map((r) => (
              <div key={r.i.item_id ?? r.i.name} className="item">
                <span className="grow name">{capital(r.i.name)}</span>
                {r.amount && <span className="muted">{r.amount}</span>}
              </div>
            ))}
          </div>
          <button className="btn" onClick={() => setList(false)}>
            Done
          </button>
        </Sheet>
      )}
      <ErrorNote error={error} />
      <div className="bottom-bar">
        {suggested ? (
          <button
            className="btn"
            disabled={busy}
            onClick={async () => {
              const toast = checks ? `${day} approved. ${capital(cook)} will check the ingredients ${checks}.` : `${day} approved. ${capital(cook)} gets it when ${p.they} message${p.s}.`;
              if (!(await run("confirm_day", { p_household: f.household.id, p_date: date }))) return;
              // A day the cook checks needs nothing more now: what the cook says is missing comes to Today.
              if (!hers) return trail.swapTo(`/tomorrow/${date}/needs`);
              flash(toast);
              trail.finish();
            }}
          >
            Approve {day}
          </button>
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
  const items = needsOf(f, meals).filter((r) => !onList.has(key(r.i)));
  const keep = items.filter((r) => !have.includes(key(r.i)));
  const by = f.schedule && isCookDay(date, f.schedule) ? neededBy(date, f.schedule).toISOString() : null;
  const yoursToCheck = !cookCanCheck(f, date, new Date());
  const done = async () => {
    const items = keep.map((r) => ({ item_id: r.i.item_id, name: r.i.name, for_meals: r.meals }));
    const added = `${keep.length} added for ${date === addOne(ist(new Date()).date) ? "tomorrow" : "that day"}`;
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
      <Top back title="What's at home?" />
      <p className="muted">{yoursToCheck ? `${capital(cook)} has no visit before this, so tap Have on what you already have.` : `Tap Have on what you already have. ${capital(cook)} still checks on the next visit.`}</p>
      {items.length ? (
        <div className="plain-list needs-list">
          {items.map((r) => {
            const h = have.includes(key(r.i));
            return (
              <div key={key(r.i)} className={`item${h ? " off" : ""}`}>
                <span className="grow stack tight">
                  <span className="name">{capital(r.i.name)}</span>
                  {r.amount && <span className="sub">{r.amount}</span>}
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
          {keep.length ? `Add ${keep.length} to the cart` : items.length ? "Everything is at home" : "Done"}
        </button>
      </div>
    </div>
  );
}
