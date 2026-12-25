// Pieces of a meal that Week and Today share: who eats it, keeping someone's food, what the home does
// on the cook's day off, and what the food adds up to.
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AwayForm, useWho } from "./Eating";
import { ShareMenu } from "./Extras";
import { capital, cookOf, useRun } from "./common";
import { Chip, ErrorNote, RowLink, Sheet, Stepper } from "../components/ui";
import { flash } from "../components/Flash";
import { dayLabel, dayName, ist, mealsOfDay, notesFor, peopleFor, shortDay, type HomeFacts, type Meal, type MealRow, type NoCooking } from "../lib/engines";
import { plateFor, useFood } from "../lib/food";
import { useSession } from "../lib/session";
import "./start.css";

export const offWords = (n: NoCooking | null) => (n === "eating_out" ? "Eating out" : n === "away" ? "We're away" : n === "family_cooks" ? "We'll cook" : "Plan it");

/** Once cooking has started the count is fixed, but anyone eating can still say they'll be late. */
export function KeepMyFood({ f, m, className }: { f: HomeFacts; m: MealRow; className: string }) {
  const { run, busy, error } = useRun();
  useEffect(() => {
    if (error) flash(error);
  }, [error]);
  const mine = notesFor(f, m.date, m.meal).filter((n) => n.member_id === f.me?.id);
  if (mine.some((n) => n.kind === "out")) return null;
  const late = mine.some((n) => n.kind === "late");
  return (
    <button className={className} disabled={busy} onClick={() => run("set_meal_note", { p_household: f.household.id, p_date: m.date, p_meal: m.meal, p_kind: "late", p_count: late ? 0 : 1 })}>
      {late ? "Food kept aside. On time?" : "Late, keep my food"}
    </button>
  );
}

export function WhoSheet({ f, at, onClose }: { f: HomeFacts; at: { date: string; meal: Meal }; onClose: () => void }) {
  const today = ist(new Date()).date;
  const who = useWho(f, at.date, at.meal);
  const { run, busy, error } = useRun();
  const [away, setAway] = useState(false);
  const [closing, setClosing] = useState(false);
  const out = new Set(who.notes.filter((n) => n.kind === "out").map((n) => n.member_id));
  const lates = new Set(who.notes.filter((n) => n.kind === "late").map((n) => n.member_id));
  const guests = who.notes.find((n) => n.kind === "guest" && n.member_id === f.me?.id)?.count ?? 0;
  const theirGuests = who.notes.filter((n) => n.kind === "guest" && n.member_id !== f.me?.id);
  const members = f.members ?? [];
  const others = Math.max(0, f.household.eaters - members.length);
  const people = Math.max(1, f.household.eaters - out.size + who.notes.reduce((n, x) => n + (x.kind === "guest" ? x.count : 0), 0));
  // Closes only once every tap is saved; if one can't be, the sheet stays and says why.
  const done = async () => {
    setClosing(true);
    const saved = await who.settled();
    setClosing(false);
    if (saved) onClose();
  };
  if (away)
    return (
      <Sheet onClose={onClose}>
        <h3>Who is away?</h3>
        <AwayForm f={f} from={at.date} onBack={() => setAway(false)} onSaved={onClose} />
      </Sheet>
    );
  return (
    <Sheet onClose={onClose}>
      <h3>Who's eating {at.date === today ? (at.meal === "dinner" ? "tonight" : `today's ${at.meal}`) : `${dayLabel(at.date, today)} ${at.meal}`}?</h3>
      <div>
        {members.map((m) => {
          const eats = !out.has(m.id);
          const me = m.id === f.me?.id;
          const late = lates.has(m.id);
          return (
            <div key={m.id} className="who-row">
              <span className={`pf-av${me ? " me" : ""}`} aria-hidden="true">
                {m.name[0]?.toUpperCase()}
              </span>
              <span className="grow stack tight">
                <b>{me ? "You" : capital(m.name)}</b>
                <span className="small muted">{!eats ? "Not eating" : late ? "Late, food kept aside" : "Eating"}</span>
              </span>
              {me && eats && (
                <button className="tab-link" disabled={busy} onClick={() => run("set_meal_note", { p_household: f.household.id, p_date: at.date, p_meal: at.meal, p_kind: "late", p_count: late ? 0 : 1 })}>
                  {late ? "On time" : "Late"}
                </button>
              )}
              <button className={`switch${eats ? " on" : ""}`} role="switch" aria-checked={eats} aria-label={`${me ? "You" : capital(m.name)} eating`} onClick={() => who.set(m.id, eats ? 1 : 0)}>
                <i />
              </button>
            </div>
          );
        })}
        <div className="who-row">
          <span className="grow stack tight">
            <b>Guests</b>
            {theirGuests.map((n) => (
              <span key={n.id} className="small muted">
                {capital(n.by ?? "Someone")} is bringing {n.count} more
              </span>
            ))}
          </span>
          <Stepper value={guests} min={0} max={10} onChange={(n) => who.set("guest", n)} />
        </div>
        <RowLink title="Someone's away for a few days" onClick={() => setAway(true)} />
      </div>
      {others > 0 && (
        <span className="small muted">
          {others} more at home {others === 1 ? "is" : "are"} counted too.
        </span>
      )}
      <ErrorNote error={who.error ?? error} />
      <button className="btn" disabled={closing || busy} onClick={done}>
        {closing ? "Saving…" : `Done, cook for ${people}`}
      </button>
    </Sheet>
  );
}

/** The cook is off that day: say what the home does instead, once for the whole day. */
export function OffSheet({ f, date, onClose }: { f: HomeFacts; date: string; onClose: () => void }) {
  const { householdId } = useSession();
  const { run, busy, error } = useRun();
  const meals = mealsOfDay(f, date);
  const now = meals[0]?.no_cooking ?? null;
  const save = async (reason: NoCooking | null) => {
    for (const m of meals) if (!(await run("set_no_cooking", { p_household: householdId, p_date: date, p_meal: m.meal, p_reason: reason }))) return;
    onClose();
  };
  return (
    <Sheet onClose={onClose}>
      <h3>
        {dayName(date)}, {capital(cookOf(f))} is off
      </h3>
      <div className="chips" role="group" aria-label="What the home does instead">
        {(["family_cooks", "eating_out", "away"] as const).map((r) => (
          <Chip key={r} on={now === r} onClick={() => !busy && save(now === r ? null : r)}>
            {offWords(r)}
          </Chip>
        ))}
      </div>
      <Link className="btn secondary" to={`/pick/${date}/${meals[0]?.meal ?? "lunch"}`}>
        Pick what you'll cook
      </Link>
      <ErrorNote error={error} />
    </Sheet>
  );
}

/** What the days on the page add up to, and the menu for someone who is not on Sorted. */
export function YourFood({ f, days }: { f: HomeFacts; days: string[] }) {
  const food = useFood(f.household.id).data;
  const [bars, setBars] = useState(false);
  const meals = f.meals.filter((m) => days.includes(m.date) && !m.no_cooking && m.dishes.length);
  const plates = food ? meals.map((m) => ({ date: m.date, all: m.dishes.map((d) => plateFor(food, d, peopleFor(f, m))) })).filter((p) => p.all.some((x) => x.kcal > 0)) : [];
  const sum = (key: "kcal" | "protein", list = plates) => (list.length ? Math.round(list.reduce((n, p) => n + p.all.reduce((s, x) => s + x[key], 0), 0) / list.length) : 0);
  const byDay = days.map((d) => ({ date: d, protein: sum("protein", plates.filter((p) => p.date === d)) })).filter((d) => d.protein > 0);
  const top = Math.max(...byDay.map((d) => d.protein), 1);
  const low = byDay.length > 1 ? byDay.reduce((a, d) => (d.protein < a.protein ? d : a)) : null;
  return (
    <>
      <div className="tab-sec">
        <h2>Your food</h2>
      </div>
      <div>
        {plates.length > 0 && (
          <RowLink title={`About ${sum("protein")} g protein a plate`} sub={`${sum("kcal")} calories, across the ${plates.length} ${plates.length === 1 ? "meal" : "meals"} picked`} onClick={() => setBars(true)} />
        )}
        <ShareMenu facts={f} />
      </div>
      {bars && (
        <Sheet onClose={() => setBars(false)}>
          <h3>Protein on the plate</h3>
          <div className="protein-bars">
            {byDay.map((d) => (
              <div key={d.date} className={d === low ? "low" : undefined}>
                <b>{d.protein} g</b>
                <i style={{ height: `${(d.protein / top) * 72}%` }} />
                {shortDay(d.date)}
              </div>
            ))}
          </div>
          {low && <span>{dayName(low.date)} is the lightest. {(f.household.diet ?? "veg") === "veg" ? "Dal, rajma or paneer" : "Dal, rajma, paneer or eggs"} would lift it.</span>}
          <span className="small muted">Average for one plate, worked out from each dish's recipe. Sorted doesn't know who ate how much.</span>
          <button className="btn" onClick={() => setBars(false)}>
            Done
          </button>
        </Sheet>
      )}
    </>
  );
}

