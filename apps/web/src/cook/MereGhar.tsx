// Mere ghar: each home she cooks for, with its timings. A home that added her waits here for her Haan.
import { useState } from "react";
import { ErrorNote, useToast } from "../components/ui";
import { ist } from "../lib/engines";
import { cookTap, useCookFacts, useRefreshCook } from "./data";
import { CookTop, HouseIcon } from "./CookSide";
import { Plate } from "../components/Plate";
import { plateIngs } from "./parts";
import { useWords } from "./words";

// "Nahi" sends nothing (the family isn't told); the home just stays out of sight on this phone
// until the cook taps "Dikhao". The same Haan is still possible on WhatsApp.
const DISMISSED = "sorted-cook-not-now";
const readHidden = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(DISMISSED) ?? "[]");
  } catch {
    return [];
  }
};

/** A home that added her number: she says Haan here, the same Haan the bot asks for on WhatsApp. */
export function PendingHomes() {
  const w = useWords();
  const f = useCookFacts().data;
  const refresh = useRefreshCook();
  const [hidden, setHidden] = useState<string[]>(readHidden);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  if (!f) return null;
  const keep = (next: string[]) => {
    localStorage.setItem(DISMISSED, JSON.stringify(next));
    setHidden(next);
  };
  const hide = (id: string) => keep([...hidden, id]);
  const hiddenNow = f.pending.filter((p) => hidden.includes(p.household_id)).length;
  return (
    <>
      {f.pending
        .filter((p) => !hidden.includes(p.household_id))
        .map((p) => (
          <div className="card ask cook-ask" key={p.household_id}>
            <p className="cook-lead">{w.t("added_you", { home: p.name })}</p>
            <div className="row two">
              <button
                className="btn"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  setError(null);
                  try {
                    const r = await cookTap({ type: "consent", household_id: p.household_id });
                    await refresh();
                    if (r.ok) toast.show({ text: w.t("home_added", { home: p.name }) });
                    else setError(w.t("error_generic"));
                  } catch (e) {
                    setError(w.t(/fetch|network/i.test(String((e as Error)?.message)) ? "offline" : "error_generic"));
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {w.t("yes")}
              </button>
              <button className="btn secondary" disabled={busy} onClick={() => hide(p.household_id)}>
                {w.t("no")}
              </button>
            </div>
            <ErrorNote error={error} />
          </div>
        ))}
      {hiddenNow > 0 && (
        <div className="hidden-line">
          <span>{w.t("hidden_n", { n: hiddenNow })}</span>
          <button type="button" className="link" onClick={() => keep([])}>
            {w.t("show_again")}
          </button>
        </div>
      )}
      {toast.node}
    </>
  );
}

export function MereGhar() {
  const w = useWords();
  const f = useCookFacts().data;
  if (!f) return <div className="page" />;
  const today = ist(new Date()).date;
  return (
    <div className="page cook-ghar">
      <CookTop back="/cook" />
      <div className="aaj-head">
        <span className="kicker-k">{w.t("homes_count", { n: f.homes.length })}</span>
        <h1 className="hl-big">{w.t("tab_homes")}</h1>
      </div>
      <PendingHomes />
      <div className="ghar-list">
        {f.homes.map((h) => {
          const leave = h.schedule.leave_dates.filter((d) => d >= today);
          // The home's food, so it's known by sight: its next meal that has dishes.
          const dish = [...h.meals].filter((m) => m.date >= today && m.dishes.length && !m.no_cooking).sort((x, y) => x.date.localeCompare(y.date))[0]?.dishes[0];
          return (
            <div className="ghar" key={h.household.id}>
              <span className="ghar-pic" aria-hidden="true">
                {dish ? <Plate name={dish.name} id={dish.dish_id} ings={plateIngs(dish)} size={84} /> : <span className="plate-empty stone" style={{ width: 84, height: 84 }} />}
                <span className="ghar-house">
                  <HouseIcon size={16} />
                </span>
              </span>
              <span className="ghar-t">
                <b>{h.household.name}</b>
                <span>
                  {h.schedule.meals.map((m) => w.meal(m)).join(` ${w.t("and")} `)} · {w.t("comes_at", { time: h.schedule.arrives_at })} · {w.t("people", { n: h.household.eaters })}
                </span>
                {(h.schedule.days_off.length > 0 || leave.length > 0) && (
                  <span className="st way">{w.t("off_days", { days: [...h.schedule.days_off.map((d) => w.weekday(d)), ...leave.map((d) => w.dayShort(d))].join(", ") })}</span>
                )}
              </span>
            </div>
          );
        })}
      </div>
      <section className="cook-sec">
        <h2 className="cook-h">{w.t("add_home")}</h2>
        <span className="cook-lead muted">{w.t("add_home_how")}</span>
      </section>
    </div>
  );
}
