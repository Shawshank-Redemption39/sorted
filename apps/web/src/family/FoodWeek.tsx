// Money, top of the tab: this week's food against the home's weekly budget, as in the mockup
// "Your week, sorted". What was cooked is costed from Sorted's recipes and prices (an
// estimate, and labelled so); Zepto orders paid this week are the real amounts.
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ConfirmSheet, ErrorNote } from "../components/ui";
import { Plate } from "../components/Plate";
import { useFacts } from "../lib/data";
import { addDays, ist, weekStart } from "../lib/engines";
import { rupees, useFood, useFoodBudget, useMealsBetween, weekSpend } from "../lib/food";
import { useSession } from "../lib/session";
import { useZepto } from "../lib/zepto";
import { useRun } from "./common";
import "./plan.css";

export function FoodWeek() {
  const { householdId, isAdmin } = useSession();
  const f = useFacts(householdId).data;
  const today = ist(new Date()).date;
  const start = weekStart(today);
  const end = addDays(start, 6);
  const food = useFood(householdId).data;
  const meals = useMealsBetween(householdId, start, end).data;
  const z = useZepto(householdId).data;
  const budget = useFoodBudget(householdId);
  const qc = useQueryClient();
  const { run, error, busy, toast } = useRun();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [removing, setRemoving] = useState(false);
  if (!f || !food || !meals) return null;

  const people = f.household.eaters;
  const { done, planned, cooked, stillPlanned } = weekSpend(food, meals, people, today);
  const inIst = (iso: string) => ist(new Date(iso)).date;
  const zepto = (z?.orders ?? []).filter((o) => o.status === "paid" && inIst(o.paid_at ?? o.created_at) >= start && inIst(o.paid_at ?? o.created_at) <= end);
  const zeptoRupees = zepto.reduce((s, o) => s + o.total_paise, 0) / 100;
  const limit = budget.data ?? null;
  const pct = limit ? Math.min(100, (done.rupees / limit) * 100) : 0;
  const plannedPct = limit ? Math.min(100 - pct, (planned.rupees / limit) * 100) : 0;

  // This week's favourite: the dish with the most "Loved it".
  const names = new Map<string, string>();
  const dishByName = new Map<string, (typeof f.meals)[number]["dishes"][number]>();
  for (const m of f.meals)
    for (const d of m.dishes) {
      names.set(`${m.id}:${d.position}`, d.name);
      dishByName.set(d.name, d);
    }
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
      <div className="section-title">
        Food this week · {dm(start)} to {dm(end)}
      </div>
      <div className="card">
        <span className="label">{done.rupees ? "Cost of meals cooked this week · estimate" : planned.rupees ? "Nothing cooked yet · planned, estimate" : "Nothing cooked or planned yet"}</span>
        <div className="row" style={{ alignItems: "baseline", gap: 8 }}>
          <span className="amount">about {rupees(done.rupees || planned.rupees)}</span>
          {limit ? <span className="small muted">of {rupees(limit)}</span> : null}
        </div>
        {limit ? (
          <div className="budget-bar" aria-label={`${Math.round(pct)}% of the week's budget used`}>
            <i className={done.rupees > limit ? "over" : ""} style={{ width: `${pct}%` }} />
            <i style={{ width: `${plannedPct}%`, background: "var(--peach)" }} />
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
            <div className="row wrap" style={{ gap: 18 }}>
              <button className="link" onClick={() => (setValue(limit ? String(limit) : ""), setEditing(true))}>
                {limit ? "Change the weekly budget" : "Set a weekly food budget"}
              </button>
              {limit ? (
                <button className="link" onClick={() => setRemoving(true)}>
                  Remove the budget
                </button>
              ) : null}
            </div>
          ))}
        {editing && (
          <button className="link" style={{ alignSelf: "flex-start" }} onClick={() => setEditing(false)}>
            Cancel
          </button>
        )}
        <ErrorNote error={error} />
      </div>

      <div className="card">
        <span className="label">This week</span>
        <div className="kv">
          <span>Meals cooked</span>
          <b>{cooked}</b>
        </div>
        <div className="kv">
          <span>Still planned</span>
          <b>{stillPlanned}</b>
        </div>
        {favourite && (
          <div className="kv" style={{ alignItems: "center" }}>
            <span>Family favourite</span>
            <span className="fav-row">
              <Plate name={favourite} id={dishByName.get(favourite)?.dish_id} ings={(dishByName.get(favourite)?.ingredients ?? []).map((i) => i.item_id ?? i.name)} size={72} />
              <b>{favourite}</b>
            </span>
          </div>
        )}
      </div>
      {removing && (
        <ConfirmSheet
          title="Remove the weekly budget?"
          body="Spending still shows here, just without a limit to compare it with. You can set a budget again any time."
          yes="Remove the budget"
          danger
          busy={busy}
          onClose={() => setRemoving(false)}
          onYes={async () => {
            await save(null);
            setRemoving(false);
          }}
        />
      )}
      {toast.node}
    </>
  );
}
