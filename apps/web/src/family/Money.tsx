// The cook's salary, opened from House. Sorted never touches the money: the family pays on their
// own UPI app (from the cook's QR or UPI ID) or in cash, then taps "Mark as paid". The cook ticks
// "Mil gaya" in the Hisaab, and both sides see the same record. Each home sees only its own line.
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import QRCode from "qrcode";
import { Chip, ErrorNote, RowLink, Sheet, Top } from "../components/ui";
import { flash } from "../components/Flash";
import { useFacts } from "../lib/data";
import { addDays, ist, monthName, monthOf, payDue, payNote, pronouns, rupeesText, upiLink, type HomeFacts, type PayMonth } from "../lib/engines";
import { useSession } from "../lib/session";
import { amountTyped, useRefreshSpend, wholeRupees } from "../lib/spend";
import { capital, cookOf, useRun } from "./common";
import { Dock } from "../components/Cutout";
import "./shop.css";
import "./house.css";

const dayMonth = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
const days = (n: number, word: string) => `${n} day${n === 1 ? "" : "s"} ${word}`;

export function Money() {
  const f = useFacts(useSession().householdId).data;
  if (!f) return <div className="page" />;
  return (
    <div className="page no-nav house money-page">
      <Top back="/house" />
      <header className="page-head">
        <h1 className="hl-big">{f.cook ? `${capital(f.cook.name)}'s salary` : "Salary"}</h1>
      </header>
      {f.cook ? <Salary f={f} /> : <NoCook />}
    </div>
  );
}

function NoCook() {
  const { isAdmin } = useSession();
  return (
    <>
      <span className="muted">Once your cook is added, the salary is kept here.</span>
      {isAdmin && (
        <Link className="btn" to="/settings/cook">
          Add your cook
        </Link>
      )}
    </>
  );
}

function Salary({ f }: { f: HomeFacts }) {
  const { isAdmin } = useSession();
  const { run, error, toast, busy } = useRun();
  const refreshSpend = useRefreshSpend();
  const [changing, setChanging] = useState(false);
  const [marking, setMarking] = useState<PayMonth | null>(null);
  const cook = capital(cookOf(f));
  const monthly = f.pay?.monthly_inr ?? null;
  const months = f.pay?.months ?? [];
  const due = payDue(f.pay, ist(new Date()).date);
  const history = months.filter((m) => m.paid_at || m.received_at);
  const save = async (n: number) => {
    if (await run("set_cook_pay", { p_household: f.household.id, p_monthly_inr: n }, "Saved")) setChanging(false);
  };
  const privacy = <span className="small muted">Only your home and {cook} see this. Sorted never holds the money.</span>;

  if (monthly === null)
    return (
      <>
        <h3>How much do you pay {cook} a month?</h3>
        {isAdmin ? <PayAmount start="" onSave={save} busy={busy} /> : <span>An admin at home can add it here.</span>}
        <ErrorNote error={error} />
        {privacy}
        {toast.node}
      </>
    );
  return (
    <>
      <div className="pay-hero">
        <Coins />
        <span className="big-money">{rupeesText(due?.month.amount_inr ?? monthly)}</span>
        <span className="muted">{due ? dueWords(due.month, due.early) : `${cook} is paid up`}</span>
      </div>
      {due && <PayPanel f={f} month={due.month} onMark={() => setMarking(due.month)} />}
      <div>
        {history.map((m) => (
          <div key={m.month} className="info-row">
            <span className="grow stack tight">
              <b>{monthName(m.month)}</b>
              <span className="sub">
                {m.amount_inr !== null && `${rupeesText(m.amount_inr)}, `}
                {m.paid_at ? `paid on ${dayMonth(m.paid_at)} ${m.method === "cash" ? "in cash" : "by UPI"}` : "not marked as paid here"}
              </span>
            </span>
            {m.received_at ? (
              <span className="said stack tight" style={{ alignItems: "flex-end" }}>
                <span>{cook} confirmed</span>
                {!m.paid_at && (
                  <button className="tab-link" onClick={() => setMarking(m)} aria-label={`Mark ${monthName(m.month)} as paid`}>
                    Mark as paid
                  </button>
                )}
              </span>
            ) : (
              <>
                <span className="said small muted">Waiting for {cook}</span>
                <button className="tab-link" disabled={busy} aria-label={`Undo, ${monthName(m.month)} isn't paid`} onClick={async () => (await run("unmark_cook_paid", { p_household: f.household.id, p_month: m.month }, `${monthName(m.month)} marked as not paid`)) && refreshSpend()}>
                  Undo
                </button>
              </>
            )}
          </div>
        ))}
        {isAdmin && <RowLink title="Change the amount" sub={`${rupeesText(monthly)} a month`} onClick={() => setChanging(true)} />}
      </div>
      <ErrorNote error={error} />
      {privacy}
      {toast.node}
      {marking && <PaidSheet f={f} month={marking} onClose={() => setMarking(null)} />}
      {changing && (
        <Sheet onClose={() => setChanging(false)}>
          <h3>Monthly salary</h3>
          <PayAmount start={String(monthly)} onSave={save} busy={busy} />
          <ErrorNote error={error} />
        </Sheet>
      )}
    </>
  );
}

/** A little stack of gold coins, as on the cook's Hisaab. */
function Coins() {
  return (
    <span className="coin-stack" aria-hidden="true">
      <i />
      <i />
      <i />
      <i>₹</i>
    </span>
  );
}

/** "December, due on 1 January. 21 days worked so far, 1 day marked off." The days off every week aren't counted. */
function dueWords(m: PayMonth, early: boolean): string {
  const next = monthName(monthOf(addDays(m.month, 31)));
  const off = m.leave_days ? `, ${days(m.leave_days, "marked off")}` : "";
  return `${monthName(m.month)}, ${early ? "due" : "was due"} on 1 ${next}. ${days(m.days_worked, "worked")}${early ? " so far" : ""}${off}.`;
}

function PayAmount({ start, onSave, busy }: { start: string; onSave: (n: number) => void; busy: boolean }) {
  const [value, setValue] = useState(start);
  const n = wholeRupees(value);
  return (
    <div className="row">
      <input className="input" inputMode="numeric" placeholder="₹ a month, e.g. 6000" value={value} onChange={(e) => setValue(amountTyped(e.target.value))} aria-label="Monthly salary in rupees" />
      <button className="btn sm" style={{ minHeight: 48, flex: "none" }} disabled={busy || n <= 0 || n > 200000} onClick={() => onSave(n)}>
        Save
      </button>
    </div>
  );
}

/** The cook's QR with the amount and note, the UPI ID, "Copy UPI ID and open my UPI app", then
 *  "Mark as paid". */
function PayPanel({ f, month, onMark }: { f: HomeFacts; month: PayMonth; onMark: () => void }) {
  const cook = capital(f.cook!.name);
  const p = pronouns(f.cook?.gender);
  const upi = f.pay?.upi_id ?? null;
  const amount = month.amount_inr ?? f.pay?.monthly_inr ?? 0;
  const note = payNote(f.household.name, month.month);
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (upi) QRCode.toDataURL(upiLink(upi, cook, { amount, note }), { margin: 1, width: 360, color: { dark: "#1c1a16", light: "#ffffff" } }).then(setQr);
  }, [upi, cook, amount, note]);

  const copyAndOpen = async () => {
    try {
      await navigator.clipboard.writeText(upi!);
      setCopied(true);
    } catch {
      /* some browsers refuse; the ID is on screen to type */
    }
    location.href = upiLink(upi!, cook);
  };

  return (
    <>
      {upi ? (
        <>
          <div className="pay-scan">
            {qr && <img src={qr} alt={`UPI QR code to pay ${cook}`} />}
            <div className="stack tight">
              <b>Scan with any UPI app</b>
              <span className="small muted">
                Enter {rupeesText(amount)}. Note: {note}
              </span>
              <span className="upi-id">{upi}</span>
            </div>
          </div>
        </>
      ) : (
        <div className="note">
          {cook} hasn't added {p.their} UPI ID yet. {p.They} can add it in the Hisaab tab. You can still pay in cash, or by UPI to {p.their} number, and mark it here.
        </div>
      )}
      <Dock>
        {upi && (
          <button className="btn" onClick={copyAndOpen}>
            {copied ? "Copied. Opening your UPI app…" : "Copy UPI ID and open my UPI app"}
          </button>
        )}
        <button className={`btn${upi ? " ghost" : ""}`} onClick={onMark}>
          Paid already? Mark as paid
        </button>
      </Dock>
    </>
  );
}

/** "Mark as paid" asks how, saves it, and says so once the page has moved on. */
function PaidSheet({ f, month, onClose }: { f: HomeFacts; month: PayMonth; onClose: () => void }) {
  const { run, error, busy } = useRun();
  const refreshSpend = useRefreshSpend();
  const cook = capital(cookOf(f));
  const p = pronouns(f.cook?.gender);
  const amount = month.amount_inr ?? f.pay?.monthly_inr ?? 0;
  const [method, setMethod] = useState<"upi" | "cash">(f.pay?.upi_id ? "upi" : "cash");
  const mark = async () => {
    if (!(await run("mark_cook_paid", { p_household: f.household.id, p_month: month.month, p_method: method, p_amount_inr: amount }))) return;
    void refreshSpend();
    onClose();
    flash(`Marked as paid. ${cook} sees it in ${p.their} Hisaab.`);
  };
  return (
    <Sheet onClose={onClose}>
      <h3>
        How did you pay {cook} {rupeesText(amount)}?
      </h3>
      <div className="chips">
        <Chip on={method === "upi"} onClick={() => setMethod("upi")}>
          UPI
        </Chip>
        <Chip on={method === "cash"} onClick={() => setMethod("cash")}>
          Cash
        </Chip>
      </div>
      <ErrorNote error={error} />
      <button className="btn" disabled={busy} onClick={mark}>
        Mark as paid
      </button>
      <span className="small muted center">
        Sorted never touches the money. {month.received_at ? `${cook} has already confirmed it.` : `${cook} ticks “Mil gaya” when it reaches ${p.them}.`}
      </span>
    </Sheet>
  );
}
