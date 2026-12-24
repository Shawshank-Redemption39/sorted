// Pick first, then Approve (mockup approved 21 Dec). Today shows the day being planned with
// Pick as the main button; approving Sorted's idea as it is stays a smaller option. Picking never
// approves: the Approve tap on the review screen does. Anyone in the home can approve; once
// approved, only that person changes it, and anyone else asks them (the database checks this
// too). If nobody approves before the cook's visit, the cook still gets the food.
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Plate } from "../components/Plate";
import { ErrorNote } from "../components/ui";
import { checkDeadline, cookCanCheck, dayName, needsApproval, whenLabel, type ChangeRequest, type DayCards, type HomeFacts, type MealRow } from "../lib/engines";
import { capital, useRun } from "./common";
import { amountOf } from "./Tomorrow";
import "./plan.css";

const NO_COOKING: Record<string, string> = { eating_out: "Eating out", away: "Away", cook_leave: "Cook on leave", family_cooks: "We cook" };

// The day's own name, as in the headline above: "Approve Tuesday's food".
function dayWord(date: string, _now: Date) {
  return dayName(date);
}

function mealLine(m: MealRow) {
  return m.no_cooking ? NO_COOKING[m.no_cooking] ?? "No cooking" : m.dishes.map((d) => capital(d.name)).join(", ");
}

/** Requests to change food you approved, and your own asks still waiting. */
export function ChangeAsks({ f, lead }: { f: HomeFacts; lead?: string | null }) {
  const { run, busy, error, toast } = useRun();
  const me = f.me?.id;
  const open = (f.change_requests ?? []).filter((r) => r.status === "open");
  const mine = open.filter((r) => r.ask_to_id === me);
  const waiting = open.filter((r) => r.asked_by_id === me);
  // The toast stays after the last request is answered, so "Changed" still shows.
  if (!mine.length && !waiting.length) return toast.node;
  const now = new Date();
  const current = (r: ChangeRequest) => f.meals.find((m) => m.date === r.date && m.meal === r.meal);
  const to = (r: ChangeRequest) => (r.no_cooking ? NO_COOKING[r.no_cooking] ?? "No cooking" : r.names.map(capital).join(", "));
  return (
    <>
      {mine.map((r) => {
        const m = current(r);
        const deadline = f.schedule ? checkDeadline(r.date, f.schedule) : null;
        const when = `${dayWord(r.date, now)} ${r.meal}`;
        return (
          <div key={r.id} className="card ask approve-card">
            <h3>{capital(r.asked_by ?? "Someone")} wants a change</h3>
            <span className="small">
              <b>{capital(when)}</b>
              {deadline && cookCanCheck(f, r.date, now) ? ` · ${capital(f.cook?.name ?? "your cook")} checks it ${whenLabel(deadline)}` : ""}
            </span>
            <div className="approve-meal">
              <span className="mk">From</span>
              <span className="name">{m ? mealLine(m) : "Nothing yet"}</span>
            </div>
            <div className="approve-meal">
              <span className="mk">To</span>
              <span className="name">{to(r)}</span>
            </div>
            <button className={lead ? "btn secondary" : "btn"} disabled={busy} onClick={() => run("decide_meal_change", { p_request: r.id, p_allow: true }, `Changed ${when}`)}>
              Allow the change
            </button>
            <button className="btn ghost" disabled={busy} onClick={() => run("decide_meal_change", { p_request: r.id, p_allow: false }, `Kept ${m ? mealLine(m) : "it"}`)}>
              Keep {m ? mealLine(m) : "it as it is"}
            </button>
          </div>
        );
      })}
      {waiting.map((r) => (
        <div key={r.id} className="note">
          Waiting for {capital(r.ask_to ?? "them")} to OK your change to {dayWord(r.date, now)}'s {r.meal}: {to(r)}.
        </div>
      ))}
      <ErrorNote error={error} />
      {toast.node}
    </>
  );
}

/** The day's meals, in full: plate, dish and rough amounts. */
function Meals({ f, day }: { f: HomeFacts; day: DayCards }) {
  return (
    <>
      {day.cards.map(({ meal: m }) => {
        const people = m.people ?? f.household.eaters;
        return (
          <div key={m.meal} className="approve-meal">
            <span className="mk">
              {capital(m.meal)} · for {people}
              {m.dishes.length && !m.no_cooking ? (m.suggested ? " · Sorted's idea" : m.picked_by ? ` · picked by ${m.picked_by}` : "") : ""}
            </span>
            {m.no_cooking ? (
              <span className="name">{NO_COOKING[m.no_cooking] ?? "No cooking"}</span>
            ) : m.dishes.length ? (
              m.dishes.map((d) => {
                const amt = amountOf(m, d, people);
                return (
                  <div key={d.position} className="row tdish">
                    <Plate name={d.name} id={d.dish_id} ings={d.ingredients.map((i) => i.item_id ?? i.name)} size={64} />
                    <div className="grow stack tight">
                      <span className="name">{capital(d.name)}</span>
                      {amt && <span className="small muted">About {amt}</span>}
                    </div>
                  </div>
                );
              })
            ) : (
              <Link to={`/pick/${day.date}/${m.meal}`}>Pick {m.meal}</Link>
            )}
          </div>
        );
      })}
    </>
  );
}

/** A day still to pick or approve: a meal with nothing on it, or food nobody has approved yet. */
function waiting(d: DayCards) {
  return d.cards.some((c) => !c.locked && (needsApproval(c.meal) || (!c.meal.dishes.length && !c.meal.no_cooking && !c.meal.checked_at)));
}

/** `lead`: the day Today's main button above already takes care of. That day's button isn't
 *  repeated here, and any other day's button stays white, so Today has one orange button. */
export function ApproveFood({ f, days, lead }: { f: HomeFacts; days: DayCards[]; lead?: string | null }) {
  const { run, busy, error, toast } = useRun();
  const now = new Date();
  const cook = capital(f.cook?.name ?? "your cook");
  const open = days.filter(waiting);
  const me = f.me?.id;
  const meals = f.schedule?.meals.length ? f.schedule.meals : ["lunch", "dinner"];

  let body: ReactNode = null;
  if (open.length) {
    const first = open[0]!;
    const name = dayWord(first.date, now);
    const hers = cookCanCheck(f, first.date, now);
    const deadline = f.schedule ? checkDeadline(first.date, f.schedule) : null;
    // Untouched (Sorted's idea, or empty): Pick is the main step. Picked: only the Approve is left.
    const toPick = first.cards.some((c) => c.meal.suggested || (!c.meal.dishes.length && !c.meal.no_cooking));
    const firstMeal = first.cards.find((c) => meals.includes(c.meal.meal))?.meal.meal ?? meals[0];
    body = (
      <>
        {open.length > 1 && <h3>Your first two days</h3>}
        <div className="card ask approve-card">
          <span className="approve-head">
            <b>
              {open.length > 1 ? "1. " : ""}
              {name}
            </b>
            <span className="pill">{hers && deadline ? `${cook} checks it ${whenLabel(deadline)}` : "you check"}</span>
          </span>
          <span className="small">{toPick ? "Not picked yet. Sorted's idea is below." : "Picked, not approved yet. Nothing is final until someone approves."}</span>
          <Meals f={f} day={first} />
          {toPick ? (
            <>
              {first.date !== lead && (
                <Link className={lead ? "btn secondary" : "btn"} to={`/pick/${first.date}/${firstMeal}?flow=1`}>
                  Pick {name}'s food
                </Link>
              )}
              <Link className="link center" to={`/tomorrow/${first.date}`}>
                {first.date !== lead ? "Or approve Sorted's idea as it is" : "Approve Sorted's idea as it is"}
              </Link>
            </>
          ) : (
            first.date !== lead && (
              <Link className={lead ? "btn secondary" : "btn"} to={`/tomorrow/${first.date}`}>
                Approve {name}
              </Link>
            )
          )}
        </div>
        {open.slice(1).map((d, k) => (
          <div key={d.date} className="card approve-next">
            <span>
              <b>
                {k + 2}. {dayWord(d.date, now)}
              </b>{" "}
              <span className="pill">{cookCanCheck(f, d.date, now) ? `${cook} checks` : "you check"}</span>
            </span>
            <span className="small muted">Next, after {name}</span>
          </div>
        ))}
      </>
    );
  } else {
    // Nothing waiting: the day just planned shows as approved, with who approved it.
    const last = days[days.length - 1];
    const planned = last?.cards.filter((c) => c.meal.dishes.length || c.meal.no_cooking) ?? [];
    const by = [...new Set(planned.map((c) => c.meal.approved_by).filter(Boolean))] as string[];
    if (last && planned.length && by.length && planned.every((c) => c.meal.approved_by_id && !c.meal.checked_at)) {
      const name = dayWord(last.date, now);
      const deadline = f.schedule && cookCanCheck(f, last.date, now) ? checkDeadline(last.date, f.schedule) : null;
      const mineAll = planned.every((c) => c.meal.approved_by_id === me);
      body = (
        <div className="card approved">
          <span className="tick" aria-hidden="true">
            ✓
          </span>
          <div className="grow stack tight">
            <b>{name} approved</b>
            <span className="small muted">
              by {by.map(capital).join(" and ")}
              {deadline ? ` · ${cook} checks it ${whenLabel(deadline)}` : ""}
            </span>
            <span className="small muted">{planned.map((c) => mealLine(c.meal)).join(" · ")}</span>
            {mineAll && (
              <button className="link" disabled={busy} onClick={() => run("unapprove_day", { p_household: f.household.id, p_date: last.date }, `${name} is waiting for an Approve again`)}>
                Undo
              </button>
            )}
          </div>
        </div>
      );
    }
  }
  return (
    <>
      <ChangeAsks f={f} lead={lead} />
      {body}
      <ErrorNote error={error} />
      {toast.node}
    </>
  );
}
