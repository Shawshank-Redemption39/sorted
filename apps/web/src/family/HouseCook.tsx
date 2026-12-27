// The cook, as House shows them: the month's days, the days off, and the details.
import { useState } from "react";
import { Link } from "react-router-dom";
import { Chip, ErrorNote, Icon, RowLink } from "../components/ui";
import { addDays, clock, isCookDay, ist, monthName, monthOf, pronouns, rupeesText, weekdayOf, type CookSchedule, type HomeFacts, type IsoDate, type Weekday } from "../lib/engines";
import { useSession } from "../lib/session";
import { useWorkedDays } from "../lib/spend";
import { capital, cookOf, initial, useRun } from "./common";

const DAY: Record<Weekday, string> = { mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday", sun: "Sunday" };
const list = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}` : (xs[0] ?? ""));
const nextMonth = (month: IsoDate) => monthOf(addDays(month, 31));
const daysOf = (month: IsoDate) => {
  const all = Array.from({ length: 31 }, (_, i) => addDays(month, i));
  return all.filter((d) => d < nextMonth(month));
};

/** "10:30 and 6:30, Sundays off" */
function timesWords(s: CookSchedule): string {
  const short = (t: string) => clock(t).replace(/ [AP]M$/, "");
  const at = s.second_arrives_at ? `${short(s.arrives_at)} and ${short(s.second_arrives_at)}` : `Comes at ${clock(s.arrives_at)}`;
  return `${at}, ${s.days_off.length ? `${list(s.days_off.map((d) => `${DAY[d]}s`))} off` : "every day"}`;
}

export function CookTray({ f, onCook, onOff }: { f: HomeFacts; onCook: () => void; onOff: () => void }) {
  const { isAdmin } = useSession();
  if (!f.cook || !f.schedule)
    return (
      <section className="tray cook-tray stack">
        <h2>Your cook</h2>
        <span className="muted">Add your cook to keep days off and the salary here.</span>
        {isAdmin ? (
          <Link className="tray-btn go" to="/settings/cook">
            Add your cook
          </Link>
        ) : (
          <span>An admin at home can add your cook.</span>
        )}
      </section>
    );
  const cook = capital(cookOf(f));
  const pay = f.pay?.monthly_inr;
  return (
    <section className="tray cook-tray">
      <button className="cook-top" onClick={onCook}>
        <span className="face chef" aria-hidden="true">
          {initial(cook)}
        </span>
        <span className="grow stack tight">
          <h2>{cook}</h2>
          <span className="muted">{timesWords(f.schedule)}</span>
        </span>
        <Icon name="right" />
      </button>
      <MonthStrip f={f} s={f.schedule} />
      <div className="cook-acts">
        <button className="tray-btn" onClick={onOff}>
          Days off
        </button>
        <Link className="tray-btn" to="/money">
          {pay == null ? (isAdmin ? "Set the salary" : "Salary") : `Salary, ${rupeesText(pay)}`}
        </Link>
      </div>
    </section>
  );
}

/** A mark for each day of this month. Worked is a day with something cooked; a day gone by with
 *  nothing marked is shown as not known, never as worked or off. */
function MonthStrip({ f, s }: { f: HomeFacts; s: CookSchedule }) {
  const today = ist(new Date()).date;
  const month = monthOf(today);
  const known = useWorkedDays(f.household.id, month).data;
  const days = daysOf(month).map((d) => {
    const off = !isCookDay(d, s);
    if (d > today || !known) return off ? "ahead-off" : "ahead";
    if (known.days.includes(d)) return "worked";
    if (d < known.since) return "unknown";
    return off ? "off" : d === today ? "ahead" : "unknown";
  });
  const count = (k: string) => days.filter((d) => d === k).length;
  const worked = count("worked");
  const blank = known ? days.filter((k, i) => k === "unknown" && addDays(month, i) >= known.since).length : 0;
  const from = known && known.since > month ? `since ${Number(known.since.slice(8))} ${monthName(month)}` : `in ${monthName(month)}`;
  const words = known && `${worked} day${worked === 1 ? "" : "s"} worked ${from}, ${count("off")} off`;
  return (
    <>
      <div className="cook-days" style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }} aria-hidden="true">
        {days.map((k, i) => (
          <i key={i} className={k} />
        ))}
      </div>
      <div className="num">{words ?? "\u00a0"}</div>
      {blank > 0 && (
        <div className="small muted">
          Nothing marked as cooked on {blank} other day{blank === 1 ? "" : "s"}
        </div>
      )}
    </>
  );
}

/** This month and the next: tap a day to mark it off, or to undo it. A weekly day off is tapped when the cook comes on it. */
export function DaysOffSheet({ f, onClose }: { f: HomeFacts; onClose: () => void }) {
  const { run, busy, error } = useRun();
  const today = ist(new Date()).date;
  const [month, setMonth] = useState(monthOf(today));
  const [saving, setSaving] = useState<IsoDate | null>(null); // shows its new state while it is being saved
  const known = useWorkedDays(f.household.id, monthOf(today)).data;
  const s = f.schedule;
  if (!s) return null;
  const cook = capital(cookOf(f));
  const other = month === monthOf(today) ? nextMonth(month) : monthOf(today);
  const blanks = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"].indexOf(weekdayOf(month)) + 6;
  const tap = async (d: IsoDate, on: boolean) => {
    setSaving(d);
    await run("set_cook_leave", { p_household: f.household.id, p_date: d, p_on: on });
    setSaving(null);
  };
  return (
    <>
      <h3>{cook}'s days off</h3>
      <span className="muted">Tap a day to mark it off. If {cook} is coming on a day off, tap it too.</span>
      <div className="row between">
        <h4>{monthName(month)}</h4>
        <button className="tab-link" onClick={() => setMonth(other)}>
          {monthName(other)}
        </button>
      </div>
      <div className="cal">
        {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
          <span key={i} aria-hidden="true">
            {d}
          </span>
        ))}
        {Array.from({ length: blanks % 7 }, (_, i) => (
          <span key={`b${i}`} />
        ))}
        {daysOf(month).map((d) => {
          const marked = s.leave_dates.includes(d);
          const away = isCookDay(d, s) === (saving === d);
          const weekly = s.days_off.includes(weekdayOf(d));
          const cooked = known?.days.includes(d) ?? false;
          const closed = !marked && (cooked || d < (weekly ? today : (known?.since ?? today)));
          const off = !cooked && away; // came anyway: a worked day, as the salary counts it
          return (
            <button
              key={d}
              className={off ? "off" : d === today ? "now" : undefined}
              disabled={busy || closed}
              aria-pressed={off}
              aria-label={`${Number(d.slice(8))} ${monthName(d)}${off ? ", off" : cooked ? ", cooked" : ""}`}
              onClick={() => tap(d, !away)}
            >
              {Number(d.slice(8))}
            </button>
          );
        })}
      </div>
      <span className="small muted">
        {s.days_off.length > 0 && `${list(s.days_off.map((d) => `${DAY[d]}s`))} are off every week. `}
        Days {cook} cooked can't be marked off. {cook} can also send "kal chhutti" on WhatsApp.
      </span>
      <ErrorNote error={error} />
      <button className="btn" onClick={onClose}>
        Done
      </button>
    </>
  );
}

export function CookSheet({ f, onOff }: { f: HomeFacts; onOff: () => void }) {
  const { isAdmin } = useSession();
  const { run, busy, error } = useRun();
  const s = f.schedule;
  if (!f.cook || !s) return null;
  const cook = capital(cookOf(f));
  const p = pronouns(f.cook.gender);
  const pay = f.pay?.monthly_inr;
  const lang = f.cook.language === "en" ? "en" : "hinglish";
  const details = `${capital(list(s.meals))}, ${timesWords(s).split(",")[0]!.replace("Comes at ", "")}`;
  const thanks = f.thanks?.this_month ?? 0;
  return (
    <>
      <h3>{cook}</h3>
      <div>
        {isAdmin ? (
          <RowLink title="Name, number and timings" sub={`${details}. ${f.cook.phone ?? "No WhatsApp number yet"}`} to="/settings/cook" />
        ) : (
          <div className="info-row">
            <span className="grow stack tight">
              <b>{details}</b>
              <span className="sub">{f.cook.phone ?? "No WhatsApp number yet"}</span>
            </span>
          </div>
        )}
        <RowLink title="Days off" sub={s.days_off.length ? `Every ${list(s.days_off.map((d) => DAY[d]))}, and any day you mark` : "Any day you mark"} onClick={onOff} />
        <RowLink title="Salary" sub={pay == null ? "Not set yet" : `${rupeesText(pay)} a month`} to="/money" />
        {!f.cook.consent_at && f.cook.phone && <RowLink title={`Send ${cook} the link`} sub={`${cook} hasn't messaged Sorted yet`} to="/start-cook" />}
      </div>
      <h4>WhatsApp language</h4>
      <div className="chips" role="group" aria-label="WhatsApp language">
        {([["hinglish", "Hinglish"], ["en", "English"]] as const).map(([code, name]) => (
          <Chip key={code} on={lang === code} onClick={() => !busy && lang !== code && run("set_cook_language", { p_household: f.household.id, p_language: code })}>
            {name}
          </Chip>
        ))}
      </div>
      {f.cook.consent_at && <span className="small muted">{cook} has started using Sorted on WhatsApp.</span>}
      <ErrorNote error={error} />
      {f.thanks?.mine_today ? (
        <b className="center">You thanked {cook} today</b>
      ) : (
        <button className="btn" disabled={busy} onClick={() => run("thank_cook", { p_household: f.household.id })}>
          Say thank you
        </button>
      )}
      {/* A thank-you reaches the cook as a count in the Hisaab. Never a message from Sorted. */}
      <span className="small muted">
        {cook} sees how many thank-yous came from {f.household.name}, in {p.their} Hisaab.{thanks > 0 && ` ${thanks} this month.`}
      </span>
    </>
  );
}
