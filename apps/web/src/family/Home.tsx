// Home: today's menu, the last meal to rate, what the cook said, and what to use soon.
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { BottomNav, ErrorNote, Sheet } from "../components/ui";
import { Icon } from "../components/icons";
import { Jar, Katori, Thali } from "../components/food";
import { rpc, useInvalidate, useItems, usePeople, useCookLinks, useStock } from "../lib/data";
import { about, budgetView, cookedChangesFor, estimateRow, inr, viewStock } from "../lib/engines";
import { useAlerts, useList, usePricesPaid, useSpentThisWeek } from "../lib/shopping";
import { todayIST } from "../lib/kitchen";
import { MEAL_LABEL, addDays, cutoffText, dishList, dishNames, longDay, mealAt, useMealsAndCook, usePlanningFacts, type Facts, type Meal, type PlanMeal } from "../lib/planning";
import { useSession } from "../lib/session";
import { friendlyError, supabase } from "../lib/supabase";
import { ago } from "../lib/time";

const ACTION_LABEL: Record<string, string> = {
  out: "out",
  running_out: "running low",
  some: "some left",
  plenty: "plenty",
  bought: "bought",
  used_extra: "used extra",
  spoiled: "spoiled",
};

interface CookNote {
  id: string;
  type: string;
  body: string | null;
  understood: { item_id: string; action: string }[] | null;
  confirmed: string | null;
  created_at: string;
  cook: { name: string } | null;
}

function useLatestCookNote(householdId: string | undefined) {
  return useQuery({
    queryKey: ["cook-note", householdId],
    enabled: Boolean(householdId),
    refetchInterval: 30_000,
    queryFn: async (): Promise<CookNote | null> => {
      const { data, error } = await supabase
        .from("messages")
        .select("id, type, body, understood, confirmed, created_at, cook:cooks(name)")
        .eq("household_id", householdId!)
        .eq("direction", "in")
        .or("confirmed.eq.yes,type.eq.system")
        .order("created_at", { ascending: false })
        .limit(1);
      if (error) throw error;
      return ((data ?? [])[0] as unknown as CookNote) ?? null;
    },
  });
}

/** The latest meal whose time has passed and that nobody has rated, from the last two days. */
function mealToRate(f: Facts | undefined, today: string, hourIST: number): PlanMeal | null {
  if (!f) return null;
  const done = (m: PlanMeal) =>
    m.date < today || (m.date === today && (m.meal === "breakfast" ? hourIST >= 11 : m.meal === "lunch" ? hourIST >= 15 : hourIST >= 22));
  const order: Record<Meal, number> = { breakfast: 0, lunch: 1, dinner: 2 };
  return (
    [...f.meals]
      .filter((m) => m.date >= addDays(today, -2) && ["picked", "sent_to_cook", "cooked"].includes(m.status) && !m.rating && m.recipe_ids.length && done(m))
      .sort((a, b) => b.date.localeCompare(a.date) || order[b.meal] - order[a.meal])[0] ?? null
  );
}

export function Home() {
  const { home, active, isAdmin } = useSession();
  const people = usePeople(home?.id);
  const links = useCookLinks(home?.id);
  const items = useItems();
  const stock = useStock(home?.id);
  const facts = usePlanningFacts(home?.id);
  const note = useLatestCookNote(home?.id);
  const { meals, cookFor } = useMealsAndCook(home?.id);
  const list = useList(home?.id);
  const paid = usePricesPaid(home?.id);
  const spent = useSpentThisWeek(home?.id);
  const alerts = useAlerts(home?.id);
  const [bellOpen, setBellOpen] = useState(false);
  const invalidate = useInvalidate();
  const [rated, setRated] = useState<{ id: string; rating: "up" | "down" } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const now = useMemo(() => new Date(), []);
  const today = todayIST();
  const hourIST = new Date(now.getTime() + 330 * 60_000).getUTCHours();

  if (!home || !active) return null;

  const waiting = (people.data ?? []).filter((p) => p.status === "waiting").length + (links.data ?? []).filter((c) => c.status === "waiting").length;
  const byId = new Map((items.data ?? []).map((i) => [i.id, i]));
  const views = (stock.data ?? []).flatMap((r) => {
    const item = byId.get(r.item_id);
    return item ? [{ item, view: viewStock(r, item, now) }] : [];
  });
  const useSoon = views.filter((v) => v.view.freshness === "use_soon" && v.view.level !== "out").slice(0, 3);
  const low = views.filter((v) => v.view.level === "out" || v.view.level === "running_out");
  const f = facts.data;
  const nextToPick = meals.find((m) => !mealAt(f, today, m) && !(m === "breakfast" ? hourIST >= 11 : m === "lunch" ? hourIST >= 15 : hourIST >= 22));
  const toRate = rated ? null : mealToRate(f, today, hourIST);

  async function rate(m: PlanMeal, rating: "up" | "down") {
    setError(null);
    try {
      if (m.status !== "cooked") {
        await rpc("mark_meal_cooked", { p_meal_plan: m.id, p_changes: cookedChangesFor(f!, m.recipe_ids, m.eaters + (m.guests ?? 0)) });
      }
      await rpc("rate_meal", { p_meal_plan: m.id, p_rating: rating });
      setRated({ id: m.id, rating });
      await invalidate("planning", "stock");
    } catch (e) {
      setError(friendlyError(e));
    }
  }

  async function unrate() {
    if (!rated) return;
    await rpc("rate_meal", { p_meal_plan: rated.id, p_rating: null });
    setRated(null);
    await invalidate("planning");
  }

  const toBuy = (list.data ?? []).filter((r) => !r.bought);
  const listTotal = toBuy.reduce((sum, r) => sum + (estimateRow(r, r.item_id ? byId.get(r.item_id) : undefined, paid.data ?? []).inr ?? 0), 0);
  const budget = budgetView(home.week_budget_inr ?? null, spent.data ?? 0, listTotal);
  const unseen = (alerts.data ?? []).filter((a) => !a.seen_by.includes(active.id)).length;

  function openBell() {
    setBellOpen(true);
    if (unseen) void rpc("mark_alerts_seen", { p_household: home!.id }).then(() => invalidate("alerts"));
  }

  const itemName = (id: string) => (byId.get(id)?.name ?? id).replace(/\s*\(.*\)$/, "");
  const greeting = hourIST < 12 ? "Good morning" : hourIST < 17 ? "Good afternoon" : "Good evening";

  // Each meal today, in words the family would use.
  const todays = meals.map((m) => {
    const plan = mealAt(f, today, m);
    const cook = cookFor(m)?.cook?.name ?? null;
    const names = plan && f ? dishList(f, plan) : [];
    const over = m === "breakfast" ? hourIST >= 11 : m === "lunch" ? hourIST >= 15 : hourIST >= 22;
    const tone: "ok" | "wait" | "off" = !plan || plan.status === "not_picked" ? (over ? "off" : "wait") : plan.status === "skipped" ? "off" : "ok";
    const state = !plan
      ? over
        ? "Not planned"
        : cook
          ? `Pick by ${cutoffText(home, m)}, or ${cook} chooses`
          : "Not picked yet"
      : plan.status === "skipped"
        ? "No cooking"
        : plan.status === "cooked"
          ? cook
            ? `Cooked by ${cook}`
            : "Cooked"
          : plan.status === "sent_to_cook"
            ? plan.picked_by_kind === "cook"
              ? `${cook ?? "Your cook"} chose this`
              : `${cook ?? "Your cook"} has it`
            : cook
              ? `Goes to ${cook} at ${cutoffText(home, m)}`
              : "Planned";
    return { m, plan, cook, names, tone, state, over };
  });

  // The one sentence that answers "what's happening with food today?"
  const open = todays.filter((t) => t.tone === "wait");
  const cookNames = [...new Set(todays.map((t) => t.cook).filter(Boolean))] as string[];
  const firstReady = todays.find((t) => t.tone === "ok" && t.names.length && !t.over) ?? todays.find((t) => t.tone === "ok" && t.names.length);
  let answer: JSX.Element;
  let answerSub: string;
  if (home.status === "paused") {
    answer = <>The kitchen is <em>resting</em> while you're away.</>;
    answerSub = `No meals until ${home.paused_until}.`;
  } else if (!f) {
    answer = <>{greeting}, {active.username}.</>;
    answerSub = "Getting today's menu…";
  } else if (open.length) {
    const first = open[0]!;
    answer = (
      <>
        <em className="needs">{MEAL_LABEL[first.m]}</em> needs a pick{first.cook ? ` by ${cutoffText(home, first.m)}` : ""}.
      </>
    );
    answerSub = first.cook ? `Or ${first.cook} picks from dishes you like. Either way, no phone call.` : "Pick from what's already in your kitchen.";
  } else if (firstReady) {
    answer = (
      <>
        Today is <em>sorted</em>.
      </>
    );
    answerSub = `${firstReady.cook ? `${firstReady.cook} is making ` : ""}${firstReady.names.join(", ").toLowerCase()} for ${MEAL_LABEL[firstReady.m].toLowerCase()}.`;
  } else {
    answer = <>Nothing to cook today.</>;
    answerSub = cookNames.length ? `${cookNames.join(" and ")} has the day off from your kitchen.` : "Plan the week whenever you like.";
  }
  const eaters = todays.reduce((n, t) => Math.max(n, t.plan && t.plan.recipe_ids.length ? t.plan.eaters + (t.plan.guests ?? 0) : 0), 0) || home.default_eaters;
  const rateNames = toRate && f ? dishList(f, toRate) : [];
  const rateWhen = toRate
    ? toRate.date === today
      ? `today's ${MEAL_LABEL[toRate.meal].toLowerCase()}`
      : toRate.meal === "dinner" && toRate.date === addDays(today, -1)
        ? "last night's dinner"
        : `${MEAL_LABEL[toRate.meal].toLowerCase()} ${ago(toRate.date + "T12:00:00+05:30")}`
    : "";

  return (
    <div className="page">
      <div className="home-head">
        <div className="stack tight" style={{ gap: 4 }}>
          <span className="eyebrow">
            {greeting}, {active.username} · {longDay(today).replace(/^(\w+),?\s/, "$1, ")}
          </span>
          <span className="home-name">{home.name}</span>
        </div>
        <span className="row" style={{ gap: 8 }}>
          <button className="icon-btn bell" aria-label={unseen ? `Alerts, ${unseen} new` : "Alerts"} onClick={openBell}>
            <Icon name="bell" size={21} />
            {unseen > 0 && <span className="badge">{unseen}</span>}
          </button>
          <Link to="/settings" className="icon-btn" aria-label="Settings">
            <Icon name="settings" size={21} />
          </Link>
        </span>
      </div>

      <div>
        <h1 className="answer">{answer}</h1>
        <p className="answer-sub">{answerSub}</p>
      </div>

      {home.status === "paused" && (
        <Link to="/settings" className="card warn" style={{ textDecoration: "none", color: "inherit" }}>
          <h3>Paused while you're away</h3>
          <p className="small">No meals until {home.paused_until}. Tap to start again early.</p>
        </Link>
      )}

      {isAdmin && waiting > 0 && (
        <Link to="/settings" className="card warn row" style={{ textDecoration: "none", color: "inherit", flexDirection: "row" }}>
          <span className="grow">
            <h3>
              {waiting} {waiting === 1 ? "person is" : "people are"} waiting to join
            </h3>
            <p className="small">Approve them in Settings.</p>
          </span>
          <Icon name="chevron" />
        </Link>
      )}

      <div className="ticket">
        <div className="ticket-head">
          <span className="t">
            Today's menu · <b>for {eaters}</b>
          </span>
          <Link to="/plan" className="small" style={{ fontWeight: 750, textDecoration: "none" }}>
            Week
          </Link>
        </div>
        {!f && <p className="small muted" style={{ padding: "8px 18px 18px" }}>Loading…</p>}
        {f &&
          todays.map((t, i) => (
            <div key={t.m}>
              {i > 0 && <div className="tear" />}
              <Link to={`/pick/${today}/${t.m}`} className="meal">
                <Thali names={t.names} size={46} />
                <span className="grow">
                  <span className="when">{MEAL_LABEL[t.m]}</span>
                  <div className={`dishes${t.names.length ? "" : " none"}`}>{t.names.length ? dishNames(f, t.plan!) : t.plan?.status === "skipped" ? "No cooking" : "Not picked yet"}</div>
                  <span className={`state ${t.tone}`}>
                    <Icon name={t.tone === "ok" ? "check" : t.tone === "wait" ? "clock" : "pause"} size={14} strokeWidth={2.2} />
                    {t.state}
                  </span>
                </span>
              </Link>
            </div>
          ))}
        {f && (
          <div className="ticket-foot">
            {nextToPick ? (
              <Link className="btn" to={`/pick/${today}/${nextToPick}`}>
                Pick {MEAL_LABEL[nextToPick].toLowerCase()}
              </Link>
            ) : (
              <Link className="btn secondary" to="/plan">
                Plan the rest of the week
              </Link>
            )}
          </div>
        )}
      </div>

      {(toRate || rated) && f && (
        <div className="card">
          {toRate && (
            <div className="rate">
              {rateNames[0] && <Katori name={rateNames[0]} size={44} />}
              <span className="grow">
                <span className="small muted" style={{ fontWeight: 700 }}>
                  {cookFor(toRate.meal)?.cook?.name ? `Cooked by ${cookFor(toRate.meal)?.cook?.name}` : "Cooked"}
                </span>
                <div className="q">How was {rateWhen}?</div>
              </span>
              <span className="row" style={{ gap: 8 }}>
                <button className="thumb" aria-label="Didn't like it" onClick={() => rate(toRate, "down")}>
                  <Icon name="down" size={20} />
                </button>
                <button className="thumb up" aria-label="Liked it" onClick={() => rate(toRate, "up")}>
                  <Icon name="up" size={20} />
                </button>
              </span>
            </div>
          )}
          {rated && (
            <div className="row between" style={{ background: rated.rating === "up" ? "var(--green-light)" : "var(--paper)", borderRadius: 16, padding: "4px 4px 4px 14px" }}>
              <span className="small" style={{ fontWeight: 650 }}>
                {rated.rating === "up" ? "Lovely. We'll suggest it more often." : "Noted. We'll suggest it less often."}
              </span>
              <button className="btn ghost small" onClick={unrate}>
                Change
              </button>
            </div>
          )}
          <ErrorNote error={error} />
        </div>
      )}

      {note.data && (
        <div className="row" style={{ alignItems: "flex-start", gap: 10 }}>
          <span className="avatar">{(note.data.cook?.name ?? "C")[0]}</span>
          <div className="bubble">
            <span className="who">
              {note.data.cook?.name ?? "Your cook"} · {ago(note.data.created_at)}
            </span>
            {note.data.body && <span className="said" style={{ fontStyle: note.data.type === "system" ? "normal" : "italic" }}>{note.data.type === "system" ? note.data.body : `"${note.data.body}"`}</span>}
            {note.data.understood?.length ? (
              <div className="wrap" style={{ gap: 6 }}>
                {note.data.understood.map((u) => (
                  <span key={u.item_id} className="pill use_soon">
                    {itemName(u.item_id)}: {ACTION_LABEL[u.action] ?? u.action}
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      )}

      <div className="home-tiles">
        <Link to="/kitchen" className="tile warm">
          <span className="label">Use soon</span>
          {useSoon.length === 0 && <span className="small">Nothing about to spoil.</span>}
          {useSoon.map(({ item, view }) => (
            <span key={item.id} className="stack tight" style={{ gap: 0 }}>
              <strong>{itemName(item.id)}</strong>
              <span className="small">Bought {view.days_since_bought === 1 ? "yesterday" : `${view.days_since_bought} days ago`}</span>
            </span>
          ))}
        </Link>
        <Link to="/kitchen" className="tile">
          <span className="label">Running low</span>
          <span className="row" style={{ gap: 10, alignItems: "flex-end" }}>
            <span className="big">{low.length}</span>
            {low.length > 0 && (
              <span className="jars">
                {low.slice(0, 4).map((v) => (
                  <Jar key={v.item.id} level={v.view.level} size={22} />
                ))}
              </span>
            )}
          </span>
          <span className="small muted">{low.length ? low.slice(0, 3).map((v) => itemName(v.item.id)).join(", ") : (stock.data ?? []).length ? "All good" : "Add your kitchen"}</span>
        </Link>
      </div>

      <Link to="/list" className="tile">
        <span className="row between">
          <span className="label">This week's money</span>
          <Icon name="chevron" size={18} style={{ color: "var(--faint)" }} />
        </span>
        <span className="big" style={{ fontSize: 26 }}>
          {budget.state === "no_budget" ? `${inr(budget.spent)} spent` : budget.left! >= 0 ? `${inr(budget.left!)} left` : `${inr(-budget.left!)} over`}
          {budget.state !== "no_budget" && <span className="small muted" style={{ fontFamily: "var(--sans)", letterSpacing: 0, fontWeight: 600 }}> of {inr(budget.budget!)}</span>}
        </span>
        {budget.state !== "no_budget" && (
          <div className="budget-bar" style={{ margin: "6px 0 4px" }}>
            <span style={{ width: `${Math.min(100, Math.round((budget.spent / Math.max(1, budget.budget!)) * 100))}%`, background: budget.left! < 0 ? "var(--red)" : "var(--green)" }} />
          </div>
        )}
        <span className="small muted">
          {toBuy.length ? `${toBuy.length} ${toBuy.length === 1 ? "thing" : "things"} to buy, about ${inr(about(listTotal))}` : "Nothing on the list"}
        </span>
      </Link>

      {bellOpen && (
        <Sheet onClose={() => setBellOpen(false)}>
          <h2 style={{ fontSize: 26 }}>Alerts</h2>
          {(alerts.data ?? []).length === 0 && <p className="small muted">Nothing new. We'll tell you when something should be used, the budget runs low or the cook is away.</p>}
          <div>
            {(alerts.data ?? []).map((a) => (
              <Link key={a.id} to={a.link ?? "/"} className="alert-row" onClick={() => setBellOpen(false)}>
                <span className={`dot${a.seen_by.includes(active.id) ? " seen" : ""}`} />
                <span className="stack tight grow" style={{ gap: 2 }}>
                  <strong style={{ fontSize: 15 }}>{a.title}</strong>
                  {a.body && <span className="small muted">{a.body}</span>}
                  <span className="small muted">{ago(a.created_at)}</span>
                </span>
              </Link>
            ))}
          </div>
        </Sheet>
      )}
      <BottomNav />
    </div>
  );
}
