// Aaj: today's next meal as one big plate, the one after it waiting at the edge, and every home
// the cook cooks in today below, in visit order.
import { useEffect, useState, type CSSProperties } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Icon, Sheet, useToast } from "../components/ui";
import { Dock } from "../components/Cutout";
import { Plate } from "../components/Plate";
import { LANGUAGE_NAMES, isCookDay, ist, mealsOfDay, nextDay, type CookHomeFacts, type CookMealRow } from "../lib/engines";
import { asHome, changedSinceSeen, cookTap, useCookFacts, useRefreshCook } from "./data";
import { RanOutSheet } from "./MealScreen";
import { HouseIcon } from "./CookSide";
import { PendingHomes } from "./MereGhar";
import { Arrow, MealCard, MealPlates, SuppliesLine, plateIngs } from "./parts";
import { useWords } from "./words";

type Job = { home: CookHomeFacts; meal: CookMealRow; to: string };

export function Aaj() {
  const w = useWords();
  const f = useCookFacts().data;
  const refresh = useRefreshCook();
  const toast = useToast();
  const loc = useLocation();
  const nav = useNavigate();
  // Back from Ban gaya: say thank you here, once, then forget it so a refresh doesn't repeat it.
  const said = (loc.state as { toast?: string } | null)?.toast;
  useEffect(() => {
    if (!said) return;
    toast.show({ text: said });
    nav(loc.pathname, { replace: true, state: null });
  }, [said]); // eslint-disable-line react-hooks/exhaustive-deps
  const [need, setNeed] = useState<string | null>(null); // "pick", or the home the cook is asking for
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!f) return <div className="page" />;
  const needHome = f.homes.find((h) => h.household.id === need);
  async function send(household_id: string, missing: Parameters<typeof RanOutSheet>[0]["onSend"] extends (m: infer M) => void ? M : never) {
    setBusy(true);
    setError(null);
    try {
      const r = await cookTap({ type: "ran_out", household_id, missing });
      await refresh();
      if (!r.ok) setError(w.t("error_generic"));
      else {
        toast.show({ text: w.t("family_told") });
        setNeed(null);
      }
    } catch (e) {
      setError(w.t(/fetch|network/i.test(String((e as Error)?.message)) ? "offline" : "error_generic"));
    } finally {
      setBusy(false);
    }
  }
  const now = new Date();
  const today = ist(now).date;

  let decided = 0;
  let waiting = 0;
  const all: Job[] = [];
  const off: CookHomeFacts[] = [];
  for (const h of f.homes) {
    const home = asHome(h, f.now);
    const next = mealsOfDay(home, nextDay(home, now)).filter((m) => !m.no_cooking);
    if (next.length && next.every((m) => m.dishes.length)) decided++;
    else if (next.length) waiting++;
    if (!isCookDay(today, h.schedule)) {
      off.push(h);
      continue;
    }
    for (const m of mealsOfDay(home, today) as CookMealRow[]) all.push({ home: h, meal: { ...m, supplies: m.supplies ?? [] }, to: `/cook/home/${h.household.id}/${today}/${m.meal}` });
  }
  const isJob = (j: Job) => j.meal.dishes.length > 0 && !j.meal.no_cooking && !j.meal.cooked_at;
  const jobs = all.filter(isJob).length;
  // The big plate: the first meal still to cook; else the first one still to be decided.
  const heroAt = all.findIndex(isJob) >= 0 ? all.findIndex(isJob) : all.findIndex((j) => !j.meal.dishes.length && !j.meal.no_cooking);
  const hero = heroAt >= 0 ? all[heroAt] : undefined;
  const after = hero ? all.slice(heroAt + 1).find((j) => !j.meal.no_cooking && !j.meal.cooked_at) : undefined;
  const allCooked = !hero && all.some((j) => j.meal.cooked_at);
  const pillHome = hero?.home ?? (f.homes.length === 1 ? f.homes[0] : undefined);
  const title = f.homes.length === 0 ? w.t("hello") : hero ? w.t("aaj_what") : allCooked ? w.t("all_done_today") : w.t("nothing_today");
  const lastCooked = [...all].reverse().find((j) => j.meal.cooked_at);
  const kalLine = [decided ? w.t("decided_n", { n: decided }) : null, waiting ? w.t("waiting_n", { n: waiting }) : null].filter(Boolean).join(" · ");

  return (
    <div className="page cook-aaj">
      <div className="cook-pills">
        <Link className="cpill" to="/cook/ghar">
          <HouseIcon />
          <span>{pillHome ? pillHome.household.name : w.t("tab_homes")}</span>
        </Link>
        <Link className="cpill" to="/cook/settings" state={{ from: "/cook" }} aria-label={`${w.t("language")}: ${LANGUAGE_NAMES[w.lang]}`}>
          {LANGUAGE_NAMES[w.lang]}
        </Link>
      </div>
      <PendingHomes />
      <div className="aaj-head">
        <span className="kicker-k">{w.dayTitle(today)}</span>
        <h1 className="hl-big">{title}</h1>
      </div>

      {f.homes.length === 0 ? (
        f.pending.length === 0 && <div className="note">{w.t("no_homes")}</div>
      ) : hero ? (
        <Hero job={hero} after={after} showHome={pillHome?.household.id !== hero.home.household.id} />
      ) : allCooked && lastCooked ? (
        <div className="aaj-stage done">
          <span className="aaj-plate">
            <Plate name={lastCooked.meal.dishes[0]!.name} id={lastCooked.meal.dishes[0]!.dish_id} ings={plateIngs(lastCooked.meal.dishes[0]!)} size={220} />
          </span>
          <span className="st ok">{w.t("cooked")}</span>
        </div>
      ) : (
        <div className="aaj-stage rest">
          <span className="aaj-plate">
            <span className="plate-empty stone" style={{ width: 190, height: 190 }} aria-hidden="true" />
          </span>
          {off.length > 0 && <p className="hl-sub">{off.map((h) => `${h.household.name}: ${h.schedule.leave_dates.includes(today) ? w.t("on_leave") : w.t("day_off")}`).join(" · ")}</p>}
        </div>
      )}

      {all.length > 0 && (
        <section className="cook-sec">
          <span className="section-title">
            {w.t("tab_today")} · {jobs ? w.t("jobs", { n: jobs }) : w.t("nothing_today")}
          </span>
          <div className="cook-meals">
            {all.map((j) => (
              <MealCard key={`${j.home.household.id}:${j.meal.meal}`} home={j.home} meal={j.meal} to={j.to} />
            ))}
            {off.map((h) => (
              <div className="cook-meal" key={h.household.id}>
                <MealPlates dishes={[]} />
                <span className="cm-text">
                  <span className="cm-k">{h.household.name}</span>
                  <b className="muted">{h.schedule.leave_dates.includes(today) ? w.t("on_leave") : w.t("day_off")}</b>
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {f.homes.length > 0 && (
        <section className="cook-sec">
          <button className="btn secondary" onClick={() => setNeed(f.homes.length === 1 ? f.homes[0]!.household.id : "pick")}>
            {w.t("need_to_buy")}
          </button>
          <div className="cook-ways">
            <Way to="/cook/kal" icon="calendar" name={w.t("tomorrow_menu")} sub={kalLine} />
            <Way to="/cook/hisaab" icon="rupee" name={w.t("tab_pay")} />
            <Way to="/cook/ghar" icon="home" name={w.t("tab_homes")} sub={w.t("homes_count", { n: f.homes.length })} />
          </div>
        </section>
      )}

      {f.homes.length > 0 && (
        <Dock>
          {hero && hero.meal.dishes.length ? (
            <Link className="btn" to={hero.to}>
              {hero.meal.started_at ? w.t("open") : w.t("see_supplies")} <Arrow />
            </Link>
          ) : (
            <Link className="btn" to="/cook/kal">
              {w.t("tomorrow_menu")} <Arrow />
            </Link>
          )}
        </Dock>
      )}

      {need === "pick" && (
        <Sheet onClose={() => setNeed(null)}>
          <h3>{w.t("which_home")}</h3>
          {f.homes.map((h) => (
            <button key={h.household.id} className="btn secondary" onClick={() => setNeed(h.household.id)}>
              {h.household.name}
            </button>
          ))}
        </Sheet>
      )}
      {needHome && (
        <RanOutSheet
          title={w.t("what_to_buy")}
          home={needHome.household.name}
          vegetables
          suggestions={[]}
          busy={busy}
          error={error}
          onClose={() => {
            setNeed(null);
            setError(null);
          }}
          onSend={(missing) => send(needHome.household.id, missing)}
        />
      )}
      {toast.node}
    </div>
  );
}

/** Today's next meal as one big plate, the meal after it smaller at the right edge. */
function Hero({ job, after, showHome }: { job: Job; after?: Job; showHome: boolean }) {
  const w = useWords();
  const { home, meal } = job;
  const decided = meal.dishes.length > 0;
  const first = meal.dishes[0];
  const nextDish = after?.meal.dishes[0];
  return (
    <div className="aaj-stage">
      <Link className="aaj-plate" to={job.to} aria-label={decided ? meal.dishes.map((d) => w.dish(d)).join(", ") : w.t("not_decided")}>
        <span className="bob" style={{ "--d": "6.2s" } as CSSProperties}>
          {first ? (
            <Plate name={first.name} id={first.dish_id} ings={plateIngs(first)} size={250} />
          ) : (
            <span className="plate-empty stone" style={{ width: 210, height: 210 }} />
          )}
        </span>
        {meal.dishes.slice(1, 3).map((d, i) => (
          <span key={d.position} className={`aaj-side s${i}`}>
            <Plate name={d.name} id={d.dish_id} ings={plateIngs(d)} size={92} />
          </span>
        ))}
      </Link>
      <div className="aaj-name">
        {decided ? <b>{meal.dishes.map((d) => w.dish(d)).join(", ")}</b> : <b className="muted">{w.t("not_decided")}</b>}
        <span className="aaj-when">
          {[showHome ? home.household.name : null, w.meal(meal.meal), home.schedule.arrives_at, decided ? w.t("people", { n: meal.people ?? home.household.eaters }) : null, decided && meal.spice ? w.t(`spice_${meal.spice}`) : null].filter(Boolean).join(" · ")}
        </span>
        {!decided && <span className="aaj-when">{w.t("shows_when_decided")}</span>}
        {meal.started_at && <span className="st way">{w.t("started")}</span>}
        {decided && changedSinceSeen(meal.id, meal.picked_at) && !meal.started_at && <span className="st no">{w.t("menu_changed")}</span>}
        {decided && <SuppliesLine meal={meal} />}
      </div>
      {after && (
        <Link className="aaj-next" to={after.to} aria-label={`${w.meal(after.meal.meal)}: ${nextDish ? w.dish(nextDish) : w.t("not_decided")}`}>
          <span className="aaj-next-plate">
            {nextDish ? <Plate name={nextDish.name} id={nextDish.dish_id} ings={plateIngs(nextDish)} size={140} /> : <span className="plate-empty stone" style={{ width: 130, height: 130 }} />}
          </span>
          <span className="day-k">{after.home.household.id !== home.household.id ? `${after.home.household.name} · ${w.meal(after.meal.meal)}` : w.meal(after.meal.meal)}</span>
          <b>{nextDish ? w.dish(nextDish) : w.t("not_decided")}</b>
        </Link>
      )}
    </div>
  );
}

function Way({ to, icon, name, sub }: { to: string; icon: "calendar" | "rupee" | "home"; name: string; sub?: string }) {
  return (
    <Link className="cook-way" to={to}>
      <span className="cw-ic">
        <Icon name={icon} />
      </span>
      <span className="cw-t">
        <b>{name}</b>
        {sub && <span>{sub}</span>}
      </span>
      <span className="chev" aria-hidden="true" />
    </Link>
  );
}
