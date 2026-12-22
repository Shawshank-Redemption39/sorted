// Kal: the next cooking day for every home, updating as each family decides, with the check.
import { useEffect } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useToast } from "../components/ui";
import { addDays, ist, mealsOfDay, nextDay, type CookMealRow } from "../lib/engines";
import { asHome, useCookFacts } from "./data";
import { CookHead, CookNav } from "./CookSide";
import { MealCard } from "./parts";
import { useWords } from "./words";

/** Picked meals she has not checked since they were last picked. */
export function toCheck(meals: CookMealRow[]): CookMealRow[] {
  return meals.filter((m) => m.dishes.length && !m.no_cooking && !m.started_at && !(m.checked_at && Date.parse(m.checked_at) >= Date.parse(m.picked_at ?? "")));
}

export function Kal() {
  const w = useWords();
  const f = useCookFacts().data;
  const loc = useLocation();
  const nav = useNavigate();
  const toast = useToast();
  // Back from the check: say the family was told, once, then forget it so a refresh doesn't repeat it.
  const told = (loc.state as { told?: boolean } | null)?.told;
  useEffect(() => {
    if (!told) return;
    toast.show({ text: w.t("family_told") });
    nav(loc.pathname, { replace: true, state: null });
  }, [told]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!f) return <div className="page" />;
  const now = new Date();
  const today = ist(now).date;
  const tomorrow = addDays(today, 1);
  // One orange button on the screen: the first home still to check. Later homes' checks are white.
  let firstCheck = true;

  return (
    <div className="page">
      <CookHead over={w.dayTitle(tomorrow)} title={w.t("tomorrow_menu")} gear />
      {f.homes.length === 0 && <div className="note">{w.t("no_homes")}</div>}
      {f.homes.map((h) => {
        const home = asHome(h, f.now);
        const day = nextDay(home, now);
        const meals = (mealsOfDay(home, day) as CookMealRow[]).map((m) => ({ ...m, supplies: m.supplies ?? [] }));
        const picked = meals.filter((m) => m.dishes.length && !m.no_cooking);
        const unchecked = toCheck(meals);
        const primary = unchecked.length > 0 && firstCheck;
        if (unchecked.length > 0) firstCheck = false;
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
              <Link className={primary ? "btn" : "btn secondary"} to={`/cook/home/${h.household.id}/check/${day}`}>
                {h.household.name}: {w.t("check_supplies")}
              </Link>
            ) : picked.length > 0 ? (
              <div className="pill go big">
                ✓ {h.household.name}: {w.t("checked")}
              </div>
            ) : null}
          </div>
        );
      })}
      {f.homes.length > 0 && (
        <Link className="btn ghost" to="/cook/leave">
          {w.t("cant_come")}
        </Link>
      )}
      {toast.node}
      <CookNav />
    </div>
  );
}
