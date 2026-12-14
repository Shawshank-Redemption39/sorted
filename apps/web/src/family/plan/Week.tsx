// This week: every meal for the next 7 days, with "Suggest the rest of the week".
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { BottomNav, ErrorNote, Spinner } from "../../components/ui";
import { rpc, useInvalidate } from "../../lib/data";
import { planWeek, toBuyFor, type Suggestion } from "../../lib/engines";
import { todayIST } from "../../lib/kitchen";
import { MEAL_LABEL, addDays, cutoffText, dishNames, mealAt, shortDay, useMealsAndCook, usePlanningFacts, type Meal } from "../../lib/planning";
import { useSession } from "../../lib/session";
import { friendlyError } from "../../lib/supabase";

/** A meal's time has passed: no point planning it now. */
function passed(date: string, meal: Meal, today: string, now: Date): boolean {
  if (date !== today) return date < today;
  const h = new Date(now.getTime() + 330 * 60_000).getUTCHours();
  return meal === "breakfast" ? h >= 11 : meal === "lunch" ? h >= 15 : h >= 22;
}

export function Week() {
  const { home } = useSession();
  const facts = usePlanningFacts(home?.id);
  const { meals, cookFor } = useMealsAndCook(home?.id);
  const invalidate = useInvalidate();
  const [suggested, setSuggested] = useState<Record<string, Suggestion>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const now = useMemo(() => new Date(), []);
  const today = todayIST();
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i));

  if (!home) return null;
  if (facts.isLoading || !facts.data) return <Spinner />;
  const f = facts.data;
  const key = (d: string, m: Meal) => `${d}|${m}`;

  const slots = days.flatMap((d) => meals.map((m) => ({ date: d, meal: m })));
  const open = slots.filter((s) => !mealAt(f, s.date, s.meal) && !passed(s.date, s.meal, today, now));
  const filled = slots.filter((s) => mealAt(f, s.date, s.meal) || suggested[key(s.date, s.meal)]).length;
  const live = slots.filter((s) => !passed(s.date, s.meal, today, now) || mealAt(f, s.date, s.meal)).length;
  const emptyLeft = open.filter((s) => !suggested[key(s.date, s.meal)]).length;
  const hasSuggested = Object.keys(suggested).length > 0;

  function suggestRest() {
    const plan = planWeek(f, open, now);
    const next: Record<string, Suggestion> = {};
    for (const p of plan) if (p.suggestion) next[key(p.date, p.meal)] = p.suggestion;
    setSuggested(next);
  }

  async function keepAll() {
    setBusy(true);
    setError(null);
    try {
      for (const [k, s] of Object.entries(suggested)) {
        const [date, meal] = k.split("|") as [string, Meal];
        const eaters = home!.default_eaters;
        const toBuy = toBuyFor(f, [s.recipe_id], eaters, `${shortDay(date)} ${meal}`, now);
        await rpc("plan_meal", {
          p_household: home!.id,
          p_date: date,
          p_meal: meal,
          p_recipes: [s.recipe_id],
          p_eaters: eaters,
          p_guests: 0,
          p_shown: null,
          p_to_buy: toBuy.map((t) => ({ item: t.item_id, quantity: t.quantity, why: t.why })),
        });
      }
      setSuggested({});
      await invalidate("planning", "shopping");
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page">
      <div className="stack tight" style={{ paddingTop: 8 }}>
        <div className="row between" style={{ alignItems: "flex-end" }}>
          <div className="stack tight" style={{ gap: 2 }}>
            <span className="small muted" style={{ fontWeight: 600 }}>
              {shortDay(days[0]!)} to {shortDay(days[6]!)}
            </span>
            <h2 style={{ margin: 0 }}>This week</h2>
          </div>
          <span className="small" style={{ fontWeight: 700, color: "var(--green)" }}>
            {filled} of {live} meals planned
          </span>
        </div>
        <div className="bar">
          <div style={{ width: `${live ? Math.round((filled / live) * 100) : 0}%` }} />
        </div>
      </div>

      {emptyLeft > 0 && (
        <button className="btn secondary" style={{ borderColor: "var(--green)", color: "var(--green)" }} onClick={suggestRest}>
          Suggest the rest of the week
        </button>
      )}
      {hasSuggested && (
        <div className="card green row" style={{ padding: "6px 6px 6px 14px", flexDirection: "row" }}>
          <span className="small grow" style={{ fontWeight: 600, color: "var(--green-dark)" }}>
            Suggestions use your stock first, with no repeats within 3 days.
          </span>
          <button className="btn small" onClick={keepAll} disabled={busy}>
            {busy ? "Saving…" : "Keep all"}
          </button>
        </div>
      )}
      <ErrorNote error={error} />

      {days.map((d) => {
        const dayMeals = meals.map((m) => ({ m, plan: mealAt(f, d, m) }));
        const guests = Math.max(0, ...dayMeals.map((x) => x.plan?.guests ?? 0));
        return (
          <div key={d} className={`day-card${d === today ? " today" : ""}`}>
            <div className="row between">
              <strong>
                {shortDay(d)}
                {d === today ? " · Today" : ""}
              </strong>
              {guests > 0 && <span className="pill use_soon">Guests +{guests}</span>}
            </div>
            {dayMeals.map(({ m, plan }) => {
              const sug = suggested[key(d, m)];
              const cook = cookFor(m)?.cook?.name;
              if (plan?.status === "skipped")
                return (
                  <div key={m} className="meal-row">
                    <span className="when">{MEAL_LABEL[m]}</span>
                    <Link to={`/pick/${d}/${m}`} className="filled">
                      <span className="small muted">No cooking</span>
                    </Link>
                  </div>
                );
              if (plan && plan.recipe_ids.length) {
                const status =
                  plan.status === "cooked"
                    ? `Cooked${plan.rating === "up" ? " · 👍" : plan.rating === "down" ? " · 👎" : ""}`
                    : plan.status === "sent_to_cook"
                      ? plan.picked_by_kind === "cook"
                        ? `${cook ?? "Your cook"} chose this`
                        : `Sent to ${cook ?? "your cook"}`
                      : cook
                        ? `Planned · goes to ${cook} by ${cutoffText(home, m)}`
                        : "Planned";
                return (
                  <div key={m} className="meal-row">
                    <span className="when">{MEAL_LABEL[m]}</span>
                    <Link to={plan.status === "cooked" ? "#" : `/pick/${d}/${m}`} className="filled">
                      <span style={{ fontSize: 14, fontWeight: 700, lineHeight: 1.3 }}>{dishNames(f, plan)}</span>
                      <span className="small" style={{ fontWeight: 600, fontSize: 12, color: plan.status === "sent_to_cook" ? "var(--green)" : "var(--muted)" }}>
                        {status}
                      </span>
                    </Link>
                  </div>
                );
              }
              if (sug)
                return (
                  <div key={m} className="meal-row">
                    <span className="when">{MEAL_LABEL[m]}</span>
                    <Link to={`/pick/${d}/${m}`} className="filled">
                      <span style={{ fontSize: 14, fontWeight: 700 }}>{sug.name}</span>
                      <span className="small" style={{ fontWeight: 600, fontSize: 12, color: "var(--warn)" }}>
                        Suggested · tap to change
                      </span>
                    </Link>
                  </div>
                );
              if (passed(d, m, today, now))
                return (
                  <div key={m} className="meal-row">
                    <span className="when">{MEAL_LABEL[m]}</span>
                    <span className="small muted">Not planned</span>
                  </div>
                );
              return (
                <div key={m} className="meal-row">
                  <span className="when">{MEAL_LABEL[m]}</span>
                  <Link to={`/pick/${d}/${m}`} className="empty">
                    + Pick {MEAL_LABEL[m].toLowerCase()}
                  </Link>
                </div>
              );
            })}
          </div>
        );
      })}
      <Link to="/settings" className="btn ghost">
        Away some days? Pause the cook for travel
      </Link>
      <BottomNav />
    </div>
  );
}
