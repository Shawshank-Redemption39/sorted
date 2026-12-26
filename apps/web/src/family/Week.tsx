// Week: every meal of a Monday-to-Sunday week. Food is approved a day at a time, not here.
// It can be minimised to one day, like Google Calendar: the strip of days stays, and a tap on it
// picks the day shown. This phone remembers which way it was left.
// The meals float as plates zig-zagging down the page; an empty plate is a meal still to pick.
import { useState, type CSSProperties } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Sheet, Top } from "../components/ui";
import { AwayForm, AwayLines } from "./Eating";
import { KeepMyFood, OffSheet, WhoSheet, offWords } from "./MealBits";
import { Plate, platePhoto, wellKnown } from "../components/Plate";
import { Dock } from "../components/Cutout";
import { useFacts } from "../lib/data";
import { addDays, cookUnsure, dayLabel, isCookDay, ist, mealCard, mealsOfDay, listWords, needsApproval, notesFor, notesLine, peopleFor, shortDay, swappedToday, weekDays, weekStart, type HomeFacts, type Meal, type MealCard, type MealRow } from "../lib/engines";
import { useSession } from "../lib/session";
import { TONE } from "./Home";
import { DishLinks, askWords, capital, useRun, waitsForApproval } from "./common";
import { AddDish } from "./WeekTogether";
import "./more.css";
import "./plan.css";

/** Sorted reads meals from yesterday to 10 days ahead, so the week view stops there. */
const AHEAD = 10;
const SMALL_KEY = "sorted.week.small";

export function Week() {
  const { householdId } = useSession();
  const f = useFacts(householdId).data;
  const [params, setParams] = useSearchParams();
  // Opened over the page: who eats one meal, a day the cook is off, or a trip of a few days.
  const [open, setOpen] = useState<Opened | null>(null);
  const close = () => setOpen(null);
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
  // Sorted's ideas aren't planned until someone approves or picks them (Today says "Needs an Approve" too).
  const planned = cooking.filter((c) => c.meal.dishes.length && !c.meal.suggested).length;

  const strip = weekDays(start);
  // Minimised: only this day shows. The one tapped, or the first day still open in this week.
  const shownDay = picked && days.includes(picked) ? picked : days[0];
  const resize = (on: boolean) => {
    localStorage.setItem(SMALL_KEY, on ? "1" : "0");
    setPicked(null);
    setSmall(on);
  };
  const shownDays = small && shownDay ? [shownDay] : days;
  // The first day on the page with a meal still to pick gets the orange pill; the others are empty plates to tap.
  const firstOpen = shownDays.find((d) => (!f.schedule || isCookDay(d, f.schedule)) && mealsOfDay(f, d).some((m) => mealCard(f, m, now).state === "not_picked"));
  const firstOpenMeal = firstOpen ? mealsOfDay(f, firstOpen).map((m) => mealCard(f, m, now)).find((c) => c.state === "not_picked")?.meal.meal : undefined;
  const firstOpenLabel = firstOpen ? (firstOpen === today ? "today" : dayLabel(firstOpen, today)) : "";

  // Plates zig-zag across the whole page: one after another, left then right, a day's line under each day.
  let slot = 0;
  return (
    <div className="page week-page">
      <Top
        back="/"
        right={
          <span className="date-chip">
            {planned} of {cooking.length} planned
          </span>
        }
      />
      <header className="plan-head">
        <h1 className="hl-big">{start === thisWeek ? "This week's food." : "Next week's food."}</h1>
        <p className="hl-sub">
          {firstOpen ? (
            <>
              <b>{capital(firstOpenLabel)} is open.</b> Tap an empty plate to pick.
            </>
          ) : (
            "Tap a dish to see what goes into it."
          )}
        </p>
      </header>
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
      <div className="week-strip">
        {strip.map((d) => {
          const open = d >= today && d <= addDays(today, AHEAD);
          // A dot per meal: filled once picked or approved, hollow while it waits (Sorted's idea included). Off days have none.
          const dots = open && (!f.schedule || isCookDay(d, f.schedule)) ? mealsOfDay(f, d).map((m) => (m.dishes.length && !m.suggested ? "go" : "wait")) : [];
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
      <button className="tab-link week-away" onClick={() => setOpen({ s: "away" })}>
        Someone away for a few days?
      </button>
      <AwayLines f={f} />
      {open?.s === "who" && <WhoSheet f={f} at={open} onClose={close} />}
      {open?.s === "off" && <OffSheet f={f} date={open.date} onClose={close} />}
      {open?.s === "away" && (
        <Sheet onClose={close}>
          <h3>Away for a few days</h3>
          <AwayForm f={f} from={shownDay ?? today} onSaved={close} />
        </Sheet>
      )}
      {/* What the cook said today that changed, or may change, the plan: kept here for the day. */}
      {[swappedToday(f, now), cookUnsure(f, now)].filter((e) => e !== null).map((e) => (
        <div className="card float" key={e.id} role="status">
          <strong>{e.title}</strong>
          {e.body && <span className="small muted">{e.body}</span>}
        </div>
      ))}
      <div className="wk-field">
        {shownDays.map((d) => {
          const node = <WeekDay key={d} f={f} date={d} today={today} onOpen={setOpen} first={slot} />;
          slot += weekSlots(f, d);
          return node;
        })}
      </div>
      {!small && strip.some((d) => d > addDays(today, AHEAD)) && <p className="small muted center">Days further ahead open here as they come closer.</p>}
      <AddDish f={f} />
      {firstOpen && firstOpenMeal && (
        <Dock>
          <Link className="btn" to={`/pick/${firstOpen}/${firstOpenMeal}?flow=1`}>
            Pick {firstOpen === today ? "today's" : `${firstOpenLabel}'s`} food
          </Link>
        </Dock>
      )}
    </div>
  );
}

type Opened = { s: "who"; date: string; meal: Meal } | { s: "off"; date: string } | { s: "away" };

function Chevron({ up }: { up: boolean }) {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={up ? "M3 9l4-4 4 4" : "M3 5l4 4 4-4"} />
    </svg>
  );
}

/** How many plates a day puts in the zig-zag (an off day with nothing on it has none). */
function weekSlots(f: HomeFacts, date: string) {
  const off = f.schedule && !isCookDay(date, f.schedule);
  const meals = mealsOfDay(f, date);
  return off && meals.every((m) => !m.dishes.length) ? 0 : meals.length;
}

/** Who said yes to a day's food: only once nothing on it still waits for a yes. */
function approvedBy(meals: MealRow[]): string | null {
  const food = meals.filter((m) => m.dishes.length && !m.no_cooking);
  if (!food.length || food.some(needsApproval)) return null;
  const names = [...new Set(food.map((m) => m.approved_by).filter((x): x is string => Boolean(x)))];
  return names.length ? listWords(names) : null;
}

/** One day: its meals as plates, then a line with who approved it and what's left to do. */
function WeekDay({ f, date, today, onOpen, first }: { f: HomeFacts; date: string; today: string; onOpen: (o: Opened) => void; first: number }) {
  const now = new Date();
  const off = f.schedule && !isCookDay(date, f.schedule);
  const cards = mealsOfDay(f, date).map((m) => mealCard(f, m, now));
  const label = date === today ? "Today" : dayLabel(date, today);
  const short = shortDay(date).toUpperCase();
  const approved = off ? null : approvedBy(cards.map((c) => c.meal));
  const people = Math.max(0, ...cards.filter((c) => c.state !== "no_cooking").map((c) => peopleFor(f, c.meal)));
  // Check it yourself, when the cook didn't (or has no WhatsApp number to check with), as Today offers.
  const yours = cards.some((c) => c.state === "check_yourself" || (c.state === "waiting_check" && !f.cook?.phone && !needsApproval(c.meal)));
  if (off && cards.every((c) => !c.meal.dishes.length))
    return (
      <div className="wk-off week-day" id={`day-${date}`}>
        <span className="day-k">{date === today ? `${short} · Today` : short}</span>
        <p className="muted">{cards[0]?.line ?? "No cooking"}.</p>
        <button className="tab-link" onClick={() => onOpen({ s: "off", date })}>
          {offWords(cards[0]?.meal.no_cooking ?? null)}
        </button>
      </div>
    );
  const ideas = cards.some((c) => c.meal.suggested);
  // Once a meal's time has gone by, nobody need approve it.
  const waits = cards.some((c) => waitsForApproval(f, c.meal, now) || (c.meal.suggested && !c.locked && date > today));
  return (
    <section className="week-day" id={`day-${date}`}>
      {cards.map((c, i) => {
        const n = first + i;
        const right = n % 2 === 1;
        return (
          <WeekPlate
            key={c.meal.meal}
            f={f}
            c={c}
            onWho={() => onOpen({ s: "who", date, meal: c.meal.meal })}
            i={n}
            dayK={`${date === today ? `${short} · Today` : short} · ${c.meal.meal}`}
            style={{ gridColumn: right ? 2 : 1, marginTop: right && cards.length > 1 ? 72 : 0 }}
          />
        );
      })}
      <div className="wk-foot">
        <span className="day-name">
          {label}
          {!off && people ? <small> · for {people}</small> : null}
        </span>
        {approved ? (
          <span className="st ok">Approved by {approved}</span>
        ) : waits ? (
          <Link className="st no" to={`/tomorrow/${date}`}>
            {ideas ? "Suggested · Check" : "Needs OK · Approve"}
          </Link>
        ) : null}
        {yours && (
          <span className="acts">
            <Link className="btn sm secondary" to={`/check/${date}`}>
              Check {date === today ? "today's" : `${label}'s`} ingredients
            </Link>
          </span>
        )}
        {(f.change_requests ?? [])
          // An older no is forgotten once they ask again.
          .filter((r, i, all) => r.date === date && r.asked_by_id === f.me?.id && (r.status === "open" || (r.status === "kept" && !all.slice(i + 1).some((x) => x.asked_by_id === r.asked_by_id && x.date === r.date && x.meal === r.meal))))
          .map((r) => (
            <div key={r.id} className="note">
              {r.status === "open"
                ? `Waiting for ${capital(r.ask_to ?? "them")} to OK ${askWords(r)} for ${r.meal}.`
                : `${capital(r.ask_to ?? "They")} kept ${r.meal} as it was. You had asked for ${askWords(r)}.`}
            </div>
          ))}
      </div>
    </section>
  );
}

/** The dish a meal's plate shows: one with a photo if any, else the first that isn't a side. */
function heroDish(c: MealCard) {
  const ds = c.meal.dishes;
  return ds.find((d) => platePhoto(d.name, d.dish_id)) ?? ds.find((d) => wellKnown(d.dish_id)) ?? ds.find((d) => !/^(roti|rice|steamed rice|plain rice|chapati|phulka)$/i.test(d.name)) ?? ds[0];
}

/** A meal floating as a plate: the day and meal, the dishes (each opens its screen), the status word,
 *  and what Today's meal line offers: Change, Undo, "Was it cooked?". An empty plate goes to Pick. */
function WeekPlate({ f, c, i, dayK, style, onWho }: { f: HomeFacts; c: MealCard; i: number; dayK: string; style?: CSSProperties; onWho: () => void }) {
  const { householdId } = useSession();
  const { run, busy, error } = useRun();
  const m = c.meal;
  const cooking = c.state !== "no_cooking";
  const hero = cooking ? heroDish(c) : undefined;
  const canChange = !c.locked && c.state !== "cooked" && !c.askCooked;
  const notes = notesLine(notesFor(f, m.date, m.meal), peopleFor(f, m), m.meal);
  // The same words as the meal's line on Today.
  const line =
    m.suggested && needsApproval(m) && !c.locked
      ? { text: "Sorted's idea. Not picked yet", tone: "act" }
      : (c.state === "waiting_check" || c.state === "check_yourself") && !f.cook?.phone
        ? { text: "You check the ingredients yourself", tone: "act" }
        : { text: c.line, tone: TONE[c.state] };
  const tone = line.tone === "go" ? "ok" : line.tone === "act" ? "act" : line.tone === "wait" ? "way" : "mu";
  const to = hero && m.id ? `/dish/${m.id}/${hero.position}` : `/pick/${m.date}/${m.meal}`;
  const pickedBy = m.picked_by && m.dishes.length && !m.suggested ? capital(m.picked_by) : null;
  const me = Boolean(f.me && m.picked_by_id === f.me.id);
  return (
    <div className="float-plate wk-plate" style={style}>
      <Link className="wk-pv" to={to} aria-label={hero ? `${hero.name}: what goes into it` : cooking ? `Pick ${m.meal} for ${dayK}` : `${m.meal}: no cooking`}>
        <span className="bob" style={{ "--d": `${5.2 + (i % 3) * 0.9}s`, "--dl": `-${(i % 7) * 1.3}s` } as CSSProperties}>
          <span>{hero ? <Plate name={hero.name} id={hero.dish_id} size={128} /> : <span className="plate-empty stone" style={{ width: 128, height: 128, opacity: cooking ? 1 : 0.55 }} />}</span>
        </span>
      </Link>
      <span className="day-k">
        {dayK}
        {pickedBy && (
          <span className="avs" role="img" aria-label={`Picked by ${me ? "you" : pickedBy}`} title={`Picked by ${me ? "you" : pickedBy}`}>
            <i className={me ? "me" : ""}>{pickedBy[0]}</i>
          </span>
        )}
      </span>
      <b>{m.dishes.length && cooking ? <DishLinks m={m} /> : cooking ? "Nothing yet" : "No cooking"}</b>
      {!c.askCooked && (
        <small className={tone}>
          {!m.dishes.length && cooking && c.state === "not_picked" ? "Tap to pick" : line.text}
          {c.canUndoCooked && (
            <button className="linkish" disabled={busy} onClick={() => run("undo_cooked", { p_household: householdId, p_date: m.date, p_meal: m.meal })}>
              Undo
            </button>
          )}
        </small>
      )}
      {c.askCooked && (
        <div className="wk-ask">
          <span>Was {m.meal} cooked?</span>
          <div className="row2">
            <button className="btn sm secondary" disabled={busy} onClick={() => run("say_cooked", { p_household: householdId, p_date: m.date, p_meal: m.meal, p_cooked: true })}>
              Yes
            </button>
            <button className="btn sm secondary" disabled={busy} onClick={() => run("say_cooked", { p_household: householdId, p_date: m.date, p_meal: m.meal, p_cooked: false })}>
              No
            </button>
          </div>
        </div>
      )}
      {notes && cooking && <small className="wk-notes">{capital(notes)}</small>}
      {canChange && m.dishes.length > 0 && (
        <span className="wk-acts">
          <Link className="tab-link" to={`/pick/${m.date}/${m.meal}`}>
            Change
          </Link>
          <button className="tab-link" onClick={onWho} aria-label={`Who's eating: ${dayK}`}>
            For {peopleFor(f, m)}
          </button>
        </span>
      )}
      {c.state === "cooking" && <KeepMyFood f={f} m={m} className="tab-link" />}
      {error && <span className="error">{error}</span>}
    </div>
  );
}
