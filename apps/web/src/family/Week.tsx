// Week: every meal of a Monday-to-Sunday week. Food is approved a day at a time, not here.
// It can be minimised to one day, like Google Calendar: the strip of days stays, and a tap on it
// picks the day shown. This phone remembers which way it was left.
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useFacts } from "../lib/data";
import { addDays, cookUnsure, swappedToday, dayLabel, isCookDay, ist, mealCard, mealsOfDay, needsApproval, planDays, shortDay, weekDays, weekStart, type HomeFacts } from "../lib/engines";
import { useSession } from "../lib/session";
import { MealLine } from "./Home";
import { FamilyNav, askWords, capital } from "./common";
import { Sheet } from "../components/ui";
import { AddDish, AwayLines, KitchenNotes, ThankCook } from "./WeekTogether";
import "./week.css";

/** Sorted reads meals from yesterday to 10 days ahead, so the week view stops there. */
const AHEAD = 10;
const SMALL_KEY = "sorted.week.small";

export function Week() {
  const { householdId } = useSession();
  const f = useFacts(householdId).data;
  const [params, setParams] = useSearchParams();
  const [notesFor, setNotesFor] = useState<string | null>(null);
  const [awayForm, setAwayForm] = useState(false);
  useEffect(() => setAwayForm(false), [notesFor]);
  const [small, setSmall] = useState(() => localStorage.getItem(SMALL_KEY) === "1");
  // Kept in the address, so coming back from a dish or Pick shows the same day.
  const picked = params.get("d");
  const setPicked = (d: string | null) =>
    setParams(
      (now) => {
        const next = new URLSearchParams(now);
        if (d) next.set("d", d);
        else next.delete("d");
        return next;
      },
      { replace: true },
    );
  if (!f) return <div className="page" />;
  const now = new Date();
  const today = ist(now).date;
  const thisWeek = weekStart(today);
  const start = params.get("w") === "next" ? addDays(thisWeek, 7) : thisWeek;
  const days = weekDays(start).filter((d) => d >= today && d <= addDays(today, AHEAD));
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
                e.preventDefault();
                if (!open) return;
                if (small) setPicked(d);
                else document.getElementById(`day-${d}`)?.scrollIntoView({ behavior: "smooth" });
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
        <button className={`chip${start === thisWeek ? " on" : ""}`} onClick={() => setParams({}, { replace: true })}>
          This week
        </button>
        <button className={`chip${start !== thisWeek ? " on" : ""}`} onClick={() => setParams({ w: "next" }, { replace: true })}>
          Next week
        </button>
        <button className="week-size" aria-expanded={!small} onClick={() => resize(!small)}>
          {small ? "Show all days" : "Minimise"}
          <Chevron up={!small} />
        </button>
      </div>
      {/* Out, late or guests: folded shut until someone needs it, so the meals stay first. */}
      <details className="fold" id="kitchen-notes">
        <summary>
          Out, late or guests?
          <span className="small muted">Tell the kitchen who's eating</span>
        </summary>
        <KitchenNotes f={f} />
      </details>
      {/* The link on a day opens the same form right there, on that day. */}
      {notesFor && (
        <Sheet onClose={() => setNotesFor(null)}>
          <h3>Guests or someone out?</h3>
          <KitchenNotes key={notesFor} f={f} initialDate={notesFor} onAway={setAwayForm} onSaved={() => setNotesFor(null)} />
          {/* The several-days form has its own button; two main buttons would read as two ways to save. */}
          {!awayForm && (
            <button className="btn" onClick={() => setNotesFor(null)}>
              Done
            </button>
          )}
        </Sheet>
      )}
      {/* What the cook said today that changed, or may change, the plan: kept here for the day. */}
      {[swappedToday(f, now), cookUnsure(f, now)].filter((e) => e !== null).map((e) => (
        <div className="card" key={e.id} role="status">
          <strong>{e.title}</strong>
          {e.body && <span className="small muted">{e.body}</span>}
        </div>
      ))}
      {(small && shownDay ? [shownDay] : days).map((d) => (
        <WeekDay key={d} f={f} date={d} today={today} onNotes={() => setNotesFor(d)} />
      ))}
      {!small && days.length < 7 && <p className="small muted center">Days further ahead open here as they come closer.</p>}
      <AddDish f={f} />
      <ThankCook f={f} />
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
  const ideas = cards.some((c) => c.meal.suggested);
  const waits = ideas || (planDays(f, now).includes(date) && cards.some((c) => needsApproval(c.meal)));
  return (
    <div className="week-day" id={`day-${date}`}>
      <div className={`card${date === today ? " today" : ""}`}>
        <div className="row between">
          <h3 className="day-title">{date === today ? "Today" : dayLabel(date, today)}</h3>
          {waits && (
            <Link className="tag suggested" to={`/tomorrow/${date}`}>
              {ideas ? "Suggested · Check" : "Needs OK · Approve"}
            </Link>
          )}
        </div>
        {off && cards.every((c) => !c.meal.dishes.length) ? (
          <p className="muted">{cards[0]?.line ?? "No cooking"}.</p>
        ) : (
          cards.map((c) => <MealLine key={c.meal.meal} c={c} f={f} />)
        )}
        {(f.change_requests ?? [])
          .filter((r) => r.date === date && r.asked_by_id === f.me?.id && (r.status === "open" || r.status === "kept"))
          .map((r) => (
            <div key={r.id} className="note">
              {r.status === "open"
                ? `Waiting for ${capital(r.ask_to ?? "them")} to OK ${askWords(r)} for ${r.meal}.`
                : `${capital(r.ask_to ?? "They")} kept ${r.meal} as it was. You had asked for ${askWords(r)}.`}
            </div>
          ))}
        {cards.some((c) => c.state === "not_picked" && !off) && (
          <Link className="btn sm" to={`/pick/${date}/${cards.find((c) => c.state === "not_picked")!.meal.meal}?flow=1`}>
            Pick {date === today ? "today's" : `${dayLabel(date, today)}'s`} food
          </Link>
        )}
        <AwayLines f={f} date={date} />
        {!off && (
          <button className="link" style={{ textAlign: "left" }} onClick={onNotes}>
            Guests or someone out?
          </button>
        )}
      </div>
    </div>
  );
}
