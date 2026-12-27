// Meals: what the home eats next, big, and the calendar under it (asked for by Big Caps on 26 Dec).
//
//   - the next meal on the thali; a tap opens it, to change it or say who's eating
//   - the meals that come after it, or those of a date tapped in the calendar
//   - the calendar, like Google's: two weeks of days, the rest when the month is tapped
//   - "Add": a dish, guests or someone out, or being away, on any day
//   - in the strip above the tabs, only what waits for an answer. Picking, approving and buying are
//     never asked there: the calendar and Groceries say so themselves.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ChangeAsks } from "./ApproveFood";
import { AddSheet, Calendar, restingDay } from "./Calendar";
import { AwayForm, AwayLines, useWho } from "./Eating";
import { FirstPrompts } from "./FirstPrompts";
import { FamilyNav, DishLinks, SettingsGear, askWords, capital, cookOf, isNotAgain, myAsk, useRun } from "./common";
import { useNeedStrip, type Need } from "./needStrip";
import { Chip, ErrorNote, RowLink, Sheet, Stepper, Strip, useToast } from "../components/ui";
import { Plates, Thali } from "../components/Plate";
import { flash } from "../components/Flash";
import { rpc, useFacts } from "../lib/data";
import {
  addDays, askCookedAt, cookConfirmed, cookNotes, cookUnsure, dayLabel, dayName, firstPlanDays, homePlan, isCookDay, ist, mealCard, mealsOfDay, mealWord, needsApproval, notesFor, notesLine, peopleFor, planDays, shortDay, swappedToday,
  type ChangeRequest, type HomeAsk, type HomeFacts, type HomeMeal, type Meal, type MealCard, type MealRow, type NoCooking, type Suggestion,
} from "../lib/engines";
import { plateFor, useFood } from "../lib/food";
import { useSession } from "../lib/session";
import { useSuggestDays } from "../lib/suggest";
import "./meals.css";
import { Sign } from "../components/Sign";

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
  const [adding, setAdding] = useState(false);
  const [picked, setPicked] = useState(restingDay.date);
  if (!f) return <div className="page tab" />;
  const now = new Date();
  const today = ist(now).date;
  // A new home's first plan is two cooking days (setup ends on "Plan Tue and Wed"); after that the
  // strip asks about the next day only.
  const plan = homePlan(f, now, firstPlanDays(f, now));
  const next = plan.meals[plan.hero];
  const hero = next?.card.meal;
  // A tapped date shows its meals in place of the coming ones; a second tap brings those back.
  const day = picked && picked >= today ? picked : null;
  const choose = (d: string | null) => setPicked((restingDay.date = d));
  const suggestions = (f.suggestions ?? []).filter((s) => s.status === "open");

  return (
    <div className="page tab meals">
      <div className="tab-head">
        <h1>Meals</h1>
        <SettingsGear />
      </div>

      <NextMeal f={f} next={next} now={now} onOpen={setOpen} />

      <ComingMeals f={f} date={day} hero={hero} now={now} onOpen={setOpen} />

      <Calendar f={f} day={day} today={today} onDay={(d) => choose(d === day ? null : d)} onAdd={() => setAdding(true)} />
      <div className="days-away">
        <AwayLines f={f} />
      </div>

      {suggestions.length > 0 && (
        <div className="tab-sec">
          <h2>Suggested earlier</h2>
        </div>
      )}
      {suggestions.map((s) => (
        <SuggestionCard key={s.id} f={f} s={s} today={today} />
      ))}

      {open?.sheet === "meal" && <MealSheet f={f} at={open} next={next} now={now} onOpen={setOpen} onWho={() => setOpen({ ...open, sheet: "who" })} onClose={() => setOpen(null)} />}
      {open?.sheet === "who" && <WhoSheet f={f} at={open} onClose={() => setOpen(null)} />}
      {open?.sheet === "off" && <OffSheet f={f} date={open.date} onClose={() => setOpen(null)} />}
      {adding && <AddSheet f={f} from={day ?? hero?.date ?? today} now={now} onDay={choose} onWho={(date, meal) => (setAdding(false), setOpen({ sheet: "who", date, meal }))} onClose={() => setAdding(false)} />}
      <FirstPrompts f={f} />
      {toast.node}
      <MealsNav f={f} asks={plan.asks} />
    </div>
  );
}

type Opened = { sheet: "meal" | "who" | "off"; date: string; meal: Meal };

/** "Dal tadka, rice": the first dish as written, the others joined to it. */
const mealName = (m: MealRow) => m.dishes.map(({ name }) => (name === "Steamed rice" ? "Rice" : name)).map((n, i) => (i ? n[0]!.toLowerCase() + n.slice(1) : n)).join(", ");
/** "Tuesday", and "Tuesday 5 Jan" from a week ahead, when there is a nearer Tuesday too. */
const dayWords = (date: string, today: string) =>
  dayLabel(date, today) + (date >= addDays(today, 7) ? ` ${new Date(`${date}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" })}` : "");
const whenWords = (date: string, meal: Meal, today: string) => (date === today ? (meal === "dinner" ? "Tonight" : `Today's ${meal}`) : `${dayWords(date, today)} ${meal}`);
const hasFood = (m: MealRow) => m.dishes.length > 0 && !m.no_cooking;

// ---------- The next meal ----------

function NextMeal({ f, next, now, onOpen }: { f: HomeFacts; next: HomeMeal | undefined; now: Date; onOpen: (o: Opened) => void }) {
  const today = ist(now).date;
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
  const has = hasFood(m);
  const title = has ? mealName(m) : m.no_cooking ? noCookingLine(m.no_cooking) : next.word === "Cook off" ? "No cooking" : "Nothing picked yet";
  const at = { date: m.date, meal: m.meal };
  const canPick = !has && !c.locked && c.state !== "cooked" && next.word !== "Not picked"; // a meal whose time has gone by is not offered
  const when = whenWords(m.date, m.meal, today);
  const waits = waitsForApproval(f, m, now);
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
          {waits && (
            <Link className="tab-link nm-do" to={`/tomorrow/${m.date}`}>
              Approve
            </Link>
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

// ---------- What comes after it ----------

/** The meal is picked (or is Sorted's idea) and somebody should approve it by now; once its time has gone by, nobody need. */
const waitsForApproval = (f: HomeFacts, m: MealRow, now: Date) =>
  hasFood(m) && needsApproval(m) && !mealCard(f, m, now).locked && (m.date === ist(now).date ? now < askCookedAt(m, f.schedule) : planDays(f, now).includes(m.date));

const cookIsOff = (f: HomeFacts, date: string) => f.schedule !== null && !isCookDay(date, f.schedule);
const offLine = (f: HomeFacts, date: string) => `${capital(cookOf(f))} is ${f.schedule?.leave_dates.includes(date) ? "on leave" : "off"}`;

/** The meals after the one on the thali, as many as the home has in a day; a day the cook is off counts only if something is planned. */
function comingUp(f: HomeFacts, hero: MealRow | undefined, today: string): MealRow[] {
  const from = hero?.date ?? addDays(today, 1);
  const all = Array.from({ length: 8 }, (_, i) => mealsOfDay(f, addDays(from, i))).flat();
  const after = hero ? all.slice(all.findIndex((m) => m.date === hero.date && m.meal === hero.meal) + 1) : all;
  return after.filter((m) => m.dishes.length > 0 || m.no_cooking || !cookIsOff(f, m.date)).slice(0, Math.max(2, mealsOfDay(f, today).length));
}

/** Under the thali: the meals that come next, or those of the date tapped in the calendar. Each opens with a tap. */
function ComingMeals({ f, date, hero, now, onOpen }: { f: HomeFacts; date: string | null; hero: MealRow | undefined; now: Date; onOpen: (o: Opened) => void }) {
  const today = ist(now).date;
  const meals = date ? mealsOfDay(f, date) : comingUp(f, hero, today);
  if (!meals.length) return null;
  const isHero = (m: MealRow) => hero?.date === m.date && hero.meal === m.meal;
  // Any day to settle by now is offered here, also one that comes after the meals listed (a new home starts with two).
  const look = date ? meals : Array.from({ length: 14 }, (_, i) => mealsOfDay(f, addDays(today, i))).flat();
  const heroSays = !!hero && waitsForApproval(f, hero, now); // its own Approve is for the whole day
  const waits = look.find((m) => !isHero(m) && !(heroSays && m.date === hero?.date) && waitsForApproval(f, m, now));
  return (
    // As tall for a date with one meal as for the coming two, so a tap on a date doesn't move the calendar.
    <section className="coming" style={{ minHeight: 58 + 64 * Math.max(2, meals.length) }}>
      <div className="coming-top">
        <h2>{date ? fullDayWords(date, today) : "Coming up"}</h2>
        {waits && (
          <Link className="tab-link" to={`/tomorrow/${waits.date}`}>
            Approve{date ? "" : ` ${waits.date === today ? "today" : dayName(waits.date)}`}
          </Link>
        )}
      </div>
      {date && cookIsOff(f, date) && (
        <button className="tab-link" onClick={() => onOpen({ sheet: "off", date, meal: meals[0]!.meal })}>
          <span>
            {offLine(f, date)} <Sign of="next" text />
          </span>
        </button>
      )}
      {meals.map((m) => (
        <MealLine key={`${m.date}-${m.meal}`} f={f} c={mealCard(f, m, now)} when={date ? undefined : capital(whenWords(m.date, m.meal, today))} onOpen={onOpen} />
      ))}
      {[...new Set(meals.map((m) => m.date))].map((d) => (
        <Kept key={d} f={f} date={d} />
      ))}
    </section>
  );
}

/** "Tomorrow, 27 December". */
const fullDayWords = (date: string, today: string) => `${capital(dayLabel(date, today))}, ${new Date(`${date}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "long", timeZone: "UTC" })}`;

/** My last ask about a meal, when it was answered with a no. An older no is forgotten once I ask again. */
const keptAsWas = (f: HomeFacts) => {
  const mine = (f.change_requests ?? []).filter((r) => r.asked_by_id === f.me?.id);
  return mine.filter((r, i) => r.status === "kept" && !mine.slice(i + 1).some((x) => x.date === r.date && x.meal === r.meal));
};

/** Someone was asked to change a meal and kept it: said to whoever asked, on that meal. */
function Kept({ f, date, meal }: { f: HomeFacts; date: string; meal?: Meal }) {
  return keptAsWas(f)
    .filter((r) => r.date === date && (!meal || r.meal === meal))
    .map((r) => (
      <span key={r.id} className="muted">
        {capital(r.ask_to ?? "They")} kept {r.meal} as it was. You had asked for {askWords(r)}.
      </span>
    ));
}

const offWords = (n: NoCooking | null) => (n === "eating_out" ? "Eating out" : n === "away" ? "We're away" : n === "family_cooks" ? "We'll cook" : "Plan it");

const noCookingLine = (n: NoCooking) => (offWords(n) === "Plan it" ? "No cooking" : offWords(n));

function MealLine({ f, c, when, onOpen }: { f: HomeFacts; c: MealCard; when?: string; onOpen: (o: Opened) => void }) {
  const m = c.meal;
  const word = when ?? mealWord(m.meal);
  const people = peopleFor(f, m);
  const tag = people !== f.household.eaters && !m.no_cooking && <span className="guest-tag">For {people}</span>;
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
              <b>{noCookingLine(m.no_cooking)}</b>
              <span>{word}</span>
            </>
          ) : (
            <>
              <b className={over ? "muted" : "pick"}>{over ? `No ${m.meal} picked` : `Pick ${m.meal}`}</b>
              {when && <span>{when}</span>}
            </>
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

function MealSheet({ f, at, next, now, onOpen, onWho, onClose }: { f: HomeFacts; at: Opened; next: HomeMeal | undefined; now: Date; onOpen: (o: Opened) => void; onWho: () => void; onClose: () => void }) {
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
  const onTop = next?.card.meal.date === m.date && next.card.meal.meal === m.meal;
  const comes = onTop && next.today && next.tone === "go" && next.comes ? `${capital(cookOf(f))} comes at ${next.comes}` : null;
  // The meal on the thali has no card, so what was eaten before it today is one tap from here.
  const all = mealsOfDay(f, today);
  const earlier = onTop && m.date === today ? all.slice(0, all.findIndex((x) => x.meal === m.meal)).filter(hasFood) : [];
  const waits = canChange && waitsForApproval(f, m, now);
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
      {comes && <span>{comes}</span>}
      <Kept f={f} date={m.date} meal={m.meal} />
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
          {waits && (
            <Link className="btn" to={`/tomorrow/${m.date}`}>
              Approve {m.date === today ? "today" : dayName(m.date)}
            </Link>
          )}
          {!asked && (
            <Link className={waits ? "btn secondary" : "btn"} to={`/pick/${m.date}/${m.meal}`}>
              {theirs ? `Ask ${theirs} to change it` : "Change dish"}
            </Link>
          )}
          <button className="btn secondary" onClick={onWho}>
            Who's eating
          </button>
        </>
      )}
      {m.date === today && c.state === "cooking" && <KeepMyFood f={f} m={m} className="btn secondary" />}
      {earlier.length > 0 && (
        <div>
          {earlier.map((x) => (
            <RowLink key={x.meal} title={`Today's ${x.meal}`} sub={mealName(x)} onClick={() => onOpen({ sheet: "meal", date: today, meal: x.meal })} />
          ))}
        </div>
      )}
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
      <h3>Who's eating {at.date === today ? (at.meal === "dinner" ? "tonight" : `today's ${at.meal}`) : `${dayWords(at.date, today)} ${at.meal}`}?</h3>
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
  const today = ist(new Date()).date;
  const all = mealsOfDay(f, date);
  const meals = all.filter((m) => !hasFood(m)); // food someone picked for that day stays
  const now = meals.every((m) => m.no_cooking === meals[0]!.no_cooking) ? (meals[0]?.no_cooking ?? null) : null;
  const set = async (which: MealRow[], reason: NoCooking | null) => {
    for (const m of which) if (!(await run("set_no_cooking", { p_household: householdId, p_date: date, p_meal: m.meal, p_reason: reason }))) return false;
    onClose();
    return true;
  };
  const save = (reason: NoCooking | null) => set(meals, reason);
  const clear = () => set(meals.filter((m) => m.no_cooking), null);
  const cook = capital(cookOf(f));
  /** The cook comes after all: the day gets meals like any other, and the cook is told what to make. */
  const comes = async () => {
    if (!(await run("set_cook_leave", { p_household: householdId, p_date: date, p_on: false }))) return;
    if (await clear()) flash(`${cook} is coming ${date === today ? "today" : `on ${dayName(date)}`}`);
  };
  return (
    <Sheet onClose={onClose}>
      <h3>
        {dayWords(date, today)}, {offLine(f, date)}
      </h3>
      <button className="btn" disabled={busy} onClick={comes}>
        {cook} is coming
      </button>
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

function MealsNav({ f, asks: every }: { f: HomeFacts; asks: HomeAsk[] }) {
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
  // Picking, approving and buying are said by the cards and by Groceries.
  const asks = every.filter((a) => a.kind === "cooked" || a.kind === "check");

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
  // Or someone answered your ask with a no.
  for (const r of keptAsWas(f))
    if (!seen.includes(r.id))
      needs.push({
        key: r.id,
        title: `${capital(r.ask_to ?? "They")} kept ${r.meal} as it was`,
        sub: `${dayWords(r.date, today)}. You asked for ${askWords(r)}`,
        act: (
          <button className="strip-pill" onClick={() => gotIt(r.id)}>
            Got it
          </button>
        ),
      });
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
          key: `check-${a.date}`,
          title: a.title,
          sub: a.sub,
          to: `/check/${a.date}`,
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
