// This week's food against the home's weekly budget. What was cooked is costed from Sorted's
// recipes and prices (an estimate, and said so); Zepto orders paid this week are the real amounts.
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Chip, ErrorNote, RowLink } from "../components/ui";
import { addDays, ist, weekStart, type HomeFacts } from "../lib/engines";
import { rupees, useFood, useFoodBudget, useMealsBetween, weekSpend } from "../lib/food";
import { useSession } from "../lib/session";
import { amountTyped, wholeRupees } from "../lib/spend";
import { useZepto } from "../lib/zepto";
import { useRun } from "./common";

function useFoodWeek(f: HomeFacts) {
  const today = ist(new Date()).date;
  const start = weekStart(today);
  const end = addDays(start, 6);
  const food = useFood(f.household.id).data;
  const meals = useMealsBetween(f.household.id, start, end).data;
  const limit = useFoodBudget(f.household.id).data; // undefined while loading, null for none
  return { start, end, limit, week: food && meals && weekSpend(food, meals, f.household.eaters, today) };
}

export function FoodWeekRow({ f, onOpen }: { f: HomeFacts; onOpen: () => void }) {
  const { week, limit } = useFoodWeek(f);
  return (
    <RowLink
      title={<span className="num">Food this week{week && `, about ${rupees(week.done.rupees)}`}</span>}
      sub={limit === undefined ? "\u00a0" : limit ? `of your ${rupees(limit)} budget` : "No budget set"}
      onClick={onOpen}
    />
  );
}

const BUDGETS = [1500, 2000, 3000];

export function FoodWeekSheet({ f, onClose }: { f: HomeFacts; onClose: () => void }) {
  const { isAdmin } = useSession();
  const { start, end, week, limit } = useFoodWeek(f);
  const z = useZepto(f.household.id).data;
  const qc = useQueryClient();
  const { run, error, busy } = useRun();
  const [typed, setTyped] = useState<string | null>(null);
  if (!week || limit === undefined) return <span className="muted">Adding it up</span>;
  const { done, planned, cooked, stillPlanned } = week;

  const paidOn = (o: { paid_at: string | null; created_at: string }) => ist(new Date(o.paid_at ?? o.created_at)).date;
  const zepto = (z?.orders ?? []).filter((o) => o.status === "paid" && paidOn(o) >= start && paidOn(o) <= end);

  // The dish with the most "Loved it" this week.
  const loved = new Map<string, number>();
  for (const fb of f.feedback ?? []) {
    const name = fb.rating === "loved" && f.meals.find((m) => m.id === fb.meal_id)?.dishes.find((d) => d.position === fb.position)?.name;
    if (name) loved.set(name, (loved.get(name) ?? 0) + 1);
  }
  const favourite = [...loved].sort((a, b) => b[1] - a[1])[0]?.[0];

  const save = async (inr: number | null) => {
    if (!(await run("set_food_budget", { p_household: f.household.id, p_inr: inr }))) return;
    await qc.invalidateQueries({ queryKey: ["food-budget"] });
    setTyped(null);
  };
  const facts: [string, string][] = [
    ["Meals cooked", String(cooked)],
    ["Still planned", stillPlanned ? `${stillPlanned}, about ${rupees(planned.rupees)}` : "0"],
    ...(zepto.length ? [["Paid to Zepto", rupees(zepto.reduce((n, o) => n + o.total_paise, 0) / 100)] as [string, string]] : []),
    ...(favourite ? [["Most loved", favourite] as [string, string]] : []),
  ];
  return (
    <>
      <h3>Food this week</h3>
      <span className="big-money">{rupees(done.rupees)}</span>
      <span className="muted">
        About what the meals cooked this week cost for {f.household.eaters}, from recipes and {z?.connected ? "Zepto" : "typical"} prices.
      </span>
      {limit !== null && (
        <span className="track" role="img" aria-label={`${rupees(done.rupees)} of ${rupees(limit)}`}>
          <i style={{ width: `${Math.min(100, (done.rupees / limit) * 100)}%` }} />
        </span>
      )}
      <div>
        {facts.map(([k, v]) => (
          <div key={k} className="kv">
            <span>{k}</span>
            <b>{v}</b>
          </div>
        ))}
      </div>
      <h4>Weekly budget</h4>
      {isAdmin ? (
        <div className="chips" role="group" aria-label="Weekly budget">
          <Chip on={limit === null} onClick={() => !busy && save(null)}>
            No budget
          </Chip>
          {[...new Set([...BUDGETS, ...(limit ? [limit] : [])])]
            .sort((a, b) => a - b)
            .map((n) => (
              <Chip key={n} on={limit === n} onClick={() => !busy && save(n)}>
                {rupees(n)}
              </Chip>
            ))}
          <Chip onClick={() => setTyped(typed === null ? "" : null)}>Other</Chip>
        </div>
      ) : (
        <span>{limit ? `${rupees(limit)} a week` : "No budget set"}. An admin at home can change it.</span>
      )}
      {typed !== null && (
        <div className="row">
          <input className="input" inputMode="numeric" autoFocus placeholder="₹ a week" value={typed} onChange={(e) => setTyped(amountTyped(e.target.value))} aria-label="Weekly food budget in rupees" />
          <button className="btn sm" style={{ minHeight: 48 }} disabled={busy || wholeRupees(typed) < 100} onClick={() => save(wholeRupees(typed))}>
            Save
          </button>
        </div>
      )}
      <ErrorNote error={error} />
      <button className="btn" onClick={onClose}>
        Done
      </button>
    </>
  );
}
