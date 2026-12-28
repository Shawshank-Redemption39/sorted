// Hisaab: what each home pays her, the days she worked, and a "Mil gaya" tick when it arrives.
// Families pay her directly. Sorted only keeps the record, the same on both sides.
import { useState } from "react";
import { ErrorNote, useToast } from "../components/ui";
import { rpc } from "../lib/data";
import { ist, type CookHomeFacts, type PayMonth } from "../lib/engines";
import { useCookFacts, useRefreshCook } from "./data";
import { CookTop } from "./CookSide";
import { rupees, useWords } from "./words";
import { Sign } from "../components/Sign";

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

  const only = f.homes.length === 1 ? f.homes[0]!.household.name : null;
  const cap = (x: string) => (x ? x[0]!.toUpperCase() + x.slice(1) : x);

  return (
    <div className="page cook-hisaab">
      <CookTop back="/cook" />
      <div className="coins" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
      </div>
      <h1 className="hl-big">{w.t("your_pay")}</h1>
      <div className="pay-big">
        <span className="hl-sub">
          {cap(w.t("this_month"))} · {w.monthName(month)} · {only ?? w.t("homes_count", { n: f.homes.length })}
        </span>
        <span className="cook-total">{rupees(total)}</span>
      </div>
      <ErrorNote error={error} />
      {f.homes.map((h) => (
        <HomePayCard key={h.household.id} home={h} thisMonth={month} named={!only} onTick={(m, on) => run("cook_pay_received", { p_household: h.household.id, p_month: m, p_on: on }, w.t("saved"), setError)} />
      ))}
      <section className="cook-sec">
        <div className="pay-row upi">
          <label htmlFor="upi" className="pr-l">
            <b>{w.t("upi_title")}</b>
            <span>{w.t("upi_why")}</span>
          </label>
        </div>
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
          <button className="mini" disabled={upi === null || upi.trim() === (f.cook.upi_id ?? "")} onClick={async () => (await run("cook_save_settings", { p_upi_id: upiValue.trim() }, w.t("saved"), setUpiError)) && setUpi(null)}>
            {w.t("save")}
          </button>
        </div>
        <ErrorNote error={upiError} />
      </section>
      <p className="small muted">{w.t("money_direct")}</p>
      {toast.node}
    </div>
  );
}

function HomePayCard({ home, thisMonth, named, onTick }: { home: CookHomeFacts; thisMonth: string; named: boolean; onTick: (month: string, on: boolean) => void }) {
  const w = useWords();
  const pay = home.pay;
  return (
    <section className="cook-sec">
      {named && (
        <div className="pay-home">
          <h2 className="cook-h">{home.household.name}</h2>
          {pay.monthly_inr !== null && <b>{rupees(pay.monthly_inr)}</b>}
        </div>
      )}
      {pay.monthly_inr === null && <span className="st no">{w.t("pay_not_set")}</span>}
      <KindWordsLine home={home} />
      <div className="pay-rows">
        {pay.months.map((m) => (
          <MonthRow key={m.month} m={m} home={home.household.name} current={m.month === thisMonth} onTick={onTick} />
        ))}
      </div>
    </section>
  );
}

function MonthRow({ m, home, current, onTick }: { m: PayMonth; home: string; current: boolean; onTick: (month: string, on: boolean) => void }) {
  const w = useWords();
  const work = [w.t("from_home", { home }), w.t("days_worked", { n: m.days_worked }), m.leave_days ? w.t("leave_days", { n: m.leave_days }) : null].filter(Boolean).join(" · ");
  // Nothing to show for an earlier month with no work and no payment.
  if (!current && !m.days_worked && !m.paid_at && !m.received_at) return null;
  const canTick = m.amount_inr !== null && (m.paid_at || !current);
  return (
    <div className="pay-row">
      <div className="pr-l">
        <b>{w.monthName(m.month)}</b>
        <span>{work}</span>
      </div>
      <div className="pr-r">
        {m.amount_inr !== null && (m.paid_at || m.received_at) ? <b>{rupees(m.amount_inr)}</b> : null}
        {m.received_at ? (
          <>
            <span className="st ok">{w.t("got_it")}</span>
            <button className="link" onClick={() => onTick(m.month, false)}>
              {w.t("undo")}
            </button>
          </>
        ) : (
          <>
            {m.paid_at ? (
              <span className="st way">{w.t(m.method === "cash" ? "paid_by_cash" : "paid_by_upi")}</span>
            ) : !current ? (
              <span className="st no">{w.t("not_paid_yet")}</span>
            ) : null}
            {canTick && (
              <button className="mini" onClick={() => onTick(m.month, true)} aria-label={w.t("got_it_q")}>
                <span>
                  <Sign of="tick" text /> {w.t("got_it")}
                </span>
              </button>
            )}
          </>
        )}
      </div>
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
