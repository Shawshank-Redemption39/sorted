// The calendar on Meals, folding like Google Calendar's: two weeks of days, all
// the days ahead when its name is tapped. "Add" puts something on any day.
import { useLayoutEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AwayForm, CALENDAR_DAYS } from "./Eating";
import { Chip, Icon, RowLink, Sheet } from "../components/ui";
import { addDays, askCookedAt, dayLabel, isCookDay, mealCard, mealsOfDay, mealWord, peopleFor, shortDay, weekStart, type HomeFacts, type Meal } from "../lib/engines";

/** Where the calendar was left, so coming back from a dish finds it there. */
export const restingDay: { date: string | null; open: boolean } = { date: null, open: false };

const monthOf = (d: string, month: "long" | "short" = "long") => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { month, timeZone: "UTC" });
const isPlanned = (m: { dishes: unknown[]; no_cooking?: unknown }) => m.dishes.length > 0 || !!m.no_cooking;

/** The number to cook for, on a day that has more or fewer people than usual at some meal. */
export function otherPeople(f: HomeFacts, date: string): number | null {
  const all = mealsOfDay(f, date).filter((m) => !m.no_cooking).map((m) => peopleFor(f, m)).filter((n) => n !== f.household.eaters);
  return all.length ? Math.max(...all) : null;
}

export function Calendar({ f, day, today, onDay, onAdd }: { f: HomeFacts; day: string | null; today: string; onDay: (d: string) => void; onAdd: () => void }) {
  const [open, setOpen] = useState(restingDay.open);
  const last = addDays(today, CALENDAR_DAYS - 1);
  const weeks: string[] = [];
  for (let w = weekStart(today); w <= last; w = addDays(w, 7)) weeks.push(w);
  // Folded, two weeks: the chosen day's and the one after it.
  const at = Math.min(Math.max(0, weeks.indexOf(weekStart(day ?? today))), weeks.length - 2);
  const month = monthOf(day ?? today);
  return (
    <section className="mcal">
      <div className="mcal-top">
        <button className="mcal-month" aria-expanded={open} aria-label={`${month}, ${open ? "show two weeks" : "show the whole month"}`} onClick={() => setOpen((restingDay.open = !open))}>
          {month}
          <svg viewBox="0 0 12 12" width="14" height="14" aria-hidden="true" className={open ? "up" : undefined}>
            <path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <button className="mcal-add" onClick={onAdd}>
          <Icon name="plus" /> Add
        </button>
      </div>
      <div className="mcal-names" aria-hidden="true">
        {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
          <span key={i}>{d}</span>
        ))}
      </div>
      <div>
        {(open ? weeks : weeks.slice(at, at + 2)).map((w) => (
          <div key={w} className="mcal-week">
            {Array.from({ length: 7 }, (_, i) => addDays(w, i)).map((d) => (
              <Day key={d} f={f} d={d} on={d === day} today={today} out={d < today || d > last} onDay={onDay} />
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}

function Day({ f, d, on, today, out, onDay }: { f: HomeFacts; d: string; on: boolean; today: string; out: boolean; onDay: (d: string) => void }) {
  const n = Number(d.slice(8));
  if (out)
    return (
      <span className="mcal-d out" aria-hidden="true">
        <b>{n}</b>
      </span>
    );
  const meals = mealsOfDay(f, d);
  const people = otherPeople(f, d);
  const planned = meals.filter(isPlanned).length;
  // The cook is off and nothing is planned: nobody need pick anything, so it says Off.
  const off = planned === 0 && f.schedule !== null && !isCookDay(d, f.schedule);
  return (
    <button
      id={`day-${d}`}
      className={`mcal-d${on ? " on" : ""}${d === today ? " today" : ""}`}
      aria-pressed={on}
      aria-label={`${dayLabel(d, today)} ${n} ${monthOf(d)}, ${off ? "cook off" : `${planned} of ${meals.length} planned`}${people ? `, for ${people}` : ""}`}
      onClick={() => onDay(d)}
    >
      <b>{n}</b>
      <span className="mcal-dots">
        {off ? "Off" : meals.map((m) => <i key={m.meal} className={isPlanned(m) ? "full" : undefined} />)}
      </span>
      {people !== null && <span className="mcal-people">{people}</span>}
    </button>
  );
}

/** Add something to any day: the day and the meal first, then what. */
export function AddSheet({ f, from, now, onDay, onWho, onClose }: { f: HomeFacts; from: string; now: Date; onDay: (d: string) => void; onWho: (date: string, meal: Meal) => void; onClose: () => void }) {
  const nav = useNavigate();
  const [today] = useState(() => new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10));
  const canAdd = (d: string) => mealsOfDay(f, d).filter((m) => !mealCard(f, m, now).locked && (d !== today || now < askCookedAt(m, f.schedule)));
  const days = Array.from({ length: CALENDAR_DAYS }, (_, i) => addDays(today, i)).filter((d) => canAdd(d).length);
  const [day, setDay] = useState(days.includes(from) ? from : days[0]!);
  const meals = canAdd(day);
  const [wish, setWish] = useState<Meal | null>(null);
  const meal = meals.find((m) => m.meal === wish)?.meal ?? (meals.find((m) => !isPlanned(m)) ?? meals.at(-1)!).meal;
  const [away, setAway] = useState(false);
  const row = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const on = row.current?.querySelector<HTMLElement>(".on");
    if (on && row.current) row.current.scrollLeft = on.offsetLeft - row.current.offsetLeft - 60;
  }, [away]);
  if (away)
    return (
      <Sheet onClose={onClose}>
        <h3>Away for a few days</h3>
        <AwayForm f={f} from={day} onSaved={onClose} />
      </Sheet>
    );
  const chosen = meals.find((m) => m.meal === meal)!;
  return (
    <Sheet onClose={onClose}>
      <h3>Add to {dayLabel(day, today) === "today" || dayLabel(day, today) === "tomorrow" ? dayLabel(day, today) : `${dayLabel(day, today)} ${Number(day.slice(8))} ${monthOf(day)}`}</h3>
      <div className="days" role="group" aria-label="Day" ref={row}>
        {days.map((d) => (
          <button key={d} className={`day${d === day ? " on" : ""}`} aria-pressed={d === day} onClick={() => setDay(d)}>
            <div className="d">{d === today ? "Today" : Number(d.slice(8)) === 1 ? monthOf(d, "short") : shortDay(d)}</div>
            <div className="n">{Number(d.slice(8))}</div>
          </button>
        ))}
      </div>
      {meals.length > 1 && (
        <div className="chips" role="group" aria-label="Meal">
          {meals.map((m) => (
            <Chip key={m.meal} on={m.meal === meal} onClick={() => setWish(m.meal)}>
              {mealWord(m.meal)}
            </Chip>
          ))}
        </div>
      )}
      <div>
        <RowLink
          title="A dish"
          sub={chosen.dishes.length ? `Now: ${chosen.dishes.map((d) => d.name).join(", ")}` : undefined}
          onClick={() => {
            onDay(day);
            nav(`/pick/${day}/${meal}`);
          }}
        />
        <RowLink
          title="Guests, or someone not eating"
          sub={`Cooking for ${peopleFor(f, chosen)}`}
          onClick={() => {
            onDay(day);
            onWho(day, meal);
          }}
        />
        <RowLink title="Away for a few days" onClick={() => setAway(true)} />
      </div>
    </Sheet>
  );
}
