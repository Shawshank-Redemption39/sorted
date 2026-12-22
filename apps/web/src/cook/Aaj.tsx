// Aaj: every home she cooks in today, in visit order.
import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Sheet, useToast } from "../components/ui";
import { isCookDay, ist, mealsOfDay, nextDay, type CookMealRow } from "../lib/engines";
import { asHome, cookTap, useCookFacts, useRefreshCook } from "./data";
import { RanOutSheet } from "./MealScreen";
import { CookHead, CookNav } from "./CookSide";
import { PendingHomes } from "./MereGhar";
import { MealCard } from "./parts";
import { useWords } from "./words";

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

  let jobs = 0;
  let decided = 0;
  let waiting = 0;
  const cards = f.homes.flatMap((h) => {
    const home = asHome(h, f.now);
    const next = mealsOfDay(home, nextDay(home, now)).filter((m) => !m.no_cooking);
    if (next.length && next.every((m) => m.dishes.length)) decided++;
    else if (next.length) waiting++;
    if (!isCookDay(today, h.schedule)) {
      return [
        <div className="card job" key={h.household.id}>
          <div className="job-home">{h.household.name}</div>
          <div className="job-dishes muted">{h.schedule.leave_dates.includes(today) ? w.t("on_leave") : w.t("day_off")}</div>
        </div>,
      ];
    }
    return (mealsOfDay(home, today) as CookMealRow[]).map((m) => {
      const meal = { ...m, supplies: m.supplies ?? [] };
      if (meal.dishes.length && !meal.no_cooking && !meal.cooked_at) jobs++;
      return <MealCard key={`${h.household.id}:${m.meal}`} home={h} meal={meal} to={`/cook/home/${h.household.id}/${today}/${m.meal}`} />;
    });
  });

  return (
    <div className="page">
      <CookHead over={w.dayTitle(today)} title={w.t("hello")} gear />
      <PendingHomes />
      {f.homes.length === 0 ? (
        f.pending.length === 0 && <div className="note">{w.t("no_homes")}</div>
      ) : (
        <>
          <div className="section-title">
            {w.t("tab_today")} · {jobs ? w.t("jobs", { n: jobs }) : w.t("nothing_today")}
          </div>
          {cards}
          <button className="btn secondary" onClick={() => setNeed(f.homes.length === 1 ? f.homes[0]!.household.id : "pick")}>
            {w.t("need_to_buy")}
          </button>
          <Link className="card job" to="/cook/kal">
            <div className="row between">
              <div className="stack tight">
                <span className="job-home">{w.t("tomorrow_menu")}</span>
                <span className="small muted">{[decided ? w.t("decided_n", { n: decided }) : null, waiting ? w.t("waiting_n", { n: waiting }) : null].filter(Boolean).join(" · ")}</span>
              </div>
            </div>
          </Link>
        </>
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
      <CookNav />
    </div>
  );
}
