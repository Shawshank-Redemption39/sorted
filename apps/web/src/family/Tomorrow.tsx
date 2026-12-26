// "Approve {Day}?": the last step after picking (or the short way, approving Sorted's idea as it
// is). The day's meals with roughly how much to make, and one Approve. Picking never approves;
// nothing is final until this tap (if nobody approves in time, the cook still gets the food).
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { flash } from "../components/Flash";
import { ErrorNote, Top } from "../components/ui";
import "./more.css";
import "./plan.css";
import { Ing } from "../components/Plate";
import { Dock, FloatPlate, StackRow } from "../components/Cutout";
import { useFacts } from "../lib/data";
import { checkDeadline, cookCanCheck, dayLabel, dayName, needsApproval, dishWithAmounts, ingredientAmount, ingredientsOf, isCookDay, ist, mealsOfDay, neededBy, planDays, pronouns, whenLabel, type HomeFacts, type Ingredient, type Meal, type MealRow } from "../lib/engines";
import { useTrail } from "../lib/back";
import { useSession } from "../lib/session";
import { useZepto } from "../lib/zepto";
import { capital, useRun, waitsForApproval } from "./common";

const say = (i: Ingredient) => i.name.toLowerCase();

/** "Rajma: 1 cup rajma" becomes the amount part only: "1 cup rajma". */
export function amountOf(m: MealRow, d: MealRow["dishes"][number], people: number): string | null {
  const line = dishWithAmounts(d, people, say);
  const i = line.indexOf(": ");
  return i > 0 ? line.slice(i + 2) : null;
}

/** The days still waiting for an Approve, in order (two on the first day, then one). */
function openDays(f: HomeFacts, now = new Date()): string[] {
  return planDays(f, now).filter((d) => f.meals.some((m) => m.date === d && waitsForApproval(f, m, now)));
}

export function Tomorrow() {
  const { date } = useParams() as { date: string };
  const { householdId } = useSession();
  const f = useFacts(householdId).data;
  const trail = useTrail();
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
  const approved = meals.some((m) => m.approved_by_id && m.dishes.length && !m.no_cooking);
  const noFood = meals.every((m) => m.no_cooking);
  const day = dayName(date);
  const label = dayLabel(date, today);
  const open = openDays(f);
  const step = open.length > 1 && open.includes(date) ? `Day ${open.indexOf(date) + 1} of ${open.length}` : "";
  const hers = cookCanCheck(f, date, new Date());
  const deadline = f.schedule ? checkDeadline(date, f.schedule) : null;
  const cooking = meals.filter((m) => m.dishes.length && !m.no_cooking);
  const needs = dayNeeds(f, date, cooking);

  return (
    <div className="page no-nav plan-day">
      <Top back right={<span className="date-chip">{dateChip(date)}</span>} />
      <header className="plan-head">
        {step && <span className="kicker-k">{step}</span>}
        <h1 className="hl-big">{suggested ? `Approve ${day}?` : `${label}'s meals`}</h1>
        <p className="hl-sub">
          {empty
            ? `Nothing is picked for ${label} yet. Pick each meal, then approve the day.`
            : suggested
              ? `Nothing is final until someone approves. After that, only the person who approved can change it; others ask them.`
              : noFood
                ? "No cooking, so there is nothing to approve."
                : !approved
                  ? "Nothing is waiting for an approval."
                  : onWa
                ? `Approved. ${capital(cook)} gets these on WhatsApp.`
                : `Approved. ${capital(cook)} isn't on Sorted's WhatsApp yet, so share the menu yourself.`}
        </p>
      </header>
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
        const n = Math.min(4, m.dishes.length);
        const size = n <= 1 ? 220 : n === 2 ? 160 : 140;
        const who = m.approved_by ?? (m.suggested ? null : m.dishes.length ? m.picked_by : null);
        const me = Boolean(f.me && (m.approved_by ? m.approved_by_id === f.me.id : m.picked_by_id === f.me.id));
        return (
          <section key={m.meal} className="plan-sec plan-meal" aria-label={capital(m.meal)}>
            <div className="plan-sec-head">
              <span className="section-title">
                {capital(m.meal)} · for {people}
              </span>
              <Link to={`/pick/${date}/${m.meal}`} state={{ ...trail.next, fromApprove: true }}>
                Change
              </Link>
            </div>
            {m.no_cooking ? (
              <p className="no-cook">No cooking.</p>
            ) : m.dishes.length ? (
              <>
                <div className={`plate-field${n <= 1 ? " one" : ""}`}>
                  {m.dishes.slice(0, 4).map((d, i) => {
                    const amt = amountOf(m, d, people);
                    return (
                      <FloatPlate
                        key={d.position}
                        i={i}
                        dish={d}
                        size={size}
                        to={m.id ? `/dish/${m.id}/${d.position}` : undefined}
                        ariaLabel={`${d.name}: what goes into it`}
                        label={capital(d.name)}
                        sub={amt ? `About ${amt}` : undefined}
                        tone="mu"
                      />
                    );
                  })}
                </div>
                {m.dishes.length > 4 && <p className="small muted center">Also {m.dishes.slice(4).map((d) => capital(d.name)).join(", ")}</p>}
                {(who || m.suggested) && (
                  <span className={`who-line${m.approved_by ? " ok" : ""}`}>
                    {who && (
                      <span className="avs">
                        <i className={me ? "me" : ""}>{capital(who)[0]}</i>
                      </span>
                    )}
                    {m.approved_by ? `Approved by ${me ? "you" : capital(m.approved_by)}` : who ? `Picked by ${me ? "you" : capital(who)}` : "Sorted's idea"}
                  </span>
                )}
              </>
            ) : (
              <div className="plate-field one">
                <FloatPlate dish={null} size={168} to={`/pick/${date}/${m.meal}`} state={{ ...trail.next, fromApprove: true }} label={`Pick ${m.meal}`} sub="Nothing yet" tone="mu" />
              </div>
            )}
          </section>
        );
      })}
      {needs.length > 0 && (
        <section className="plan-sec" aria-label="What it needs">
          <div className="section-title">What it needs</div>
          <div className="ing-grid">
            {needs.map((x) => (
              <div key={x.key} className="ing-cell">
                <Ing id={x.i.item_id} name={x.i.name} size={66} />
                <b>{capital(x.i.name.replace(/ \(.*\)$/, ""))}</b>
                <span className={`st ${x.tone}`}>{x.word}</span>
              </div>
            ))}
          </div>
        </section>
      )}
      {!empty && <p className="small muted plan-foot">Amounts are rough, for the number eating.{onWa ? ` ${capital(cook)} sees the same on WhatsApp.` : ""}</p>}
      <ErrorNote error={error} />
      <Dock>
        {suggested ? (
          <button
            className="btn"
            disabled={busy}
            onClick={async () => {
              const toast = hers && deadline ? `${day} approved. ${capital(cook)} checks it on ${whenLabel(deadline)}.` : onWa ? `${day} approved. ${capital(cook)} gets it when ${p.they} message${p.s}.` : `${day} approved. Now tick what's at home.`;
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
        {empty ? (
          <Link className="btn" to={`/pick/${date}/${meals[0]?.meal ?? "lunch"}?flow=1`} state={trail.next}>
            Pick {label}'s food
          </Link>
        ) : suggested ? (
          <Link className="btn ghost" to={`/pick/${date}/${meals[0]?.meal ?? "lunch"}?flow=1`} state={trail.next}>
            {meals.some((m) => m.suggested) ? "Pick instead" : "Change a meal"}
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

/** What the day's dishes need, each with where it stands, from what Sorted knows: on the list
 *  (not sorted), in the Zepto cart or bought, or checked and there (sorted). Not checked yet says so. */
function dayNeeds(f: HomeFacts, date: string, meals: MealRow[]) {
  const key = (i: { item_id: string | null; name: string }) => (i.item_id ?? i.name).toLowerCase();
  const rows = f.list.filter((r) => r.for_date === date);
  const checked = meals.length > 0 && meals.every((m) => m.checked_at);
  return ingredientsOf(meals.flatMap((m) => m.dishes)).map((i) => {
    const r = rows.find((x) => key(x) === key(i));
    const [word, tone] = r
      ? r.bought_at
        ? ["Bought", "ok"]
        : r.ordered
          ? ["Ordered", "way"]
          : r.in_cart
            ? ["In the cart", "way"]
            : r.waiting
              ? ["Asked for", "no"]
              : ["Not sorted", "no"]
      : checked
        ? ["Sorted", "ok"]
        : ["Not checked", ""];
    return { key: key(i), i, word, tone };
  });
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
        <h1 className="hl-big">{cart ? "Going in your cart" : "Going on your list"}</h1>
        <p className="hl-sub">
          What these dishes need. Tap Have on anything already in the kitchen.{" "}
          {!yoursToCheck ? `${capital(cook)} still checks on the next visit.` : f.cook?.phone ? `${capital(cook)} has no visit before then, so this is the check.` : `${capital(cook)} isn't on Sorted's WhatsApp yet, so this is the check.`}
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
                amt={r.amount ? `About ${r.amount}` : undefined}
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
          <span className="tick" aria-hidden="true">✓</span>
          <span>Everything these dishes need is already on your list. Tap Done.</span>
        </div>
      )}
      <ErrorNote error={error} />
      <Dock>
        <button className="btn" disabled={busy} onClick={done}>
          {keep.length ? `Done: add ${keep.length} to the ${where}` : "Done"}
        </button>
      </Dock>
    </div>
  );
}
