// Kal: the next cooking day for every home, updating as each family decides, with the check.
import { Link } from "react-router-dom";
import { addDays, ist, mealsOfDay, nextDay, type CookMealRow } from "../lib/engines";
import { asHome, useCookFacts } from "./data";
import { CookNav } from "./CookSide";
import { MealCard } from "./parts";
import { useWords } from "./words";
import { Sign } from "../components/Sign";

/** Picked meals she has not checked since they were last picked. */
export function toCheck(meals: CookMealRow[]): CookMealRow[] {
  return meals.filter((m) => m.dishes.length && !m.no_cooking && !m.started_at && !(m.checked_at && Date.parse(m.checked_at) >= Date.parse(m.picked_at ?? "")));
}

export function Kal() {
  const w = useWords();
  const f = useCookFacts().data;
  if (!f) return <div className="page" />;
  const now = new Date();
  const today = ist(now).date;
  const tomorrow = addDays(today, 1);

  return (
    <div className="page">
      <div className="top">
        <div className="stack tight">
          <span className="small muted">{w.dayTitle(tomorrow)}</span>
          <h1>{w.t("tomorrow_menu")}</h1>
        </div>
      </div>
      {f.homes.length === 0 && <div className="note">{w.t("no_homes")}</div>}
      {f.homes.map((h) => {
        const home = asHome(h, f.now);
        const day = nextDay(home, now);
        const meals = (mealsOfDay(home, day) as CookMealRow[]).map((m) => ({ ...m, supplies: m.supplies ?? [] }));
        const picked = meals.filter((m) => m.dishes.length && !m.no_cooking);
        const unchecked = toCheck(meals);
        return (
          <div className="stack" key={h.household.id}>
            {day !== tomorrow && (
              <div className="section-title">
                {h.household.name} · {w.t("tomorrow")}: {w.t("day_off")} · {w.dayTitle(day)}
              </div>
            )}
            {meals.map((m) => (
              <MealCard key={m.meal} home={h} meal={m} showState={false} to={`/cook/home/${h.household.id}/${day}/${m.meal}`} />
            ))}
            {unchecked.length > 0 ? (
              <Link className="btn" to={`/cook/home/${h.household.id}/check/${day}`}>
                {h.household.name}: {w.t("check_supplies")}
              </Link>
            ) : picked.length > 0 ? (
              <div className="line go center">
                <Sign of="tick" text /> {h.household.name}: {w.t("checked")}
              </div>
            ) : null}
          </div>
        );
      })}
      {f.homes.length > 0 && (
        <Link className="btn ghost" to="/cook/leave">
          <span>
            {w.t("cant_come")} <Sign of="next" text />
          </span>
        </Link>
      )}
      <CookNav />
    </div>
  );
}
