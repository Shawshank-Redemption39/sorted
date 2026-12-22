// Week: every meal of a Monday-to-Sunday week, and "Looks good" that anyone at home can tap.
// It can be minimised to one day, like Google Calendar: the strip of days stays, and a tap on it
// picks the day shown. This phone remembers which way it was left.
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ErrorNote, Top } from "../components/ui";
import { useFacts } from "../lib/data";
import { addDays, dayLabel, isCookDay, ist, mealCard, mealsOfDay, shortDay, weekDays, weekStart, type HomeFacts } from "../lib/engines";
import { useSession } from "../lib/session";
import { MealLine } from "./Home";
import { FamilyNav, useRun } from "./common";
import { AddDish, KitchenNotes, ThankCook } from "./WeekTogether";
import "./week.css";

/** Sorted reads meals from yesterday to 10 days ahead, so the week view stops there. */
const AHEAD = 10;
const SMALL_KEY = "sorted.week.small";

export function Week() {
  const { householdId } = useSession();
  const f = useFacts(householdId).data;
  const [params, setParams] = useSearchParams();
  const { run, error, toast } = useRun();
  const [notesFor, setNotesFor] = useState<string | null>(null);
  const [small, setSmall] = useState(() => localStorage.getItem(SMALL_KEY) === "1");
  const [picked, setPicked] = useState<string | null>(null);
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
  const planned = cooking.filter((c) => c.meal.dishes.length).length;

  const strip = weekDays(start);
  // Minimised: only this day shows. The one tapped, or the first day still open in this week.
  const shownDay = picked && days.includes(picked) ? picked : days[0];
  const resize = (on: boolean) => {
    localStorage.setItem(SMALL_KEY, on ? "1" : "0");
    setPicked(null);
    setSmall(on);
  };
  const approvalCard = (
    <div className="card">
      {approval ? (
        <div className="row between">
          <span className="line go">✓ {approval.by ?? "Someone"} said this week looks good</span>
          <button className="link" onClick={() => run("approve_week", { p_household: f.household.id, p_week_start: start, p_on: false })}>
            Undo
          </button>
        </div>
      ) : (
        <>
          <h3>Does this week look good?</h3>
          <span className="small muted">Anyone at home can say yes.</span>
          <button className="btn" disabled={!planned} onClick={() => run("approve_week", { p_household: f.household.id, p_week_start: start }, "Week approved")}>
            Looks good
          </button>
          {!planned && <span className="small muted center">Pick at least one meal this week first.</span>}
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
          const dots = open ? mealsOfDay(f, d).map((m) => (m.dishes.length ? "go" : "wait")) : [];
          return (
            <a
              key={d}
              className={`wpill${d === (small ? shownDay : today) ? " on" : ""}${open ? "" : " past"}`}
              href={open ? `#day-${d}` : undefined}
              aria-current={small && d === shownDay ? "date" : undefined}
              onClick={(e) => {
                if (!small || !open) return;
                e.preventDefault();
                setPicked(d);
              }}
            >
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
        <button className="week-size" aria-expanded={!small} onClick={() => resize(!small)}>
          {small ? "Show all days" : "Minimise"}
          <Chevron up={!small} />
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
      {(small && shownDay ? [shownDay] : days).map((d) => (
        <WeekDay key={d} f={f} date={d} today={today} onNotes={() => openNotes(d)} />
      ))}
      {!small && days.length < 7 && <p className="small muted center">Days further ahead open here as they come closer.</p>}
      {approvalCard}
      <AddDish f={f} />
      <ThankCook f={f} />
      {toast.node}
      <FamilyNav />
    </div>
  );
}

function Chevron({ up }: { up: boolean }) {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={up ? "M3 9l4-4 4 4" : "M3 5l4 4 4-4"} />
    </svg>
  );
}

function WeekDay({ f, date, today, onNotes }: { f: HomeFacts; date: string; today: string; onNotes: () => void }) {
  const now = new Date();
  const off = f.schedule && !isCookDay(date, f.schedule);
  const cards = mealsOfDay(f, date).map((m) => mealCard(f, m, now));
  return (
    <div className="week-day" id={`day-${date}`}>
      <div className={`card${date === today ? " today" : ""}`}>
        <div className="row between">
          <h3 className="day-title">{date === today ? "Today" : dayLabel(date, today)}</h3>
          {cards.some((c) => c.meal.suggested) && (
            <Link className="tag suggested" to={`/tomorrow/${date}`}>
              Suggested · Check
            </Link>
          )}
        </div>
        {off && cards.every((c) => !c.meal.dishes.length) ? (
          <p className="muted">{cards[0]?.line ?? "No cooking"}.</p>
        ) : (
          cards.map((c) => <MealLine key={c.meal.meal} c={c} f={f} />)
        )}
        {cards.some((c) => c.state === "not_picked" && !off) && (
          <Link className="btn sm" to={`/pick/${date}/${cards.find((c) => c.state === "not_picked")!.meal.meal}`}>
            Pick {date === today ? "today's" : `${dayLabel(date, today)}'s`} food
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
