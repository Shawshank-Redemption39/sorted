import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ErrorNote, Top } from "../components/ui";
import { rpc, useFacts, useRefreshFacts } from "../lib/data";
import { dayLabel, ingredientsOf, ist, isCookDay, mealsOfDay, missingForDay, neededBy, type Missing } from "../lib/engines";
import { useSession } from "../lib/session";
import { friendlyError } from "../lib/supabase";

/** Picked late, or the cook didn't check: the family ticks what isn't at home. */
export function CheckDay() {
  const { date } = useParams() as { date: string };
  const nav = useNavigate();
  const { householdId } = useSession();
  const f = useFacts(householdId).data;
  const refresh = useRefreshFacts();
  const [need, setNeed] = useState<Record<string, "out" | "low">>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!f) return null;
  const today = ist(new Date()).date;
  const meals = mealsOfDay(f, date).filter((m) => m.dishes.length && !m.no_cooking);
  const ings = ingredientsOf(meals.flatMap((m) => m.dishes));
  const noList = meals.flatMap((m) => m.dishes).filter((d) => !d.ingredients.length);
  const key = (i: { item_id: string | null; name: string }) => i.item_id ?? i.name.toLowerCase();
  const day = dayLabel(date, today);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const missing: Missing[] = ings.filter((i) => need[key(i)]).map((i) => ({ item_id: i.item_id, name: i.name, status: need[key(i)]! }));
      const by = f!.schedule && isCookDay(date, f!.schedule) ? neededBy(date, f!.schedule).toISOString() : null;
      await rpc("family_check", { p_household: f!.household.id, p_date: date, p_missing: missingForDay(meals, missing), p_needed_by: by });
      await refresh();
      nav(missing.length ? "/list" : "/", { replace: true });
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page no-nav">
      <Top back="/" title={`Check ${day === "Today" ? "today" : day}`} />
      <p className="muted">
        {f.cook?.name ?? "Your cook"} has left for the day, so this one is yours. Look in the kitchen and tap anything you don't have. It goes on your list.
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
                <span className="grow name">{i.name}</span>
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
