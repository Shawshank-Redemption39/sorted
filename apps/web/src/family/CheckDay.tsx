import { useState } from "react";
import { useParams } from "react-router-dom";
import { flash } from "../components/Flash";
import { ErrorNote, Top } from "../components/ui";
import { rpc, useFacts, useRefreshFacts } from "../lib/data";
import { amountText, dayLabel, ingredientsOf, ist, isCookDay, mealsOfDay, missingForDay, neededBy, peopleFor, type Missing } from "../lib/engines";
import { plateFor, useFood } from "../lib/food";
import { useTrail } from "../lib/back";
import { useSession } from "../lib/session";
import { friendlyError } from "../lib/supabase";

/** Picked late, or the cook didn't check: the family ticks what isn't at home. */
export function CheckDay() {
  const { date } = useParams() as { date: string };
  const trail = useTrail();
  const { householdId } = useSession();
  const f = useFacts(householdId).data;
  const refresh = useRefreshFacts();
  const [need, setNeed] = useState<Record<string, "out" | "low">>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const food = useFood(householdId).data;
  if (!f) return null;
  const today = ist(new Date()).date;
  const meals = mealsOfDay(f, date).filter((m) => m.dishes.length && !m.no_cooking);
  const ings = ingredientsOf(meals.flatMap((m) => m.dishes));
  const noList = meals.flatMap((m) => m.dishes).filter((d) => !d.ingredients.length);
  const key = (i: { item_id: string | null; name: string }) => i.item_id ?? i.name.toLowerCase();
  const day = dayLabel(date, today);
  const cookComes = f.schedule ? isCookDay(date, f.schedule) : false;
  // How much of each thing the day's food needs, for the people eating each meal.
  const grams = new Map<string, number>();
  if (food) for (const m of meals) for (const d of m.dishes) for (const l of plateFor(food, d, peopleFor(f, m)).lines) if (l.role !== "masala" && l.grams != null) grams.set(l.item_id, (grams.get(l.item_id) ?? 0) + l.grams);
  const needs = (i: { item_id: string | null }) => (i.item_id && grams.has(i.item_id) ? amountText({ grams: grams.get(i.item_id)!, pieces: null }) : "");
  const eaters = meals.length ? Math.max(...meals.map((m) => peopleFor(f, m))) : 0;

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const missing: Missing[] = ings.filter((i) => need[key(i)]).map((i) => ({ item_id: i.item_id, name: i.name, status: need[key(i)]! }));
      const by = f!.schedule && isCookDay(date, f!.schedule) ? neededBy(date, f!.schedule).toISOString() : null;
      await rpc("family_check", { p_household: f!.household.id, p_date: date, p_missing: missingForDay(meals, missing), p_needed_by: by });
      await refresh();
      if (missing.length) return trail.swapTo("/list");
      flash("Everything is at home");
      trail.finish();
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page no-nav">
      <Top back title={`Check ${day === "Today" ? "today" : day}`} />
      <p className="muted">
{cookComes ? `${f.cook?.name ?? "Your cook"} hasn't checked this, so this one is yours.` : `${f.cook?.name ?? "Your cook"} isn't coming ${day === "Today" ? "today" : `on ${day}`}, so this one is yours.`} Is there enough of each at home{eaters ? ` for ${eaters}` : ""}? Tap Low or Need and it goes on your list.
      </p>
      {!meals.length && <p className="muted">Nothing is picked for {day} yet.</p>}
      {meals.map((m) => (
        <div key={m.meal} className="small muted">
          <b>{m.meal[0]!.toUpperCase() + m.meal.slice(1)}:</b> {m.dishes.map((d) => d.name).join(", ")}
        </div>
      ))}
      {ings.length > 0 && (
        <div className="card">
          {ings.map((i) => {
            const v = need[key(i)];
            const set = (s: "out" | "low" | null) => setNeed((n) => {
              const c = { ...n };
              if (s) c[key(i)] = s;
              else delete c[key(i)];
              return c;
            });
            return (
              <div key={key(i)} className="item">
                <span className="grow stack tight">
                  <span className="name">{i.name}</span>
                  {needs(i) && <span className="sub">about {needs(i)} needed</span>}
                </span>
                <div className="toggle2" role="group" aria-label={i.name}>
                  <button className={`have${!v ? " on" : ""}`} onClick={() => set(null)}>Have</button>
                  <button className={`need${v === "low" ? " on" : ""}`} onClick={() => set("low")}>Low</button>
                  <button className={`need${v === "out" ? " on" : ""}`} onClick={() => set("out")}>Need</button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {noList.length > 0 && <p className="small muted">{noList.map((d) => d.name).join(", ")} has no ingredient list. Check it from memory, and add anything missing on the List.</p>}
      <ErrorNote error={error} />
      <div className="bottom-bar">
        <button className="btn" disabled={busy || !meals.length} onClick={save}>
          {Object.keys(need).length ? `Add ${Object.keys(need).length} to the list` : "Everything is at home"}
        </button>
      </div>
    </div>
  );
}
