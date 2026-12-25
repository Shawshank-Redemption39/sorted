// Meals: what the home eats next, big, and the days after it under it. (Wireframe approved 25 Dec;
// it took the place of the old Today and Week pages.)
//
//   - the next meal on the thali, with Change and Who's eating
//   - the days ahead, a line a meal; a line says something extra only when somebody must act
//   - what the week's food adds up to
//   - in the strip above the tabs, the one thing waiting for you; no strip when nothing is
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ChangeAsks } from "./ApproveFood";
import { AwayForm, AwayLines, useWho } from "./Eating";
import { ShareMenu } from "./Extras";
import { FirstPrompts } from "./FirstPrompts";
import { FamilyNav, DishLinks, SettingsGear, askWords, capital, cookOf, isNotAgain, myAsk, useRun } from "./common";
import { useNeedStrip, type Need } from "./needStrip";
import { Chip, ErrorNote, RowLink, Sheet, Stepper, Strip, useToast } from "../components/ui";
import { Plates, Thali } from "../components/Plate";
import { flash } from "../components/Flash";
import { rpc, useFacts } from "../lib/data";
import {
  addDays, awayOn, cookConfirmed, cookNotes, cookUnsure, dayLabel, dayName, firstPlanDays, homePlan, isCookDay, ist, mealCard, mealsOfDay, mealWord, needsApproval, noCookingWords, notesFor, notesLine, peopleFor, planDays, shortDay, swappedToday,
  type ChangeRequest, type HomeAsk, type HomeFacts, type HomeMeal, type Meal, type MealCard, type MealRow, type NoCooking, type Suggestion,
} from "../lib/engines";
import { plateFor, useFood } from "../lib/food";
import { useSession } from "../lib/session";
import { useSuggestDays } from "../lib/suggest";
import "./meals.css";

/** Sorted reads meals up to 10 days ahead. The list opens on the first six; "Next week" shows the rest. */
const AHEAD = 10;
const FIRST = 5;

export function Meals() {
  const { householdId, refresh } = useSession();
  const f = useFacts(householdId).data;
  const toast = useToast();
  useNewEvents(f, toast.show);
  useSuggestDays(f);
  useEffect(() => {
    if (!householdId) return;
    const t = setTimeout(() => rpc("mark_events_seen", { p_household: householdId }).then(refresh, () => {}), 4000);
    return () => clearTimeout(t);
  }, [householdId, refresh]);
  const [open, setOpen] = useState<Opened | null>(null);
  const [away, setAway] = useState(false);
  if (!f) return <div className="page tab" />;
  const now = new Date();
  const today = ist(now).date;
  // A new home's first plan is two cooking days (setup ends on "Plan Tue and Wed"); after that the
  // strip asks about the next day only.
  const plan = homePlan(f, now, firstPlanDays(f, now));
  const next = plan.meals[plan.hero];
  const days = Array.from({ length: AHEAD + 1 }, (_, i) => addDays(today, i));
  const suggestions = (f.suggestions ?? []).filter((s) => s.status === "open");

  return (
    <div className="page tab meals">
      <div className="tab-head">
        <h1>Meals</h1>
        <SettingsGear />
      </div>

      <NextMeal f={f} next={next} onOpen={setOpen} />

      <div className="days" role="list" aria-label="The other days">
        {days.map((d) => (
          <DayCard key={d} f={f} date={d} hero={next?.card.meal} today={today} now={now} onOpen={setOpen} />
        ))}
      </div>
      <button className="tab-link days-away" onClick={() => setAway(true)}>
        Away for a few days?
      </button>

      {suggestions.length > 0 && (
        <div className="tab-sec">
          <h2>Suggested earlier</h2>
        </div>
      )}
      {suggestions.map((s) => (
        <SuggestionCard key={s.id} f={f} s={s} today={today} />
      ))}

      {open?.sheet === "meal" && <MealSheet f={f} at={open} now={now} onWho={() => setOpen({ ...open, sheet: "who" })} onClose={() => setOpen(null)} />}
      {open?.sheet === "who" && <WhoSheet f={f} at={open} onClose={() => setOpen(null)} />}
      {open?.sheet === "off" && <OffSheet f={f} date={open.date} onClose={() => setOpen(null)} />}
      {away && (
        <Sheet onClose={() => setAway(false)}>
          <h3>Away for a few days</h3>
          <AwayForm f={f} from={next?.card.meal.date ?? today} onSaved={() => setAway(false)} />
        </Sheet>
      )}
      <FirstPrompts f={f} />
      {toast.node}
      <MealsNav f={f} asks={plan.asks.filter((a) => !["pick", "approve", "buy"].includes(a.kind))} />
    </div>
  );
}

type Opened = { sheet: "meal" | "who" | "off"; date: string; meal: Meal };

/** "Dal tadka, rice": the first dish as written, the others joined to it. */
const mealName = (m: MealRow) => m.dishes.map(({ name }) => (name === "Steamed rice" ? "Rice" : name)).map((n, i) => (i ? n[0]!.toLowerCase() + n.slice(1) : n)).join(", ");
const whenWords = (date: string, meal: Meal, today: string) => (date === today ? (meal === "dinner" ? "Tonight" : `Today's ${meal}`) : `${dayLabel(date, today)} ${meal}`);

// ---------- The next meal ----------

function NextMeal({ f, next, onOpen }: { f: HomeFacts; next: HomeMeal | undefined; onOpen: (o: Opened) => void }) {
  const today = ist(new Date()).date;
  if (!next) {
    return (
      <section className="tray next-meal">
        <div className="nm-top">
          <div className="nm-words">
            <span>Today</span>
            <h2>Nothing planned</h2>
          </div>
          <Thali names={[]} />
        </div>
      </section>
    );
  }
  const c = next.card;
  const m = c.meal;
  const has = c.state !== "no_cooking" && m.dishes.length > 0;
  const title = has ? mealName(m) : c.state === "no_cooking" || (c.state === "not_picked" && next.tone === "off") ? "No cooking" : "Nothing picked yet";
  const at = { date: m.date, meal: m.meal };
  const canPick = !has && !c.locked && c.state !== "cooked" && next.word !== "Not picked"; // a meal whose time has gone by is not offered
  const when = whenWords(m.date, m.meal, today);
  return (
    <section className="tray next-meal">
      <div className="nm-top">
        <div className="nm-words">
          <span>{when}</span>
          {canPick && title === "Nothing picked yet" ? (
            <Link className="tray-btn" to={`/pick/${m.date}/${m.meal}`}>
              Pick {m.meal}
            </Link>
          ) : (
            <h2 className={title.length > 60 ? "longer" : title.length > 34 ? "long" : undefined}>{title}</h2>
          )}
        </div>
        <Thali names={has ? m.dishes.map((d) => d.name) : []} />
        {has && <button className="nm-open" aria-label={`See ${when.toLowerCase()}`} onClick={() => onOpen({ sheet: "meal", ...at })} />}
        {canPick && title !== "Nothing picked yet" && <Link className="nm-open" aria-label={`Pick ${m.meal}`} to={`/pick/${m.date}/${m.meal}`} />}
      </div>
    </section>
  );
}

const askedLine = (r: ChangeRequest) => `Asked ${capital(r.ask_to ?? "them")} for ${askWords(r)}, waiting`;

/** Once cooking has started the count is fixed, but anyone eating can still say they'll be late. */
function KeepMyFood({ f, m, className }: { f: HomeFacts; m: MealRow; className: string }) {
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

/** Under the dish: when the cook comes, or what the meal is waiting for. */
function nextLine(f: HomeFacts, next: HomeMeal): string {
  const c = next.card;
  const settled = c.state === "all_there" || c.state === "ready" || c.state === "waiting_check";
  if (settled && next.tone === "go" && next.comes) return `${capital(cookOf(f))} comes at ${next.comes}`;
  return c.line;
}

// ---------- The other days ----------

/** One day, small: what is cooked, lunch then dinner. A tap opens the day. */
function DayCard({ f, date, hero, today, now, onOpen }: { f: HomeFacts; date: string; hero: MealRow | undefined; today: string; now: Date; onOpen: (o: Opened) => void }) {
  // Of the day on the thali, only what comes after it.
  if (hero && date < hero.date) return null;
  const meals = mealsOfDay(f, date).filter((m) => date !== hero?.date || (hero.meal === "lunch" && m.meal === "dinner"));
  if (!meals.length) return null;
  const off = f.schedule !== null && !isCookDay(date, f.schedule);
  const picked = meals.filter((m) => m.dishes.length && !m.no_cooking);
  const inner = (
    <>
      <b>{date === today ? "Tonight" : shortDay(date)}</b>
      <Plates names={picked.length ? picked.map((m) => m.dishes[0]!.name) : [] } size={44} />
      <span className="dc-names">
        {picked.length ? picked.map((m) => <span key={m.meal}>{m.dishes[0]!.name}</span>) : <span>{off ? `${capital(cookOf(f))} is ${f.schedule?.leave_dates.includes(date) ? "on leave" : "off"}` : meals.every((m) => m.no_cooking) ? "No cooking" : "Pick"}</span>}
      </span>
    </>
  );
  if (off && !picked.length)
    return (
      <button role="listitem" className="day-card" onClick={() => onOpen({ sheet: "off", date, meal: meals[0]!.meal })}>
        {inner}
      </button>
    );
  return (
    <Link role="listitem" className="day-card" to={date === today ? `/pick/${date}/dinner` : `/tomorrow/${date}`}>
      {inner}
    </Link>
  );
}


function Day({ f, date, today, now, hide, asked, onOpen }: { f: HomeFacts; date: string; today: string; now: Date; hide: (m: MealRow) => boolean; asked: boolean; onOpen: (o: Opened) => void }) {
  const cards = mealsOfDay(f, date).map((m) => mealCard(f, m, now));
  const off = f.schedule !== null && !isCookDay(date, f.schedule);
  const rows = cards.filter((c) => !hide(c.meal));
  const empty = cards.every((c) => !c.meal.dishes.length);
  // Days being planned now and not approved yet. The strip already asks about the nearest one.
  const waits = !asked && planDays(f, now).includes(date) && cards.some((c) => needsApproval(c.meal));
  const replies = (f.change_requests ?? []).filter((r) => r.date === date && r.asked_by_id === f.me?.id && r.status === "kept");
  if (!rows.length && !replies.length && !waits && !awayOn(f, today, date).length) return null;
  const cookOff = `${capital(cookOf(f))} is ${f.schedule?.leave_dates.includes(date) ? "on leave" : "off"}`;
  return (
    <div className="day-row" id={`day-${date}`}>
      <div className="day-date">
        <b>{date === today ? "Today" : shortDay(date)}</b>
        <span>{Number(date.slice(8))}</span>
      </div>
      <div className="day-meals">
        {off && !empty && rows.length > 0 && <p className="day-note above">{cookOff}</p>}
        {off && empty && rows.length > 0 ? (
          <div className="day-off">
            <span>{cookOff}</span>
            {date >= today && (
              <button className="tab-link" onClick={() => onOpen({ sheet: "off", date, meal: cards[0]!.meal.meal })}>
                {offWords(cards[0]!.meal.no_cooking)}
              </button>
            )}
          </div>
        ) : (
          rows.map((c) => <MealLine key={c.meal.meal} f={f} c={c} onOpen={onOpen} />)
        )}
        {replies.map((r) => (
          <p key={r.id} className="day-note">
            {capital(r.ask_to ?? "They")} kept {r.meal} as it was. You had asked for {askWords(r)}.
          </p>
        ))}
        <AwayLines f={f} date={date} />
        {waits && (
          <Link className="tab-link" to={`/tomorrow/${date}`}>
            Approve {dayName(date)}
          </Link>
        )}
      </div>
    </div>
  );
}

const offWords = (n: NoCooking | null) => (n === "eating_out" ? "Eating out" : n === "away" ? "We're away" : n === "family_cooks" ? "We'll cook" : "Plan it");

function MealLine({ f, c, onOpen }: { f: HomeFacts; c: MealCard; onOpen: (o: Opened) => void }) {
  const m = c.meal;
  const word = mealWord(m.meal);
  const guests = notesFor(f, m.date, m.meal).reduce((n, x) => n + (x.kind === "guest" ? x.count : 0), 0);
  const tag = guests > 0 && (
    <span className="guest-tag">
      {guests} guest{guests > 1 ? "s" : ""}
    </span>
  );
  if (!m.dishes.length || m.no_cooking) {
    const over = c.state === "not_picked" && c.line === "Nothing was picked";
    return (
      <Link className={`meal-line${over ? " over" : ""}`} to={`/pick/${m.date}/${m.meal}${m.no_cooking ? "" : "?flow=1"}`}>
        <span className="ml-plates">
          <span className="no-plate" />
        </span>
        <span className="ml-text">
          {m.no_cooking ? (
            <>
              <b>{offWords(m.no_cooking) === "Plan it" ? "No cooking" : offWords(m.no_cooking)}</b>
              <span>{word}</span>
            </>
          ) : (
            <b className={over ? "muted" : "pick"}>{over ? `No ${m.meal} picked` : `Pick ${m.meal}`}</b>
          )}
        </span>
        {tag}
      </Link>
    );
  }
  const asked = myAsk(f, m.date, m.meal);
  const missing = c.state === "needs_buying" ? c.missing.map((r) => r.name) : [];
  return (
    <button className="meal-line" onClick={() => onOpen({ sheet: "meal", date: m.date, meal: m.meal })}>
      <span className="ml-plates">
        <Plates names={m.dishes.map((d) => d.name).slice(0, 2)} size={42} />
      </span>
      <span className="ml-text">
        <b>{mealName(m)}</b>
        <span>
          {word}
          {c.state === "cooked" ? ", cooked" : c.state === "not_cooked" ? ", not cooked" : ""}
          {m.suggested ? ", Sorted's idea" : ""}
          {asked ? `, asked ${capital(asked.ask_to ?? "them")} for ${askWords(asked)}` : ""}
        </span>
        {missing.length > 0 && <span className="need">{missing.length === 1 ? missing[0] : `${missing.length} things`} to buy</span>}
      </span>
      {tag}
    </button>
  );
}

// ---------- One meal ----------

function MealSheet({ f, at, now, onWho, onClose }: { f: HomeFacts; at: Opened; now: Date; onWho: () => void; onClose: () => void }) {
  const { run, busy, error } = useRun();
  const food = useFood(f.household.id).data;
  const m = mealsOfDay(f, at.date).find((x) => x.meal === at.meal);
  // Someone else cleared this meal while it was open: close it, so it doesn't pop up again later.
  const gone = !m?.dishes.length;
  useEffect(() => {
    if (gone) onClose();
  }, [gone]);
  if (!m || gone) return null;
  const c = mealCard(f, m, now);
  const today = ist(now).date;
  const people = peopleFor(f, m);
  const notes = notesLine(notesFor(f, m.date, m.meal), people, m.meal);
  const plates = food ? m.dishes.map((d) => plateFor(food, d, people)) : [];
  const kcal = plates.reduce((n, p) => n + p.kcal, 0);
  const cost = plates.length && plates.every((p) => p.cost !== null) ? plates.reduce((n, p) => n + p.cost!, 0) : null;
  const canChange = !c.locked && c.state !== "cooked" && !(m.date === today && c.askCooked);
  const asked = canChange ? myAsk(f, m.date, m.meal) : undefined;
  const theirs = m.approved_by_id && m.approved_by_id !== f.me?.id ? capital(m.approved_by ?? "them") : null;
  const say = (cooked: boolean) => run("say_cooked", { p_household: f.household.id, p_date: m.date, p_meal: m.meal, p_cooked: cooked });
  return (
    <Sheet onClose={onClose}>
      <div className="meal-sheet">
        <Plates names={m.dishes.map((d) => d.name).slice(0, 3)} size={64} />
        <div className="grow stack tight">
          <span className="muted">{whenWords(m.date, m.meal, today)}</span>
          <h3>
            <DishLinks m={m} />
          </h3>
        </div>
      </div>
      {kcal > 0 && (
        <span className="num">
          About {kcal} calories, {Math.round(plates.reduce((n, p) => n + p.protein, 0))} g protein{cost !== null ? `, ₹${Math.round(cost)}` : ""} a plate
        </span>
      )}
      <span>{c.line}</span>
      {asked && <b>{askedLine(asked)}</b>}
      {m.approved_by && <span className="muted">Approved by {m.approved_by_id === f.me?.id ? "you" : capital(m.approved_by)}</span>}
      {c.state !== "cooked" && cookConfirmed(m) && <span className="muted">{capital(cookOf(f))} confirmed it by name</span>}
      {notes && <span className="muted">{capital(notes)}</span>}
      <span className="muted">Tap a dish for its recipe, to leave something out, or to say how it was.</span>
      <ErrorNote error={error} />
      {c.askCooked && (
        <>
          <b>Was {m.meal} cooked?</b>
          <div className="row2">
            <button className="btn" disabled={busy} onClick={() => say(true)}>
              Yes
            </button>
            <button className="btn secondary" disabled={busy} onClick={() => say(false)}>
              No
            </button>
          </div>
        </>
      )}
      {c.canUndoCooked && (
        <button className="btn secondary" disabled={busy} onClick={() => run("undo_cooked", { p_household: f.household.id, p_date: m.date, p_meal: m.meal })}>
          {c.state === "cooked" ? "Not cooked? Undo" : "Undo “not cooked”"}
        </button>
      )}
      {canChange && (
        <>
          {!asked && (
            <Link className="btn" to={`/pick/${m.date}/${m.meal}`}>
              {theirs ? `Ask ${theirs} to change it` : "Change dish"}
            </Link>
          )}
          <button className="btn secondary" onClick={onWho}>
            Who's eating
          </button>
        </>
      )}
      {m.date === today && c.state === "cooking" && <KeepMyFood f={f} m={m} className="btn secondary" />}
    </Sheet>
  );
}

function WhoSheet({ f, at, onClose }: { f: HomeFacts; at: Opened; onClose: () => void }) {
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
              <span className="avatar sm" aria-hidden="true">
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
function OffSheet({ f, date, onClose }: { f: HomeFacts; date: string; onClose: () => void }) {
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

// ---------- What the food adds up to ----------

function YourFood({ f, days }: { f: HomeFacts; days: string[] }) {
  const food = useFood(f.household.id).data;
  const [bars, setBars] = useState(false);
  const meals = f.meals.filter((m) => days.includes(m.date) && !m.no_cooking && m.dishes.length);
  const plates = food ? meals.map((m) => ({ date: m.date, all: m.dishes.map((d) => plateFor(food, d, peopleFor(f, m))) })).filter((p) => p.all.some((x) => x.kcal > 0)) : [];
  const sum = (key: "kcal" | "protein", list = plates) => (list.length ? Math.round(list.reduce((n, p) => n + p.all.reduce((s, x) => s + x[key], 0), 0) / list.length) : 0);
  const byDay = days.map((d) => ({ date: d, protein: sum("protein", plates.filter((p) => p.date === d)) })).filter((d) => d.protein > 0);
  const top = Math.max(...byDay.map((d) => d.protein), 1);
  const low = byDay.length > 1 ? byDay.reduce((a, d) => (d.protein < a.protein ? d : a)) : null;
  const diet = { veg: "Veg", egg: "Veg and egg", nonveg: "Non-veg" }[(f.household.diet ?? "veg") as "veg" | "egg" | "nonveg"] ?? "Veg";
  return (
    <>
      <div className="tab-sec">
        <h2>Your food</h2>
      </div>
      <div>
        {plates.length > 0 && (
          <RowLink title={`About ${sum("protein")} g protein a plate`} sub={`${sum("kcal")} calories, across the ${plates.length} ${plates.length === 1 ? "meal" : "meals"} picked`} onClick={() => setBars(true)} />
        )}
        <RowLink title="Taste and diet" sub={`${diet}${f.household.no_onion_garlic ? ", no onion or garlic" : ""}`} to="/setup/taste?edit" />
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

/** Dishes suggested before anyone at home could add one directly (22 Dec); shown until answered. */
function SuggestionCard({ f, s, today }: { f: HomeFacts; s: Suggestion; today: string }) {
  const { run, error, busy } = useRun();
  const [text, setText] = useState("");
  const mine = s.by_id === f.me?.id;
  return (
    <div className="card">
      <div className="stack tight">
        <h3>{s.name}</h3>
        <span className="small muted">
          {dayLabel(s.date, today)} {s.meal} · {mine ? "you" : (s.by ?? "someone")} suggested
          {isNotAgain(f, s) ? " · someone said “not again” to this lately" : ""}
        </span>
      </div>
      {s.comments.map((c) => (
        <div key={c.id} className="comment">
          <b>{c.by ?? "Someone"}</b>
          {c.body}
        </div>
      ))}
      <div className="row">
        <input className="input" placeholder="Comment" maxLength={200} value={text} onChange={(e) => setText(e.target.value)} aria-label={`Comment on ${s.name}`} />
        <button className="btn sm secondary" style={{ width: "auto" }} disabled={!text.trim() || busy} onClick={async () => (await run("comment_suggestion", { p_suggestion: s.id, p_body: text })) && setText("")}>
          Comment
        </button>
      </div>
      <button className="btn sm" disabled={busy} onClick={() => run("add_suggestion_to_plan", { p_suggestion: s.id }, `${s.name} is in the plan`)}>
        Add to plan
      </button>
      {(mine || f.me?.role === "admin") && (
        <button className="link" onClick={() => run("drop_suggestion", { p_suggestion: s.id })}>
          Remove this suggestion
        </button>
      )}
      <ErrorNote error={error} />
    </div>
  );
}

// ---------- The strip: the one thing that needs you ----------

/** How long a just-given answer stays up, with its Undo. */
const SHOW_MS = 4000;

/** What has been read on this phone: the cook's notes and swaps stay for the day until then. */
const SEEN = "sorted.seen.cook";
const readSeen = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(SEEN) ?? "[]");
  } catch {
    return [];
  }
};

function MealsNav({ f, asks }: { f: HomeFacts; asks: HomeAsk[] }) {
  const { run, busy, error, toast } = useRun();
  const [said, setSaid] = useState<{ date: string; meal: string; cooked: boolean } | null>(null);
  const [seen, setSeen] = useState(readSeen);
  useEffect(() => {
    if (!said) return;
    const t = setTimeout(() => setSaid(null), SHOW_MS);
    return () => clearTimeout(t);
  }, [said]);
  useEffect(() => {
    if (error) toast.show({ text: error });
  }, [error, toast.show]);
  const cook = capital(cookOf(f));
  const now = new Date();
  const today = ist(now).date;
  const needs: Need[] = [];

  // 1. What the cook said that changes, or may change, the plan. Kept for the day until someone here has read it.
  const gotIt = (id: string) => {
    const all = [...seen, id].slice(-30);
    localStorage.setItem(SEEN, JSON.stringify(all));
    setSeen(all);
  };
  const swapped = swappedToday(f, now);
  const words = [
    ...cookNotes(f, now).map((e) => ({ e, sub: e.body ?? "Read what was said" })),
    { e: cookUnsure(f, now), sub: "A quick call clears it up" },
    { e: swapped, sub: f.meals.some((m) => m.date === today && m.swapped_with) ? "The plan changed to match" : "The plan is back as it was" },
  ];
  for (const { e, sub } of words)
    if (e && !seen.includes(e.id))
      needs.push({
        key: e.id,
        title: e.title,
        sub,
        sheet: () => (
          <>
            <h3>{e.title}</h3>
            {e.body && <span>{e.body}</span>}
            <button className="btn" onClick={() => gotIt(e.id)}>
              Got it
            </button>
          </>
        ),
      });
  // 2. Someone asks to change food you approved.
  const change = (f.change_requests ?? []).find((r) => r.status === "open" && r.ask_to_id === f.me?.id);
  if (change)
    needs.push({ key: "change", title: `${capital(change.asked_by ?? "Someone")} wants a change`, sub: `${change.date === today ? "Today's" : `${dayName(change.date)}'s`} ${change.meal}: ${askWords(change)}`, sheet: () => <ChangeAsks f={f} /> });
  // 3. The food itself, in the engine's order; the cook's own asks sit before the first that isn't about today.
  const waiting = f.list.filter((r) => r.waiting && !r.bought_at && !r.in_cart && !r.ordered);
  const cookAsk: Need[] = waiting.length
    ? [{ key: "cook", title: `${cook} asked for ${waiting.length === 1 ? waiting[0]!.name : `${waiting.length} things`}`, sub: waiting.length === 1 ? "Add it, or say no" : waiting.map((r) => r.name).join(", "), to: "/groceries", word: "See" }]
    : [];
  const say = async (a: HomeAsk, cooked: boolean) => {
    // The answer shows at once, while it is being saved.
    setSaid({ date: a.date, meal: a.meal ?? "meal", cooked });
    if (!(await run("say_cooked", { p_household: f.household.id, p_date: a.date, p_meal: a.meal, p_cooked: cooked }))) setSaid(null);
  };
  const food = (a: HomeAsk): Need =>
    a.kind === "cooked"
      ? {
          key: `cooked-${a.meal}`,
          title: a.title,
          sub: a.sub,
          act: (
            <span className="strip-two">
              <button className="strip-pill" disabled={busy} onClick={() => say(a, true)}>
                Yes
              </button>
              <button className="strip-pill quiet" disabled={busy} onClick={() => say(a, false)}>
                No
              </button>
            </span>
          ),
        }
      : {
          key: `${a.kind}-${a.date}`,
          title: a.title,
          sub: a.sub,
          to: a.kind === "pick" ? `/pick/${a.date}/${a.meal}?flow=1` : a.kind === "approve" ? `/tomorrow/${a.date}` : a.kind === "check" ? `/check/${a.date}` : "/groceries",
          word: a.action,
        };
  const later = asks.findIndex((a) => a.date !== today);
  const at = later < 0 ? asks.length : later;
  needs.push(...asks.slice(0, at).map(food), ...cookAsk, ...asks.slice(at).map(food));

  const { strip, sheet } = useNeedStrip(
    needs,
    said && (
      <Strip
        tone={said.cooked ? "go" : "no"}
        title={`${capital(said.meal)} marked as ${said.cooked ? "cooked" : "not cooked"}`}
        act={
          <button
            className="strip-pill quiet"
            disabled={busy}
            onClick={async () => {
              // The answer stays up until the undo has landed.
              await run("undo_cooked", { p_household: f.household.id, p_date: said.date, p_meal: said.meal });
              setSaid(null);
            }}
          >
            Undo
          </button>
        }
      />
    ),
  );
  return (
    <>
      {sheet}
      {toast.node}
      <FamilyNav strip={strip} />
    </>
  );
}

/** A new update from the cook shows as a toast, and as a phone alert if allowed. */
function useNewEvents(f: HomeFacts | undefined, show: (t: { text: string }) => void) {
  const last = useRef<string | null>(null);
  useEffect(() => {
    const newest = f?.events[0];
    if (!newest) return;
    if (last.current && last.current !== newest.id) {
      show({ text: newest.title });
      if (typeof Notification !== "undefined" && Notification.permission === "granted" && document.visibilityState !== "visible") {
        new Notification(newest.title, { body: newest.body ?? undefined, icon: "/icon-192.png" });
      }
    }
    last.current = newest.id;
  }, [f?.events, show]);
}
