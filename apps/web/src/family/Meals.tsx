// Meals: what the home eats next, big, and the other days in a small row under it. Nothing else.
// (Asked for by Big Caps on 26 Dec; it took the place of the day-by-day list.)
//
//   - the next meal on the thali; a tap opens it, to change it or say who's eating
//   - a card a day that slides sideways; its last word says what a tap does when somebody must act
//   - being away for a few days
//   - in the strip above the tabs, only what waits for an answer. Picking, approving and buying are
//     never asked there: the cards and Groceries say so themselves.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ChangeAsks } from "./ApproveFood";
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

/** Sorted reads meals up to 10 days ahead. */
const AHEAD = 10;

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

      <NextMeal f={f} next={next} now={now} onOpen={setOpen} />

      <Days f={f} days={days} next={next?.card.meal} now={now} onOpen={setOpen} />
      <div className="days-away">
        <AwayLines f={f} />
        <button className="tab-link" onClick={() => setAway(true)}>
          Away for a few days?
        </button>
      </div>

      {suggestions.length > 0 && (
        <div className="tab-sec">
          <h2>Suggested earlier</h2>
        </div>
      )}
      {suggestions.map((s) => (
        <SuggestionCard key={s.id} f={f} s={s} today={today} />
      ))}

      {open?.sheet === "day" && <DaySheet f={f} date={open.date} now={now} onOpen={setOpen} onClose={() => setOpen(null)} />}
      {open?.sheet === "meal" && <MealSheet f={f} at={open} next={next} now={now} onOpen={setOpen} onWho={() => setOpen({ ...open, sheet: "who" })} onClose={() => setOpen(null)} />}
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
      <MealsNav f={f} asks={plan.asks} />
    </div>
  );
}

type Opened = { sheet: "day" | "meal" | "who" | "off"; date: string; meal: Meal };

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
  // The day's own card says Approve; without one that does, it is said here.
  const waits = waitsForApproval(f, m, now) && !cardMeals(f, m.date, m, now).some((x) => waitsForApproval(f, x, now));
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

// ---------- The other days ----------

/** The meal is picked (or is Sorted's idea) and somebody should approve it by now; once its time has gone by, nobody need. */
const waitsForApproval = (f: HomeFacts, m: MealRow, now: Date) =>
  hasFood(m) && needsApproval(m) && !mealCard(f, m, now).locked && (m.date === ist(now).date ? now < askCookedAt(m, f.schedule) : planDays(f, now).includes(m.date));

/** What a day's card shows. The meal on the thali isn't said twice. Today that leaves what is still to come; what was
 *  eaten is one tap from the thali's own meal, or here when that has nothing to open. */
function cardMeals(f: HomeFacts, date: string, next: MealRow | undefined, now: Date): MealRow[] {
  const all = mealsOfDay(f, date);
  const hero = next?.date === date ? next : undefined;
  const at = hero ? all.findIndex((m) => m.meal === hero.meal) : -1;
  if (date !== ist(now).date) return all.slice(at + 1);
  const left = all.filter((m, i) => i !== at && (i > at || !hasFood(hero!)) && (m.dishes.length > 0 || m.no_cooking || now < askCookedAt(m, f.schedule)));
  return left.length || hero || !cookIsOff(f, date) ? left : all;
}

/** Where the row was, so coming back from a dish finds it there. */
let slid = 0;

function Days({ f, days, next, now, onOpen }: { f: HomeFacts; days: string[]; next: MealRow | undefined; now: Date; onOpen: (o: Opened) => void }) {
  const row = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (row.current) row.current.scrollLeft = slid;
  }, []);
  return (
    <div className="day-row" ref={row} onScroll={(e) => (slid = e.currentTarget.scrollLeft)}>
      {days.map((d) => (
        <DayCard key={d} f={f} date={d} next={next} now={now} onOpen={onOpen} />
      ))}
    </div>
  );
}

function DayCard({ f, date, next, now, onOpen }: { f: HomeFacts; date: string; next: MealRow | undefined; now: Date; onOpen: (o: Opened) => void }) {
  const today = ist(now).date;
  const after = cardMeals(f, date, next, now);
  if (!after.length) return null;
  const picked = after.filter(hasFood);
  const off = cookIsOff(f, date);
  const waits = after.some((m) => waitsForApproval(f, m, now));
  const nothing = after.every((m) => !m.dishes.length && !m.no_cooking);
  const first = after[0]!;
  const same = after.every((m) => m.no_cooking === first.no_cooking);
  const lines =
    off && !picked.length
      ? [offLine(f, date), ...(same ? (first.no_cooking ? [noCookingLine(first.no_cooking)] : []) : after.filter((m) => m.no_cooking).map((m) => `${capital(m.meal)}: ${noCookingLine(m.no_cooking!)}`))]
      : nothing
        ? []
        : same && first.no_cooking
          ? [noCookingLine(first.no_cooking)]
          : after.map((m) => (m.no_cooking ? noCookingLine(m.no_cooking) : m.dishes.length ? short(m.dishes[0]!.name) : `Pick ${m.meal}`));
  // A card with one meal, in a home that has two, has room for what goes with it.
  const one = picked.length === 1 && after.length === 1 && mealsOfDay(f, date).length > 1 ? picked[0]!.dishes : [];
  if (one.length > 1) lines.push(capital(one[1]!.name === "Steamed rice" ? "Rice" : short(one[1]!.name)));
  const inside = (
    <>
      <b>
        {date === today ? (first.meal === "dinner" && next?.date === today ? "Tonight" : "Today") : shortDay(date)}
        {date >= addDays(today, 7) && ` ${Number(date.slice(8))}`}
        {waits && <span className="do">Approve</span>}
      </b>
      <Plates names={picked.map((m) => m.dishes[0]!.name)} size={44} />
      <span className={`dc-names${lines.length === 1 ? " wrap" : ""}`}>
        {lines.map((l, i) => (
          <span key={i} className={l.startsWith("Pick ") ? "do" : undefined}>{l}</span>
        ))}
        {!off && nothing && <span className="do">Pick</span>}
      </span>
    </>
  );
  const to = waits ? `/tomorrow/${date}` : !off && nothing ? `/pick/${date}/${first.meal}?flow=1` : null;
  if (to)
    return (
      <Link className="day-card" id={`day-${date}`} to={to}>
        {inside}
      </Link>
    );
  const sheet = off && !picked.length ? "off" : after.length === 1 && picked.length ? "meal" : "day";
  return (
    <button className="day-card" id={`day-${date}`} onClick={() => onOpen({ sheet, date, meal: first.meal })}>
      {inside}
    </button>
  );
}

/** "Urulai roast (potato)" is "Urulai roast" where there is little room; the day itself has the whole name. */
const short = (name: string) => name.replace(/\s*\(.*\)/, "");
const cookIsOff = (f: HomeFacts, date: string) => f.schedule !== null && !isCookDay(date, f.schedule);
const offLine = (f: HomeFacts, date: string) => `${capital(cookOf(f))} is ${f.schedule?.leave_dates.includes(date) ? "on leave" : "off"}`;

/** One day, opened from its card: its meals, each to tap. */
function DaySheet({ f, date, now, onOpen, onClose }: { f: HomeFacts; date: string; now: Date; onOpen: (o: Opened) => void; onClose: () => void }) {
  const cards = mealsOfDay(f, date).map((m) => mealCard(f, m, now));
  return (
    <Sheet onClose={onClose}>
      <h3>{dayWords(date, ist(now).date)}</h3>
      {cookIsOff(f, date) && <span className="muted">{offLine(f, date)}</span>}
      <div>
        {cards.map((c) => (
          <MealLine key={c.meal.meal} f={f} c={c} onOpen={onOpen} />
        ))}
      </div>
      <Kept f={f} date={date} />
    </Sheet>
  );
}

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
              <b>{noCookingLine(m.no_cooking)}</b>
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
  const save = async (reason: NoCooking | null) => {
    for (const m of meals) if (!(await run("set_no_cooking", { p_household: householdId, p_date: date, p_meal: m.meal, p_reason: reason }))) return;
    onClose();
  };
  return (
    <Sheet onClose={onClose}>
      <h3>
        {dayWords(date, today)}, {offLine(f, date)}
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
