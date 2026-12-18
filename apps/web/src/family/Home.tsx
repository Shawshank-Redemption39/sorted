import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { BottomNav, Icon, StateDot, useToast } from "../components/ui";
import { rpc, useFacts } from "../lib/data";
import { homeSummary, ist, type DayCards, type HomeFacts, type MealCard, type MealState } from "../lib/engines";
import { checkMessage, todayMenu } from "../../../../packages/engines/src/conversation/cook.ts";
import { useSession } from "../lib/session";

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
  useEffect(() => {
    if (!householdId) return;
    const t = setTimeout(() => rpc("mark_events_seen", { p_household: householdId }).then(refresh), 4000);
    return () => clearTimeout(t);
  }, [householdId, refresh]);
  if (!f) return <div className="page" />;
  const now = new Date();
  const s = homeSummary(f, now);
  const open = f.list.filter((r) => !r.bought_at);
  const seen = active?.events_seen_at ? Date.parse(active.events_seen_at) : 0;
  const cook = f.cook?.name ?? "your cook";

  let action: { to: string; label: string } | null = null;
  if (s.headline.startsWith("Buy")) action = { to: "/list", label: "Open the list" };
  else if (s.headline.includes("yourself")) {
    const d = [...s.soon, s.next].find((x) => x.cards.some((c) => c.state === "check_yourself" || c.state === "not_picked"));
    const unpicked = d?.cards.find((c) => c.state === "not_picked");
    action = unpicked ? { to: `/pick/${d!.date}/${unpicked.meal.meal}`, label: `Pick ${d!.label}'s food` } : { to: `/check/${d!.date}`, label: "Check the ingredients" };
  } else if (s.headline.startsWith("Pick")) {
    const first = s.next.cards.find((c) => c.state === "not_picked");
    action = { to: `/pick/${s.next.date}/${first?.meal.meal ?? "lunch"}`, label: `Pick ${s.next.label}'s food` };
  }

  return (
    <div className="page">
      <div className="top">
        <h1>{f.household.name}</h1>
      </div>
      <div className="headline">
        <span className="kicker">{ist(now).date === s.next.date ? "Today" : "Next up"}</span>
        <span className="big">{s.headline}</span>
        {action && (
          <Link className="btn" to={action.to}>
            {action.label}
          </Link>
        )}
      </div>

      <DayCard title="Today" day={{ date: ist(now).date, label: "Today", cards: s.today, deadline: null }} cook={cook} />
      {s.soon.map((d) => (
        <DayCard key={d.date} title={d.label} day={d} cook={cook} />
      ))}
      <DayCard title={s.next.label} day={s.next} cook={cook} />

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
          {cook} isn't on Sorted's WhatsApp yet, so check the ingredients yourself for now. Once she agrees, <Link to="/settings/cook">add her number</Link>.
        </div>
      )}

      <ShareMenu facts={f} />
      <NotifyOptIn />
      {toast.node}
      <BottomNav listCount={open.length} />
    </div>
  );
}

function DayCard({ title, day, cook }: { title: string; day: DayCards; cook: string }) {
  const off = day.cards.length && day.cards.every((c) => c.state === "not_picked" && /is off|on leave/.test(c.line));
  const yours = day.cards.some((c) => c.state === "check_yourself");
  return (
    <>
      <div className="section-title">{title}</div>
      <div className="card">
        {off ? (
          <p className="muted">{day.cards[0]!.line}. Nothing to plan with her.</p>
        ) : (
          day.cards.map((c) => <MealLine key={c.meal.meal} c={c} />)
        )}
        {yours && (
          <Link className="btn sm secondary" to={`/check/${day.date}`}>
            Check {title === "Today" ? "today's" : `${title}'s`} ingredients
          </Link>
        )}
        {!off && day.cards.some((c) => c.state === "waiting_check") && day.deadline && <span className="small muted">{cook} checks only main ingredients, never salt, oil or everyday masalas.</span>}
      </div>
    </>
  );
}

export function MealLine({ c }: { c: MealCard }) {
  const tone = TONE[c.state];
  const canChange = !c.locked && c.state !== "cooked";
  return (
    <div className="meal">
      <StateDot tone={tone} />
      <div className="grow stack tight">
        <span className="what">{c.meal.meal[0]!.toUpperCase() + c.meal.meal.slice(1)}</span>
        {c.meal.dishes.length > 0 && <span className="dishes">{c.meal.dishes.map((d) => d.name).join(", ")}</span>}
        <span className={`line${tone === "act" ? " act" : tone === "go" ? " go" : ""}`}>{c.line}</span>
      </div>
      {canChange && (
        <Link className="btn sm ghost" to={`/pick/${c.meal.date}/${c.meal.meal}`}>
          {c.meal.dishes.length ? "Change" : "Pick"}
        </Link>
      )}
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
