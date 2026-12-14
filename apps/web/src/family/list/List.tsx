// The shared shopping list. It fills itself from picked meals, what the cook said and what is
// running low; people add their own things too. Ticking "bought" puts it in the kitchen.
import { useEffect, useMemo, useRef, useState } from "react";
import { BottomNav, ErrorNote, Sheet, Spinner, useToast } from "../../components/ui";
import { rpc, useInvalidate, useItems, useStock } from "../../lib/data";
import { about, autoListItems, budgetView, estimateRow, inr, listLabel, shareText, type ListRow } from "../../lib/engines";
import { LIST_GROUPS, useList, usePricesPaid, useSpentThisWeek } from "../../lib/shopping";
import { useSession } from "../../lib/session";
import { friendlyError } from "../../lib/supabase";

export function List() {
  const { home } = useSession();
  const list = useList(home?.id);
  const items = useItems();
  const stock = useStock(home?.id);
  const paid = usePricesPaid(home?.id);
  const spent = useSpentThisWeek(home?.id);
  const invalidate = useInvalidate();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [priceFor, setPriceFor] = useState<ListRow | null>(null);
  const [spendOpen, setSpendOpen] = useState(false);
  const autoDone = useRef(false);

  const byId = useMemo(() => new Map((items.data ?? []).map((i) => [i.id, i])), [items.data]);

  // On open, add whatever is running low and isn't on the list yet.
  useEffect(() => {
    if (autoDone.current || !home || !list.data || !stock.data || !items.data) return;
    autoDone.current = true;
    const onList = new Set(list.data.filter((r) => !r.bought && r.item_id).map((r) => r.item_id!));
    const adds = autoListItems(stock.data, items.data, onList, new Date());
    if (adds.length) {
      rpc("add_to_list", { p_household: home.id, p_items: adds })
        .then(() => invalidate("list"))
        .catch((e) => setError(friendlyError(e)));
    }
  }, [home, list.data, stock.data, items.data, invalidate]);

  if (!home) return null;
  if (list.isLoading || items.isLoading) return <Spinner />;

  const rows = list.data ?? [];
  const open = rows.filter((r) => !r.bought);
  const price = (r: ListRow) => estimateRow(r, r.item_id ? byId.get(r.item_id) : undefined, paid.data ?? []).inr;
  const total = open.reduce((s, r) => s + (price(r) ?? 0), 0);
  const budget = budgetView(home.week_budget_inr ?? null, spent.data ?? 0, total);
  const label = (r: ListRow) => listLabel(r, r.item_id ? byId.get(r.item_id) : undefined);

  async function run(fn: () => Promise<unknown>, keys: string[] = ["list"]) {
    setError(null);
    try {
      await fn();
      await invalidate(...keys);
    } catch (e) {
      setError(friendlyError(e));
    }
  }

  function toggle(r: ListRow) {
    if (r.bought) {
      void run(() => rpc("unmark_bought", { p_row: r.id }), ["list", "stock"]);
    } else {
      void run(() => rpc("mark_bought", { p_row: r.id, p_paid: null, p_quantity: null }), ["list", "stock"]).then(() =>
        toast.show({ text: r.item_id ? `${label(r)} is in the kitchen now.` : `${label(r)} ticked.`, action: { label: "Add price", run: () => setPriceFor(r) } }),
      );
    }
  }

  function remove(r: ListRow) {
    void run(() => rpc("remove_from_list", { p_row: r.id }));
  }

  async function addCustom() {
    const name = newName.trim();
    if (!name) return;
    const match = (items.data ?? []).find((i) => [i.name, ...i.names].some((n) => n.toLowerCase() === name.toLowerCase()));
    await run(() => rpc("add_to_list", { p_household: home!.id, p_items: [match ? { item: match.id } : { custom_name: name }] }));
    setNewName("");
    setAdding(false);
  }

  async function copy() {
    const text = shareText(home!.name, open.map((r) => ({ label: label(r) })));
    try {
      await navigator.clipboard.writeText(text);
      toast.show({ text: "Copied. Paste it into Zepto, Blinkit or any app." });
    } catch {
      setError("Couldn't copy on this phone. Try Send to sabziwala instead.");
    }
  }

  const sendLink = `https://wa.me/?text=${encodeURIComponent(shareText(home.name, open.map((r) => ({ label: label(r) }))))}`;
  const spentPct = budget.budget ? Math.min(100, Math.round(((budget.spent ?? 0) / budget.budget) * 100)) : 0;
  const listPct = budget.budget ? Math.max(0, Math.min(100 - spentPct, Math.round((total / budget.budget) * 100))) : 0;

  return (
    <div className="page">
      <h1 style={{ margin: "8px 0 0", fontSize: 26, fontWeight: 800, letterSpacing: -0.5 }}>Shopping list</h1>

      <div className="card" style={{ gap: 8 }}>
        <div className="row between" style={{ alignItems: "baseline" }}>
          <strong style={{ fontSize: 14 }}>{open.length ? `About ${inr(about(total))}` : "Nothing to buy"}</strong>
          <span className="small muted">
            {budget.state === "no_budget" ? `${inr(budget.spent)} spent this week` : budget.left! >= 0 ? `${inr(budget.left!)} left this week` : `${inr(-budget.left!)} over this week`}
          </span>
        </div>
        {budget.budget ? (
          <>
            <div className="budget-bar" aria-hidden="true">
              <span style={{ width: `${spentPct}%`, background: budget.state === "over" ? "var(--danger, #B3402A)" : "var(--green)" }} />
              <span style={{ width: `${listPct}%`, background: "#8FB9A2" }} />
            </div>
            <span className="small" style={{ fontWeight: 700, color: budget.state === "fits" ? "var(--green)" : "var(--warn)" }}>
              {budget.state === "fits" && open.length > 0 && `Fits your budget, with ${inr(about(budget.after_list!))} to spare`}
              {budget.state === "fits" && open.length === 0 && `Weekly budget ${inr(budget.budget)}`}
              {budget.state === "tight" && `Fits, just. About ${inr(Math.max(0, about(budget.after_list!)))} left after this`}
              {budget.state === "over" && (budget.left! < 0 ? "Already over this week's budget" : `About ${inr(about(-budget.after_list!))} more than what's left`)}
            </span>
          </>
        ) : (
          <span className="small muted">Set a weekly budget in Settings to see if the list fits.</span>
        )}
      </div>

      <ErrorNote error={error} />

      {LIST_GROUPS.map((g) => {
        const inGroup = rows.filter((r) => g.sources.includes(r.source));
        if (!inGroup.length) return null;
        return (
          <div key={g.id} className="stack" style={{ gap: 6 }}>
            <span className="section-title" style={{ margin: 0 }}>
              {g.title}
            </span>
            <div className="card flat" style={{ padding: 0, overflow: "hidden", gap: 0 }}>
              {inGroup.map((r) => {
                const p = price(r);
                return (
                  <div key={r.id} className="list-row" style={{ cursor: "default" }}>
                    <button className={`tick${r.bought ? " on" : ""}`} aria-label={r.bought ? `Untick ${label(r)}` : `Bought ${label(r)}`} onClick={() => toggle(r)} style={{ background: r.bought ? undefined : "none", cursor: "pointer" }}>
                      {r.bought ? "✓" : ""}
                    </button>
                    <span className="stack tight grow" style={{ gap: 1 }} onClick={() => toggle(r)}>
                      <span className="title" style={r.bought ? { color: "var(--muted)", textDecoration: "line-through" } : undefined}>
                        {label(r)}
                      </span>
                      {(r.why || r.paid_inr) && <span className="sub">{r.bought && r.paid_inr ? `Paid ${inr(Number(r.paid_inr))}` : r.why}</span>}
                    </span>
                    {!r.bought && p !== null && <span style={{ fontSize: 14, fontWeight: 700, color: "#3A433D" }}>{inr(about(p))}</span>}
                    {!r.bought && (
                      <button className="icon-btn" aria-label={`Remove ${label(r)}`} onClick={() => remove(r)} style={{ width: 32, height: 32, border: 0, color: "var(--muted)" }}>
                        ×
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}

      {rows.length === 0 && <p className="muted small">The list fills itself when you pick meals, when the cook says something is out, and when daily things run low.</p>}

      {rows.some((r) => r.bought) && <div className="card green small" style={{ fontWeight: 600 }}>Ticked items go back into your kitchen stock. Your cook will see them too.</div>}

      {adding ? (
        <div className="row" style={{ gap: 8 }}>
          <input className="input" autoFocus placeholder="Like dhaniya, or birthday candles" value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addCustom()} />
          <button className="btn" style={{ width: 90 }} onClick={addCustom} disabled={!newName.trim()}>
            Add
          </button>
        </div>
      ) : (
        <button className="btn secondary" onClick={() => setAdding(true)}>
          + Add something
        </button>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 8 }}>
        <button className="btn" style={{ fontSize: 14 }} onClick={copy} disabled={!open.length}>
          Copy for grocery app
        </button>
        <a className="btn secondary" style={{ fontSize: 14, pointerEvents: open.length ? undefined : "none", opacity: open.length ? 1 : 0.45 }} href={sendLink} target="_blank" rel="noreferrer">
          Send to sabziwala
        </a>
      </div>
      <button className="btn ghost" onClick={() => setSpendOpen(true)}>
        Log what you spent
      </button>

      {priceFor && <PriceSheet row={priceFor} name={label(priceFor)} onClose={() => setPriceFor(null)} onSaved={() => invalidate("list")} />}
      {spendOpen && home && <SpendSheet householdId={home.id} onClose={() => setSpendOpen(false)} onSaved={() => invalidate("spend", "alerts")} />}
      {toast.node}
      <BottomNav />
    </div>
  );
}

/** After ticking: how much it cost, so the next estimate is this home's own price. */
function PriceSheet({ row, name, onClose, onSaved }: { row: ListRow; name: string; onClose: () => void; onSaved: () => void }) {
  const [amount, setAmount] = useState("");
  const [error, setError] = useState<string | null>(null);
  async function save() {
    try {
      await rpc("set_paid", { p_row: row.id, p_paid: Number(amount) });
      onSaved();
      onClose();
    } catch (e) {
      setError(friendlyError(e));
    }
  }
  return (
    <Sheet onClose={onClose}>
      <h3 style={{ margin: 0 }}>What did {name} cost?</h3>
      <p className="small muted">Next time the list will use your price.</p>
      <input className="input" inputMode="numeric" placeholder="₹" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, ""))} autoFocus />
      <ErrorNote error={error} />
      <button className="btn" disabled={!amount} onClick={save}>
        Save price
      </button>
    </Sheet>
  );
}

function SpendSheet({ householdId, onClose, onSaved }: { householdId: string; onClose: () => void; onSaved: () => void }) {
  const [amount, setAmount] = useState("");
  const [shop, setShop] = useState("");
  const [error, setError] = useState<string | null>(null);
  async function save() {
    try {
      await rpc("log_spend", { p_household: householdId, p_amount: Number(amount), p_shop: shop || null, p_note: null });
      onSaved();
      onClose();
    } catch (e) {
      setError(friendlyError(e));
    }
  }
  return (
    <Sheet onClose={onClose}>
      <h3 style={{ margin: 0 }}>Log what you spent</h3>
      <p className="small muted">One order or one shop visit. It counts against this week's budget.</p>
      <div className="field">
        <label htmlFor="spend-amount">Amount</label>
        <input id="spend-amount" className="input" inputMode="numeric" placeholder="₹" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, ""))} autoFocus />
      </div>
      <div className="wrap" style={{ gap: 6 }}>
        {["Zepto", "Blinkit", "Sabziwala", "Kirana", "BigBasket"].map((s) => (
          <button key={s} className={`chip sm${shop === s ? " on" : ""}`} onClick={() => setShop(shop === s ? "" : s)}>
            {s}
          </button>
        ))}
      </div>
      <ErrorNote error={error} />
      <button className="btn" disabled={!amount} onClick={save}>
        Save
      </button>
    </Sheet>
  );
}
