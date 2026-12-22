// Ordering from Zepto, drawn to the approved mockups: Connect Zepto (09), the cart Sorted filled (26),
// choose any brand (27), Zepto's bill and paying (28), and paid (29). Sorted fills the home's own
// Zepto cart with what the list is short of; anyone at home can add, remove or swap; Zepto's own
// bill is shown, fees and all; and nothing is ordered until someone holds the Pay button.
// Money goes straight to Zepto.
//
// Where the mockups show more than Zepto's connection can do, the screen says what is true:
// payment is by UPI only, delivery is in minutes (no "by 8 am"), and Zepto does not tell Sorted
// when it delivered, so the last screen says "paid", not "delivered".
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import QRCode from "qrcode";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ConfirmSheet, ErrorNote, Sheet, Spinner, Stepper, flash, useToast } from "../components/ui";
import { rpc, useFacts, useRefreshFacts } from "../lib/data";
import { cartTotalPaise, dayLabel, ist, kindOf, kindsFor, paiseText, parsePack, QUOTE_MINUTES, type HomeFacts, type Ranked, type ZeptoFacts, type ZeptoLine, type ZeptoOrderFacts, type ZeptoQuoteFacts } from "../lib/engines";
import { useSession } from "../lib/session";
import { friendlyError } from "../lib/supabase";
import { useRefreshZepto, useZepto, zeptoTap } from "../lib/zepto";
import { FamilyNav } from "./common";
import { ProductCard, type CardProduct } from "./ProductCard";
import { ingPhoto } from "../components/Plate";
import "./zepto.css";

export const lineTotal = (lines: ZeptoLine[]) => cartTotalPaise(lines.map((l) => ({ variantId: l.variant_id, quantity: l.quantity, pricePaise: l.price_paise })));
const plain = (name: string) => name.replace(/ \(.*\)$/, "");
const clockIst = (at: Date | string) => new Date(at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }).toLowerCase();
const RECENT = 3 * 3600_000;

const svg = (d: ReactNode, size = 20, width = 2) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {d}
  </svg>
);
const IconBack = () => svg(<path d="M15 5l-7 7 7 7" />);
export const IconCheck = ({ size = 18 }: { size?: number }) => svg(<path d="M5 12.5l4.5 4.5L19 7.5" />, size, 2.4);
const IconBin = () => svg(<path d="M5 7h14M10 7V4.5h4V7M7 7l1 12.5h8L17 7M10.5 11v5M13.5 11v5" />, 17, 1.8);
export const IconSearch = () => svg(<><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4 4" /></>, 18, 1.8);

function ZTop({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <div className="zp-top">
      <button className="zp-back" aria-label="Back" onClick={onBack}>
        <IconBack />
      </button>
      <h1>{title}</h1>
    </div>
  );
}

/** The picture of a product, on the mockup's tinted square. */
/**
 * A smaller copy of a Zepto photo, from Zepto's own picture server, so a shelf of 60 doesn't pull
 * 60 full-size photos. Any other address is left as it is.
 */
export function sized(src: string, w: number): string {
  const m = /^(https:\/\/cdn\.zeptonow\.com\/production\/)(?!tr:)(.+)$/.exec(src);
  return m ? `${m[1]}tr:w-${w},ar-1-1,pr-true,f-auto,q-80/${m[2]}` : src;
}

/** A product's photo. With `onOpen`, tapping it opens the product's card. If the smaller copy fails, the full photo is tried. */
export function Thumb({ src, n = 0, lg, onOpen, label }: { src: string | null; n?: number; lg?: boolean; onOpen?: () => void; label?: string }) {
  const [tries, setTries] = useState(0); // 0: the small copy, 1: the full photo, 2: none
  // When Zepto has no photo (or it won't load), Sorted's own cut-out of the thing stands in, if it has one.
  const ours = label ? label.split(/[\s,()]+/).map((w) => ingPhoto(w)).find(Boolean) ?? null : null;
  const img = src && tries < 2 ? <img src={tries === 0 ? sized(src, lg ? 240 : 120) : src} alt="" loading="lazy" decoding="async" onError={() => setTries((t) => (t === 0 && sized(src, lg ? 240 : 120) !== src ? 1 : 2))} /> : ours ? <img src={ours} alt="" className="ours" /> : <i />;
  const cls = `zp-thumb t${n % 5}${lg ? " lg" : ""}`;
  if (!onOpen) return <span className={cls}>{img}</span>;
  return (
    <button
      type="button"
      className={`${cls} tap`}
      aria-label={label ? `${label}: photo and details` : "Photo and details"}
      onClick={(e) => {
        e.stopPropagation();
        e.preventDefault();
        onOpen();
      }}
    >
      {img}
    </button>
  );
}

/** Runs one tap on the server, then refreshes; keeps the error line and the busy state. */
export function useTap(household: string) {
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

type View = { at: "cart" } | { at: "brand"; line: ZeptoLine } | { at: "pay"; quote: ZeptoQuoteFacts } | { at: "address" };

export function Zepto() {
  const { householdId } = useSession();
  const f = useFacts(householdId).data;
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const signin = params.get("zepto");
  const zq = useZepto(householdId, false);
  const z = zq.data;
  const [view, setView] = useState<View>({ at: "cart" });
  const [orderMore, setOrderMore] = useState(false);
  if (!f || !z)
    return (
      <div className="page zp-purple">
        <div className="zp">
          <ZTop title="Zepto" onBack={() => nav("/groceries")} />
          {zq.error ? (
            <>
              <div className="error">{friendlyError(zq.error)}</div>
              <button className="zp-btn" onClick={() => void zq.refetch()}>
                Try again
              </button>
              <button className="zp-btn ghost" onClick={() => nav("/groceries")}>
                Back to Groceries
              </button>
            </>
          ) : (
            <Spinner />
          )}
        </div>
      </div>
    );
  const waiting = z.order?.status === "awaiting_payment" ? z.order : null;
  const paid = z.order?.status === "paid" && Date.now() - Date.parse(z.order.paid_at ?? z.order.created_at) < RECENT ? z.order : null;
  const home = () => nav("/groceries");
  const cart = () => setView({ at: "cart" });
  let body: ReactNode;
  if (!z.connected || z.needs_signin) body = <Connect f={f} z={z} failed={signin === "failed"} onBack={home} onDone={() => setParams({}, { replace: true })} />;
  else if (!z.has_address || view.at === "address") body = <Address f={f} first={!z.has_address} current={z.address_label} onBack={z.has_address ? cart : home} onClose={cart} />;
  // An unpaid order takes the screen only when the cart is empty or the person asked for it:
  // "View cart" with new things in the cart must open the cart.
  else if (waiting && (!z.lines.length || params.get("order") === "waiting")) body = <PayNow f={f} order={waiting} onBack={z.lines.length ? () => setParams({}, { replace: true }) : home} />;
  else if (paid && !z.lines.length && !orderMore) body = <Paid f={f} order={paid} onMore={() => setOrderMore(true)} />;
  else if (view.at === "brand" && z.lines.some((l) => l.id === view.line.id)) body = <Brand f={f} line={z.lines.find((l) => l.id === view.line.id)!} onBack={cart} />;
  else if (view.at === "pay" && z.lines.length) body = <Pay f={f} z={z} quote={view.quote} onBack={cart} />;
  else
    body = (
      <Cart
        f={f}
        z={z}
        onBack={home}
        go={setView}
        note={
          waiting && (
            <button className="zp-banner" style={{ border: 0, textAlign: "left", font: "inherit", cursor: "pointer" }} onClick={() => setParams({ order: "waiting" }, { replace: true })}>
              <b>An earlier order of {paiseText(waiting.total_paise)} is still waiting for payment.</b> Tap to pay it, or to drop it and put its things back in this cart.
            </button>
          )
        }
      />
    );
  // The ordering screens have no bottom bar, as in the mockups: one job, and nothing moving under the thumb.
  const done = Boolean(z.connected && !z.needs_signin && z.has_address && !waiting && paid && !z.lines.length && !orderMore);
  return (
    <div className={`page zp-purple${done ? "" : " zp-nonav"}`}>
      <div className="zp">{body}</div>
      {done && <FamilyNav />}
    </div>
  );
}

// ---------- Connecting (mockup 09) ----------

/**
 * Where Zepto's sign-in should open. From a home-screen app, or from a page opened inside another app
 * (WhatsApp, Instagram), a plain link opens a mini browser whose address is hard to copy and which has
 * to be closed to get back. There the link asks the phone for its real browser instead.
 */
export function signInLink(url: string, nav: { userAgent: string; standalone?: boolean; maxTouchPoints?: number } = navigator, standaloneNow = typeof window !== "undefined" && window.matchMedia?.("(display-mode: standalone)").matches): { href: string; outside: boolean; browser: string } {
  const ua = nav.userAgent.toLowerCase();
  const inApp = /fban|fbav|fb_iab|fbios|instagram|whatsapp|linkedinapp|snapchat|twitter|micromessenger| line\/|; wv\)/.test(ua);
  if (!standaloneNow && !nav.standalone && !inApp) return { href: url, outside: false, browser: "your browser" };
  const ios = /iphone|ipad|ipod/.test(ua) || (ua.includes("macintosh") && (nav.maxTouchPoints ?? 0) > 1);
  if (ios) return { href: `x-safari-${url}`, outside: true, browser: "Safari" };
  if (ua.includes("android")) return { href: `intent://${url.replace(/^https?:\/\//, "")}#Intent;scheme=https;S.browser_fallback_url=${encodeURIComponent(url)};end`, outside: true, browser: "Chrome" };
  return { href: url, outside: false, browser: "your browser" };
}

export function Connect({ f, z, failed, onBack, onDone }: { f: HomeFacts; z: ZeptoFacts; failed: boolean; onBack: () => void; onDone: () => void }) {
  const { tap, busy, error } = useTap(f.household.id);
  const [paste, setPaste] = useState<string | null>(null); // Zepto's sign-in page, when the address has to be pasted back
  const [pasted, setPasted] = useState("");
  const [opened, setOpened] = useState(false); // they have tapped through to Zepto's page
  const [pasteHelp, setPasteHelp] = useState(false);
  const start = async () => {
    const r = await tap<{ url: string; paste: boolean }>("start");
    if (!r) return;
    // The steps come first, on their own screen; Zepto opens when the person taps step 1, not by itself.
    if (r.paste) setPaste(r.url);
    else location.href = r.url;
  };
  const finish = async () => {
    if (await tap("finish", { url: pasted })) onDone();
  };
  const pasteNow = async () => {
    setPasteHelp(false);
    let text = "";
    try {
      text = await navigator.clipboard.readText();
    } catch {
      /* the phone said no: the box below takes it */
    }
    if (/[?&]code=/.test(text) && /[?&]state=/.test(text)) {
      setPasted(text);
      if (await tap("finish", { url: text })) onDone();
    } else setPasteHelp(true);
  };
  if (paste) {
    const link = signInLink(paste);
    // One step on the screen at a time: first open Zepto, then paste. The paste box shows only when the
    // one-tap paste didn't work, so the screen never carries a box and two buttons nobody needs yet.
    return (
      <>
        <ZTop title="Connect Zepto" onBack={() => (opened ? setOpened(false) : setPaste(null))} />
        <p className="zp-sub" style={{ margin: "0 4px" }}>
          Step {opened ? 2 : 1} of 3
        </p>
        {!opened ? (
          <div className="zp-step now">
            <span className="num">1</span>
            <div className="body">
              <strong>Sign in on Zepto</strong>
              <span className="zp-sub">
                {link.outside ? `Zepto's own page opens in ${link.browser}, outside Sorted.` : "Zepto's own page opens in a new tab."} Enter your phone number and the OTP.
              </span>
              <a className="zp-btn" href={link.href} {...(link.outside ? {} : { target: "_blank", rel: "noopener noreferrer" })} onClick={() => setOpened(true)}>
                Open Zepto sign-in
              </a>
            </div>
          </div>
        ) : (
          <div className="zp-step now">
            <span className="num">2</span>
            <div className="body">
              <strong>Copy the page address, then paste it here</strong>
              <span className="zp-sub">After the OTP, Zepto ends on a page that says it can't load. That's expected. Copy that page's address from the top of the browser, come back, and tap below.</span>
              <button className="zp-btn" disabled={busy !== null} onClick={pasteNow}>
                {busy === "finish" ? "Connecting…" : "Paste and connect"}
              </button>
              {!pasteHelp ? (
                <button className="zp-link" style={{ background: "none", border: 0, padding: 0, font: "inherit", cursor: "pointer", textAlign: "left" }} onClick={() => setPasteHelp(true)}>
                  Paste didn't work?
                </button>
              ) : (
                <>
                  <span className="zp-sub">Long-press the box and choose Paste, then tap Connect.</span>
                  <input className="input" placeholder="Paste the address here" value={pasted} onChange={(e) => setPasted(e.target.value)} aria-label="The address from Zepto's sign-in" autoCapitalize="off" autoCorrect="off" />
                  <button className="zp-btn ghost" disabled={busy !== null || pasted.trim().length < 10} onClick={finish}>
                    {busy === "finish" ? "Connecting…" : "Connect"}
                  </button>
                </>
              )}
              <a className="zp-link" href={link.href} {...(link.outside ? {} : { target: "_blank", rel: "noopener noreferrer" })}>
                Open Zepto sign-in again
              </a>
            </div>
          </div>
        )}
        <ErrorNote error={error} />
        <p className="zp-cap">Step 3 is choosing your delivery address. This copy and paste goes away once Zepto adds Sorted to its list of apps.</p>
      </>
    );
  }
  const bullet = (text: string) => (
    <div className="zp-bullet">
      <span className="dot">
        <IconCheck size={14} />
      </span>
      <span>{text}</span>
    </div>
  );
  return (
    <>
      <h2 className="zp-h2" style={{ paddingTop: 8 }}>
        {z.needs_signin ? "Zepto needs you to sign in again" : "Order what's missing in one tap"}
      </h2>
      {failed && <div className="error">Zepto's sign-in didn't finish. Try once more.</div>}
      <div className="zp-card pad" style={{ gap: 14 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <span className="zp-logo">z</span>
          <span>
            <strong style={{ fontSize: 17, fontWeight: 800 }}>Zepto</strong>
            <br />
            <span className="zp-sub">Usually arrives in minutes</span>
          </span>
        </div>
        {bullet("You sign in on Zepto's own page with your phone and OTP")}
        {bullet("Sorted builds the cart from what your menu is missing, in the packs you usually buy")}
        {bullet("You see Zepto's exact bill and pay yourself. Sorted never touches money")}
        {bullet("Disconnect any time, from the Zepto cart")}
      </div>
      <button className="zp-btn" disabled={busy !== null} onClick={start}>
        {busy ? "Opening Zepto…" : z.needs_signin ? "Sign in to Zepto again" : "Connect Zepto"}
      </button>
      <button className="zp-btn ghost" onClick={onBack}>
        Not now, back to my list
      </button>
      <p className="zp-cap">Swiggy Instamart joins when Swiggy opens access</p>
      <ErrorNote error={error} />
    </>
  );
}

export function Address({ f, first, current, onBack, onClose }: { f: HomeFacts; first: boolean; current?: string | null; onBack: () => void; onClose: () => void }) {
  const { tap, busy, error } = useTap(f.household.id);
  const [list, setList] = useState<{ id: string; label: string; line: string }[] | null>(null);
  // One address is chosen (the one in use, else the first), and the button below says which: "Use Home".
  const [sel, setSel] = useState<string | null>(null);
  // A failed ask leaves the list unknown (null), so the card shows "Zepto didn't answer" with a retry.
  const load = () => {
    setList(null);
    void tap<{ addresses: { id: string; label: string; line: string }[] }>("addresses").then((r) => setList(r ? r.addresses ?? [] : null));
  };
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const chosen = list?.find((a) => a.id === sel) ?? list?.find((a) => a.label === current) ?? list?.[0] ?? null;
  return (
    <>
      <ZTop title="Where should Zepto deliver?" onBack={onBack} />
      {first && <div className="zp-banner">Signed in. One more step: pick the address Zepto should bring things to.</div>}
      <div className="zp-card">
        <div className="zp-card-head">
          <span className="zp-lbl">Saved in your Zepto account</span>
          <span className="zp-tag">Zepto</span>
        </div>
        {list === null && !error && <div className="zp-row zp-sub">Asking Zepto for your saved addresses…</div>}
        {error && list === null && (
          <div className="zp-row" style={{ flexDirection: "column", alignItems: "stretch", gap: 10 }}>
            <span className="zp-sub">Zepto didn't answer.</span>
            <button className="zp-btn" disabled={busy !== null} onClick={load}>
              Ask Zepto again
            </button>
          </div>
        )}
        {list?.length === 0 && !error && (
          <div className="zp-row" style={{ flexDirection: "column", alignItems: "stretch", gap: 10 }}>
            <span className="zp-sub">Zepto has no saved address for this number. Add your home address in the Zepto app, then come back and tap below.</span>
            <button className="zp-btn" disabled={busy !== null} onClick={load}>
              I've added it · check again
            </button>
          </div>
        )}
        {list?.map((a) => (
          <button key={a.id} className="zp-row" role="radio" aria-checked={chosen?.id === a.id} disabled={busy !== null} onClick={() => setSel(a.id)}>
            <span className={`zp-radio${chosen?.id === a.id ? " on" : ""}`} aria-hidden="true" />
            <span className="grow">
              <strong>{a.label}</strong>
              {a.line && (
                <>
                  <br />
                  <span className="zp-sub">{a.line}</span>
                </>
              )}
            </span>
          </button>
        ))}
      </div>
      {chosen && (
        <button className="zp-btn" disabled={busy !== null} onClick={async () => (await tap("set_address", { id: chosen.id })) && onClose()}>
          {busy === "set_address" ? "Saving…" : `Use ${chosen.label}`}
        </button>
      )}
      <p className="zp-cap">Prices and stock are for the Zepto store near the address you pick.</p>
      <ErrorNote error={error} />
    </>
  );
}

// ---------- The cart (mockup 26) ----------

/** Why a thing is in the cart, in a few words: "for Saturday's dinner", "running low". */
function reason(f: HomeFacts, l: ZeptoLine): string | null {
  const who = whoAdded(f, l);
  const why = whyHere(f, l);
  // The cook's own ask already says who: no second name beside it.
  return (why?.startsWith("added by") ? why : [who, why].filter(Boolean).join(" · ")) || null;
}

/** Said only when it wasn't the person looking: "added by Sorted", "added by Priya". */
function whoAdded(f: HomeFacts, l: ZeptoLine): string | null {
  const me = f.members?.find((m) => m.id === f.me?.id)?.name;
  if (l.added_by === "Sorted") return "added by Sorted";
  return l.added_by && l.added_by !== me ? `added by ${l.added_by}` : null;
}

function whyHere(f: HomeFacts, l: ZeptoLine): string | null {
  const row = l.list_row ? f.list.find((r) => r.id === l.list_row) : null;
  if (row?.source === "cook") return `added by ${row.added_by ?? "your cook"}`;
  if (row?.for_date) return `for ${dayLabel(row.for_date, ist(new Date()).date)}${row.for_meals[0] ? `'s ${row.for_meals[0]}` : ""}`.replace("for Today", "for today");
  if (row?.status === "low") return "running low";
  const want = plain(l.wanted).toLowerCase();
  return l.product_name.toLowerCase().includes(want) ? null : `for ${want}`;
}

function Cart({ f, z, onBack, go, note }: { f: HomeFacts; z: ZeptoFacts; onBack: () => void; go: (v: View) => void; note?: ReactNode }) {
  const { tap, busy, error, setError } = useTap(f.household.id);
  const toast = useToast();
  const refresh = useRefreshZepto();
  const [q, setQ] = useState("");
  const [card, setCard] = useState<(CardProduct & { add?: Ranked }) | null>(null);
  const [asked, setAsked] = useState("");
  const [found, setFound] = useState<Ranked[] | null>(null);
  const covered = new Set(z.lines.map((l) => l.list_row));
  // What "Add more from your list" would add: open, not already in this cart or an unpaid order, and not
  // a cook's ask still waiting for an OK (the server only fills approved things).
  const uncovered = f.list.filter((r) => !r.bought_at && !covered.has(r.id) && !r.in_cart && !r.ordered && !r.waiting);
  const total = lineTotal(z.lines);
  const bySorted = z.lines.length > 0 && z.lines.every((l) => l.added_by === "Sorted");
  const cook = f.cook?.name ?? null;
  const auto = z.lines.filter((l) => l.added_by === "Sorted");
  // What is in the real Zepto cart besides these lines: left from an earlier cart, or added in the Zepto app.
  const qc = useQueryClient();
  const extras = useQuery({
    queryKey: ["zepto-extras", f.household.id],
    staleTime: 30_000,
    queryFn: async () => {
      const r = await zeptoTap<{ others: NonNullable<ZeptoQuoteFacts["others"]> }>(f.household.id, "extras");
      return r.ok ? r.others : [];
    },
  });
  const others = extras.data ?? [];
  const clearOthers = async (variant?: string) => {
    await tap("clear_others", variant ? { variant } : {});
    await qc.invalidateQueries({ queryKey: ["zepto-extras", f.household.id] });
  };
  const undoFill = async () => {
    const r = await tap<{ removed: number }>("undo_fill");
    if (r) toast.show({ text: `Removed the ${r.removed === 1 ? "one thing" : `${r.removed} things`} Sorted added.` });
  };

  const build = async () => {
    const r = await tap<{ added: number; not_found: string[] }>("build");
    if (!r) return;
    const miss = r.not_found.length ? ` Couldn't find: ${r.not_found.map(plain).join(", ")}.` : "";
    toast.show({ text: r.added ? `Added ${r.added} to your Zepto cart.${miss}` : `Nothing new to add.${miss}` });
  };
  const latest = useRef("");
  const search = async () => {
    const term = q.trim();
    if (term.length < 2 || term === latest.current) return;
    latest.current = term;
    setAsked(term);
    setFound(null);
    const r = await zeptoTap<{ products: Ranked[] }>(f.household.id, "search", { q: term });
    if (latest.current !== term) return; // they typed on; a newer search is on its way
    // The person is choosing, so every pack is shown, cheapest first; things that aren't it go last.
    const all = r.ok ? r.products : [];
    setFound([...all.filter((p) => p.fits).sort((a, b) => a.pricePaise - b.pricePaise), ...all.filter((p) => !p.fits)]);
  };
  // Results come as the person types; there is no Search to press.
  useEffect(() => {
    if (q.trim().length < 2) {
      latest.current = "";
      setAsked("");
      setFound(null);
      return;
    }
    const t = setTimeout(() => void search(), 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);
  const add = async (p: Ranked) => {
    const { fits: _f, why: _w, ...product } = p;
    if (await tap("put", { product: { ...product, why: p.why }, quantity: 1, wanted: asked })) {
      setFound(null);
      setAsked("");
      setQ("");
      toast.show({ text: `Added ${p.name}.` });
    }
  };
  const [changing, setChanging] = useState<string | null>(null); // the one line being changed, dimmed meanwhile
  const setQty = async (l: ZeptoLine, quantity: number) => {
    setChanging(l.id);
    await tap("qty", { line: l.id, quantity });
    setChanging(null);
  };
  const remove = async (l: ZeptoLine) => {
    setChanging(l.id);
    const ok = await tap("remove", { line: l.id });
    setChanging(null);
    if (ok) toast.show({ text: `Removed ${l.product_name}.` });
  };
  const seeBill = async () => {
    const r = await tap<{ quote: ZeptoQuoteFacts }>("quote");
    if (r) go({ at: "pay", quote: r.quote });
  };
  const [askOff, setAskOff] = useState(false);
  const [goingOff, setGoingOff] = useState(false);
  const disconnect = async () => {
    setGoingOff(true);
    // What Sorted added leaves the Zepto cart first, so nothing is left there that Sorted no longer shows.
    await zeptoTap(f.household.id, "empty");
    try {
      await rpc("disconnect_zepto", { p_household: f.household.id });
      await refresh();
      setAskOff(false);
      // Back to Groceries, which is the shopping list again, rather than Zepto's sign-up pitch.
      flash("Zepto is disconnected. Your shopping list stays as it was.");
      onBack();
    } catch (e) {
      setAskOff(false);
      setError(friendlyError(e));
    } finally {
      setGoingOff(false);
    }
  };

  return (
    <>
      <ZTop title="Your Zepto cart" onBack={onBack} />
      {note}
      {others.length > 0 && (
        <div className="zp-others" role="region" aria-label="Left in your Zepto cart">
          <span className="zp-lbl">Left in your Zepto cart from before</span>
          <span className="zp-sub">These are not from this cart, but Zepto will bill for them. Remove what you don't want.</span>
          {others.map((o) => (
            <div key={o.variantId} className="zp-line">
              <span>
                {o.name}
                {o.quantity > 1 ? ` × ${o.quantity}` : ""}
                {o.pack ? ` · ${o.pack}` : ""}
              </span>
              <span style={{ display: "flex", gap: 10, alignItems: "center" }}>
                <b>{o.pricePaise != null ? paiseText(o.pricePaise * o.quantity) : ""}</b>
                <button className="zp-remove" disabled={busy !== null} onClick={() => clearOthers(o.variantId)} aria-label={`Remove ${o.name}`}>
                  Remove
                </button>
              </span>
            </div>
          ))}
          {others.length > 1 && (
            <button className="zp-add" style={{ alignSelf: "flex-start" }} disabled={busy !== null} onClick={() => clearOthers()}>
              Remove all of these
            </button>
          )}
        </div>
      )}
      {auto.length > 0 && (
        <div className="zp-others" role="region" aria-label="Added by Sorted">
          <span className="zp-lbl">Sorted added {auto.length === 1 ? "this" : `these ${auto.length}`}, not you</span>
          <span style={{ fontSize: 14.5, lineHeight: 1.4 }}>
            <b>{auto.map((l) => l.product_name).join(", ")}.</b> Added from your shopping list for tomorrow's food. Remove any one below, or undo them all.
          </span>
          <button className="zp-add" style={{ alignSelf: "flex-start" }} disabled={busy !== null} onClick={undoFill}>
            {busy === "undo_fill" ? "Removing…" : "Undo: remove what Sorted added"}
          </button>
        </div>
      )}
      {z.lines.length > 0 && (
        <div className="zp-banner">
          {bySorted ? (
            <>
              <b>Tomorrow is covered.</b> Sorted checked tomorrow's meals against your list and added what will run short. Zepto brings it in minutes, so pay when someone is home{cook ? `, before ${cook} comes` : ""}.
            </>
          ) : uncovered.length ? (
            <>
              <b>
                {uncovered.length === 1 ? "1 thing" : `${uncovered.length} things`} on your list {uncovered.length === 1 ? "isn't" : "aren't"} in the cart yet.
              </b>{" "}
              Add {uncovered.length === 1 ? "it" : "them"} below, swap any brand, then see Zepto's bill. Zepto brings it in minutes, so pay when someone is home.
            </>
          ) : (
            <>
              <b>Your list is in the cart.</b> Swap any brand, add what's missing, then see Zepto's bill. Zepto brings it in minutes, so pay when someone is home.
            </>
          )}
        </div>
      )}
      <div className="zp-card">
        <div className="zp-card-head">
          <span className="zp-lbl">
            {z.lines.length ? `${bySorted ? "Added by Sorted" : "In your cart"} · ${z.lines.length} item${z.lines.length === 1 ? "" : "s"}` : "Your Zepto cart"}
          </span>
          <span className="zp-tag">Zepto</span>
        </div>
        {z.lines.length === 0 && (
          <div className="zp-row" style={{ flexDirection: "column", alignItems: "stretch", gap: 10 }}>
            <strong style={{ fontSize: 17 }}>{uncovered.length ? "Nothing in the cart yet" : "Nothing here. Your list has nothing to buy."}</strong>
            <span className="zp-sub">Every evening at 7, Sorted adds what tomorrow's food is short of and tells you. {uncovered.length ? "You can also build the cart from your list now." : "Search below, or shop the aisles."}</span>
            {!uncovered.length && (
              <Link className="zp-btn" to="/groceries">
                Shop on Zepto
              </Link>
            )}
          </div>
        )}
        {z.lines.map((l, n) => (
          <div key={l.id} className={`zp-item${changing === l.id ? " busy" : ""}`}>
            <div className="zp-rowwrap">
            <Thumb src={l.image} n={n} label={l.product_name} onOpen={() => setCard({ name: l.product_name, brand: l.brand, pack: l.pack, pricePaise: l.price_paise, image: l.image })} />
            <button className="zp-row" disabled={busy !== null} onClick={() => go({ at: "brand", line: l })} aria-label={`${l.product_name}. Swap the brand or pack`}>
              <span className="grow">
                <strong>{l.product_name}</strong> {l.usual && <span className="zp-badge">You buy this</span>}
                <br />
                <span className="zp-sub">{[l.pack, reason(f, l)].filter(Boolean).join(" · ")}</span>
              </span>
              <span className="zp-right">
                <span className="zp-price">{paiseText(l.price_paise * l.quantity)}</span>
                <span className="zp-swap">Swap</span>
              </span>
            </button>
            </div>
            <div className="zp-ctl">
              <button className="zp-remove" disabled={busy !== null} onClick={() => remove(l)}>
                <IconBin /> Remove
              </button>
              <span className="zp-qty" role="group" aria-label={`How many ${l.product_name}`}>
                {/* At 1, minus takes it out of the cart, as in any shopping app. */}
                <button disabled={busy !== null} onClick={() => (l.quantity <= 1 ? remove(l) : setQty(l, l.quantity - 1))} aria-label={l.quantity <= 1 ? `Remove ${l.product_name}` : "One less"}>
                  −
                </button>
                <b>{l.quantity}</b>
                <button disabled={busy !== null || l.quantity >= 20} onClick={() => setQty(l, l.quantity + 1)} aria-label="One more">
                  +
                </button>
              </span>
            </div>
          </div>
        ))}
      </div>
      {uncovered.length > 0 && (
        <button className={`zp-btn${z.lines.length ? " ghost" : ""}`} disabled={busy !== null} onClick={build}>
          {busy === "build" ? "Looking on Zepto…" : z.lines.length ? `Add ${uncovered.length} more from your list` : "Build cart from my list"}
        </button>
      )}
      <div className="zp-card pad" style={{ gap: 10 }}>
        <form
          className="zp-search"
          onSubmit={(e) => {
            e.preventDefault();
            void search();
          }}
        >
          <IconSearch />
          <input placeholder="Search Zepto" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search Zepto" enterKeyHint="search" />
          <span className="zp-tag">Zepto</span>
        </form>
        {asked && <span className="zp-lbl">{found === null ? `Looking for ${asked} on Zepto…` : found.length ? `${asked} on Zepto now · cheapest first · tap one to add` : `Zepto has no ${asked} near you right now`}</span>}
        {found?.map((p, n) => (
          <div key={p.variantId} className="zp-optwrap">
          <Thumb src={p.image} n={n} label={p.name} onOpen={() => setCard({ ...p, add: p })} />
          <button className="zp-opt" disabled={busy !== null || !p.inStock} onClick={() => add(p)}>
            <span style={{ flex: 1, minWidth: 0 }}>
              <strong>{p.name}</strong> {n === 0 && p.fits && found.filter((x) => x.fits).length > 1 && <span className="zp-badge">Cheapest</span>}
              {p.why === "Bought before" && <span className="zp-badge">You buy this</span>}
              <br />
              <span className="zp-sub">{[p.pack, !p.inStock ? "out of stock" : p.fits ? perUnit(p)?.text : p.why.toLowerCase()].filter(Boolean).join(" · ")}</span>
            </span>
            <span className="zp-price">{paiseText(p.pricePaise)}</span>
          </button>
          </div>
        ))}
      </div>
      <ErrorNote error={error} />
      {z.lines.length > 0 && (
        <>
          <div className="zp-card pad" style={{ gap: 4 }}>
            <div className="zp-between">
              <span style={{ fontSize: 14, fontWeight: 700 }}>Items on Zepto</span>
              <span className="zp-price">{paiseText(total)}</span>
            </div>
            <span className="zp-sub">Before Zepto's delivery and handling fees</span>
          </div>
          {/* Floats over the page, so the bill is one tap away however far down you are. */}
          <div className="zp-float">
            <button className="zp-btn" disabled={busy !== null} onClick={seeBill}>
              {busy === "quote" ? "Asking Zepto for the bill…" : `See Zepto's bill · ${paiseText(total)}`}
            </button>
          </div>
          <p className="zp-cap">Nothing is ordered until you hold the Pay button on the bill.</p>
        </>
      )}
      <p className="zp-cap">
        Delivering to {z.address_label ?? "your Zepto address"}.{" "}
        <button className="zp-link" onClick={() => go({ at: "address" })}>
          Change
        </button>
        <br />
        Connected by {z.connected_by ?? "someone at home"}. Sorted only changes what it added.{" "}
        <button className="zp-link" onClick={() => setAskOff(true)}>
          Disconnect Zepto
        </button>
      </p>
      {askOff && (
        <ConfirmSheet
          title="Disconnect Zepto?"
          body="Sorted takes what it added out of your Zepto cart, then deletes the sign-in. Your shopping list stays as it is, and anyone at home can connect again later."
          yes="Disconnect Zepto"
          no="Keep Zepto connected"
          danger
          busy={goingOff}
          onYes={() => void disconnect()}
          onClose={() => !goingOff && setAskOff(false)}
        />
      )}
      {card && (
        <ProductCard
          p={card}
          onClose={() => setCard(null)}
          action={
            card.add ? (
              <button
                className="zp-add"
                disabled={busy !== null}
                onClick={() => {
                  const p = card.add!;
                  setCard(null);
                  void add(p);
                }}
              >
                Add to cart
              </button>
            ) : undefined
          }
        />
      )}
      {toast.node}
    </>
  );
}

// ---------- Choose any brand (mockup 27) ----------

/** "₹47.5 per 100 g", worked out from the pack. Null when the pack can't be read. */
export function perUnit(p: { pack: string | null; name: string; pricePaise: number }): { text: string; value: number } | null {
  const k = parsePack(p.pack) ?? parsePack(p.name);
  const rs = (n: number) => `₹${n >= 100 ? Math.round(n) : Math.round(n * 10) / 10}`;
  if (k?.grams) return { value: p.pricePaise / k.grams, text: `${rs(p.pricePaise / k.grams)} per 100 g` };
  if (k?.ml) return { value: p.pricePaise / k.ml, text: `${rs(p.pricePaise / k.ml)} per 100 ml` };
  if (k?.count) return { value: p.pricePaise / k.count, text: `${rs(p.pricePaise / k.count / 100)} each` };
  return null;
}
const brandOf = (name: string) => name.trim().split(/\s+/)[0] ?? "";

function Brand({ f, line, onBack }: { f: HomeFacts; line: ZeptoLine; onBack: () => void }) {
  const { tap, busy, error } = useTap(f.household.id);
  const [products, setProducts] = useState<Ranked[] | null>(null);
  const [sel, setSel] = useState(line.variant_id);
  const [always, setAlways] = useState(false);
  const [wasAlways, setWasAlways] = useState(false);
  const [qty, setQty] = useState(line.quantity);
  const [sort, setSort] = useState<"best" | "price" | "per">("best");
  const [under, setUnder] = useState(false);
  const [stock, setStock] = useState(true);
  const [brand, setBrand] = useState("");
  const [pack, setPack] = useState("");
  const [card, setCard] = useState<Ranked | null>(null);
  const want = plain(line.wanted);
  // Chicken, milk, rice…: which kind, in a dropdown. Changing it asks Zepto for that kind instead.
  const kinds = kindsFor(line.item_id);
  const [kind, setKind] = useState(kindOf({ item_id: line.item_id, name: line.wanted })?.key ?? "");
  const lookFor = (k: string) => {
    const chosen = kinds?.kinds.find((x) => x.key === k);
    setProducts(null);
    void tap<{ products: Ranked[]; always: string | null }>("search", chosen && chosen.key !== kindOf({ item_id: line.item_id, name: line.wanted })?.key ? { q: chosen.q } : { line: line.id }).then((r) => {
      setProducts(r?.products ?? []);
      setAlways(r?.always === line.variant_id);
      setWasAlways(r?.always === line.variant_id);
    });
  };
  useEffect(() => {
    lookFor(kind);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const all = useMemo(() => (products ?? []).filter((p) => p.fits || !p.inStock || p.variantId === line.variant_id).filter((p) => !/looks like|different/i.test(p.why) || p.variantId === line.variant_id), [products, line.variant_id]);
  const cap = 10000; // "Under ₹100"
  const shown = useMemo(() => {
    const list = all.filter((p) => (!under || p.pricePaise < cap) && (!stock || p.inStock) && (!brand || brandOf(p.name) === brand) && (!pack || p.pack === pack));
    if (sort === "price") return [...list].sort((a, b) => a.pricePaise - b.pricePaise);
    if (sort === "per") return [...list].sort((a, b) => (perUnit(a)?.value ?? 1e9) - (perUnit(b)?.value ?? 1e9));
    return list;
  }, [all, under, stock, brand, pack, sort]);
  const brands = [...new Set(all.map((p) => brandOf(p.name)))].sort();
  const packs = [...new Set(all.map((p) => p.pack).filter((x): x is string => Boolean(x)))];
  const chosen = all.find((p) => p.variantId === sel) ?? null;
  const row = line.list_row ? f.list.find((r) => r.id === line.list_row) : null;
  const need = row?.for_date ? `${dayLabel(row.for_date, ist(new Date()).date)}${row.for_meals[0] ? `'s ${row.for_meals[0]}` : ""} needs ${want.toLowerCase()}.` : `For ${want.toLowerCase()}.`;
  const filtered = under || brand || pack || !stock;

  const use = async () => {
    if (!chosen) return;
    const { fits: _f, why, ...product } = chosen;
    const more = always !== wasAlways || (always && sel !== line.variant_id) ? { always } : {};
    if (await tap("put", { line: line.id, product: { ...product, why }, quantity: qty, ...more })) onBack();
  };
  const remove = async () => {
    if (await tap("remove", { line: line.id })) onBack();
  };

  return (
    <>
      <ZTop title={want} onBack={onBack} />
      <span className="zp-sub" style={{ fontSize: 13.5 }}>
        {need} Everything Zepto has near you right now:
      </span>
      <label className="zp-sort">
        Sort by
        <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} aria-label="Sort by">
          <option value="best">Best match ▾</option>
          <option value="price">Price: low to high ▾</option>
          <option value="per">Price per 100 g ▾</option>
        </select>
      </label>
      <div className="zp-chips">
        {kinds && (
          <select
            className={`zp-chip${kind ? " on" : ""}`}
            value={kind}
            aria-label={kinds.ask}
            onChange={(e) => {
              setKind(e.target.value);
              setBrand("");
              setPack("");
              lookFor(e.target.value);
            }}
          >
            <option value="">Kind</option>
            {kinds.kinds.map((k) => (
              <option key={k.key} value={k.key}>
                {k.label}
              </option>
            ))}
          </select>
        )}
        <button className={`zp-chip${under ? " on" : ""}`} aria-pressed={under} onClick={() => setUnder(!under)}>
          Under ₹100
        </button>
        <button className={`zp-chip${sort === "per" ? " on" : ""}`} aria-pressed={sort === "per"} onClick={() => setSort(sort === "per" ? "best" : "per")}>
          Price per 100 g
        </button>
        <select className={`zp-chip${brand ? " on" : ""}`} value={brand} onChange={(e) => setBrand(e.target.value)} aria-label="Brand">
          <option value="">Brand</option>
          {brands.map((b) => (
            <option key={b}>{b}</option>
          ))}
        </select>
        <select className={`zp-chip${pack ? " on" : ""}`} value={pack} onChange={(e) => setPack(e.target.value)} aria-label="Pack size">
          <option value="">Pack size</option>
          {packs.map((b) => (
            <option key={b}>{b}</option>
          ))}
        </select>
        <button className={`zp-chip${stock ? " on" : ""}`} aria-pressed={stock} onClick={() => setStock(!stock)}>
          In stock
        </button>
      </div>
      {products === null && !error && <span className="zp-sub">Looking on Zepto…</span>}
      {shown.map((p, n) => {
        const per = perUnit(p);
        const on = p.variantId === sel;
        return (
          <div key={p.variantId} className={`zp-pickwrap${on ? " on" : ""}${p.inStock ? "" : " out"}`}>
          <Thumb src={p.image} n={n} lg label={p.name} onOpen={() => setCard(p)} />
          <button className={`zp-pick${on ? " on" : ""}`} disabled={!p.inStock} aria-pressed={on} onClick={() => setSel(p.variantId)}>
            <span style={{ flex: 1, minWidth: 0 }}>
              <strong style={{ fontSize: 15, fontWeight: 800 }}>{p.name}</strong>
              {p.why === "Bought before" && (
                <>
                  <br />
                  <span className="zp-badge">You buy this</span>
                </>
              )}
              <br />
              <span className="zp-sub">{[p.pack, p.inStock ? per?.text : "out of stock"].filter(Boolean).join(" · ")}</span>
            </span>
            <span className="zp-price">{paiseText(p.pricePaise)}</span>
            <span className={`zp-radio zp-rt${on ? " on" : ""}`}>{on && <IconCheck size={14} />}</span>
          </button>
          </div>
        );
      })}
      {products !== null && all.length === 0 && !error && (
        <div className="zp-card pad zp-empty">
          <strong style={{ fontSize: 16 }}>Zepto has no other {want.toLowerCase()} near you right now</strong>
          <span className="zp-sub">The one in your cart stays as it is.</span>
          <button className="zp-add solid" onClick={onBack}>
            Back to the cart
          </button>
        </div>
      )}
      {products !== null && all.length > 0 && (
        <span className="zp-sub" style={{ padding: "0 4px" }}>
          {shown.length} of {all.length} shown.{" "}
          {filtered && shown.length < all.length && (
            <button
              className="zp-link"
              onClick={() => {
                setUnder(false);
                setBrand("");
                setPack("");
                setStock(false);
              }}
            >
              Clear the filters
            </button>
          )}
        </span>
      )}
      <div className="zp-card pad" style={{ gap: 12 }}>
        <div className="zp-between">
          <span>
            <strong style={{ fontSize: 15, fontWeight: 800 }}>Always buy this brand</strong>
            <br />
            <span className="zp-sub">{always && chosen ? `Sorted will pick ${chosen.name} every time` : `Sorted picks by pack and price each time`}</span>
          </span>
          <button className={`zp-switch${always ? " on" : ""}`} role="switch" aria-checked={always} aria-label="Always buy this brand" onClick={() => setAlways(!always)} />
        </div>
        <div className="zp-rule" />
        <div className="zp-between">
          <strong style={{ fontSize: 15, fontWeight: 800 }}>How many</strong>
          <Stepper value={qty} max={20} onChange={setQty} />
        </div>
      </div>
      <ErrorNote error={error} />
      {/* Nothing changed: the button just goes back, so nobody wonders whether a tap did anything. */}
      {chosen && sel === line.variant_id && qty === line.quantity && always === wasAlways ? (
        <button className="zp-btn" onClick={onBack}>
          Keep {chosen.name} · back to the cart
        </button>
      ) : (
        <button className="zp-btn" disabled={busy !== null || !chosen || !chosen.inStock} onClick={use}>
          {busy === "put" ? "Changing your cart…" : chosen ? `Use ${chosen.name} · ${paiseText(chosen.pricePaise * qty)}` : "Pick one above"}
        </button>
      )}
      {card && (
        <ProductCard
          p={card}
          onClose={() => setCard(null)}
          action={
            <button
              className="zp-add"
              onClick={() => {
                setSel(card.variantId);
                setCard(null);
              }}
            >
              {card.variantId === sel ? "Chosen ✓" : "Choose this"}
            </button>
          }
        />
      )}
      <p className="zp-cap">
        Search Zepto for anything else from the cart's search bar.{" "}
        <button className="zp-link" disabled={busy !== null} onClick={remove}>
          Remove from cart
        </button>
      </p>
    </>
  );
}

// ---------- Zepto's bill, and paying (mockup 28) ----------

/** Nothing is paid without a thumb held on the button for a little over a second. */
function HoldButton({ label, busyLabel, busy, onHeld }: { label: string; busyLabel: string; busy: boolean; onHeld: () => void }) {
  const [holding, setHolding] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stop = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setHolding(false);
  };
  const start = () => {
    if (busy || timer.current) return;
    setHolding(true);
    timer.current = setTimeout(() => {
      stop();
      onHeld();
    }, 1200);
  };
  useEffect(() => stop, []);
  return (
    <button
      className={`zp-btn zp-hold${holding ? " holding" : ""}`}
      disabled={busy}
      onPointerDown={start}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => (e.key === " " || e.key === "Enter") && !e.repeat && start()}
      onKeyUp={stop}
      onBlur={stop}
    >
      <span className="fill" />
      <span className="t">{busy ? busyLabel : label}</span>
    </button>
  );
}

function Pay({ f, z, quote, onBack }: { f: HomeFacts; z: ZeptoFacts; quote: ZeptoQuoteFacts; onBack: () => void }) {
  const { tap, busy, error } = useTap(f.household.id);
  const [q, setQ] = useState(quote);
  const [left, setLeft] = useState(QUOTE_MINUTES * 60);
  useEffect(() => {
    const tick = () => setLeft(Math.max(0, Math.round(QUOTE_MINUTES * 60 - (Date.now() - Date.parse(q.at)) / 1000)));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [q]);
  const again = async () => {
    const r = await tap<{ quote: ZeptoQuoteFacts }>("quote");
    if (r) setQ(r.quote);
  };
  const pay = async () => {
    const r = await tap<{ order_id: string }>("pay");
    if (!r) void again(); // on success the screen moves to the payment by itself
  };
  const clearOthers = async (variant?: string) => {
    if (await tap("clear_others", variant ? { variant } : {})) await again();
  };
  const items = lineTotal(z.lines);
  const fees = q.bill.filter((b) => !/item|sub.?total/i.test(b.label));
  // What is in the real Zepto cart besides this order, by name. Whatever part of Zepto's total is
  // still unexplained after that is shown as a difference, never guessed at.
  const others = q.others ?? [];
  const othersPaise = others.reduce((s, o) => s + (o.pricePaise ?? 0) * o.quantity, 0);
  const extra = q.total_paise - items - fees.reduce((s, b) => s + b.paise, 0) - othersPaise;
  const until = clockIst(new Date(Date.parse(q.at) + QUOTE_MINUTES * 60_000));
  return (
    <>
      <ZTop title="Pay Zepto" onBack={onBack} />
      <div className="zp-card pad">
        <span className="zp-lbl">Zepto's bill</span>
        <div className="zp-line">
          <span>
            {z.lines.length} item{z.lines.length === 1 ? "" : "s"}
          </span>
          <b>{paiseText(items)}</b>
        </div>
        {fees.map((b) => (
          <div key={b.label} className="zp-line">
            <span>{b.label}</span>
            <b>{b.paise === 0 ? "Free" : paiseText(b.paise)}</b>
          </div>
        ))}
        {others.length > 0 && (
          <div className="zp-others">
            <span className="zp-lbl">Also in your Zepto cart, not from this order</span>
            {others.map((o) => (
              <div key={o.variantId} className="zp-line">
                <span>
                  {o.name}
                  {o.quantity > 1 ? ` × ${o.quantity}` : ""}
                  {o.pack ? ` · ${o.pack}` : ""}
                </span>
                <span style={{ display: "flex", gap: 10, alignItems: "center" }}>
                  <b>{o.pricePaise != null ? paiseText(o.pricePaise * o.quantity) : ""}</b>
                  <button className="zp-remove" disabled={busy !== null} onClick={() => clearOthers(o.variantId)} aria-label={`Remove ${o.name}`}>
                    Remove
                  </button>
                </span>
              </div>
            ))}
            {others.length > 1 && (
              <button className="zp-add" style={{ alignSelf: "flex-start" }} disabled={busy !== null} onClick={() => clearOthers()}>
                {busy === "clear_others" ? "Removing…" : "Remove all of these"}
              </button>
            )}
          </div>
        )}
        {Math.abs(extra) > 100 && (
          <div className="zp-line">
            <span>{others.length ? "Zepto's price for those other things" : extra > 0 ? "Zepto's bill is higher than the prices above" : "Zepto's bill is lower than the prices above"}</span>
            <b>{extra > 0 ? paiseText(extra) : `−${paiseText(-extra)}`}</b>
          </div>
        )}
        <div className="zp-rule" />
        <div className="zp-total">
          <span className="l">To pay</span>
          <span className="n">{paiseText(q.total_paise)}</span>
        </div>
        <span className="zp-sub" style={{ fontSize: 12.5 }}>
          {left > 0 ? `Price held until ${until}` : "This price is more than 10 minutes old"} · arrives in minutes once you pay
        </span>
      </div>
      <div className="zp-card">
        <div className="zp-card-head">
          <span className="zp-lbl">Pay with</span>
        </div>
        <div className="zp-row" style={{ gap: 14, padding: "13px 18px" }}>
          <span className="zp-radio on" />
          <span className="grow">
            <strong>UPI app or QR</strong>
            <br />
            <span className="zp-sub">GPay, PhonePe or any UPI app</span>
          </span>
        </div>
        <div className="zp-row zp-sub" style={{ padding: "11px 18px" }}>
          Through Sorted, Zepto takes UPI only. For card, Zepto Cash or cash on delivery, order from the Zepto app.
        </div>
      </div>
      <ErrorNote error={error} />
      {/* Pay floats over the page: no scrolling down to reach it. */}
      <div className="zp-float">
        {left > 0 ? (
          <>
            <HoldButton label={`Hold to pay ${paiseText(q.total_paise)}`} busyLabel={busy === "pay" ? "Placing the order…" : "Asking Zepto…"} busy={busy !== null} onHeld={pay} />
            <span className="zp-cap zp-holdhint">Keep your finger on it until it fills. Lift to stop.</span>
          </>
        ) : (
          <button className="zp-btn" disabled={busy !== null} onClick={again}>
            {busy ? "Asking Zepto…" : "Get Zepto's bill again"}
          </button>
        )}
      </div>
      <p className="zp-cap">Money goes from you straight to Zepto.</p>
    </>
  );
}

/** The order is placed and waits for the UPI payment. Asks Zepto every 4 seconds whether it came. */
function PayNow({ f, order, onBack }: { f: HomeFacts; order: ZeptoOrderFacts; onBack: () => void }) {
  const refresh = useRefreshZepto();
  const [qr, setQr] = useState<string | null>(null);
  const [dropping, setDropping] = useState(false);
  const drop = async () => {
    setDropping(true);
    await zeptoTap(f.household.id, "drop", { order: order.id });
    await refresh();
    setDropping(false);
  };
  useEffect(() => {
    if (order.pay_link) void QRCode.toDataURL(order.pay_link, { margin: 1, width: 440, color: { dark: "#1c1a16", light: "#ffffff" } }).then(setQr);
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
      <ZTop title="Pay Zepto" onBack={onBack} />
      <div className="zp-card pad">
        <span className="zp-lbl">Waiting for your payment</span>
        <div className="zp-total">
          <span className="l">To pay</span>
          <span className="n">{paiseText(order.total_paise)}</span>
        </div>
        <span className="zp-sub" style={{ fontSize: 12.5 }}>
          Ordered by {order.placed_by ?? "someone at home"} · {order.items.length} item{order.items.length === 1 ? "" : "s"} · this screen changes by itself when Zepto has the money
        </span>
      </div>
      {order.pay_link ? (
        <>
          {/* A upi: link hands over to the UPI app by itself; opening it in a new tab leaves an empty page to close. */}
          <a className="zp-btn" href={order.pay_link} {...(/^upi:/i.test(order.pay_link) ? {} : { target: "_blank", rel: "noopener noreferrer" })}>
            Pay with my UPI app
          </a>
          {qr && (
            <div className="zp-card pad" style={{ alignItems: "center", gap: 10 }}>
              <span className="zp-lbl">Or scan with any UPI app</span>
              <img src={qr} alt="QR code to pay Zepto" style={{ width: 220, height: 220, display: "block" }} />
            </div>
          )}
        </>
      ) : (
        <div className="zp-banner">Zepto placed the order but didn't send a payment link. Open the Zepto app to pay for it there.</div>
      )}
      <button className="zp-btn ghost" disabled={dropping} onClick={drop}>
        {dropping ? "Putting it back…" : "Not paying now · back to cart"}
      </button>
      <p className="zp-cap">Money goes from you straight to Zepto. If nobody pays in 30 minutes, the order is dropped and the things go back to the cart. Once you drop an order, don't pay its old link.</p>
    </>
  );
}

// ---------- Paid (mockup 29) ----------

function Paid({ f, order, onMore }: { f: HomeFacts; order: ZeptoOrderFacts; onMore: () => void }) {
  const refreshFacts = useRefreshFacts();
  const toast = useToast();
  const [help, setHelp] = useState(false);
  const [back, setBack] = useState<Set<string>>(new Set());
  const at = order.paid_at ?? order.created_at;
  const day = new Date(at).toLocaleDateString("en-IN", { weekday: "long", timeZone: "Asia/Kolkata" });
  const putBack = async (row: string) => {
    try {
      await rpc("unmark_bought", { p_row: row });
      setBack(new Set([...back, row]));
      await refreshFacts();
      toast.show({ text: "It's back on your shopping list." });
    } catch (e) {
      toast.show({ text: friendlyError(e) });
    }
  };
  return (
    <>
      <div className="zp-banner done" style={{ marginTop: 8 }}>
        <span className="zp-tick">
          <IconCheck size={22} />
        </span>
        <span>
          <strong style={{ fontSize: 16.5, fontWeight: 800 }}>
            Paid Zepto {paiseText(order.total_paise)} at {clockIst(at)}
          </strong>
          <br />
          <span className="zp-sub">Zepto usually arrives in about 10 minutes</span>
        </span>
      </div>
      <h2 className="zp-h2">Ticked off your list</h2>
      <div className="zp-card">
        <div className="zp-card-head">
          <span className="zp-lbl">
            {day} · {order.items.length} item{order.items.length === 1 ? "" : "s"} · {paiseText(order.total_paise)}
          </span>
        </div>
        {order.items.map((i, n) => (
          <div key={n} className="zp-tickrow">
            <IconCheck />
            <b>{plain(i.wanted || i.name)}</b>
            <span className="zp-sub">{`${i.pack ?? ""}${i.quantity > 1 ? ` × ${i.quantity}` : ""}`}</span>
          </div>
        ))}
      </div>
      <Link className="zp-btn" to="/groceries">
        Back to Groceries
      </Link>
      <button className="zp-btn ghost" onClick={() => setHelp(true)}>
        Something missing or damaged?
      </button>
      <p className="zp-cap">
        Paid by {order.placed_by ?? "someone at home"}, straight to Zepto.{" "}
        <button className="zp-link" onClick={onMore}>
          Order something else
        </button>
      </p>
      {help && (
        <Sheet onClose={() => setHelp(false)}>
          <h3>Something missing or damaged?</h3>
          <span className="line">For a refund, tell Zepto: open the Zepto app, then Orders, then Help on this order. Zepto holds the money, so only Zepto can return it.</span>
          <span className="small muted">Still need it? Put it back on your shopping list:</span>
          {order.items.map((i, n) => (
            <div key={n} className="row between">
              <span>{plain(i.wanted || i.name)}</span>
              {i.list_row && !back.has(i.list_row) ? (
                <button className="btn sm secondary" onClick={() => putBack(i.list_row!)}>
                  Put back on list
                </button>
              ) : (
                <span className="small muted">{i.list_row ? "On your list" : "Added from search"}</span>
              )}
            </div>
          ))}
        </Sheet>
      )}
      {toast.node}
    </>
  );
}

// ---------- The card on Kitchen ----------

// Every home is offered Zepto ordering, in Kitchen and on the shopping list. Setting VITE_ZEPTO=0
// at build time hides the offer again (a connected home still sees its cart).
const INVITE = import.meta.env.VITE_ZEPTO !== "0";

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
    title = "Shop on Zepto";
    line = open ? `${open} on your list. Sorted adds what tomorrow needs at 7 pm, or shop now in Groceries.` : "Search anything, see every pack and price, pay Zepto yourself.";
  }
  return (
    <Link className={`card link-card${waiting ? " pay-due" : ""}`} to={waiting || z.lines.length || !z.connected || z.needs_signin ? "/zepto" : "/groceries"}>
      <div className="row" style={{ alignItems: "flex-start" }}>
        <span className="zp-logo sm" aria-hidden="true">
          z
        </span>
        <span className="grow stack tight">
          <h3>{title}</h3>
          <span className="line">{line}</span>
        </span>
        <span className="go-link" style={{ marginTop: 2 }}>
          {z.connected ? "Open" : "Connect"}
        </span>
      </div>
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
        <Link className="card flat" to="/groceries" style={{ textDecoration: "none", color: "inherit" }}>
          <span className="line">Connect Zepto in Groceries and what you spend there shows here.</span>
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
