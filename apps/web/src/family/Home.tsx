import { Fragment, useEffect, useRef } from "react";
import { FirstPrompts } from "./FirstPrompts";
import { CookAsks } from "./CookAsks";
import { Link } from "react-router-dom";
import { Icon, useToast } from "../components/ui";
import { Plates } from "../components/Plate";
import { rpc, useFacts } from "../lib/data";
import { addDays, checkDeadline, cookCanCheck, homeSummary, ist, whenLabel, mealsToRate, notesFor, notesLine, payDue, peopleFor, pronouns, rupeesText, monthName, type DayCards, type HomeFacts, type MealCard, type MealState } from "../lib/engines";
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
  cooked: "go",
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
  } else if (s.headline.startsWith("Pick")) {
    const d = [...s.soon, s.next].find((x) => x.cards.some((c) => c.state === "not_picked")) ?? s.next;
    const first = d.cards.find((c) => c.state === "not_picked");
    action = { to: `/pick/${d.date}/${first?.meal.meal ?? "lunch"}`, label: `Pick ${d.label}'s food`, date: d.date };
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
      <div className="headline">
        <span className="kicker">{ist(now).date === s.next.date ? "Today" : "Next up"}</span>
        <h1 className="big">{marked(s.headline)}</h1>
      </div>

      <FirstPrompts f={f} />

      <CookAsks f={f} />

      <PlanAhead f={f} days={[...s.soon, s.next]} cook={cook} />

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
          <DayCard title={d.label} day={d} cook={cook} action={action && i === days.findIndex((x) => x.date === action!.date) ? action : null} />
          {i === 0 && <Glance f={f} />}
        </Fragment>
      ))}
      {action && !days.some((d) => d.date === action!.date) && (
        <Link className="btn" to={action.to}>
          {action.label}
        </Link>
      )}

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

function DayCard({ title, day, cook, action }: { title: string; day: DayCards; cook: string; action: { to: string; label: string } | null }) {
  const { householdId } = useSession();
  const f = useFacts(householdId).data!;
  const off = day.cards.length && day.cards.every((c) => c.state === "not_picked" && /is off|on leave/.test(c.line));
  const yours = day.cards.some((c) => c.state === "check_yourself");
  return (
    <>
      <div className="card">
        <div className="card-head">
          <span className="label">{title === "Today" ? "Today's menu" : title}{peopleLine(f, day)}</span>
          <Link to="/week">Week</Link>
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
        {!off && day.cards.some((c) => c.state === "waiting_check") && day.deadline && <span className="small muted">{cook} checks only main ingredients, never salt, oil or everyday masalas.</span>}
      </div>
    </>
  );
}

export function MealLine({ c, f }: { c: MealCard; f: HomeFacts }) {
  const tone = TONE[c.state];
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
        <span className={`line${tone === "act" ? " act" : tone === "go" ? " go" : ""}`}>{c.line}</span>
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

/**
 * The days Sorted suggested and nobody has checked yet. On the first day that is tomorrow and
 * the day after; from then on only the day after, so the cook can check it on her visit the
 * day before and say what's missing.
 */
function PlanAhead({ f, days, cook }: { f: HomeFacts; days: DayCards[]; cook: string }) {
  const open = days.filter((d) => d.cards.some((c) => c.meal.suggested));
  if (!open.length) return null;
  const now = new Date();
  const first = open[0]!;
  const name = (d: DayCards) => (d.label === "Tomorrow" || d.date === addDays(ist(now).date, 1) ? "tomorrow" : d.label);
  const deadline = (d: DayCards) => (f.schedule ? checkDeadline(d.date, f.schedule) : null);
  return (
    <div className="card suggest">
      {open.length > 1 ? (
        <>
          <h3>Plan your first two days</h3>
          <p className="small">
            Sorted suggested meals for {name(open[0]!)} and {name(open[1]!)}. Check each and change anything you like.
          </p>
          <ol className="plan-steps small">
            {open.map((d) => (
              <li key={d.date}>
                <b>{capital(name(d))}</b>:{" "}
                {cookCanCheck(f, d.date, now) ? `${capital(cook)} checks what's needed on ${whenLabel(deadline(d)!)} and tells Sorted.` : `${capital(cook)} has no visit before it, so you tick what's at home and the rest goes in the cart.`}
              </li>
            ))}
          </ol>
          <p className="small muted">After today you only plan one day at a time: the day after tomorrow.</p>
        </>
      ) : (
        <>
          <h3>{capital(name(first))}'s meals are suggested</h3>
          <p className="small">
            {cookCanCheck(f, first.date, now)
              ? `Check them by ${whenLabel(deadline(first)!)}, so ${cook} can check what's needed on that visit. If nobody does, ${cook} still gets these.`
              : `${capital(cook)} has no visit before ${name(first)}, so you check what's at home after this. If nobody does, ${cook} still gets these.`}
          </p>
        </>
      )}
      <Link className="btn" to={`/tomorrow/${first.date}`}>
        Check {name(first)}
        {open.length > 1 ? ` (1 of ${open.length})` : ""}
      </Link>
    </div>
  );
}

