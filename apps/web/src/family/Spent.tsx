// What the home spent this month, and who paid: real payments, never an estimate. The equal split of
// the Zepto groceries is its own part of House (GrocerySpend in Zepto.tsx).
import { useState } from "react";
import { Chip, ErrorNote, RowLink } from "../components/ui";
import { ist, monthName, rupeesText, type HomeFacts, type SpendPayment } from "../lib/engines";
import { WHAT_WORDS, amountTyped, paymentWords, useRefreshSpend, useSpend, wholeRupees } from "../lib/spend";
import { useZepto } from "../lib/zepto";
import { capital, cookOf, useRun } from "./common";
import "./today.css";

const dayWords = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

/** Whose payments to list: a member, or (no id) someone who has left the home. */
export type Payer = { id: string | null; name: string };

export function Spent({ f, onAll, onPayer }: { f: HomeFacts; onAll: () => void; onPayer: (p: Payer) => void }) {
  const spend = useSpend(f.household.id);
  const s = spend.data;
  const month = monthName(s?.month ?? ist(new Date()).date);
  // Until the payments are in, the same rows with no amounts, so nothing moves when they come.
  const people = s?.people ?? (f.members ?? []).map((m) => ({ ...m, total_inr: 0 }));
  const most = Math.max(1, ...people.map((p) => p.total_inr)) * 1.02;
  return (
    <section aria-busy={!s}>
      <div className="tab-sec">
        <h2>Spent in {month}</h2>
        <button className="tab-link" onClick={onAll}>
          All payments
        </button>
      </div>
      <div className="big-money">{s ? rupeesText(s.total_inr) : "\u00a0"}</div>
      {!s && spend.error && <ErrorNote error="Couldn't load the payments. Check your internet." />}
      {s?.total_inr === 0 && (
        <span className="small muted">
          {s.last_month.total_inr > 0 && `${monthName(s.last_month.month)} came to ${rupeesText(s.last_month.total_inr)}. `}
          Zepto orders and {cookOf(f)}'s salary add themselves.
        </span>
      )}
      <div className="payers">
        {people.map((p) => (
          <button key={p.id ?? p.name} className="payer" onClick={() => onPayer(p)}>
            <span className="who">
              <b>{p.id && p.id === f.me?.id ? "You" : capital(p.name)}</b> <span className="muted num">{s && `paid ${rupeesText(p.total_inr)}`}</span>
            </span>
            <span className="track">
              <i style={{ width: `${(p.total_inr / most) * 100}%` }} />
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

/** Every payment of the month, or one person's. */
export function Payments({ f, payer, onAdd, onZepto }: { f: HomeFacts; payer?: Payer; onAdd: () => void; onZepto: () => void }) {
  const s = useSpend(f.household.id).data;
  const z = useZepto(f.household.id).data;
  const { run, busy, error } = useRun();
  const refreshSpend = useRefreshSpend();
  if (!s) return <span className="muted">Loading the payments</span>;
  const me = f.me?.id;
  const cook = capital(cookOf(f));
  const month = monthName(s.month);
  const mine = (p: SpendPayment) => !payer || (payer.id ? p.paid_by_id === payer.id : (p.paid_by ?? "Someone") === payer.name && !s.people.some((x) => x.id && x.id === p.paid_by_id));
  const list = s.payments.filter(mine);
  return (
    <>
      <h3>{!payer ? `Paid in ${month}` : payer.id && payer.id === me ? `What you paid in ${month}` : `What ${capital(payer.name)} paid in ${month}`}</h3>
      <span className="big-money">{rupeesText(list.reduce((n, p) => n + p.amount_inr, 0))}</span>
      {/* One person at home: who paid says nothing, so what it went on is added up instead. */}
      {!payer && s.people.length === 1 && s.by_what.length > 1 && (
        <div>
          {s.by_what.map((w) => (
            <div key={w.what} className="kv">
              <span>{w.what === "cook" ? `${cook}'s salary` : WHAT_WORDS[w.what]}</span>
              <b>{rupeesText(w.total_inr)}</b>
            </div>
          ))}
        </div>
      )}
      <div>
        {list.length === 0 && <span className="muted">Nothing yet this month.</span>}
        {list.map((p) => (
          <div key={`${p.kind}-${p.id}`} className="info-row">
            <span className="grow stack tight">
              <b>{paymentWords(p, cook)}</b>
              <span className="sub">
                {dayWords(p.paid_on)}
                {!payer && p.paid_by && `, ${p.paid_by_id && p.paid_by_id === me ? "you" : capital(p.paid_by)} paid`}
              </span>
            </span>
            <span className="num">{rupeesText(p.amount_inr)}</span>
            {p.removable && (
              <button
                className="tab-link"
                disabled={busy}
                aria-label={`Remove ${paymentWords(p, cook)}, ${rupeesText(p.amount_inr)}`}
                onClick={async () => {
                  await run("remove_payment", { p_payment: p.id });
                  await refreshSpend(); // also when it failed: someone else may have removed it already
                }}
              >
                Remove
              </button>
            )}
          </div>
        ))}
        {!payer && z && (z.connected || z.orders.length > 0) && <RowLink title="Zepto orders" sub="What was in each one" onClick={onZepto} />}
      </div>
      <ErrorNote error={error} />
      {!payer && (
        <button className="btn" onClick={onAdd}>
          Add a payment
        </button>
      )}
      <span className="small muted">Zepto orders and {cook}'s salary add themselves.</span>
    </>
  );
}

const WHATS = ["vegetables", "groceries", "milk", "gas", "other"] as const;

export function AddPayment({ f, onSaved }: { f: HomeFacts; onSaved: (said: string) => void }) {
  const { run, busy, error, setError } = useRun();
  const refreshSpend = useRefreshSpend();
  const people = f.members ?? [];
  const [amount, setAmount] = useState("");
  const [what, setWhat] = useState<(typeof WHATS)[number]>("vegetables");
  const [who, setWho] = useState(f.me?.id ?? people[0]?.id ?? null);
  const save = async () => {
    const n = wholeRupees(amount);
    if (n < 1 || n > 200000) return setError("Type an amount in rupees, up to 2,00,000");
    if (!(await run("add_payment", { p_household: f.household.id, p_amount_inr: n, p_what: what, p_paid_by: who }))) return;
    await refreshSpend();
    onSaved(`${WHAT_WORDS[what]}, ${rupeesText(n)} added`);
  };
  return (
    <>
      <h3>What did you pay for?</h3>
      <label className="sp-input">
        <span aria-hidden="true">₹</span>
        <input inputMode="numeric" autoFocus value={amount} onChange={(e) => setAmount(amountTyped(e.target.value))} placeholder="Amount" aria-label="Amount in rupees" />
      </label>
      <div className="chips" role="group" aria-label="What for">
        {WHATS.map((w) => (
          <Chip key={w} on={what === w} onClick={() => setWhat(w)}>
            {WHAT_WORDS[w]}
          </Chip>
        ))}
      </div>
      {people.length > 1 && (
        <>
          <h4>Who paid?</h4>
          <div className="chips" role="group" aria-label="Who paid">
            {people.map((p) => (
              <Chip key={p.id} on={who === p.id} onClick={() => setWho(p.id)}>
                {p.id === f.me?.id ? "You" : capital(p.name)}
              </Chip>
            ))}
          </div>
        </>
      )}
      <ErrorNote error={error} />
      <button className="btn" disabled={busy || !amount} onClick={save}>
        Save
      </button>
    </>
  );
}
