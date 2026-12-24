import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { flash } from "../components/Flash";
import { ErrorNote, Top } from "../components/ui";
import "./more.css";
import "./plan.css";
import { Plates } from "../components/Plate";
import { Dock, StackRow } from "../components/Cutout";
import { rpc, useFacts, useRefreshFacts } from "../lib/data";
import { amountText, dayLabel, ingredientsOf, ist, isCookDay, mealCard, mealsOfDay, missingForDay, neededBy, peopleFor, type Missing } from "../lib/engines";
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
  // Why this one is the family's, in the words of the day's state (the same states Today shows).
  const cook = f.cook?.name ?? "Your cook";
  const states = meals.map((m) => mealCard(f, m, new Date()));
  const dayWord = day === "Today" ? "today" : day;
  const idea = meals.some((m) => m.suggested);
  const why = idea
    ? `${day === "Today" ? "Today's" : `${day}'s`} food is Sorted's idea, not approved yet. You can still check it now.`
    : !cookComes
    ? `${cook} isn't coming ${day === "Today" ? "today" : `on ${day}`}, so this one is yours.`
    : states.some((c) => c.state === "waiting_check")
      ? !f.cook?.phone
        ? `${cook} isn't on Sorted's WhatsApp yet, so this one is yours.`
        : `${cook} will check this on the visit. Checking it yourself now is fine too.`
      : states.some((c) => c.state === "check_yourself" && c.meal.check_sent_at)
        ? `${cook} didn't answer about ${dayWord}, so this one is yours.`
        : states.some((c) => c.state === "check_yourself")
          ? `${cook} has left for the day, so this one is yours.`
          : `Check again yourself, if something has run out since.`;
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
      if (missing.length) {
        flash(`Added ${missing.length === 1 ? "1 thing" : `${missing.length} things`} to the shopping list`);
        return trail.swapTo("/list");
      }
      flash(`Everything is at home for ${dayWord}`);
      trail.finish();
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page no-nav check-page">
      <Top back />
      <header className="plan-head">
        <h1 className="hl-big">Check {day === "Today" ? "today" : day}</h1>
        {meals.length > 0 && (
          <p className="hl-sub">
            {why} Is there enough of each at home{eaters ? ` for ${eaters}` : ""}? Tap Low or Need and it goes on your list.
            {idea && (
              <>
                {" "}
                <Link className="link" to={`/tomorrow/${date}`}>
                  Approve {day === "Today" ? "today" : day} first
                </Link>
              </>
            )}
          </p>
        )}
      </header>
      {!meals.length && (
        <div className="card float">
          <h3>Nothing is picked for {day === "Today" ? "today" : day} yet</h3>
          <span className="small muted">Pick the food first. Then this screen lists what it needs, to check against the kitchen.</span>
          <Link className="btn sm" style={{ alignSelf: "flex-start" }} to={`/pick/${date}/${f.schedule?.meals[0] ?? "lunch"}`}>
            Pick {day === "Today" ? "today's" : `${day}'s`} food
          </Link>
        </div>
      )}
      {meals.length > 0 && (
        <div className="check-meals">
          {meals.map((m) => (
            <div key={m.meal} className="check-meal">
              <Plates dishes={m.dishes} size={m.dishes.length > 1 ? 58 : 68} />
              <span className="nm">
                <small>{m.meal}</small>
                <b>{m.dishes.map((d) => d.name).join(", ")}</b>
              </span>
            </div>
          ))}
        </div>
      )}
      {ings.length > 0 && (
        <section className="plan-sec" aria-label="Is it at home?">
          <div className="section-title">Is it at home?</div>
          <div className="stack-list">
            {ings.map((i) => {
              const v = need[key(i)];
              const set = (s: "out" | "low" | null) =>
                setNeed((n) => {
                  const c = { ...n };
                  if (s) c[key(i)] = s;
                  else delete c[key(i)];
                  return c;
                });
              return (
                <StackRow key={key(i)} id={i.item_id} name={i.name} out={v === "out"} amt={needs(i) ? `About ${needs(i)} needed` : undefined}>
                  <div className="toggle2" role="group" aria-label={i.name}>
                    <button className={`have${!v ? " on" : ""}`} aria-pressed={!v} onClick={() => set(null)}>
                      Have
                    </button>
                    <button className={`need${v === "low" ? " on" : ""}`} aria-pressed={v === "low"} onClick={() => set("low")}>
                      Low
                    </button>
                    <button className={`need${v === "out" ? " on" : ""}`} aria-pressed={v === "out"} onClick={() => set("out")}>
                      Need
                    </button>
                  </div>
                </StackRow>
              );
            })}
          </div>
        </section>
      )}
      {noList.length > 0 && <p className="small muted">{noList.map((d) => d.name).join(", ")} has no ingredient list. Check it from memory, and add anything missing on the List.</p>}
      <ErrorNote error={error} />
      {meals.length > 0 && (
        <Dock>
          <button className="btn" disabled={busy} onClick={save}>
            {Object.keys(need).length ? `Add ${Object.keys(need).length} to the list` : "Everything is at home"}
          </button>
        </Dock>
      )}
    </div>
  );
}
