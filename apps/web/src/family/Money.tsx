// Money: paying the cook each month. Sorted never touches the money: the family pays her on
// their own UPI app (from her QR, or her UPI ID) or in cash, then taps "Mark as paid".
// She ticks "Mil gaya" in her Hisaab, and both sides see the same record. Each home sees
// only its own line. Grocery spend joins this tab with ordering (part 3).
import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Chip, ErrorNote, Icon, Sheet, Top } from "../components/ui";
import { useFacts } from "../lib/data";
import { ist, monthName, payDue, payNote, rupeesText, upiLink, type HomeFacts, type PayMonth } from "../lib/engines";
import { useSession } from "../lib/session";
import { FamilyNav, useRun } from "./common";

export function Money() {
  const { householdId, isAdmin } = useSession();
  const f = useFacts(householdId).data;
  const { run, error, toast, busy } = useRun();
  const [paying, setPaying] = useState<PayMonth | null>(null);
  const [amount, setAmount] = useState<string | null>(null);
  if (!f) return <div className="page" />;
  const today = ist(new Date()).date;
  const cook = f.cook?.name ?? "Your cook";
  const pay = f.pay;
  const due = payDue(pay, today);
  const history = (pay?.months ?? []).filter((m) => m.paid_at || m.received_at);

  return (
    <div className="page">
      <Top title="Money" />
      {!f.cook ? (
        <div className="note">Add your cook in Settings to keep her pay here.</div>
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
                <div className={`card${due.remind ? " pay-due" : ""}`}>
                  <span className="small muted">{due.early ? "This month, so far" : `${monthName(due.month.month)} · ${f.household.name}`}</span>
                  <h3>
                    {due.remind ? `Time to pay ${cook} for ${monthName(due.month.month)}` : `${monthName(due.month.month)}: ${rupeesText(due.month.amount_inr ?? pay.monthly_inr)}`}
                  </h3>
                  <span className="line">
                    {rupeesText(due.month.amount_inr ?? pay.monthly_inr)} · {due.month.days_worked} days cooked{due.month.leave_days ? ` · ${due.month.leave_days} day${due.month.leave_days > 1 ? "s" : ""} off` : ""}
                  </span>
                  <button className="btn" onClick={() => setPaying(due.month)}>
                    Pay {cook}
                  </button>
                </div>
              ) : (
                <div className="card">
                  <span className="line go">✓ {cook} is paid up</span>
                </div>
              )}
              {history.map((m) => (
                <div key={m.month} className="card flat">
                  <div className="row between">
                    <b>{monthName(m.month)}</b>
                    <b>{m.amount_inr !== null ? rupeesText(m.amount_inr) : ""}</b>
                  </div>
                  <span className="small muted">
                    {m.paid_at ? `Paid ${new Date(m.paid_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" })} ${m.method === "cash" ? "in cash" : "by UPI"}` : `${cook} marked it received`}
                  </span>
                  {m.received_at ? (
                    <span className="line go">✓ {cook} confirmed she got it</span>
                  ) : (
                    <div className="row between">
                      <span className="line">Waiting for {cook} to confirm</span>
                      <button className="link" onClick={() => run("unmark_cook_paid", { p_household: f.household.id, p_month: m.month }, "Undone")}>
                        Undo
                      </button>
                    </div>
                  )}
                </div>
              ))}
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

      <div className="section-title">Groceries</div>
      <div className="card flat">
        <span className="line">Spend against a budget shows here once orders go through Sorted.</span>
      </div>
      <ErrorNote error={error} />
      {paying && f.cook && <PaySheet f={f} month={paying} onClose={() => setPaying(null)} />}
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

/** Her QR with the amount and a note, her UPI ID to copy, then "Paid by UPI or cash?". */
function PaySheet({ f, month, onClose }: { f: HomeFacts; month: PayMonth; onClose: () => void }) {
  const { run, error, busy } = useRun();
  const cook = f.cook!.name;
  const upi = f.pay?.upi_id ?? null;
  const amount = month.amount_inr ?? f.pay?.monthly_inr ?? 0;
  const note = payNote(f.household.name, month.month);
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [method, setMethod] = useState<"upi" | "cash">(upi ? "upi" : "cash");
  useEffect(() => {
    if (upi) QRCode.toDataURL(upiLink(upi, cook, { amount, note }), { margin: 1, width: 440, color: { dark: "#241a12", light: "#ffffff" } }).then(setQr);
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
    if (await run("mark_cook_paid", { p_household: f.household.id, p_month: month.month, p_method: method, p_amount_inr: amount }, `Marked as paid. ${cook} sees it in her Hisaab.`)) onClose();
  };

  return (
    <Sheet onClose={onClose}>
      <h3>
        Pay {cook} {rupeesText(amount)} for {monthName(month.month)}
      </h3>
      {upi ? (
        <>
          <span className="small muted">Scan with Google Pay, PhonePe or any UPI app. Enter {rupeesText(amount)} if your app asks. Note: {note}</span>
          {qr && (
            <div className="pay-qr">
              <img src={qr} alt={`UPI QR code to pay ${cook}`} />
            </div>
          )}
          <div className="upi-id">{upi}</div>
          <button className="btn secondary" onClick={copyAndOpen}>
            <Icon name="copy" /> {copied ? "Copied. Opening your UPI app…" : "Copy UPI ID and open my UPI app"}
          </button>
        </>
      ) : (
        <div className="note">
          {cook} hasn't added her UPI ID yet. She can add it in her Hisaab tab. You can still pay in cash, or by UPI to her number, and mark it here.
        </div>
      )}
      <div className="section-title">Paid by UPI or cash?</div>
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
      <span className="small muted center">Sorted never touches the money. {cook} ticks “Mil gaya” when it reaches her.</span>
    </Sheet>
  );
}
