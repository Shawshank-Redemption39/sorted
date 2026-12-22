// Money: paying the cook each month. Sorted never touches the money: the family pays her on
// their own UPI app (from her QR, or her UPI ID) or in cash, then taps "Mark as paid".
// She ticks "Mil gaya" in her Hisaab, and both sides see the same record. Each home sees
// only its own line. Below it: what the home paid Zepto through Sorted.
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import QRCode from "qrcode";
import { Chip, ErrorNote, Sheet, Top } from "../components/ui";
import "./more.css";
import { useFacts } from "../lib/data";
import { ist, monthName, payDue, payNote, pronouns, rupeesText, upiLink, type HomeFacts, type PayMonth } from "../lib/engines";
import { useSession } from "../lib/session";
import { FamilyNav, useRun } from "./common";
import { GrocerySpend } from "./Zepto";
import { FoodWeek } from "./FoodWeek";

export function Money() {
  const { householdId, isAdmin } = useSession();
  const f = useFacts(householdId).data;
  const { run, error, toast, busy } = useRun();
  const [amount, setAmount] = useState<string | null>(null);
  if (!f) return <div className="page" />;
  const today = ist(new Date()).date;
  const cook = f.cook?.name ?? "Your cook";
  const pay = f.pay;
  const due = payDue(pay, today);
  const history = (pay?.months ?? []).filter((m) => m.paid_at || m.received_at);

  return (
    <div className="page">
      <Top back title="Money" />
      {!f.cook ? (
        <div className="card">
          <h3>Keep your cook's pay here</h3>
          <span className="small muted">Add your cook first. Then Sorted keeps each month's pay, reminds you on the 1st, and your cook ticks it when the money arrives.</span>
          <Link className="btn sm" to="/settings/cook" style={{ alignSelf: "flex-start" }}>
            Add your cook
          </Link>
        </div>
      ) : (
        <>
          <div className="section-title">{cook}'s pay</div>
          {pay?.monthly_inr == null ? (
            <div className="card">
              <h3>How much do you pay {cook} a month?</h3>
              <span className="small muted">Only your home and {cook} see this. Sorted reminds you on the 1st.</span>
              {isAdmin ? (
                <PayAmount value={amount ?? ""} onChange={setAmount} onSave={() => run("set_cook_pay", { p_household: f.household.id, p_monthly_inr: Number(amount) }, "Saved")} busy={busy} />
              ) : (
                <span className="line">An admin at home can add it in this tab.</span>
              )}
            </div>
          ) : (
            <>
              {due ? (
                <>
                  {due.remind && (
                    <div className="pay-banner">
                      <b>{monthName(nextMonthOf(due.month.month))} 1:</b> time to pay {cook} for {monthName(due.month.month)}.
                    </div>
                  )}
                  <div className="card">
                    <span className="label">
                      {due.early ? "This month, so far" : monthName(due.month.month)} · {f.household.name}
                    </span>
                    <div className="amount">{rupeesText(due.month.amount_inr ?? pay.monthly_inr)}</div>
                    <span className="small muted">
                      {due.month.days_worked} days cooked{due.month.leave_days ? ` · ${due.month.leave_days} day${due.month.leave_days > 1 ? "s" : ""} off` : ""}
                    </span>
                    {due.early && (
                      <span className="small muted">
                        On {monthName(nextMonthOf(due.month.month))} 1, this shows how to pay {cook} and a button to mark it paid. Nothing to do until then.
                      </span>
                    )}
                  </div>
                  {!due.early && <PayPanel f={f} month={due.month} />}
                </>
              ) : (
                <div className="card approved">
                  <span className="tick" aria-hidden="true">✓</span>
                  <div className="stack tight">
                    <h3>{cook} is paid up</h3>
                    <span className="small muted">Sorted reminds you here on the 1st of next month.</span>
                  </div>
                </div>
              )}
              {history.length > 0 && (
                <div className="card list">
                  {history.map((m) => (
                    <div key={m.month} className="hist">
                      <div className="grow stack tight">
                        <b>{monthName(m.month)}</b>
                        <span className="small muted">
                          {m.amount_inr !== null ? `${rupeesText(m.amount_inr)} · ` : ""}
                          {m.paid_at ? `paid ${new Date(m.paid_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" })} ${m.method === "cash" ? "in cash" : "by UPI"}` : `${cook} marked it received`}
                        </span>
                      </div>
                      {m.received_at ? (
                        <span className="line go strong">{cook} confirmed ✓</span>
                      ) : (
                        <div className="stack tight right-text">
                          <span className="small muted">Waiting for {cook}</span>
                          <button className="link" onClick={() => run("unmark_cook_paid", { p_household: f.household.id, p_month: m.month }, "Undone")}>
                            Undo
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
              {isAdmin && (
                <details className="card flat">
                  <summary>Change the monthly amount ({rupeesText(pay.monthly_inr)})</summary>
                  <PayAmount value={amount ?? String(pay.monthly_inr)} onChange={setAmount} onSave={() => run("set_cook_pay", { p_household: f.household.id, p_monthly_inr: Number(amount ?? pay.monthly_inr) }, "Saved")} busy={busy} />
                </details>
              )}
            </>
          )}
          <p className="small muted">Only your home's pay is shown here. Other homes {cook} cooks for are private. Sorted never holds the money.</p>
        </>
      )}

      <FoodWeek />

      <GrocerySpend />
      <ErrorNote error={error} />
      {toast.node}
      <FamilyNav />
    </div>
  );
}

function PayAmount({ value, onChange, onSave, busy }: { value: string; onChange: (v: string) => void; onSave: () => void; busy: boolean }) {
  const n = Number(value);
  return (
    <div className="row">
      <input className="input" inputMode="numeric" placeholder="₹ a month, e.g. 6000" value={value} onChange={(e) => onChange(e.target.value.replace(/[^0-9]/g, ""))} aria-label="Monthly pay in rupees" />
      <button className="btn sm" style={{ width: "auto" }} disabled={busy || !value || n <= 0 || n > 200000} onClick={onSave}>
        Save
      </button>
    </div>
  );
}

/** As in the mockup: her QR with the amount and note, her UPI ID, "Copy UPI ID and open my UPI app",
 *  then "Paid by UPI or cash? Mark as paid", which asks which and saves it. */
function PayPanel({ f, month }: { f: HomeFacts; month: PayMonth }) {
  const { run, error, busy, toast } = useRun();
  const cook = f.cook!.name;
  const p = pronouns(f.cook?.gender);
  const upi = f.pay?.upi_id ?? null;
  const amount = month.amount_inr ?? f.pay?.monthly_inr ?? 0;
  const note = payNote(f.household.name, month.month);
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [asking, setAsking] = useState(false);
  const [method, setMethod] = useState<"upi" | "cash">(upi ? "upi" : "cash");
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

  const mark = async () => {
    if (await run("mark_cook_paid", { p_household: f.household.id, p_month: month.month, p_method: method, p_amount_inr: amount }, `Marked as paid. ${cook} sees it in ${p.their} Hisaab.`)) setAsking(false);
  };

  return (
    <>
      {upi ? (
        <>
          <div className="card pay-qr-card">
            {qr && <img src={qr} alt={`UPI QR code to pay ${cook}`} />}
            <div className="stack tight">
              <b>Scan with any UPI app</b>
              <span className="small muted">
                Enter {rupeesText(amount)}. Note: {note}
              </span>
              <span className="upi-id">{upi}</span>
            </div>
          </div>
          <button className="btn" onClick={copyAndOpen}>
            {copied ? "Copied. Opening your UPI app…" : "Copy UPI ID and open my UPI app"}
          </button>
        </>
      ) : (
        <div className="note">
          {cook} hasn't added {p.their} UPI ID yet. {p.They} can add it in {p.their} Hisaab tab. You can still pay in cash, or by UPI to {p.their} number, and mark it here.
        </div>
      )}
      <button className={upi ? "btn secondary" : "btn"} onClick={() => setAsking(true)}>
        Paid by UPI or cash? Mark as paid
      </button>
      {asking && (
        <Sheet onClose={() => setAsking(false)}>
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
          <button className="btn ghost" onClick={() => setAsking(false)}>
            Not yet
          </button>
          <span className="small muted center">Sorted never touches the money. {cook} ticks “Mil gaya” when it reaches {p.them}.</span>
        </Sheet>
      )}
      {toast.node}
    </>
  );
}

function nextMonthOf(month: string) {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
}
