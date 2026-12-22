import { Fragment, useEffect, useRef } from "react";
import { FirstPrompts } from "./FirstPrompts";
import { CookAsks } from "./CookAsks";
import { ApproveFood } from "./ApproveFood";
import { Link } from "react-router-dom";
import { Icon, useToast } from "../components/ui";
import { Plate, Plates } from "../components/Plate";
import { rpc, useFacts } from "../lib/data";
import { dayApproval, homeSummary, ist, mealsToRate, notesFor, notesLine, payDue, peopleFor, pronouns, rupeesText, monthName, type DayCards, type HomeFacts, type MealCard, type MealState } from "../lib/engines";
import { DishLinks, FamilyNav, RateDish, SettingsGear, capital, useRun } from "./common";
import { checkMessage, todayMenu } from "../../../../packages/engines/src/conversation/cook.ts";
import { useSession } from "../lib/session";
import { Glance } from "./Glance";
import { useSuggestDays } from "../lib/suggest";

export const TONE: Record<MealState, "go" | "wait" | "act" | "off"> = {
  not_picked: "act",
  waiting_check: "wait",
  check_yourself: "act",
  all_there: "go",
  needs_buying: "act",
  ready: "go",
  with_cook: "wait",
  cooking: "wait",
  in_cart: "go",
  cooked: "go",
  not_cooked: "off",
  no_cooking: "off",
};

export function Home() {
  const { householdId, active, refresh } = useSession();
  const q = useFacts(householdId);
  const f = q.data;
  const toast = useToast();
  useNewEvents(f, toast.show);
  useSuggestDays(f);
  useEffect(() => {
    if (!householdId) return;
    const t = setTimeout(() => rpc("mark_events_seen", { p_household: householdId }).then(refresh), 4000);
    return () => clearTimeout(t);
  }, [householdId, refresh]);
  if (!f) return <div className="page" />;
  const now = new Date();
  const s = homeSummary(f, now);
  const seen = active?.events_seen_at ? Date.parse(active.events_seen_at) : 0;
  const cook = f.cook?.name ?? "your cook";
  const p = pronouns(f.cook?.gender);

  let action: { to: string; label: string; date: string } | null = null;
  if (s.headline.startsWith("Buy")) action = { to: "/list", label: "Open the list", date: s.next.date };
  else if (s.headline.includes("yourself")) {
    const d = [...s.soon, s.next].find((x) => x.cards.some((c) => c.state === "check_yourself" || c.state === "not_picked"));
    const unpicked = d?.cards.find((c) => c.state === "not_picked");
    action = unpicked ? { to: `/pick/${d!.date}/${unpicked.meal.meal}`, label: `Pick ${d!.label}'s food`, date: d!.date } : { to: `/check/${d!.date}`, label: "Check the ingredients", date: d!.date };
  } else if (s.headline.startsWith("Pick") || s.headline.startsWith("Approve")) {
    // The button always names the same day as the headline above it.
    const named = [...s.soon, s.next].find((x) => s.headline.includes(`${x.label}'s`));
    const d = named ?? [...s.soon, s.next].find((x) => x.cards.some((c) => c.state === "not_picked")) ?? s.next;
    const first = d.cards.find((c) => c.state === "not_picked") ?? d.cards[0];
    action = s.headline.startsWith("Approve")
      ? { to: `/tomorrow/${d.date}`, label: `Look and approve`, date: d.date }
      : { to: `/pick/${d.date}/${first?.meal.meal ?? "lunch"}?flow=1`, label: `Start with ${first?.meal.meal ?? "lunch"}`, date: d.date };
  }

  const days: DayCards[] = [{ date: ist(now).date, label: "Today", cards: s.today, deadline: null }, ...s.soon, s.next];

  return (
    <div className="page">
      <div className="top">
        <div className="greeting">
          <span className="hi">
            {greeting(now)}
            {active?.username ? `, ${capital(active.username)}` : ""} · {now.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kolkata" })}
          </span>
          <span className="home">{f.household.name}</span>
        </div>
        <SettingsGear />
      </div>
      <FocusMeal days={days} focusDate={action?.date ?? null} />
      <div className="headline">
        <h1 className="big">{marked(s.headline)}</h1>
        {!action && <span className="sub">{s.headline.includes("sorted") ? "Nothing needs you right now. Tap a plate to see what goes into it." : "Tap a plate to see what goes into it."}</span>}
        {action && (
          <Link className="btn" to={action.to}>
            {action.label}
          </Link>
        )}
      </div>

      <FirstPrompts f={f} />

      <CookAsks f={f} />

      <ApproveFood f={f} days={[...s.soon, s.next]} />

      {!(f.household.regulars ?? []).length && (
        <div className="card tip">
          <h3>Tell Sorted how your home eats</h3>
          <p className="small">Your diet and the dishes {cook} makes often, so suggestions fit. Takes a minute.</p>
          <Link className="btn sm" to="/setup/taste?edit">
            Set it up
          </Link>
        </div>
      )}

      <PayReminder facts={f} />

      {days.map((d, i) => (
        <Fragment key={`${d.date}-${i}`}>
          <DayCard title={d.label} day={d} cook={cook} action={null} />
          {i === 0 && <Glance f={f} />}
        </Fragment>
      ))}

      <RateMeals facts={f} />

      {f.events.length > 0 && (
        <>
          <div className="section-title">Updates</div>
          <div className="card">
            {f.events.slice(0, 6).map((e) => (
              <div key={e.id} className={`update${Date.parse(e.created_at) > seen ? " new" : ""}`}>
                <div className="grow">
                  <div className="t">{e.title}</div>
                  {e.body && <div className="small muted">{e.body}</div>}
                </div>
                <span className="small muted">{timeAgo(e.created_at, now)}</span>
              </div>
            ))}
          </div>
        </>
      )}

      {f.cook && !f.cook.phone && (
        <div className="note">
          {cook} isn't on Sorted's WhatsApp yet, so check the ingredients yourself for now. Once {p.they} agree{p.s}, <Link to="/settings/cook">add {p.their} number</Link>.
        </div>
      )}

      <ShareMenu facts={f} />
      <NotifyOptIn />
      {toast.node}
      <FamilyNav />
    </div>
  );
}

/** The next meal that still matters, as plates floating over the page: today's next meal until it's
 *  cooked, then the next day's. Tap a plate for the dish; an empty plate goes to pick the food. */
function FocusMeal({ days, focusDate }: { days: DayCards[]; focusDate: string | null }) {
  const all = days.flatMap((d) => d.cards.map((c) => ({ d, c })));
  const live = ({ c }: { c: MealCard }) => c.state !== "cooked" && c.state !== "no_cooking";
  // Today's next meal if it has food; else the day the headline asks about; else the next meal with food.
  const hit =
    all.find((x) => x.d.label === "Today" && live(x) && x.c.meal.dishes.length) ??
    (focusDate ? all.find((x) => x.d.date === focusDate && x.c.state === "not_picked") ?? all.find((x) => x.d.date === focusDate) : undefined) ??
    all.find((x) => live(x) && x.c.meal.dishes.length) ??
    all.find(live) ??
    all[0];
  if (!hit) return null;
  const { d, c } = hit;
  const dishes = c.state === "no_cooking" ? [] : c.meal.dishes;
  const when = `${d.label === "Today" ? "Today's" : `${d.label}'s`} ${c.meal.meal}`;
  const spots: Record<number, [number, number, number][]> = {
    1: [[50, 4, 168]],
    2: [[30, 16, 136], [72, 0, 150]],
    3: [[20, 24, 112], [52, 0, 132], [82, 20, 116]],
  };
  const at = spots[Math.min(3, dishes.length)] ?? [];
  return (
    <section className="focus" aria-label={when}>
      <div className="float-plates" style={{ height: dishes.length ? Math.max(...at.map(([, top, size]) => top + size)) + 36 : 196 }}>
        {dishes.slice(0, 3).map((x, i) => {
          const [left, top, size] = at[i]!;
          const body = (
            <>
              <Plate name={x.name} id={(x as { dish_id?: string | null }).dish_id} size={size} />
              <b>{x.name}</b>
            </>
          );
          const style = { left: `${left}%`, top, animationDelay: `${-i * 1.7}s`, animationDuration: `${6 + i * 0.7}s` };
          return c.meal.id ? (
            <Link key={x.position} className="fp" style={style} to={`/dish/${c.meal.id}/${x.position}`} aria-label={`${x.name}: what goes into it`}>
              {body}
            </Link>
          ) : (
            <span key={x.position} className="fp" style={style}>
              {body}
            </span>
          );
        })}
        {!dishes.length && (
          <Link className="fp empty-plate" style={{ left: "50%", top: 6 }} to={c.state === "no_cooking" ? "/week" : `/pick/${c.meal.date}/${c.meal.meal}`}>
            <span className="plate-empty big" />
            <b>{c.state === "no_cooking" ? "No cooking" : "Not picked yet"}</b>
          </Link>
        )}
      </div>
      <div className="focus-when">
        <span>{capital(when)}</span>
        <span className={`line${TONE[c.state] === "act" ? " act" : TONE[c.state] === "go" ? " go" : ""}`}>{c.line}</span>
      </div>
    </section>
  );
}

function DayCard({ title, day, cook, action }: { title: string; day: DayCards; cook: string; action: { to: string; label: string } | null }) {
  const { householdId } = useSession();
  const f = useFacts(householdId).data!;
  const off = day.cards.length && day.cards.every((c) => c.state === "not_picked" && /is off|on leave/.test(c.line));
  const yours = day.cards.some((c) => c.state === "check_yourself");
  const approval = off ? null : dayApproval(day.cards.map((c) => c.meal));
  return (
    <>
      <div className="card">
        <div className="card-head">
          <span className="label">{title === "Today" ? "Today's menu" : title}{peopleLine(f, day)}</span>
          {approval?.by ? (
            <span className="pill go">✓ Approved by {approval.by}</span>
          ) : approval?.waiting ? (
            <Link className="pill wait" to={`/tomorrow/${day.date}`}>
              Needs an Approve
            </Link>
          ) : (
            <Link to="/week">Week</Link>
          )}
        </div>
        {off ? (
          <p className="muted">{day.cards[0]!.line}. Nothing to plan with {cook}.</p>
        ) : (
          day.cards.map((c) => <MealLine key={c.meal.meal} c={c} f={f} />)
        )}
        {action && (
          <Link className="btn" to={action.to}>
            {action.label}
          </Link>
        )}
        {yours && action?.to !== `/check/${day.date}` && (
          <Link className="btn sm secondary" to={`/check/${day.date}`}>
            Check {title === "Today" ? "today's" : `${title}'s`} ingredients
          </Link>
        )}
        {!off && day.cards.some((c) => c.state === "waiting_check") && day.deadline && <span className="small muted">{cook} checks what the dishes need, never salt, oil or everyday masalas.</span>}
      </div>
    </>
  );
}

export function MealLine({ c, f }: { c: MealCard; f: HomeFacts }) {
  const tone = TONE[c.state];
  const { householdId } = useSession();
  const { run, busy, error } = useRun();
  const canChange = !c.locked && c.state !== "cooked";
  const notes = notesLine(notesFor(f, c.meal.date, c.meal.meal), peopleFor(f, c.meal), c.meal.meal);
  return (
    <div className="meal">
      <Plates names={c.state === "no_cooking" ? [] : c.meal.dishes.map((d) => d.name)} size={c.meal.dishes.length > 1 ? 38 : 44} />
      <div className="grow stack tight">
        <span className="what-row">
          <span className="what">{c.meal.meal[0]!.toUpperCase() + c.meal.meal.slice(1)}</span>
          {canChange && (
            <Link className="change" to={`/pick/${c.meal.date}/${c.meal.meal}`}>
              {c.meal.dishes.length ? "Change" : "Pick"}
            </Link>
          )}
        </span>
        <DishLinks m={c.meal} />
        {!c.askCooked && (
          <span className={`line${tone === "act" ? " act" : tone === "go" ? " go" : ""}`}>
            {c.line}
            {c.canUndoCooked && (
              <>
                {" "}
                <button className="linkish" disabled={busy} onClick={() => run("undo_cooked", { p_household: householdId, p_date: c.meal.date, p_meal: c.meal.meal })}>
                  Undo
                </button>
              </>
            )}
          </span>
        )}
        {c.askCooked && (
          <div className="ask-cooked">
            <b>Was {c.meal.meal} cooked?</b>
            <div className="row2">
              <button className="btn sm" disabled={busy} onClick={() => run("say_cooked", { p_household: householdId, p_date: c.meal.date, p_meal: c.meal.meal, p_cooked: true })}>
                Yes
              </button>
              <button className="btn sm secondary" disabled={busy} onClick={() => run("say_cooked", { p_household: householdId, p_date: c.meal.date, p_meal: c.meal.meal, p_cooked: false })}>
                No
              </button>
            </div>
          </div>
        )}
        {error && <span className="error">{error}</span>}
        {notes && c.state !== "no_cooking" && <span className="line">{capital(notes)}</span>}
      </div>
    </div>
  );
}

/** Fallback when the cook can't use the bot: send the menu and the check from the family's own WhatsApp. */
function ShareMenu({ facts }: { facts: HomeFacts }) {
  const now = new Date();
  const parts = [...todayMenu(facts, now).replies, ...checkMessage(facts, now, { onlyIfPicked: true }).replies].map((r) => r.body);
  if (!parts.length) return null;
  const text = parts.join("\n\n");
  return (
    <a className="btn secondary" href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">
      <Icon name="whatsapp" /> Share menu on WhatsApp
    </a>
  );
}

function NotifyOptIn() {
  if (typeof Notification === "undefined" || Notification.permission !== "default") return null;
  return (
    <button className="btn ghost" onClick={() => Notification.requestPermission()}>
      <Icon name="bell" /> Alert me on this phone while Sorted is open
    </button>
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

function timeAgo(iso: string, now: Date): string {
  const mins = Math.round((now.getTime() - Date.parse(iso)) / 60_000);
  if (mins < 1) return "now";
  if (mins < 60) return `${mins}m`;
  const h = Math.round(mins / 60);
  return h < 24 ? `${h}h` : `${Math.round(h / 24)}d`;
}

/** From the 1st, until it's marked paid: time to pay the cook for last month. */
function PayReminder({ facts: f }: { facts: HomeFacts }) {
  const due = payDue(f.pay, ist(new Date()).date);
  if (!due?.remind || !f.cook) return null;
  return (
    <Link className="card pay-due" to="/money" style={{ textDecoration: "none", color: "inherit" }}>
      <span className="small muted">{f.cook.name}'s pay</span>
      <h3>
        Time to pay {f.cook.name} for {monthName(due.month.month)}
      </h3>
      <span className="line">
        {due.month.amount_inr !== null ? rupeesText(due.month.amount_inr) : ""} · {due.month.days_worked} days cooked
        {due.month.leave_days ? ` · ${due.month.leave_days} off` : ""}
      </span>
      <span className="btn sm">Pay by UPI or mark as paid</span>
    </Link>
  );
}

/** After a meal: one tap per dish. Dislikes stay at home and shape what Sorted suggests. */
function RateMeals({ facts: f }: { facts: HomeFacts }) {
  const { run, error } = useRun();
  const meals = mealsToRate(f, ist(new Date()).date);
  if (!meals.length) return null;
  const m = meals[0]!;
  return (
    <div className="card">
      <h3>How was {m.date === ist(new Date()).date ? "today's" : "yesterday's"} {m.meal}?</h3>
      {m.dishes.map((d) => (
        <div key={d.position} className="stack tight">
          <b>{d.name}</b>
          <RateDish f={f} m={m} position={d.position} onRate={(r) => run("rate_dish", { p_meal: m.id, p_position: d.position, p_rating: r })} />
        </div>
      ))}
      <span className="small muted">Only "Loved it" reaches {f.cook?.name ?? "your cook"}, as a count. Never who said it, and never the rest.</span>
      {error && <div className="error">{error}</div>}
    </div>
  );
}

function greeting(now: Date) {
  const h = Number(now.toLocaleString("en-GB", { hour: "numeric", hour12: false, timeZone: "Asia/Kolkata" }));
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

/** The mockup's highlighter: under "sorted" when the day is done, otherwise under the first word (the thing to do). */
function marked(text: string) {
  const i = text.indexOf("sorted");
  if (i >= 0) return <>{text.slice(0, i)}<em>sorted</em>{text.slice(i + 6)}</>;
  const sp = text.indexOf(" ");
  return sp < 0 ? <em>{text}</em> : <><em>{text.slice(0, sp)}</em>{text.slice(sp)}</>;
}

function peopleLine(f: HomeFacts, day: DayCards) {
  const n = Math.max(0, ...day.cards.map((c) => peopleFor(f, c.meal)));
  return n ? ` · for ${n}` : "";
}

/** "About 640 kcal · ₹45 a plate": the meal's dishes added up, one plate each. */


