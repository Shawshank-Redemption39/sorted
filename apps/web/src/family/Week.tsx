// Week: every meal of a Monday-to-Sunday week, and "Looks good" that anyone at home can tap.
// The meals float as plates zig-zagging down the page; an empty plate is a meal still to pick.
import { useState, type CSSProperties } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ErrorNote, Top, flash } from "../components/ui";
import { Plate, platePhoto, tablePhoto } from "../components/Plate";
import { Dock } from "../components/Cutout";
import { useFacts } from "../lib/data";
import { addDays, dayApproval, dayLabel, isCookDay, ist, mealCard, mealsOfDay, needsApproval, notesFor, notesLine, peopleFor, shortDay, weekDays, weekStart, type HomeFacts, type MealCard } from "../lib/engines";
import { useSession } from "../lib/session";
import { TONE } from "./Home";
import { DishLinks, FamilyNav, capital, useRun } from "./common";
import { KitchenNotes, Suggestions, ThankCook } from "./WeekTogether";
import "./week.css";
import "./more.css";
import "./plan.css";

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
  // The first day with a meal still to pick gets the orange pill; the others are empty plates to tap.
  const firstOpen = days.find((d) => (!f.schedule || isCookDay(d, f.schedule)) && mealsOfDay(f, d).some((m) => mealCard(f, m, now).state === "not_picked"));
  const firstOpenMeal = firstOpen ? mealsOfDay(f, firstOpen).map((m) => mealCard(f, m, now)).find((c) => c.state === "not_picked")?.meal.meal : undefined;
  const firstOpenLabel = firstOpen ? (firstOpen === today ? "today" : dayLabel(firstOpen, today)) : "";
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
        <button className={`chip${start === thisWeek ? " on" : ""}`} onClick={() => setParams({})}>
          This week
        </button>
        <button className={`chip${start !== thisWeek ? " on" : ""}`} onClick={() => setParams({ w: "next" })}>
          Next week
        </button>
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
      {/* Out, late or guests: folded shut until someone needs it, so the meals stay first. */}
      <details className="fold" id="kitchen-notes" open={notesFor !== null || undefined}>
        <summary>
          Out, late or guests?
          <span className="small muted">Tell the kitchen who's eating</span>
        </summary>
        <KitchenNotes key={notesFor ?? "today"} f={f} initialDate={notesFor ?? undefined} />
      </details>
      <div className="wk-field">
        {days.map((d) => {
          const node = <WeekDay key={d} f={f} date={d} today={today} onNotes={() => openNotes(d)} first={slot} />;
          slot += weekSlots(f, d);
          return node;
        })}
      </div>
      {strip.some((d) => d > addDays(today, AHEAD)) && <p className="small muted center">Days further ahead open here as they come closer.</p>}
      {/* As in the plan for this screen: suggestions first, then "does the week look good?", then thanks. */}
      <Suggestions f={f} />
      {approvalCard}
      <ThankCook f={f} />
      {firstOpen && firstOpenMeal && (
        <Dock>
          <Link className="btn" to={`/pick/${firstOpen}/${firstOpenMeal}`}>
            Pick {firstOpen === today ? "today's" : `${firstOpenLabel}'s`} food
          </Link>
        </Dock>
      )}
      {toast.node}
      <FamilyNav />
    </div>
  );
}

/** How many plates a day puts in the zig-zag (an off day with nothing on it has none). */
function weekSlots(f: HomeFacts, date: string) {
  const off = f.schedule && !isCookDay(date, f.schedule);
  const meals = mealsOfDay(f, date);
  return off && meals.every((m) => !m.dishes.length) ? 0 : meals.length;
}

/** One day: its meals as plates, then a line with who approved it and what's left to do. */
function WeekDay({ f, date, today, onNotes, first }: { f: HomeFacts; date: string; today: string; onNotes: () => void; first: number }) {
  const now = new Date();
  const off = f.schedule && !isCookDay(date, f.schedule);
  const cards = mealsOfDay(f, date).map((m) => mealCard(f, m, now));
  const label = date === today ? "Today" : dayLabel(date, today);
  const short = shortDay(date).toUpperCase();
  // The same head as the day's card on Today: who approved it, or that it waits for an Approve.
  const approval = off ? null : dayApproval(cards.map((c) => c.meal));
  const people = Math.max(0, ...cards.filter((c) => c.state !== "no_cooking").map((c) => peopleFor(f, c.meal)));
  // Check it yourself, when the cook didn't (or has no WhatsApp number to check with), as Today offers.
  const yours = cards.some((c) => c.state === "check_yourself" || (c.state === "waiting_check" && !f.cook?.phone && !needsApproval(c.meal)));
  if (off && cards.every((c) => !c.meal.dishes.length))
    return (
      <div className="wk-off" id={`day-${date}`}>
        <span className="day-k">{date === today ? `${short} · Today` : short}</span>
        <p className="muted">{cards[0]?.line ?? "No cooking"}.</p>
      </div>
    );
  return (
    <>
      {cards.map((c, i) => {
        const n = first + i;
        const right = n % 2 === 1;
        return (
          <WeekPlate
            key={c.meal.meal}
            id={i === 0 ? `day-${date}` : undefined}
            f={f}
            c={c}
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
        {approval?.by ? (
          <span className="st ok">Approved by {approval.by}</span>
        ) : approval?.waiting ? (
          <Link className="st no" to={`/tomorrow/${date}`}>
            {cards.some((c) => c.meal.suggested) ? "Sorted's idea · Approve" : "Needs an Approve"}
          </Link>
        ) : null}
        {(yours || !off) && (
          <span className="acts">
            {yours && (
              <Link className="btn sm secondary" to={`/check/${date}`}>
                Check {date === today ? "today's" : `${label}'s`} ingredients
              </Link>
            )}
            {!off && (
              <button className="link" style={{ textAlign: "left" }} onClick={onNotes}>
                Guests or someone out?
              </button>
            )}
          </span>
        )}
      </div>
    </>
  );
}

/** The dish a meal's plate shows: one with a photo if any, else the first that isn't a side. */
function heroDish(c: MealCard) {
  const ds = c.meal.dishes;
  return ds.find((d) => platePhoto(d.name, d.dish_id)) ?? ds.find((d) => tablePhoto(d.name, d.dish_id)) ?? ds.find((d) => !/^(roti|rice|steamed rice|plain rice|chapati|phulka)$/i.test(d.name)) ?? ds[0];
}

/** A meal floating as a plate: the day and meal, the dishes (each opens its screen), the status word,
 *  and what Today's meal line offers: Change, Undo, "Was it cooked?". An empty plate goes to Pick. */
function WeekPlate({ f, c, i, dayK, id, style }: { f: HomeFacts; c: MealCard; i: number; dayK: string; id?: string; style?: CSSProperties }) {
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
    <div className="float-plate wk-plate" id={id} style={style}>
      <Link className="wk-pv" to={to} aria-label={hero ? `${hero.name}: what goes into it` : cooking ? `Pick ${m.meal} for ${dayK}` : `${m.meal}: no cooking`}>
        <span className="bob" style={{ "--d": `${5.2 + (i % 3) * 0.9}s`, "--dl": `-${(i % 7) * 1.3}s` } as CSSProperties}>
          <span>{hero ? <Plate name={hero.name} id={hero.dish_id} ings={hero.ingredients.map((x) => x.item_id ?? x.name)} size={128} /> : <span className="plate-empty stone" style={{ width: 128, height: 128, opacity: cooking ? 1 : 0.55 }} />}</span>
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
        <Link className="link wk-change" to={`/pick/${m.date}/${m.meal}`}>
          Change
        </Link>
      )}
      {error && <span className="error">{error}</span>}
    </div>
  );
}
