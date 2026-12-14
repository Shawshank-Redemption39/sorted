// Home: today's menu, the last meal to rate, what the cook said, and what to use soon.
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { BottomNav, ErrorNote, Sheet } from "../components/ui";
import { rpc, useInvalidate, useItems, usePeople, useCookLinks, useStock } from "../lib/data";
import { about, budgetView, cookedChangesFor, estimateRow, inr, viewStock } from "../lib/engines";
import { useAlerts, useList, usePricesPaid, useSpentThisWeek } from "../lib/shopping";
import { todayIST } from "../lib/kitchen";
import { MEAL_LABEL, addDays, cutoffText, dishNames, longDay, mealAt, useMealsAndCook, usePlanningFacts, type Facts, type Meal, type PlanMeal } from "../lib/planning";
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

  return (
    <div className="page">
      <div className="row between" style={{ alignItems: "flex-start", paddingTop: 8 }}>
        <div className="stack tight" style={{ gap: 2 }}>
          <span className="small muted" style={{ fontWeight: 600 }}>
            {longDay(today)}
          </span>
          <h2 style={{ margin: 0 }}>{home.name}</h2>
          <span className="small muted">Hi, {active.username}</span>
        </div>
        <span className="row" style={{ gap: 8 }}>
          <button className="icon-btn bell" aria-label={unseen ? `Alerts, ${unseen} new` : "Alerts"} onClick={openBell}>
            🔔{unseen > 0 && <span className="badge">{unseen}</span>}
          </button>
          <Link to="/settings" className="icon-btn" aria-label="Settings">
            ⚙
          </Link>
        </span>
      </div>

      {home.status === "paused" && (
        <Link to="/settings" className="card warn" style={{ textDecoration: "none", color: "inherit" }}>
          <h3>Paused while you're away</h3>
          <p className="small">No meals until {home.paused_until}. Tap to start again early.</p>
        </Link>
      )}

      {isAdmin && waiting > 0 && (
        <Link to="/settings" className="card warn" style={{ textDecoration: "none", color: "inherit" }}>
          <h3>
            {waiting} {waiting === 1 ? "person is" : "people are"} waiting to join
          </h3>
          <p className="small">Tap to approve them in Settings.</p>
        </Link>
      )}

      <div className="card">
        <span className="section-title" style={{ margin: 0 }}>
          Today's menu
        </span>
        {!f && <p className="small muted">Loading…</p>}
        {f &&
          meals.map((m, i) => {
            const plan = mealAt(f, today, m);
            const cook = cookFor(m)?.cook?.name;
            const decided = plan && plan.status !== "not_picked";
            const status = !plan
              ? cook
                ? `Pick by ${cutoffText(home, m)}, or ${cook} chooses`
                : "Not picked yet"
              : plan.status === "skipped"
                ? "No cooking"
                : plan.status === "cooked"
                  ? "Cooked"
                  : plan.status === "sent_to_cook"
                    ? plan.picked_by_kind === "cook"
                      ? `${cook ?? "Your cook"} chose this`
                      : `${cook ?? "Your cook"} has it`
                    : cook
                      ? `Planned · goes to ${cook} by ${cutoffText(home, m)}`
                      : "Planned";
            return (
              <div key={m} className="stack" style={{ gap: 12 }}>
                {i > 0 && <div style={{ height: 1, background: "var(--line)" }} />}
                <Link to={`/pick/${today}/${m}`} className="row" style={{ alignItems: "flex-start", gap: 12, textDecoration: "none", color: "inherit" }}>
                  <span className="icon-btn" style={{ width: 36, height: 36, borderRadius: 12, border: 0, background: decided ? "var(--green-light)" : "#FCEFD9", color: decided ? "var(--green)" : "var(--warn)", fontSize: 16 }}>
                    {decided ? "✓" : "◷"}
                  </span>
                  <span className="stack tight grow" style={{ gap: 2 }}>
                    <strong>
                      {MEAL_LABEL[m]} · {plan && plan.recipe_ids.length ? `for ${plan.eaters + (plan.guests ?? 0)}` : plan?.status === "skipped" ? "off" : "not picked"}
                    </strong>
                    {plan && plan.recipe_ids.length > 0 && <span style={{ fontSize: 14 }}>{dishNames(f, plan)}</span>}
                    <span className="small" style={{ fontWeight: 700, color: decided ? "var(--green)" : "var(--muted)", fontSize: 12 }}>
                      {status}
                    </span>
                  </span>
                </Link>
              </div>
            );
          })}
        {nextToPick && (
          <Link className="btn" to={`/pick/${today}/${nextToPick}`}>
            Pick {MEAL_LABEL[nextToPick].toLowerCase()}
          </Link>
        )}
        {f && !nextToPick && (
          <Link className="btn secondary" to="/plan">
            Plan the week
          </Link>
        )}
      </div>

      {(toRate || rated) && f && (
        <div className="card">
          {toRate && (
            <>
              <span className="section-title" style={{ margin: 0 }}>
                {toRate.date === today ? `Today's ${MEAL_LABEL[toRate.meal].toLowerCase()}` : toRate.meal === "dinner" && toRate.date === addDays(today, -1) ? "Last night" : `${MEAL_LABEL[toRate.meal]}, ${ago(toRate.date + "T12:00:00+05:30")}`}
                {toRate.picked_by_kind === "cook" || cookFor(toRate.meal) ? ` · cooked by ${cookFor(toRate.meal)?.cook?.name ?? "your cook"}` : ""}
              </span>
              <div className="row between">
                <strong>{dishNames(f, toRate)}</strong>
                <span className="row" style={{ gap: 8 }}>
                  <button className="thumb" aria-label="Didn't like it" onClick={() => rate(toRate, "down")}>
                    👎
                  </button>
                  <button className="thumb up" aria-label="Liked it" onClick={() => rate(toRate, "up")}>
                    👍
                  </button>
                </span>
              </div>
            </>
          )}
          {rated && (
            <div className="row between" style={{ background: rated.rating === "up" ? "var(--green-light)" : "#EFEDE6", borderRadius: 12, padding: "4px 4px 4px 12px" }}>
              <span className="small" style={{ fontWeight: 600 }}>
                {rated.rating === "up" ? "Liked. We'll suggest it more." : "Noted. We'll suggest it less often."}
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
        <div className="card" style={{ gap: 10 }}>
          <div className="row between">
            <span className="section-title" style={{ margin: 0 }}>
              From {note.data.cook?.name ?? "your cook"} · {ago(note.data.created_at)}
            </span>
            {note.data.understood?.length ? (
              <Link to="/kitchen" className="small" style={{ fontWeight: 700 }}>
                History ›
              </Link>
            ) : null}
          </div>
          {note.data.body && <span style={{ fontSize: 14, fontStyle: note.data.type === "system" ? "normal" : "italic", color: "var(--muted)" }}>{note.data.type === "system" ? note.data.body : `"${note.data.body}"`}</span>}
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
          <span style={{ fontSize: 22, fontWeight: 800 }}>{low.length}</span>
          <span className="small muted">{low.length ? low.slice(0, 3).map((v) => itemName(v.item.id)).join(", ") : (stock.data ?? []).length ? "All good" : "Add your kitchen"}</span>
        </Link>
      </div>

      <Link to="/list" className="tile" style={{ gridColumn: "1 / -1" }}>
        <span className="label">This week</span>
        <strong style={{ fontSize: 18 }}>
          {budget.state === "no_budget" ? `${inr(budget.spent)} spent` : budget.left! >= 0 ? `${inr(budget.left!)} left of ${inr(budget.budget!)}` : `${inr(-budget.left!)} over ${inr(budget.budget!)}`}
        </strong>
        <span className="small muted">
          {toBuy.length ? `${toBuy.length} ${toBuy.length === 1 ? "thing" : "things"} to buy, about ${inr(about(listTotal))}` : "Nothing on the list"}
        </span>
      </Link>

      {bellOpen && (
        <Sheet onClose={() => setBellOpen(false)}>
          <h3 style={{ margin: 0 }}>Alerts</h3>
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
