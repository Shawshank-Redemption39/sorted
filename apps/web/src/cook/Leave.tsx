// Chhutti batao: pick the day and the homes. Each family is told the same minute.
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ErrorNote } from "../components/ui";
import { Dock } from "../components/Cutout";
import { CookTop, HouseIcon } from "./CookSide";
import { addDays, isCookDay, ist } from "../lib/engines";
import { cookTap, useCookFacts, useRefreshCook } from "./data";
import { useWords } from "./words";
import { Sign } from "../components/Sign";

export function Leave() {
  const w = useWords();
  const nav = useNavigate();
  const f = useCookFacts().data;
  const refresh = useRefreshCook();
  const today = ist(new Date()).date;
  const [date, setDate] = useState(addDays(today, 1));
  const [off, setOff] = useState<string[]>([]); // homes she unticked
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string[] | null>(null); // the homes told, kept as they were when sent
  if (!f) return <div className="page no-nav" />;
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i));
  // A home she doesn't go to that day (its weekly day off, or leave already told) can't be picked.
  const free = (h: (typeof f.homes)[number]) => !isCookDay(date, h.schedule);
  const homes = f.homes.filter((h) => !off.includes(h.household.id) && !free(h));

  async function send() {
    setBusy(true);
    setError(null);
    try {
      const r = await cookTap({ type: "leave", date, household_ids: homes.map((h) => h.household.id) });
      await refresh();
      if (r.ok) setSent(homes.map((h) => h.household.name));
      else setError(w.t("error_generic"));
    } catch (e) {
      setError(w.t(/fetch|network/i.test(String((e as Error)?.message)) ? "offline" : "error_generic"));
    } finally {
      setBusy(false);
    }
  }

  if (sent)
    return (
      <div className="page no-nav cook-told">
        <div className="told-art n0" aria-hidden="true">
          <span className="ta t0 tick">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="m5 12.5 4.5 4.5L19 7.5" />
            </svg>
          </span>
        </div>
        <div className="aaj-head">
          <h1 className="hl-big">{w.t("leave_sent")}</h1>
          <p className="hl-sub">
            <b>{w.dayTitle(date)}</b> · {w.list(sent)}
          </p>
          <p className="hl-sub tight">{w.t("leave_seen")}</p>
        </div>
        <Dock>
          <button className="btn" onClick={() => nav("/cook", { replace: true })}>
            {w.t("tab_today")}
          </button>
          <button className="btn ghost" onClick={() => nav("/cook/kal", { replace: true })}>
            {w.t("tomorrow_menu")}
          </button>
        </Dock>
      </div>
    );

  return (
    <div className="page no-nav cook-leave">
      <CookTop back="/cook/kal" />
      <h1 className="hl-big">{w.t("leave_title")}</h1>
      <section className="cook-sec">
        <h2 className="cook-h">{w.t("when")}</h2>
        <div className="row wrap leave-days">
          {days.map((d, i) => (
            <button key={d} type="button" className={`chip${d === date ? " on" : ""}`} aria-pressed={d === date} onClick={() => setDate(d)}>
              {i === 0 ? w.t("today") : i === 1 ? w.t("tomorrow") : w.dayShort(d)}
            </button>
          ))}
        </div>
      </section>
      <section className="cook-sec">
        <h2 className="cook-h">{w.t("where")}</h2>
        <div className="leave-homes">
          {f.homes.map((h) => {
            const already = free(h);
            const on = !already && !off.includes(h.household.id);
            return (
              <button
                key={h.household.id}
                type="button"
                className={`leave-home${on ? " on" : ""}`}
                aria-pressed={on}
                disabled={already}
                onClick={() => setOff(on ? [...off, h.household.id] : off.filter((x) => x !== h.household.id))}
              >
                <span className="lh-ic" aria-hidden="true">
                  <HouseIcon size={22} />
                </span>
                <span className="lh-t">
                  <b>{h.household.name}</b>
                  <span>{already ? w.t("day_off") : h.schedule.meals.map((m) => w.meal(m)).join(` ${w.t("and")} `)}</span>
                </span>
                <span className="lh-tick" aria-hidden="true">{on && <Sign of="tick" size={16} weight={3} />}</span>
              </button>
            );
          })}
        </div>
      </section>
      <Dock>
        <ErrorNote error={error} />
        <button className="btn" disabled={busy || homes.length === 0} onClick={send}>
          {w.t("send_leave")}
        </button>
        <span className="dock-hint">{w.t("family_will_see")}</span>
      </Dock>
    </div>
  );
}
