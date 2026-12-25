// What the home spent this month, and who paid: real payments, never an estimate.
import { useState } from "react";
import { Chip, ErrorNote, Sheet } from "../components/ui";
import { monthName, rupeesText, type HomeFacts, type HomeSpend, type SpendPayment } from "../lib/engines";
import { WHAT_WORDS, paymentWords, useRefreshSpend, useSpend } from "../lib/spend";
import { capital, useRun } from "./common";

const dayWords = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

/** Also on Money, so both screens show the same total and payments. */
export function Spent({ f }: { f: HomeFacts }) {
  const s = useSpend(f.household.id).data;
  const [open, setOpen] = useState<null | "add" | { who: string | null; name: string } | { what: string; name: string } | "all">(null);
  const cook = f.cook?.name ?? "your cook";
  if (!s) return <div className="card spent" aria-busy="true" />;
  const month = monthName(s.month);
  const me = f.me?.id;
  // One person in the home: "who paid" says nothing, so the chips show what the money went on.
  const alone = s.people.length <= 1;
  const whatName = (w: string) => (w === "cook" ? `${capital(cook)}'s pay` : WHAT_WORDS[w] ?? "Something else");
  const list: SpendPayment[] =
    open && typeof open === "object" ? s.payments.filter((p) => ("what" in open ? p.what === open.what : open.who ? p.paid_by_id === open.who : !p.paid_by_id || p.paid_by === open.name)) : s.payments;
  return (
    <div className="card spent">
      <div className="sp-head">
        <button className="sp-total" onClick={() => setOpen("all")} aria-label={`Spent in ${month}: ${rupeesText(s.total_inr)}. See every payment`}>
          <span className="sp-label">Spent in {month}</span>
          <span className="sp-amount">{rupeesText(s.total_inr)}</span>
        </button>
        <button className="btn sm secondary" onClick={() => setOpen("add")}>
          + Add
        </button>
      </div>
      {s.total_inr === 0 ? (
        <span className="small muted">
          {s.last_month.total_inr > 0 ? `${monthName(s.last_month.month)} came to ${rupeesText(s.last_month.total_inr)}. ` : ""}
          Zepto orders and {cook}'s pay add themselves. Add anything else you pay for.
        </span>
      ) : (
        <div className="sp-people">
          {alone
            ? s.by_what.map((w) => (
                <button key={w.what} className="sp-chip" onClick={() => setOpen({ what: w.what, name: whatName(w.what) })}>
                  <span className="who">{whatName(w.what)}</span>
                  <span className="amt">{rupeesText(w.total_inr)}</span>
                </button>
              ))
            : s.people.map((p) => (
                <button key={p.id ?? p.name} className={`sp-chip${p.total_inr ? "" : " zero"}`} onClick={() => setOpen({ who: p.id, name: p.name })}>
                  <span className="who">{p.id && p.id === me ? "You" : capital(p.name)} paid</span>
                  <span className="amt">{rupeesText(p.total_inr)}</span>
                </button>
              ))}
        </div>
      )}
      {s.payments.length > 0 && (
        <div className="sp-latest">
          {s.payments.slice(0, 3).map((p) => (
            <div key={`${p.kind}-${p.id}`} className="sp-row">
              <span className="grow">
                {paymentWords(p, cook)}
                <span className="muted">
                  {" · "}
                  {dayWords(p.paid_on)}
                  {!alone && p.paid_by ? ` · ${p.paid_by_id && p.paid_by_id === me ? "you" : capital(p.paid_by)}` : ""}
                </span>
              </span>
              <b>{rupeesText(p.amount_inr)}</b>
            </div>
          ))}
          {s.payments.length > 3 && (
            <button className="link" onClick={() => setOpen("all")}>
              See all {s.payments.length} payments
            </button>
          )}
        </div>
      )}
      {open === "add" && <AddPayment f={f} spend={s} onClose={() => setOpen(null)} />}
      {open && open !== "add" && (
        <Payments
          title={open === "all" ? `Spent in ${month}` : "what" in open ? `${open.name} in ${month}` : `${open.who && open.who === me ? "You" : capital(open.name)} paid in ${month}`}
          list={list}
          cook={capital(cook)}
          me={me}
          showWho={open === "all" || "what" in open}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}

function Payments({ title, list, cook, me, showWho, onClose }: { title: string; list: SpendPayment[]; cook: string; me: string | undefined; showWho: boolean; onClose: () => void }) {
  const { run, busy, error } = useRun();
  const refreshSpend = useRefreshSpend();
  const total = list.reduce((n, p) => n + p.amount_inr, 0);
  return (
    <Sheet onClose={onClose}>
      <h3>{title}</h3>
      <span className="sp-amount">{rupeesText(total)}</span>
      {list.length === 0 && <span className="small muted">Nothing yet this month.</span>}
      <div className="sp-list">
        {list.map((p) => (
          <div key={`${p.kind}-${p.id}`} className="item">
            <span className="grow stack tight">
              <span className="name">{paymentWords(p, cook)}</span>
              <span className="small muted">
                {dayWords(p.paid_on)}
                {showWho && p.paid_by ? ` · ${p.paid_by_id && p.paid_by_id === me ? "You" : capital(p.paid_by)} paid` : ""}
              </span>
            </span>
            <b>{rupeesText(p.amount_inr)}</b>
            {p.removable && (
              <button
                className="btn sm ghost"
                disabled={busy}
                aria-label={`Remove ${paymentWords(p, cook)}, ${rupeesText(p.amount_inr)}`}
                onClick={async () => {
                  if (await run("remove_payment", { p_payment: p.id }, "Removed")) await refreshSpend();
                }}
              >
                Remove
              </button>
            )}
          </div>
        ))}
      </div>
      <ErrorNote error={error} />
      <span className="small muted">Zepto orders and {cook}'s pay add themselves. Nobody owes anybody here; it only shows who paid.</span>
    </Sheet>
  );
}

const WHATS = ["groceries", "vegetables", "milk", "gas", "other"] as const;

function AddPayment({ f, spend, onClose }: { f: HomeFacts; spend: HomeSpend; onClose: () => void }) {
  const { run, busy, error, setError } = useRun();
  const refreshSpend = useRefreshSpend();
  const people = spend.people.filter((p) => p.id);
  const [amount, setAmount] = useState("");
  const [what, setWhat] = useState<(typeof WHATS)[number]>("groceries");
  const [who, setWho] = useState<string | null>(f.me?.id ?? people[0]?.id ?? null);
  const cook = f.cook?.name ?? "your cook";
  const n = Number(amount);
  const save = async () => {
    if (!Number.isInteger(n) || n < 1 || n > 200000) return setError("Type the amount in rupees, like 240");
    if (await run("add_payment", { p_household: f.household.id, p_amount_inr: n, p_what: what, p_paid_by: who })) {
      await refreshSpend();
      onClose();
    }
  };
  return (
    <Sheet onClose={onClose}>
      <h3>Add something you paid for</h3>
      <label className="sp-field">
        <span className="small muted">How much</span>
        <span className="sp-input">
          <span aria-hidden="true">₹</span>
          <input inputMode="numeric" pattern="[0-9]*" autoFocus value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="0" aria-label="Amount in rupees" />
        </span>
      </label>
      <span className="small muted">What for</span>
      <div className="chips" role="group" aria-label="What for">
        {WHATS.map((w) => (
          <Chip key={w} on={what === w} onClick={() => setWhat(w)}>
            {WHAT_WORDS[w]}
          </Chip>
        ))}
      </div>
      {people.length > 1 && (
        <>
          <span className="small muted">Who paid</span>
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
      <span className="small muted">Zepto orders and {cook}'s pay add themselves.</span>
    </Sheet>
  );
}
