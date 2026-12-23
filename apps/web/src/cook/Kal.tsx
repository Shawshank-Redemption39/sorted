// Kal: the next cooking day for every home, updating as each family decides, with the check.
import { useEffect } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useToast } from "../components/ui";
import { addDays, ist, mealsOfDay, nextDay, type CookMealRow } from "../lib/engines";
import { asHome, useCookFacts } from "./data";
import { Dock } from "../components/Cutout";
import { CookTop } from "./CookSide";
import { Arrow, MealCard } from "./parts";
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
  // One orange pill on the screen: the first home still to check. Later homes' checks are white.
  let firstCheck: { to: string; label: string } | null = null;
  const blocks = f.homes.map((h) => {
    const home = asHome(h, f.now);
    const day = nextDay(home, now);
    const meals = (mealsOfDay(home, day) as CookMealRow[]).map((m) => ({ ...m, supplies: m.supplies ?? [] }));
    const picked = meals.filter((m) => m.dishes.length && !m.no_cooking);
    const unchecked = toCheck(meals);
    const to = `/cook/home/${h.household.id}/check/${day}`;
    const primary = unchecked.length > 0 && !firstCheck;
    if (primary) firstCheck = { to, label: `${h.household.name}: ${w.t("check_supplies")}` };
    return (
      <section className="cook-sec" key={h.household.id}>
        <div className="kal-home">
          <h2 className="cook-h">{h.household.name}</h2>
          {day !== tomorrow && <span className="kicker-k">{`${w.t("tomorrow")}: ${w.t("day_off")} · ${w.dayTitle(day)}`}</span>}
        </div>
        <div className="cook-meals">
          {meals.map((m) => (
            <MealCard key={m.meal} home={h} meal={m} showState={false} showHome={false} to={`/cook/home/${h.household.id}/${day}/${m.meal}`} />
          ))}
        </div>
        {unchecked.length > 0 ? (
          !primary && (
            <Link className="btn secondary" to={to}>
              {h.household.name}: {w.t("check_supplies")}
            </Link>
          )
        ) : picked.length > 0 ? (
          <span className="st ok">
            {h.household.name}: {w.t("checked")}
          </span>
        ) : null}
      </section>
    );
  });
  const pill = firstCheck as { to: string; label: string } | null;

  return (
    <div className="page cook-kal">
      <CookTop back="/cook" />
      <div className="aaj-head">
        <span className="kicker-k">{w.dayTitle(tomorrow)}</span>
        <h1 className="hl-big">{w.t("tomorrow_menu")}</h1>
      </div>
      {f.homes.length === 0 && <div className="note">{w.t("no_homes")}</div>}
      {blocks}
      {f.homes.length > 0 && (
        <Dock>
          {pill ? (
            <>
              <Link className="btn" to={pill.to}>
                {pill.label} <Arrow />
              </Link>
              <Link className="btn ghost" to="/cook/leave">
                {w.t("cant_come")}
              </Link>
            </>
          ) : (
            <Link className="btn" to="/cook/leave">
              {w.t("leave_title")}
            </Link>
          )}
        </Dock>
      )}
      {toast.node}
    </div>
  );
}
