// Ordering from Zepto. Sorted fills the home's own Zepto cart with what the list is short of;
// anyone at home can add, remove or change the brand; Zepto's own bill is shown, fees and all;
// and nothing is ordered until someone taps Pay and pays by UPI. Money goes straight to Zepto.
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import QRCode from "qrcode";
import { ErrorNote, Sheet, Stepper, Top, useToast } from "../components/ui";
import { rpc, useFacts } from "../lib/data";
import { cartTotalPaise, paiseText, QUOTE_MINUTES, type HomeFacts, type Ranked, type ZeptoFacts, type ZeptoLine, type ZeptoOrderFacts, type ZeptoQuoteFacts } from "../lib/engines";
import { useSession } from "../lib/session";
import { friendlyError } from "../lib/supabase";
import { useRefreshZepto, useZepto, zeptoTap } from "../lib/zepto";
import { FamilyNav } from "./common";

const lineTotal = (lines: ZeptoLine[]) => cartTotalPaise(lines.map((l) => ({ variantId: l.variant_id, quantity: l.quantity, pricePaise: l.price_paise })));

/** Runs one tap on the server, then refreshes; keeps the error line and the busy state. */
function useTap(household: string) {
  const refresh = useRefreshZepto();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const tap = async <T,>(action: string, more: Record<string, unknown> = {}): Promise<T | null> => {
    setBusy(action);
    setError(null);
    const r = await zeptoTap<T>(household, action, more);
    await refresh();
    setBusy(null);
    if (!r.ok) {
      setError(r.error);
      return null;
    }
    return r;
  };
  return { tap, busy, error, setError };
}

export function Zepto() {
  const { householdId } = useSession();
  const f = useFacts(householdId).data;
  const [params, setParams] = useSearchParams();
  const signin = params.get("zepto");
  const zq = useZepto(householdId, false);
  const z = zq.data;
  if (!f || !z) return <div className="page">{zq.error ? <div className="error">{friendlyError(zq.error)}</div> : null}</div>;
  const waiting = z.order?.status === "awaiting_payment" ? z.order : null;
  return (
    <div className="page">
      <Top title="Zepto" back="/kitchen" />
      {signin === "failed" && <div className="error">Zepto's sign-in didn't finish. Try once more.</div>}
      {signin === "done" && z.connected && !z.has_address && <div className="note">Signed in. One more step: where should Zepto deliver?</div>}
      {!z.connected || z.needs_signin ? (
        <Connect f={f} z={z} onDone={() => setParams({}, { replace: true })} />
      ) : !z.has_address ? (
        <Address f={f} />
      ) : waiting ? (
        <PayNow f={f} order={waiting} />
      ) : (
        <Cart f={f} z={z} />
      )}
      <FamilyNav />
    </div>
  );
}

// ---------- Connecting ----------

function Connect({ f, z, onDone }: { f: HomeFacts; z: ZeptoFacts; onDone: () => void }) {
  const { tap, busy, error } = useTap(f.household.id);
  const [paste, setPaste] = useState<string | null>(null); // Zepto's sign-in page, when the address has to be pasted back
  const [pasted, setPasted] = useState("");
  const start = async () => {
    const r = await tap<{ url: string; paste: boolean }>("start");
    if (!r) return;
    if (r.paste) {
      setPaste(r.url);
      window.open(r.url, "_blank", "noopener");
    } else location.href = r.url;
  };
  const finish = async () => {
    if (await tap("finish", { url: pasted })) onDone();
  };
  return (
    <>
      <div className="card">
        <h3>{z.needs_signin ? "Zepto needs you to sign in again" : "Order what's short from Zepto"}</h3>
        <span className="line">Sorted puts what your list is short of into your own Zepto cart. You check it, change brands if you like, and pay Zepto by UPI yourself.</span>
        <span className="small muted">You sign in on Zepto's own page with your phone number and OTP. Sorted never sees the OTP, never orders by itself, and never holds money. Disconnect any time with one tap.</span>
        {!paste && (
          <button className="btn" disabled={busy !== null} onClick={start}>
            {busy ? "Opening Zepto…" : z.needs_signin ? "Sign in to Zepto again" : "Connect Zepto"}
          </button>
        )}
      </div>
      {paste && (
        <div className="card">
          <h3>Finish in three steps</h3>
          <span className="line">1. Sign in on Zepto's page with your phone number and OTP. <a href={paste} target="_blank" rel="noopener noreferrer">Open Zepto's sign-in</a></span>
          <span className="line">2. After the OTP, your browser shows a page that won't load ("localhost"). That's expected. Copy the whole address from the top of that page.</span>
          <span className="line">3. Come back here and paste it.</span>
          <input className="input" placeholder="Paste the address here" value={pasted} onChange={(e) => setPasted(e.target.value)} aria-label="The address from Zepto's sign-in" autoCapitalize="off" autoCorrect="off" />
          <button className="btn" disabled={busy !== null || pasted.trim().length < 10} onClick={finish}>
            {busy === "finish" ? "Checking…" : "Finish connecting"}
          </button>
          <span className="small muted">This extra step goes away once Zepto adds Sorted to its list of apps.</span>
        </div>
      )}
      <ErrorNote error={error} />
    </>
  );
}

function Address({ f, onClose }: { f: HomeFacts; onClose?: () => void }) {
  const { tap, busy, error } = useTap(f.household.id);
  const [list, setList] = useState<{ id: string; label: string; line: string }[] | null>(null);
  useEffect(() => {
    void tap<{ addresses: { id: string; label: string; line: string }[] }>("addresses").then((r) => setList(r?.addresses ?? []));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <>
      <div className="section-title">Where should Zepto deliver?</div>
      {list === null && !error && <p className="muted">Asking Zepto for your saved addresses…</p>}
      {list?.length === 0 && !error && <div className="note">Zepto has no saved address for this number. Add your home address in the Zepto app, then come back.</div>}
      {list?.map((a) => (
        <button key={a.id} className="card" style={{ textAlign: "left" }} disabled={busy !== null} onClick={async () => (await tap("set_address", { id: a.id })) && onClose?.()}>
          <h3>{a.label}</h3>
          {a.line && <span className="small muted">{a.line}</span>}
        </button>
      ))}
      <span className="small muted">These are the addresses saved in your Zepto account. Prices and stock are for the Zepto store near the one you pick.</span>
      <ErrorNote error={error} />
    </>
  );
}

// ---------- The cart ----------

function Cart({ f, z }: { f: HomeFacts; z: ZeptoFacts }) {
  const { tap, busy, error, setError } = useTap(f.household.id);
  const toast = useToast();
  const refresh = useRefreshZepto();
  const [swap, setSwap] = useState<ZeptoLine | "add" | null>(null);
  const [bill, setBill] = useState<ZeptoQuoteFacts | null>(null);
  const [changeAddress, setChangeAddress] = useState(false);
  const covered = new Set(z.lines.map((l) => l.list_row));
  const uncovered = f.list.filter((r) => !r.bought_at && !covered.has(r.id));
  const total = lineTotal(z.lines);
  const paid = z.order?.status === "paid" ? z.order : null;

  const build = async () => {
    const r = await tap<{ added: number; not_found: string[] }>("build");
    if (!r) return;
    const miss = r.not_found.length ? ` Couldn't find: ${r.not_found.map((n) => n.replace(/ \(.*\)$/, "")).join(", ")}.` : "";
    toast.show({ text: r.added ? `Added ${r.added} to your Zepto cart.${miss}` : `Nothing new to add.${miss}` });
  };
  const seeBill = async () => {
    const r = await tap<{ quote: ZeptoQuoteFacts }>("quote");
    if (r) setBill(r.quote);
  };
  const disconnect = async () => {
    if (!confirm("Disconnect Zepto? Sorted deletes the sign-in. Whatever is in your Zepto cart stays there.")) return;
    try {
      await rpc("disconnect_zepto", { p_household: f.household.id });
      await refresh();
    } catch (e) {
      setError(friendlyError(e));
    }
  };

  if (changeAddress) return <Address f={f} onClose={() => setChangeAddress(false)} />;
  return (
    <>
      {paid && Date.now() - Date.parse(paid.paid_at ?? paid.created_at) < 3 * 3600_000 && (
        <div className="card">
          <span className="line go">✓ Paid {paiseText(paid.total_paise)}. Zepto usually arrives in about 10 minutes.</span>
          <span className="small muted">{paid.items.length} items, paid by {paid.placed_by ?? "someone at home"}. They are ticked off your list.</span>
        </div>
      )}
      <div className="row between">
        <div className="section-title">In your Zepto cart</div>
        <button className="link" onClick={() => setChangeAddress(true)}>
          Deliver to: {z.address_label ?? "choose"}
        </button>
      </div>
      {z.lines.length === 0 && (
        <div className="card flat">
          <span className="line">{uncovered.length ? "Sorted hasn't added anything yet." : "Nothing here. Your list has nothing to buy."}</span>
          <span className="small muted">Every evening at 7, Sorted adds what tomorrow's food is short of and tells you. You can also build the cart now.</span>
        </div>
      )}
      {z.lines.map((l) => (
        <div key={l.id} className="card flat">
          <div className="row between" style={{ alignItems: "flex-start" }}>
            <div className="grow stack tight">
              <b>{l.product_name}</b>
              <span className="small muted">
                {[l.pack, paiseText(l.price_paise), l.wanted !== l.product_name ? `for ${l.wanted.replace(/ \(.*\)$/, "").toLowerCase()}` : null].filter(Boolean).join(" · ")}
              </span>
              <span className="small muted">Added by {l.added_by}</span>
            </div>
            <Stepper value={l.quantity} max={20} onChange={(n) => tap("put", { line: l.id, quantity: n, product: { variantId: l.variant_id, storeProductId: l.store_product_id, name: l.product_name, brand: l.brand, pack: l.pack, pricePaise: l.price_paise, image: l.image } })} />
          </div>
          <div className="row between">
            <button className="link" disabled={busy !== null} onClick={() => setSwap(l)}>
              Change brand or pack
            </button>
            <button className="link" disabled={busy !== null} onClick={() => tap("remove", { line: l.id })}>
              Remove
            </button>
          </div>
        </div>
      ))}
      {uncovered.length > 0 && (
        <button className="btn secondary" disabled={busy !== null} onClick={build}>
          {busy === "build" ? "Looking on Zepto…" : `Add ${uncovered.length} more from your list`}
        </button>
      )}
      <button className="btn secondary" disabled={busy !== null} onClick={() => setSwap("add")}>
        Add something else
      </button>
      <ErrorNote error={error} />
      {z.lines.length > 0 && (
        <div className="card">
          <div className="row between">
            <span>
              {z.lines.length} item{z.lines.length === 1 ? "" : "s"}, before Zepto's fees
            </span>
            <b>{paiseText(total)}</b>
          </div>
          <button className="btn" disabled={busy !== null} onClick={seeBill}>
            {busy === "quote" ? "Asking Zepto for the bill…" : "See Zepto's bill"}
          </button>
          <span className="small muted">Nothing is ordered until you tap Pay on the bill. Zepto brings it in minutes, so pay when someone is home to take it.</span>
        </div>
      )}
      <p className="small muted">
        Connected by {z.connected_by ?? "someone at home"}. Sorted only changes the things it added; anything you put in the Zepto app yourself is left alone.{" "}
        <button className="link" onClick={disconnect}>
          Disconnect Zepto
        </button>
      </p>
      {swap && <Choose f={f} line={swap === "add" ? null : swap} onClose={() => setSwap(null)} />}
      {bill && <Bill f={f} quote={bill} itemsPaise={total} onClose={() => setBill(null)} />}
      {toast.node}
    </>
  );
}

/** Zepto's whole list for one thing, best first: pick the brand and pack. */
function Choose({ f, line, onClose }: { f: HomeFacts; line: ZeptoLine | null; onClose: () => void }) {
  const { tap, busy, error } = useTap(f.household.id);
  const [q, setQ] = useState("");
  const [products, setProducts] = useState<Ranked[] | null>(null);
  const search = async (more: Record<string, unknown>) => {
    setProducts(null);
    const r = await tap<{ products: Ranked[] }>("search", more);
    setProducts(r?.products ?? []);
  };
  useEffect(() => {
    if (line) void search({ line: line.id });
    else setProducts([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const choose = async (p: Ranked) => {
    const { fits: _f, why: _w, ...product } = p;
    if (await tap("put", { line: line?.id, product, quantity: line?.quantity ?? 1, wanted: line ? undefined : q.trim() })) onClose();
  };
  return (
    <Sheet onClose={onClose}>
      <h3>{line ? `Zepto's list for ${line.wanted.replace(/ \(.*\)$/, "").toLowerCase()}` : "Add something from Zepto"}</h3>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          if (q.trim().length >= 2) void search({ q: q.trim(), line: line?.id });
        }}
      >
        <input className="input" placeholder={line ? "Search for something else" : "Search Zepto, e.g. bread"} value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search Zepto" autoFocus={!line} />
        <button className="btn sm" style={{ width: "auto" }} disabled={busy !== null || q.trim().length < 2}>
          Search
        </button>
      </form>
      {products === null && <p className="muted">Looking on Zepto…</p>}
      {products?.length === 0 && busy === null && (line || q) && !error && <p className="muted">Zepto has nothing for that near you right now.</p>}
      <div className="stack" style={{ maxHeight: "50vh", overflowY: "auto" }}>
        {products?.map((p) => (
          <button key={p.variantId} className="card flat" style={{ textAlign: "left", opacity: p.inStock ? 1 : 0.5 }} disabled={busy !== null || !p.inStock} onClick={() => choose(p)}>
            <div className="row between">
              <div className="grow stack tight">
                <b>{p.name}</b>
                <span className="small muted">{[p.pack, p.why].filter(Boolean).join(" · ")}</span>
              </div>
              <b>{paiseText(p.pricePaise)}</b>
            </div>
            {line?.variant_id === p.variantId && <span className="small go">In your cart now</span>}
          </button>
        ))}
      </div>
      <ErrorNote error={error} />
    </Sheet>
  );
}

/** Zepto's own bill, and the one button that orders. */
function Bill({ f, quote, itemsPaise, onClose }: { f: HomeFacts; quote: ZeptoQuoteFacts; itemsPaise: number; onClose: () => void }) {
  const { tap, busy, error } = useTap(f.household.id);
  const [q, setQ] = useState(quote);
  const [left, setLeft] = useState(QUOTE_MINUTES * 60);
  useEffect(() => {
    const t = setInterval(() => setLeft(Math.max(0, Math.round(QUOTE_MINUTES * 60 - (Date.now() - Date.parse(q.at)) / 1000))), 1000);
    return () => clearInterval(t);
  }, [q]);
  const again = async () => {
    const r = await tap<{ quote: ZeptoQuoteFacts }>("quote");
    if (r) setQ(r.quote);
  };
  const pay = async () => {
    const r = await tap<{ order_id: string }>("pay");
    if (r) onClose(); // the screen now shows the payment
    else void again();
  };
  const extra = q.total_paise - itemsPaise - q.bill.filter((b) => !/item|sub.?total/i.test(b.label)).reduce((s, b) => s + b.paise, 0);
  return (
    <Sheet onClose={onClose}>
      <h3>Zepto's bill</h3>
      <div className="row between">
        <span>Things Sorted added</span>
        <span>{paiseText(itemsPaise)}</span>
      </div>
      {q.bill
        .filter((b) => !/item|sub.?total/i.test(b.label))
        .map((b) => (
          <div key={b.label} className="row between">
            <span>{b.label}</span>
            <span>{paiseText(b.paise)}</span>
          </div>
        ))}
      {extra > 100 && (
        <div className="row between">
          <span>Other things already in your Zepto cart</span>
          <span>{paiseText(extra)}</span>
        </div>
      )}
      <div className="row between">
        <b>To pay Zepto</b>
        <b>{paiseText(q.total_paise)}</b>
      </div>
      <ErrorNote error={error} />
      {left > 0 ? (
        <>
          <button className="btn" disabled={busy !== null} onClick={pay}>
            {busy === "pay" ? "Placing the order…" : `Pay ${paiseText(q.total_paise)} by UPI`}
          </button>
          <span className="small muted center">
            This places a real Zepto order and shows the UPI payment. The bill holds for {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}. Delivery is to your Zepto address, in minutes.
          </span>
        </>
      ) : (
        <button className="btn secondary" disabled={busy !== null} onClick={again}>
          The bill is 10 minutes old. Get a new one
        </button>
      )}
    </Sheet>
  );
}

/** The order is placed and waits for the UPI payment. Asks Zepto every 4 seconds whether it came. */
function PayNow({ f, order }: { f: HomeFacts; order: ZeptoOrderFacts }) {
  const refresh = useRefreshZepto();
  const [qr, setQr] = useState<string | null>(null);
  useEffect(() => {
    if (order.pay_link) void QRCode.toDataURL(order.pay_link, { margin: 1, width: 440, color: { dark: "#241a12", light: "#ffffff" } }).then(setQr);
  }, [order.pay_link]);
  useEffect(() => {
    const t = setInterval(async () => {
      await zeptoTap(f.household.id, "check", { order: order.id });
      await refresh();
    }, 4000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order.id]);
  return (
    <>
      <div className="card">
        <h3>Pay Zepto {paiseText(order.total_paise)}</h3>
        {order.pay_link ? (
          <>
            <a className="btn" href={order.pay_link} target="_blank" rel="noopener noreferrer">
              Pay with my UPI app
            </a>
            <span className="small muted center">On another phone? Scan this with any UPI app.</span>
            {qr && (
              <div className="pay-qr">
                <img src={qr} alt="QR code to pay Zepto" />
              </div>
            )}
          </>
        ) : (
          <div className="note">Zepto placed the order but didn't send a payment link. Open the Zepto app to pay for it there.</div>
        )}
        <span className="line">Waiting for the payment… this screen changes by itself when Zepto has it.</span>
        <span className="small muted">
          Ordered by {order.placed_by ?? "someone at home"}: {order.items.map((i) => `${i.name}${i.quantity > 1 ? ` ×${i.quantity}` : ""}`).join(", ")}. The money goes straight to Zepto. If nobody pays in 30 minutes, the order is dropped and the things go back to the cart.
        </span>
      </div>
    </>
  );
}

// ---------- The card on Kitchen ----------

// Until ordering has been tried with a real order, the invitation to connect is shown only where
// VITE_ZEPTO is set. The /zepto screen itself always works, and a connected home always sees its cart.
const INVITE = Boolean(import.meta.env.VITE_ZEPTO);

/** Kitchen's order card: connect, or what's in the cart and what it comes to. */
export function ZeptoCard({ f }: { f: HomeFacts }) {
  const { householdId } = useSession();
  const z = useZepto(householdId).data;
  if (!z || (!z.connected && !INVITE)) return null;
  const open = f.list.filter((r) => !r.bought_at).length;
  const waiting = z.order?.status === "awaiting_payment";
  const paid = z.order?.status === "paid" && Date.now() - Date.parse(z.order.paid_at ?? z.order.created_at) < 3 * 3600_000;
  let title: string;
  let line: string;
  if (!z.connected) {
    title = "Order from Zepto";
    line = "Connect your Zepto account and Sorted fills the cart with what's short. You pay Zepto yourself.";
  } else if (z.needs_signin) {
    title = "Zepto needs you to sign in again";
    line = "Tap to sign in and keep ordering.";
  } else if (!z.has_address) {
    title = "Zepto: choose where to deliver";
    line = "One more step before Sorted can fill your cart.";
  } else if (waiting) {
    title = `Pay Zepto ${paiseText(z.order!.total_paise)}`;
    line = "The order is placed and waiting for the UPI payment.";
  } else if (z.lines.length) {
    title = `${z.lines.length} item${z.lines.length === 1 ? "" : "s"} in your Zepto cart, about ${paiseText(lineTotal(z.lines))}`;
    line = "Check it, change brands, then pay. Zepto brings it in minutes.";
  } else if (paid) {
    title = `Paid ${paiseText(z.order!.total_paise)}. Zepto is on the way`;
    line = "Usually about 10 minutes.";
  } else {
    title = "Zepto cart";
    line = open ? `${open} on your list. Sorted adds what tomorrow needs at 7 pm, or build the cart now.` : "Nothing to order right now.";
  }
  return (
    <Link className={`card${waiting ? " pay-due" : ""}`} to="/zepto" style={{ textDecoration: "none", color: "inherit" }}>
      <div className="row between">
        <h3>{title}</h3>
        <span className="go-link">{z.connected ? "Open" : "Connect"}</span>
      </div>
      <span className="line">{line}</span>
    </Link>
  );
}

/** Money: what this home paid Zepto through Sorted, this month and the orders behind it. */
export function GrocerySpend() {
  const { householdId } = useSession();
  const z = useZepto(householdId).data;
  if (!z) return null;
  const month = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(0, 7);
  const inIst = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const mine = z.orders.filter((o) => inIst(o.paid_at ?? o.created_at).startsWith(month));
  if (!z.connected && !z.orders.length)
    return !INVITE ? null : (
      <>
        <div className="section-title">Groceries</div>
        <Link className="card flat" to="/zepto" style={{ textDecoration: "none", color: "inherit" }}>
          <span className="line">Connect Zepto in Kitchen and what you spend on groceries shows here.</span>
        </Link>
      </>
    );
  return (
    <>
      <div className="section-title">Groceries</div>
      <div className="card">
        <span className="small muted">This month on Zepto, through Sorted</span>
        <h3>{paiseText(mine.reduce((s, o) => s + o.total_paise, 0))}</h3>
        <span className="line">{mine.length ? `${mine.length} order${mine.length === 1 ? "" : "s"}` : "No orders yet this month"}</span>
      </div>
      {z.orders.slice(0, 8).map((o) => (
        <div key={o.id} className="card flat">
          <div className="row between">
            <b>{new Date(o.paid_at ?? o.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" })}</b>
            <b>{paiseText(o.total_paise)}</b>
          </div>
          <span className="small muted">
            {o.items.map((i) => i.name).join(", ")} · paid by {o.placed_by ?? "someone at home"}
          </span>
        </div>
      ))}
      <span className="small muted">Paid by UPI straight to Zepto. Orders made in the Zepto app itself aren't counted here.</span>
    </>
  );
}
