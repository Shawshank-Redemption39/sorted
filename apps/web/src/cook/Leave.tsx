// Chhutti batao: pick the day and the homes. Each family is told the same minute.
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ErrorNote, Top } from "../components/ui";
import { addDays, ist } from "../lib/engines";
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
  const [sent, setSent] = useState(false);
  if (!f) return <div className="page no-nav" />;
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i));
  const homes = f.homes.filter((h) => !off.includes(h.household.id));

  async function send() {
    setBusy(true);
    setError(null);
    try {
      const r = await cookTap({ type: "leave", date, household_ids: homes.map((h) => h.household.id) });
      await refresh();
      if (r.ok) setSent(true);
      else setError(w.t("error_generic"));
    } catch (e) {
      setError(w.t(/fetch|network/i.test(String((e as Error)?.message)) ? "offline" : "error_generic"));
    } finally {
      setBusy(false);
    }
  }

  if (sent)
    return (
      <div className="page no-nav">
        <div className="hero">
          <div className="logo"><Sign of="tick" size={32} weight={2.8} /></div>
          <h2>{w.t("leave_sent")}</h2>
          <p className="muted">
            {w.dayTitle(date)} · {w.list(homes.map((h) => h.household.name))}
          </p>
        </div>
        <div style={{ flex: 1 }} />
        <button className="btn" onClick={() => nav("/cook", { replace: true })}>
          {w.t("tab_today")}
        </button>
      </div>
    );

  return (
    <div className="page no-nav">
      <Top back="/cook/kal" title={w.t("leave_title")} />
      <div className="section-title">{w.t("when")}</div>
      <div className="row wrap">
        {days.map((d, i) => (
          <button key={d} type="button" className={`chip${d === date ? " on" : ""}`} aria-pressed={d === date} onClick={() => setDate(d)}>
            {i === 0 ? w.t("today") : i === 1 ? w.t("tomorrow") : w.dayShort(d)}
          </button>
        ))}
      </div>
      <div className="section-title">{w.t("where")}</div>
      <div className="stack">
        {f.homes.map((h) => {
          const on = !off.includes(h.household.id);
          return (
            <button key={h.household.id} type="button" className={`dish${on ? " on" : ""}`} aria-pressed={on} onClick={() => setOff(on ? [...off, h.household.id] : off.filter((x) => x !== h.household.id))}>
              <span className="tick">{on && <Sign of="tick" weight={3} />}</span>
              <span className="stack tight">
                <span className="name">{h.household.name}</span>
                <span className="ings">{h.schedule.meals.map((m) => w.meal(m)).join(` ${w.t("and")} `)}</span>
              </span>
            </button>
          );
        })}
      </div>
      <p className="small muted">{w.t("family_will_see")}</p>
      <ErrorNote error={error} />
      <div className="bottom-bar">
        <button className="btn" disabled={busy || homes.length === 0} onClick={send}>
          {w.t("send_leave")}
        </button>
      </div>
    </div>
  );
}
