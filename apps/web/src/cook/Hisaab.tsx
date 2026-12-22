// Hisaab: what each home pays her, the days she worked, and a "Mil gaya" tick when it arrives.
// Families pay her directly. Sorted only keeps the record, the same on both sides.
import { useState } from "react";
import { ErrorNote, useToast } from "../components/ui";
import { rpc } from "../lib/data";
import { ist, type CookHomeFacts, type PayMonth } from "../lib/engines";
import { useCookFacts, useRefreshCook } from "./data";
import { CookHead, CookNav } from "./CookSide";
import { rupees, useWords } from "./words";

export function Hisaab() {
  const w = useWords();
  const f = useCookFacts().data;
  const refresh = useRefreshCook();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const [upiError, setUpiError] = useState<string | null>(null);
  const [upi, setUpi] = useState<string | null>(null);
  if (!f) return <div className="page" />;
  const month = `${ist(new Date()).date.slice(0, 7)}-01`;
  const total = f.homes.reduce((sum, h) => sum + (h.pay.monthly_inr ?? 0), 0);
  const upiValue = upi ?? f.cook.upi_id ?? "";

  // `show` puts the problem next to what she tapped: the UPI box has its own.
  const run = async (fn: string, args: Record<string, unknown>, done: string, show: (e: string | null) => void) => {
    show(null);
    try {
      await rpc(fn, args);
      await refresh();
      toast.show({ text: done });
      return true;
    } catch (e) {
      const msg = String((e as Error)?.message ?? "");
      show(/naam@bank/.test(msg) ? w.t("upi_bad") : /fetch|network/i.test(msg) ? w.t("offline") : w.t("error_generic"));
      return false;
    }
  };

  return (
    <div className="page">
      <CookHead over={`${w.t("tab_pay")} · ${w.monthName(month)}`} title={<span className="cook-total">{rupees(total)}</span>} sub={w.t("this_month")} gear />
      <ErrorNote error={error} />
      {f.homes.map((h) => (
        <HomePayCard key={h.household.id} home={h} thisMonth={month} onTick={(m, on) => run("cook_pay_received", { p_household: h.household.id, p_month: m, p_on: on }, w.t("saved"), setError)} />
      ))}
      <div className="card">
        <label htmlFor="upi">
          <h3>{w.t("upi_title")}</h3>
        </label>
        <span className="small muted">{w.t("upi_why")}</span>
        <div className="upi-row">
          <input
            id="upi"
            className="input"
            placeholder="naam@bank"
            inputMode="email"
            autoCapitalize="none"
            autoCorrect="off"
            value={upiValue}
            onChange={(e) => {
              setUpi(e.target.value);
              setUpiError(null);
            }}
          />
          <button className="btn sm" disabled={upi === null || upi.trim() === (f.cook.upi_id ?? "")} onClick={async () => (await run("cook_save_settings", { p_upi_id: upiValue.trim() }, w.t("saved"), setUpiError)) && setUpi(null)}>
            {w.t("save")}
          </button>
        </div>
        <ErrorNote error={upiError} />
      </div>
      <p className="small muted center">{w.t("money_direct")}</p>
      <CookNav />
      {toast.node}
    </div>
  );
}

function HomePayCard({ home, thisMonth, onTick }: { home: CookHomeFacts; thisMonth: string; onTick: (month: string, on: boolean) => void }) {
  const w = useWords();
  const pay = home.pay;
  return (
    <div className="card">
      <div className="row between">
        <div className="job-home">{home.household.name}</div>
        {pay.monthly_inr !== null && <div className="amount">{rupees(pay.monthly_inr)}</div>}
      </div>
      {pay.monthly_inr === null && <div className="line">{w.t("pay_not_set")}</div>}
      <KindWordsLine home={home} />
      {pay.months.map((m) => (
        <MonthRow key={m.month} m={m} current={m.month === thisMonth} onTick={onTick} />
      ))}
    </div>
  );
}

function MonthRow({ m, current, onTick }: { m: PayMonth; current: boolean; onTick: (month: string, on: boolean) => void }) {
  const w = useWords();
  const work = [w.t("days_worked", { n: m.days_worked }), m.leave_days ? w.t("leave_days", { n: m.leave_days }) : null].filter(Boolean).join(" · ");
  // Nothing to show for an earlier month with no work and no payment.
  if (!current && !m.days_worked && !m.paid_at && !m.received_at) return null;
  const canTick = m.amount_inr !== null && (m.paid_at || !current);
  return (
    <div className="pay-month">
      <div className="stack tight">
        <b>
          {w.monthName(m.month)}
          {m.amount_inr !== null && (m.paid_at || m.received_at) ? ` · ${rupees(m.amount_inr)}` : ""}
        </b>
        <span className="small muted">{work}</span>
        {m.received_at ? (
          <span className="pill go">✓ {w.t("got_it")}</span>
        ) : m.paid_at ? (
          <span className="line act">{w.t(m.method === "cash" ? "paid_by_cash" : "paid_by_upi")}</span>
        ) : !current ? (
          <span className="line">{w.t("not_paid_yet")}</span>
        ) : null}
      </div>
      {m.received_at ? (
        <button className="btn sm ghost" onClick={() => onTick(m.month, false)}>
          {w.t("undo")}
        </button>
      ) : canTick ? (
        <button className="btn sm" onClick={() => onTick(m.month, true)} aria-label={w.t("got_it_q")}>
          ✓ {w.t("got_it")}
        </button>
      ) : null}
    </div>
  );
}

/** Only the kind part of the family's feedback reaches her: thank-yous and dishes people loved. */
function KindWordsLine({ home }: { home: CookHomeFacts }) {
  const w = useWords();
  const k = home.kind_words;
  if (!k || (!k.thanks && !k.loved.length)) return null;
  const bits = [k.thanks ? w.t("thanks_n", { home: home.household.name, n: k.thanks }) : null, ...k.loved.map((d) => w.t("loved_n", { dish: w.dish(d), n: d.count }))].filter(Boolean);
  return <div className="note kind">{bits.join(". ")}.</div>;
}
