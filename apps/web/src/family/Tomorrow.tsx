// "Approve {Day}?": the last step after picking (or the short way, approving Sorted's idea as it
// is). The day's meals, one tap to everything they need, and one Approve. Picking never approves;
// nothing is final until this tap (if nobody approves in time, the cook still gets the food).
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { flash } from "../components/Flash";
import { ErrorNote, Sheet, Top } from "../components/ui";
import { Sign } from "../components/Sign";
import { Dock, FloatPlate, StackRow } from "../components/Cutout";
import "./more.css";
import "./plan.css";
import { useFacts } from "../lib/data";
import { checkDeadline, cookCanCheck, dayIngredients, dayLabel, dayName, needsApproval, isCookDay, ist, mealsOfDay, neededBy, peopleFor, planDays, pronouns, type HomeFacts, type Ingredient, type MealRow } from "../lib/engines";
import { useTrail } from "../lib/back";
import { useSession } from "../lib/session";
import { useZepto } from "../lib/zepto";
import { capital, useRun, waitsForApproval } from "./common";

/** The days still waiting for an Approve, in order (two on the first day, then one). */
function openDays(f: HomeFacts, now = new Date()): string[] {
  return planDays(f, now).filter((d) => f.meals.some((m) => m.date === d && waitsForApproval(f, m, now)));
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
  // Nothing on any meal yet: there is nothing to approve, so the way on is to pick.
  const empty = !meals.some((m) => m.dishes.length || m.no_cooking);
  const onWa = Boolean(f.cook?.phone);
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
  const stands = standsOf(f, date, meals);
  // What the pop-up and the line say once it is approved: who checks what is at home.
  const before = label === "Tomorrow" ? "tomorrow" : label;

  return (
    <div className="page no-nav plan-day approve">
      <Top back right={<span className="date-chip">{dateChip(date)}</span>} />
      <header className="plan-head">
        {suggested && step && <span className="kicker-k">{step}</span>}
        <h1 className="hl-big">{suggested ? `Approve ${day}?` : `${label}'s meals`}</h1>
        {!suggested && (
          <p className="hl-sub">
            {empty
              ? "Nothing is picked yet. Pick each meal, then approve the day."
              : !approved
                ? noFood
                  ? "No cooking, so there is nothing to approve."
                  : "Nothing is waiting for an approval."
                : onWa
                  ? `Approved. ${capital(cook)} gets these on WhatsApp.`
                  : `Approved. ${capital(cook)} isn't on Sorted's WhatsApp yet, so share the menu yourself.`}
          </p>
        )}
      </header>
      {meals.map((m) => {
        const n = Math.min(4, m.dishes.length);
        const size = n <= 1 ? 200 : n === 2 ? 156 : 136;
        return (
          <section key={m.meal} className="plan-sec plan-meal ap-meal" aria-label={capital(m.meal)}>
            <div className="plan-sec-head ap-head">
              <span>
                <b>{capital(m.meal)}</b> for {peopleFor(f, m)}
                {m.approved_by ? ` · approved by ${capital(m.approved_by)}` : m.suggested ? " · Sorted's idea" : ""}
              </span>
              <Link className="link" to={`/pick/${date}/${m.meal}`} state={{ ...trail.next, fromApprove: true }}>
                Change
              </Link>
            </div>
            {m.no_cooking ? (
              <p className="no-cook">No cooking.</p>
            ) : m.dishes.length ? (
              <>
                <div className={`plate-field${n <= 1 ? " one" : ""}`}>
                  {m.dishes.slice(0, 4).map((d, i) => (
                    <FloatPlate key={d.position} i={i} dish={d} size={size} to={m.id ? `/dish/${m.id}/${d.position}` : undefined} ariaLabel={`${d.name}: what goes into it`} label={capital(d.name)} />
                  ))}
                </div>
                {m.dishes.length > 4 && <p className="small muted center">Also {m.dishes.slice(4).map((d) => capital(d.name)).join(", ")}</p>}
              </>
            ) : (
              <div className="plate-field one">
                <FloatPlate dish={null} size={156} to={`/pick/${date}/${m.meal}`} state={{ ...trail.next, fromApprove: true }} label={`Pick ${m.meal}`} />
              </div>
            )}
          </section>
        );
      })}
      {needs.length > 0 && (
        <button className="ap-all" onClick={() => setList(true)}>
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
            {checks
              ? `${capital(cook)} will check these at home ${checks}. You'll only be asked about what's missing.`
              : suggested
                ? onWa
                  ? `${capital(cook)} has no visit before ${before}. You tick what you have after you approve.`
                  : `${capital(cook)} isn't on Sorted's WhatsApp yet. You tick what you have after you approve.`
                : "Amounts are rough, for everyone eating."}
          </span>
          <div className="stack-list needs-list">
            {needs.map((r) => {
              const st = stands(r.i);
              return <StackRow key={r.i.item_id ?? r.i.name} id={r.i.item_id} name={capital(r.i.name)} amt={r.amount ?? undefined} side={st && <span className={`st ${st[1]}`}>{st[0]}</span>} />;
            })}
          </div>
          <button className="btn" onClick={() => setList(false)}>
            Done
          </button>
        </Sheet>
      )}
      <ErrorNote error={error} />
      <Dock>
        {suggested ? (
          <button
            className="btn"
            disabled={busy}
            onClick={async () => {
              const toast = checks ? `${day} approved. ${capital(cook)} will check the ingredients ${checks}.` : onWa ? `${day} approved. ${capital(cook)} gets it when ${p.they} message${p.s}.` : `${day} approved. Now tick what's at home.`;
              if (!(await run("confirm_day", { p_household: f.household.id, p_date: date }))) return;
              // A day the cook checks needs nothing more now: what the cook says is missing comes to Today.
              if (!hers) return trail.swapTo(`/tomorrow/${date}/needs`);
              flash(toast);
              trail.finish();
            }}
          >
            Approve {day}
          </button>
        ) : empty ? (
          <Link className="btn" to={`/pick/${date}/${meals[0]?.meal ?? "lunch"}?flow=1`} state={trail.next}>
            Pick {day}'s food
          </Link>
        ) : (
          <button className="btn" onClick={() => trail.finish()}>
            Done
          </button>
        )}
      </Dock>
    </div>
  );
}

/** "Wed, 24 Dec" for the chip at the top. */
function dateChip(date: string) {
  return new Date(`${date}T12:00:00+05:30`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
}

/** Where each thing the day needs stands, from what Sorted knows: on the list, in the cart, bought,
 *  or checked and there. Null while nobody has checked. */
function standsOf(f: HomeFacts, date: string, meals: MealRow[]) {
  const key = (i: { item_id: string | null; name: string }) => (i.item_id ?? i.name).toLowerCase();
  const rows = f.list.filter((r) => r.for_date === date);
  const cooking = meals.filter((m) => m.dishes.length && !m.no_cooking);
  const checked = cooking.length > 0 && cooking.every((m) => m.checked_at);
  return (i: Ingredient): [string, string] | null => {
    const r = rows.find((x) => key(x) === key(i));
    if (!r) return checked ? ["At home", "ok"] : null;
    return r.bought_at ? ["Bought", "ok"] : r.ordered ? ["Ordered", "way"] : r.in_cart ? ["In the cart", "way"] : r.waiting ? ["Asked for", "no"] : ["On the list", "no"];
  };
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
  const z = useZepto(householdId).data;
  if (!f) return <div className="page" />;
  const cook = f.cook?.name ?? "your cook";
  // With Zepto connected the list goes into the Zepto cart; without it, it is the shopping list.
  const where = z?.connected && !z.needs_signin ? "cart" : "list";
  const meals = mealsOfDay(f, date).filter((m) => m.dishes.length && !m.no_cooking);
  const onList = new Set(f.list.filter((r) => !r.bought_at).map((r) => (r.item_id ?? r.name).toLowerCase()));
  const key = (i: Ingredient) => (i.item_id ?? i.name).toLowerCase();
  const items = needsOf(f, meals).filter((r) => !onList.has(key(r.i)));
  const keep = items.filter((r) => !have.includes(key(r.i)));
  const by = f.schedule && isCookDay(date, f.schedule) ? neededBy(date, f.schedule).toISOString() : null;
  const yoursToCheck = !cookCanCheck(f, date, new Date());
  const done = async () => {
    const items = keep.map((r) => ({ item_id: r.i.item_id, name: r.i.name, for_meals: r.meals }));
    const added = `${keep.length} added to your ${where} for ${date === addOne(ist(new Date()).date) ? "tomorrow" : dayName(date)}`;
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
    <div className="page no-nav plan-day needs-page">
      <Top back />
      <header className="plan-head">
        <h1 className="hl-big">What's at home?</h1>
        <p className="hl-sub">
          {!yoursToCheck
            ? `Tap Have on what you already have. ${capital(cook)} still checks on the next visit.`
            : f.cook?.phone
              ? `${capital(cook)} has no visit before this, so tap Have on what you already have.`
              : `${capital(cook)} isn't on Sorted's WhatsApp yet, so tap Have on what you already have.`}
        </p>
      </header>
      {items.length ? (
        <div className="stack-list">
          {items.map((r) => {
            const h = have.includes(key(r.i));
            return (
              <StackRow
                key={key(r.i)}
                id={r.i.item_id}
                name={capital(r.i.name)}
                amt={r.amount ?? undefined}
                side={
                  <div className="toggle2" role="group" aria-label={r.i.name}>
                    <button className={`have${h ? " on" : ""}`} aria-pressed={h} onClick={() => setHave((x) => (h ? x : [...x, key(r.i)]))}>
                      Have
                    </button>
                    <button className={`need${!h ? " on" : ""}`} aria-pressed={!h} onClick={() => setHave((x) => x.filter((k) => k !== key(r.i)))}>
                      Need
                    </button>
                  </div>
                }
              />
            );
          })}
        </div>
      ) : (
        <div className="plan-done">
          <span className="tick" aria-hidden="true">
            <Sign of="tick" size={20} weight={3} />
          </span>
          <span>Everything these dishes need is already on your list.</span>
        </div>
      )}
      <ErrorNote error={error} />
      <Dock>
        <button className="btn" disabled={busy} onClick={done}>
          {keep.length ? `Add ${keep.length} to the ${where}` : items.length ? "Everything is at home" : "Done"}
        </button>
      </Dock>
    </div>
  );
}
