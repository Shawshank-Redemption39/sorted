// Week: every meal of a Monday-to-Sunday week, and "Looks good" that anyone at home can tap.
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ErrorNote, flash } from "../components/ui";
import { useFacts } from "../lib/data";
import { addDays, dayApproval, dayLabel, isCookDay, ist, mealCard, mealsOfDay, needsApproval, peopleFor, shortDay, weekDays, weekStart, type HomeFacts } from "../lib/engines";
import { useSession } from "../lib/session";
import { MealLine } from "./Home";
import { FamilyNav, useRun } from "./common";
import { KitchenNotes, Suggestions, ThankCook } from "./WeekTogether";
import "./week.css";
import "./more.css";

/** Sorted reads meals from yesterday to 10 days ahead, so the week view stops there. */
const AHEAD = 10;

export function Week() {
  const { householdId } = useSession();
  const f = useFacts(householdId).data;
  const [params, setParams] = useSearchParams();
  const { run, error, toast } = useRun();
  const [notesFor, setNotesFor] = useState<string | null>(null);
  if (!f) return <div className="page" />;
  const openNotes = (d: string) => {
    setNotesFor(d);
    requestAnimationFrame(() => document.getElementById("kitchen-notes")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };
  const now = new Date();
  const today = ist(now).date;
  const thisWeek = weekStart(today);
  const start = params.get("w") === "next" ? addDays(thisWeek, 7) : thisWeek;
  const days = weekDays(start).filter((d) => d >= today && d <= addDays(today, AHEAD));
  const approval = (f.approvals ?? []).find((a) => a.week_start === start);
  const cards = days.flatMap((d) => mealsOfDay(f, d).map((m) => mealCard(f, m, now)));
  const cooking = cards.filter((c) => c.state !== "no_cooking" && !/is off|on leave/.test(c.line));
  // Sorted's ideas aren't planned until someone approves or picks them (Today says "Needs an Approve" too).
  const planned = cooking.filter((c) => c.meal.dishes.length && !c.meal.suggested).length;

  const strip = weekDays(start);
  // The first day with a meal still to pick gets the orange button; the others are white.
  const firstOpen = days.find((d) => (!f.schedule || isCookDay(d, f.schedule)) && mealsOfDay(f, d).some((m) => mealCard(f, m, now).state === "not_picked"));
  const approvalCard = (
    <div className="card week-ok">
      {approval ? (
        <div className="row between">
          <span className="line go">{approval.by ?? "Someone"} said this week looks good</span>
          <button className="link" onClick={() => run("approve_week", { p_household: f.household.id, p_week_start: start, p_on: false })}>
            Undo
          </button>
        </div>
      ) : (
        <>
          <h3>Does this week look good?</h3>
          <span className="small muted">
            Anyone at home can say yes; it tells the others the week is fine. What {f.cook?.name ?? "your cook"} cooks from is each day you approve on Today, one or two days ahead.
          </span>
          <button className={`btn${planned < cooking.length ? " secondary" : ""}`} disabled={!planned} onClick={async () => (await run("approve_week", { p_household: f.household.id, p_week_start: start })) && flash("Told everyone at home this week looks good")}>
            Looks good
          </button>
          {!planned && <span className="small muted center">Pick or approve at least one meal this week first.</span>}
        </>
      )}
      <ErrorNote error={error} />
    </div>
  );

  return (
    <div className="page">
      <div className="top">
        <h1>{start === thisWeek ? "This week" : "Next week"}</h1>
        <span className="right small strong">
          {planned} of {cooking.length} planned
        </span>
      </div>
      <div className="week-strip">
        {strip.map((d) => {
          const open = d >= today && d <= addDays(today, AHEAD);
          // A dot per meal: filled once picked or approved, hollow while it waits (Sorted's idea included). Off days have none.
          const dots = open && (!f.schedule || isCookDay(d, f.schedule)) ? mealsOfDay(f, d).map((m) => (m.dishes.length && !m.suggested ? "go" : "wait")) : [];
          return (
            <a key={d} className={`wpill${d === today ? " on" : ""}${open ? "" : " past"}`} href={open ? `#day-${d}` : undefined}>
              <span className="d">{shortDay(d)}</span>
              <span className="n">{Number(d.slice(8))}</span>
              <span className="dots">
                {dots.map((t, i) => (
                  <i key={i} className={t} />
                ))}
              </span>
            </a>
          );
        })}
      </div>
      <div className="chips">
        <button className={`chip${start === thisWeek ? " on" : ""}`} onClick={() => setParams({})}>
          This week
        </button>
        <button className={`chip${start !== thisWeek ? " on" : ""}`} onClick={() => setParams({ w: "next" })}>
          Next week
        </button>
      </div>
      {/* Out, late or guests: folded shut until someone needs it, so the meals stay first. */}
      <details className="fold" id="kitchen-notes" open={notesFor !== null || undefined}>
        <summary>
          Out, late or guests?
          <span className="small muted">Tell the kitchen who's eating</span>
        </summary>
        <KitchenNotes key={notesFor ?? "today"} f={f} initialDate={notesFor ?? undefined} />
      </details>
      {days.map((d) => (
        <WeekDay key={d} f={f} date={d} today={today} onNotes={() => openNotes(d)} first={d === firstOpen} />
      ))}
      {strip.some((d) => d > addDays(today, AHEAD)) && <p className="small muted center">Days further ahead open here as they come closer.</p>}
      {/* As in the plan for this screen: suggestions first, then "does the week look good?", then thanks. */}
      <Suggestions f={f} />
      {approvalCard}
      <ThankCook f={f} />
      {toast.node}
      <FamilyNav />
    </div>
  );
}

function WeekDay({ f, date, today, onNotes, first }: { f: HomeFacts; date: string; today: string; onNotes: () => void; first: boolean }) {
  const now = new Date();
  const off = f.schedule && !isCookDay(date, f.schedule);
  const cards = mealsOfDay(f, date).map((m) => mealCard(f, m, now));
  const label = date === today ? "Today" : dayLabel(date, today);
  // The same head as the day's card on Today: who approved it, or that it waits for an Approve.
  const approval = off ? null : dayApproval(cards.map((c) => c.meal));
  const people = Math.max(0, ...cards.filter((c) => c.state !== "no_cooking").map((c) => peopleFor(f, c.meal)));
  // Check it yourself, when the cook didn't (or has no WhatsApp number to check with), as Today offers.
  const yours = cards.some((c) => c.state === "check_yourself" || (c.state === "waiting_check" && !f.cook?.phone && !needsApproval(c.meal)));
  return (
    <div className="week-day" id={`day-${date}`}>
      <div className={`card${date === today ? " today" : ""}`}>
        <div className="row between">
          <h3 className="day-title">
            {label}
            {!off && people ? <span className="small muted"> · for {people}</span> : null}
          </h3>
          {approval?.by ? (
            <span className="pill go">✓ Approved by {approval.by}</span>
          ) : approval?.waiting ? (
            <Link className="pill wait" to={`/tomorrow/${date}`}>
              {cards.some((c) => c.meal.suggested) ? "Sorted's idea · Approve" : "Needs an Approve"}
            </Link>
          ) : null}
        </div>
        {off && cards.every((c) => !c.meal.dishes.length) ? (
          <p className="muted">{cards[0]?.line ?? "No cooking"}.</p>
        ) : (
          cards.map((c) => <MealLine key={c.meal.meal} c={c} f={f} />)
        )}
        {cards.some((c) => c.state === "not_picked" && !off) && (
          <Link className={`btn sm${first ? "" : " secondary"}`} style={{ alignSelf: "flex-start" }} to={`/pick/${date}/${cards.find((c) => c.state === "not_picked")!.meal.meal}`}>
            Pick {date === today ? "today's" : `${label}'s`} food
          </Link>
        )}
        {yours && (
          <Link className="btn sm secondary" style={{ alignSelf: "flex-start" }} to={`/check/${date}`}>
            Check {date === today ? "today's" : `${label}'s`} ingredients
          </Link>
        )}
        {!off && (
          <button className="link" style={{ textAlign: "left" }} onClick={onNotes}>
            Guests or someone out?
          </button>
        )}
      </div>
    </div>
  );
}
