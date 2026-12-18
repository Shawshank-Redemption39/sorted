// Mere ghar: each home she cooks for, with its timings. A home that added her waits here for her Haan.
import { useState } from "react";
import { Link } from "react-router-dom";
import { Icon } from "../components/ui";
import { ist } from "../lib/engines";
import { cookTap, useCookFacts, useRefreshCook } from "./data";
import { CookNav } from "./CookSide";
import { useWords } from "./words";

const DISMISSED = "sorted-cook-not-now";

/** A home that added her number: she says Haan here, the same Haan the bot asks for on WhatsApp. */
export function PendingHomes() {
  const w = useWords();
  const f = useCookFacts().data;
  const refresh = useRefreshCook();
  const [hidden, setHidden] = useState<string[]>(() => JSON.parse(sessionStorage.getItem(DISMISSED) ?? "[]"));
  const [busy, setBusy] = useState(false);
  if (!f) return null;
  const hide = (id: string) => {
    const next = [...hidden, id];
    sessionStorage.setItem(DISMISSED, JSON.stringify(next));
    setHidden(next);
  };
  return (
    <>
      {f.pending
        .filter((p) => !hidden.includes(p.household_id))
        .map((p) => (
          <div className="card ask" key={p.household_id}>
            <p className="cook-lead">{w.t("added_you", { home: p.name })}</p>
            <div className="row">
              <button
                className="btn"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await cookTap({ type: "consent", household_id: p.household_id });
                    await refresh();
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
          </div>
        ))}
    </>
  );
}

export function MereGhar() {
  const w = useWords();
  const f = useCookFacts().data;
  if (!f) return <div className="page" />;
  const today = ist(new Date()).date;
  return (
    <div className="page">
      <div className="top">
        <div className="stack tight">
          <span className="small muted">{w.t("homes_count", { n: f.homes.length })}</span>
          <h1>{w.t("tab_homes")}</h1>
        </div>
        <div className="right">
          <Link className="back" to="/cook/settings" aria-label={w.t("settings")}>
            <Icon name="settings" />
          </Link>
        </div>
      </div>
      <PendingHomes />
      {f.homes.map((h) => {
        const leave = h.schedule.leave_dates.filter((d) => d >= today);
        return (
          <div className="card" key={h.household.id}>
            <div className="job-home">{h.household.name}</div>
            <div className="job-when">
              {h.schedule.meals.map((m) => w.meal(m)).join(` ${w.t("and")} `)} · {w.t("comes_at", { time: h.schedule.arrives_at })} · {w.t("people", { n: h.household.eaters })}
            </div>
            {(h.schedule.days_off.length > 0 || leave.length > 0) && (
              <div className="line">{w.t("off_days", { days: [...h.schedule.days_off.map((d) => w.weekday(d)), ...leave.map((d) => w.dayShort(d))].join(", ") })}</div>
            )}
          </div>
        );
      })}
      <div className="card flat">
        <b>{w.t("add_home")}</b>
        <span className="small muted">{w.t("add_home_how")}</span>
      </div>
      <CookNav />
    </div>
  );
}
