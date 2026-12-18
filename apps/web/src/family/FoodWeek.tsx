// Money, top of the tab: this week's food against the home's weekly budget, as in the mockup
// "Your week, sorted". What was cooked is costed from Sorted's recipes and prices (an
// estimate, and labelled so); Zepto orders paid this week are the real amounts.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ErrorNote } from "../components/ui";
import { useFacts } from "../lib/data";
import { addDays, ist, weekFoodCost, weekStart, type EatenMeal } from "../lib/engines";
import { pastPlates, rupees, useFood, useMealsBetween } from "../lib/food";
import { useSession } from "../lib/session";
import { supabase } from "../lib/supabase";
import { useZepto } from "../lib/zepto";
import { useRun } from "./common";

export function FoodWeek() {
  const { householdId, isAdmin } = useSession();
  const f = useFacts(householdId).data;
  const today = ist(new Date()).date;
  const start = weekStart(today);
  const end = addDays(start, 6);
  const food = useFood(householdId).data;
  const meals = useMealsBetween(householdId, start, end).data;
  const z = useZepto(householdId).data;
  const budget = useQuery({
    queryKey: ["food-budget", householdId],
    enabled: Boolean(householdId),
    queryFn: async () => {
      const { data, error } = await supabase.from("households").select("food_budget_week_inr").eq("id", householdId!).single();
      if (error) throw error;
      return (data as { food_budget_week_inr: number | null }).food_budget_week_inr;
    },
  });
  const qc = useQueryClient();
  const { run, error, busy } = useRun();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  if (!f || !food || !meals) return null;

  const people = f.household.eaters;
  const toEat = (ms: typeof meals): EatenMeal[] => ms.filter((m) => m.dishes.length).map((m) => ({ date: m.date, meal: m.meal, people, plates: pastPlates(food, m, people) }));
  const doneMeals = meals.filter((m) => m.dishes.length && (m.date < today || m.cooked));
  const done = weekFoodCost(toEat(doneMeals));
  const planned = weekFoodCost(toEat(meals.filter((m) => !doneMeals.includes(m))));
  const inIst = (iso: string) => ist(new Date(iso)).date;
  const zepto = (z?.orders ?? []).filter((o) => o.status === "paid" && inIst(o.paid_at ?? o.created_at) >= start && inIst(o.paid_at ?? o.created_at) <= end);
  const zeptoRupees = zepto.reduce((s, o) => s + o.total_paise, 0) / 100;
  const limit = budget.data ?? null;
  const pct = limit ? Math.min(100, (done.rupees / limit) * 100) : 0;
  const plannedPct = limit ? Math.min(100 - pct, (planned.rupees / limit) * 100) : 0;

  // This week's favourite: the dish with the most "Loved it".
  const names = new Map<string, string>();
  for (const m of f.meals) for (const d of m.dishes) names.set(`${m.id}:${d.position}`, d.name);
  const loved = new Map<string, number>();
  for (const fb of f.feedback ?? []) if (fb.rating === "loved") {
    const n = names.get(`${fb.meal_id}:${fb.position}`);
    if (n) loved.set(n, (loved.get(n) ?? 0) + 1);
  }
  const favourite = [...loved.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

  const save = async (inr: number | null) => {
    if (await run("set_food_budget", { p_household: f.household.id, p_inr: inr }, inr ? "Budget saved" : "Budget removed")) {
      setEditing(false);
      await qc.invalidateQueries({ queryKey: ["food-budget"] });
    }
  };
  const dm = (iso: string) => new Date(`${iso}T12:00:00+05:30`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });

  return (
    <>
      <span className="small muted">
        {f.household.name} · {dm(start)} to {dm(end)}
      </span>
      <div className="card">
        <span className="label">Food this week</span>
        <div className="row" style={{ alignItems: "baseline", gap: 8 }}>
          <span className="amount">about {rupees(done.rupees)}</span>
          {limit ? <span className="small muted">of {rupees(limit)}</span> : null}
        </div>
        {limit ? (
          <div className="budget-bar" aria-label={`${Math.round(pct)}% of the week's budget used`}>
            <i className={done.rupees > limit ? "over" : ""} style={{ width: `${pct}%` }} />
            <i style={{ width: `${plannedPct}%`, background: "#b9b1a2" }} />
          </div>
        ) : null}
        <span className="small">
          Cooked so far: about {rupees(done.rupees)}
          {planned.rupees ? ` · still planned: about ${rupees(planned.rupees)}` : ""}
          {zepto.length ? ` · Zepto ${rupees(zeptoRupees)} in ${zepto.length} order${zepto.length === 1 ? "" : "s"}` : ""}
        </span>
        <span className="small muted">Estimate from Sorted's recipes for {people} people and typical prices{food && [...food.items.values()].some((i) => i.zepto) ? " (your Zepto prices where known)" : ""}. Zepto amounts are what you paid.</span>
        {isAdmin &&
          (editing ? (
            <div className="row">
              <input className="input" inputMode="numeric" placeholder="₹ a week, e.g. 3000" value={value} onChange={(e) => setValue(e.target.value.replace(/[^0-9]/g, ""))} aria-label="Weekly food budget in rupees" />
              <button className="btn sm" style={{ width: "auto" }} disabled={busy || Number(value) < 100} onClick={() => save(Number(value))}>
                Save
              </button>
            </div>
          ) : (
            <button className="link" onClick={() => (setValue(limit ? String(limit) : ""), setEditing(true))}>
              {limit ? "Change the weekly budget" : "Set a weekly food budget"}
            </button>
          ))}
        <ErrorNote error={error} />
      </div>

      <div className="card">
        <span className="label">This week</span>
        <div className="kv">
          <span>Meals cooked</span>
          <b>{doneMeals.length}</b>
        </div>
        <div className="kv">
          <span>Still planned</span>
          <b>{meals.filter((m) => m.dishes.length && !doneMeals.includes(m)).length}</b>
        </div>
        {favourite && (
          <div className="kv">
            <span>Family favourite</span>
            <b>{favourite}</b>
          </div>
        )}
      </div>
    </>
  );
}
