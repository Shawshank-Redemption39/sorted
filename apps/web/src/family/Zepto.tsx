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
import { flash } from "../components/Flash";
import { ConfirmSheet, ErrorNote, Sheet, Spinner, Stepper, useToast } from "../components/ui";
import { rpc, useCatalog, useFacts, useRefreshFacts, useRefreshKitchen } from "../lib/data";
import { billLines, cartTotalPaise, dayLabel, deliveryFee, ist, isItemTotal, kindOf, kindOfProduct, kindsFor, nameWithKind, paidThisWeek, paiseText, parsePack, QUOTE_MINUTES, rankProducts, ratingScore, ratingText, usualKey, zeptoQuery, type HomeFacts, type Ranked, type ZeptoFacts, type ZeptoLine, type ZeptoOrderFacts, type ZeptoQuoteFacts } from "../lib/engines";
import { goBack, useBackCloses } from "../lib/back";
import { Unfolds, useFlood } from "../lib/motion";
import { useSession } from "../lib/session";
import { friendlyError } from "../lib/supabase";
import { lineProduct, useCartEdits, type EditProduct } from "../lib/cartEdits";
import { asQuery, fetchAhead, forgetShelves, heldProducts, shelfQuery, useRefreshZepto, useZepto, zeptoTap } from "../lib/zepto";
import { useFoodBudget } from "../lib/food";
import { DeliveryHelp, type Extra } from "./DeliveryHelp";
import { ProductCard, type CardProduct } from "./ProductCard";
import { Ing, ingKey, ingPhoto } from "../components/Plate";
import { Dock } from "../components/Cutout";
import { BagMark, ZeptoBag } from "./ZeptoBag";
import "./shop.css";

const lineTotal = (lines: ZeptoLine[]) => cartTotalPaise(lines.map((l) => ({ variantId: l.variant_id, quantity: l.quantity, pricePaise: l.price_paise })));
const plain = (name: string) => name.replace(/ \(.*\)$/, "");
const clockIst = (at: Date | string) => new Date(at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }).toLowerCase();
/** Paid less than three hours ago: Zepto may still be on the way. */
export const paidLately = (o: ZeptoOrderFacts | null) => (o?.status === "paid" && Date.now() - Date.parse(o.paid_at ?? o.created_at) < 3 * 3600_000 ? o : null);

const svg = (d: ReactNode, size = 20, width = 2) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {d}
  </svg>
);
const IconBack = () => svg(<path d="M15 5l-7 7 7 7" />);
const IconCheck = ({ size = 18 }: { size?: number }) => svg(<path d="M5 12.5l4.5 4.5L19 7.5" />, size, 2.4);
const IconSearch = () => svg(<><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4 4" /></>, 18, 1.8);

/** The round orange back button at the top of a Zepto screen, and the screen's title if it has one. */
function ZTop({ title, onBack, label = "Back" }: { title?: string; onBack: () => void; label?: string }) {
  return (
    <div className="zp-top">
      <button className="back" aria-label={label} onClick={onBack}>
        <IconBack />
      </button>
      {title && <h1>{title}</h1>}
    </div>
  );
}

// Made from it, or only smelling of it: onion powder is not an onion, and lemon dishwash is not a lemon.
const MADE = /^(powder|paste|puree|sauce|ketchup|pickle|chips|wafers|juice|soup|masala|oil|bread|noodles|pasta|flakes|fried|dried|biscuits?|cookies|cake|namkeen|tea|syrup|candy|jam|vinegar|dishwash|cleaner|detergent|soap|shampoo|gel|spray|liquid|freshener)$/i;
/** The words of a name to look for a picture by, the whole name first. */
const pictureWords = (name: string): string[] => {
  const words = name.split(/[\s,()]+/);
  return [name, ...(words.some((w) => MADE.test(w)) ? words.filter((w) => MADE.test(w)) : words)];
};
/** Sorted's own cut-out for any word of a name ("Tomato Hybrid" is tomato), if it has one. */
export function cutoutOf(...names: (string | null | undefined)[]): string | null {
  for (const n of names) {
    if (!n) continue;
    for (const w of pictureWords(n)) {
      const k = ingKey(w);
      if (k) return k;
    }
  }
  return null;
}

/** The cut-out of a product: Sorted's own dish of the thing when it is produce Sorted has a picture
 *  of, else Zepto's photo on a round white dish. Tapping it opens the product's card. */
const PRODUCE = new Set(["potato", "onion", "tomato", "coriander_leaves", "green_chilli", "ginger", "garlic", "lemon", "spinach", "carrot", "capsicum", "green_peas"]);
export function produceOf(...names: (string | null | undefined)[]): string | null {
  for (const n of names) {
    if (!n) continue;
    for (const w of pictureWords(n)) {
      const k = ingKey(w);
      if (k && PRODUCE.has(k)) return k;
    }
  }
  return null;
}
function CutOut({ itemId, name, image, n, onOpen }: { itemId: string | null; name: string; image: string | null; n: number; onOpen?: () => void }) {
  const k = produceOf(itemId, name);
  if (!k) return <Thumb src={image} n={n} lg label={name} onOpen={onOpen} />;
  if (!onOpen)
    return (
      <span className="pic">
        <Ing id={k} name={name} size={92} />
      </span>
    );
  return (
    <button type="button" className="pic" aria-label={`${name}: photo and details`} onClick={onOpen}>
      <Ing id={k} name={name} size={92} />
    </button>
  );
}

/** The hero of a Zepto moment: the kraft bag, a small label, the total in big white numbers, what it is made of. */
function Hero({ label, total, sub, size = 150 }: { label: ReactNode; total?: string; sub?: ReactNode; size?: number }) {
  return (
    <div className="zhero">
      <ZeptoBag size={size} />
      <h1>{label}</h1>
      {total && <div className="n">{total}</div>}
      {sub && <p className="s">{sub}</p>}
    </div>
  );
}

/**
 * A smaller copy of a Zepto photo, from Zepto's own picture server, so a shelf of 60 doesn't pull
 * 60 full-size photos. Any other address is left as it is.
 */
export function sized(src: string, w: number): string {
  const m = /^(https:\/\/cdn\.zeptonow\.com\/production\/)(?!tr:)(.+)$/.exec(src);
  return m ? `${m[1]}tr:w-${w},ar-1-1,pr-true,f-auto,q-80/${m[2]}` : src;
}

/** A product's photo. With `onOpen`, tapping it opens the product's card. If the smaller copy fails, the full photo is tried,
 *  then Sorted's own cut-out of the thing (of `item`, or read from its name). */
export function Thumb({ src, item, n = 0, lg, onOpen, label }: { src: string | null; item?: string | null; n?: number; lg?: boolean; onOpen?: () => void; label?: string }) {
  const [broken, setBroken] = useState<Record<string, true>>({});
  const now = src ? [sized(src, lg ? 240 : 120), src].find((s) => !broken[s]) : undefined;
  const ours = now ? null : ((item && ingPhoto(item)) || (label ? pictureWords(label).map((w) => ingPhoto(w)).find(Boolean) : null)) ?? null;
  const img = now ? <img src={now} alt="" loading="lazy" decoding="async" onError={() => setBroken((b) => ({ ...b, [now]: true }))} /> : ours ? <img src={ours} alt="" className="ours" /> : <i />;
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
  const tap = async <T,>(action: string, more: Record<string, unknown> = {}, refused?: (why: string, code?: string) => void): Promise<T | null> => {
    setBusy(action);
    setError(null);
    const r = await zeptoTap<T>(household, action, more);
    await refresh();
    setBusy(null);
    if (!r.ok) {
      setError(r.error);
      refused?.(r.error, r.code);
      return null;
    }
    return r;
  };
  return { tap, busy, error, setError };
}

/** Asks once, then takes what Sorted added out of the Zepto cart and forgets the sign-in. */
export function DisconnectSheet({ household, onClose, onDone }: { household: string; onClose: () => void; onDone: () => void }) {
  const refresh = useRefreshZepto();
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    // What Sorted added leaves the Zepto cart first, so nothing is left there that Sorted no longer shows.
    await zeptoTap(household, "empty");
    try {
      await rpc("disconnect_zepto", { p_household: household });
      await refresh();
      flash("Zepto is disconnected. Your shopping list stays as it was.");
      onClose();
      onDone();
    } catch (e) {
      flash(friendlyError(e));
      onClose();
    }
  };
  return (
    <ConfirmSheet
      title="Disconnect Zepto?"
      body="Sorted takes what it added out of your Zepto cart, then deletes the sign-in. Your shopping list stays as it is, and anyone at home can connect again later."
      yes="Disconnect Zepto"
      no="Keep Zepto connected"
      danger
      busy={busy}
      onYes={() => void go()}
      onClose={() => !busy && onClose()}
    />
  );
}

/** When this phone last held Pay and Zepto gave no clear answer, for each home. */
const unsureAt = new Map<string, number>();

type View = { at: "cart" } | { at: "brand"; line: ZeptoLine } | { at: "pay"; quote: ZeptoQuoteFacts } | { at: "address" };

export function Zepto() {
  const { householdId } = useSession();
  const f = useFacts(householdId).data;
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const signin = params.get("zepto");
  const zq = useZepto(householdId, false);
  const page = useRef<HTMLDivElement>(null);
  useFlood(page);
  const z = zq.data;
  const [view, setView] = useState<View>({ at: "cart" });
  const [orderMore, setOrderMore] = useState(false);
  const [justIn, setJustIn] = useState(false); // connecting Zepto right now: it ends on "You're all set"
  const [owed, setOwed] = useState(""); // they held Pay, and this earlier order is still to be paid
  const home = () => goBack(nav, "/");
  const cart = () => setView({ at: "cart" });
  // Came from "Order 3 things": the bill is the next thing to see, so it is asked for at once. The cart
  // is one step back from it, for a different brand or one thing less.
  const straight = params.has("bill");
  const [billing, setBilling] = useState(straight);
  const asking = useRef(false);
  const canBill = Boolean(z?.connected && !z.needs_signin && z.has_address && z.lines.length);
  const ready = Boolean(f && z);
  useEffect(() => {
    if (!straight || !ready || !householdId || asking.current) return;
    asking.current = true;
    setParams({}, { replace: true });
    if (!canBill) return setBilling(false);
    void zeptoTap<{ quote: ZeptoQuoteFacts }>(householdId, "quote").then((r) => {
      if (r.ok) setView({ at: "pay", quote: r.quote });
      else flash(r.error);
      setBilling(false);
    });
  }, [straight, ready, canBill, householdId, setParams]);
  // Swap, the bill and the address open inside this page: the phone's back returns to the cart.
  useBackCloses(cart, view.at !== "cart" && Boolean(z?.lines.length || view.at === "address"));
  if (!f || !z)
    return (
      <div className="page zp-purple" ref={page}>
        <div className="zp">
          <ZTop onBack={home} label="Back" />
          <Hero label="Zepto" />
          {zq.error ? (
            <>
              <div className="error">{friendlyError(zq.error)}</div>
              <Dock>
                <button className="btn white" onClick={() => void zq.refetch()}>
                  Try again
                </button>
                <button className="btn ghost" onClick={home}>
                  Back
                </button>
              </Dock>
            </>
          ) : (
            <Spinner />
          )}
        </div>
      </div>
    );
  if (billing)
    return (
      <div className="page zp-purple" ref={page}>
        <div className="zp">
          <ZTop onBack={() => setBilling(false)} label="Back" />
          <Hero label="Getting the bill…" sub="Zepto adds its fees, then you see one total." />
        </div>
      </div>
    );
  const waiting = z.order?.status === "awaiting_payment" ? z.order : null;
  const paid = paidLately(z.order);
  let body: ReactNode;
  if (!z.connected || z.needs_signin) body = <Connect f={f} z={z} failed={signin === "failed"} onBack={home} onTry={() => setJustIn(true)} onDone={() => setParams({}, { replace: true })} />;
  else if (!z.has_address || view.at === "address") body = <Address f={f} first={!z.has_address} onBack={z.has_address ? cart : home} onTry={z.has_address ? undefined : () => setJustIn(true)} onClose={cart} />;
  // Continue goes back to where connecting was started, or to the cart when something is waiting in it.
  else if (justIn)
    body = (
      <AllSet z={z} onContinue={() => (z.lines.length || waiting ? setJustIn(false) : home())}>
        {!z.lines.length && !waiting && (
          <button className="zp-btn ghost" onClick={() => nav("/groceries", { replace: true })}>
            Go to Groceries
          </button>
        )}
      </AllSet>
    );
  // An unpaid order takes the screen only when the cart is empty or the person asked for it:
  // "View cart" with new things in the cart must open the cart.
  else if (waiting && (!z.lines.length || owed === waiting.id || params.get("order") === "waiting"))
    body = <PayNow f={f} order={waiting} onBack={z.lines.length ? () => (setOwed(""), setParams({}, { replace: true })) : home} />;
  else if (paid && !z.lines.length && !orderMore) body = <Paid f={f} order={paid} onMore={() => setOrderMore(true)} />;
  else if (view.at === "brand" && z.lines.some((l) => l.id === view.line.id)) body = <Brand key={view.line.id} f={f} z={z} line={z.lines.find((l) => l.id === view.line.id)!} onBack={cart} />;
  else if (view.at === "pay" && z.lines.length) body = <Pay f={f} z={z} quote={view.quote} onBack={cart} onOwed={(id) => (cart(), setOwed(id))} />;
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
    <div ref={page} className={`page zp-purple${done ? "" : " zp-nonav"}`}>
      <div className="zp">{body}</div>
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

// ---------- The guide ----------
// A 25-second film of the whole connect, as it looks on an iPhone. It opens by itself the first
// time someone not yet connected lands here; after that it is a small card they can tap. The
// film loads only when it is opened, so this screen stays as light as before.
const GUIDE_SEEN = "sorted-zepto-guide-seen";
const GUIDE_COPY_AT = 12.4; // where "copy the address" starts
const guideFile = (name: string) => `${import.meta.env.BASE_URL}${name}`;
function seenGuide(): boolean {
  try {
    return localStorage.getItem(GUIDE_SEEN) === "1";
  } catch {
    return true; // a phone that can't remember never gets the popup twice
  }
}

function GuideFilm({ from, onClose, action }: { from: number; onClose: () => void; action?: ReactNode }) {
  return (
    <div className="zp-guide" role="dialog" aria-label="How connecting Zepto works" onClick={onClose}>
      <button className="zp-guide-x" aria-label="Close" onClick={onClose}>
        ✕
      </button>
      <video
        src={guideFile("zepto-guide.mp4")}
        poster={guideFile("zepto-guide.jpg")}
        autoPlay
        muted
        playsInline
        controls
        onClick={(e) => e.stopPropagation()}
        onLoadedMetadata={(e) => {
          if (from > 0) e.currentTarget.currentTime = from;
        }}
      />
      <div onClick={(e) => e.stopPropagation()} style={{ width: "100%" }}>
        {action ?? (
          <button className="zp-btn" onClick={onClose}>
            Got it
          </button>
        )}
      </div>
    </div>
  );
}

function GuideCard({ onOpen }: { onOpen: () => void }) {
  return (
    <button className="zp-guide-card" onClick={onOpen}>
      <span className="thumb" style={{ backgroundImage: `url(${guideFile("zepto-guide.jpg")})` }}>
        <span className="play">▶</span>
      </span>
      <span>
        <strong>See how it works</strong>
        <span className="zp-sub">25 seconds. It looks tricky, but it's a few simple taps.</span>
      </span>
    </button>
  );
}

// ---------- A sign-in left halfway ----------
// The phone may reload Sorted while the person is on Zepto's page. The step they were on is kept, so they
// come back to it: starting again would cancel the sign-in whose address they have just copied. The server
// takes an address for 10 minutes, so it is kept no longer than that.
const SIGNIN = "sorted-zepto-signin";
const SIGNIN_MS = 10 * 60_000;
type SignInStep = { household: string; url: string; opened: boolean; at: number };
export function keptSignIn(household: string): SignInStep | null {
  try {
    const s = JSON.parse(localStorage.getItem(SIGNIN) ?? "null") as SignInStep | null;
    return s && s.household === household && Date.now() - s.at < SIGNIN_MS ? s : null;
  } catch {
    return null;
  }
}
function keepSignIn(s: SignInStep | null) {
  try {
    if (s) localStorage.setItem(SIGNIN, JSON.stringify(s));
    else localStorage.removeItem(SIGNIN);
  } catch {
    /* a phone that can't remember starts again after a reload */
  }
}

const Bullet = ({ children }: { children: ReactNode }) => (
  <div className="zp-bullet">
    <span className="dot">
      <IconCheck size={14} />
    </span>
    <span>{children}</span>
  </div>
);

export function Connect({ f, z, failed, onBack, onTry, onDone }: { f: HomeFacts; z: ZeptoFacts; failed: boolean; onBack: () => void; onTry: () => void; onDone: () => void }) {
  const { tap, busy, error } = useTap(f.household.id);
  // The sign-in under way, when the address has to be pasted back: Zepto's page, and whether they have
  // tapped through to it. Every change is kept on the phone too.
  const [signIn, setSignInNow] = useState<SignInStep | null>(() => keptSignIn(f.household.id));
  const setSignIn = (s: SignInStep | null) => {
    keepSignIn(s);
    setSignInNow(s);
  };
  const [pasted, setPasted] = useState("");
  const [pasteHelp, setPasteHelp] = useState(false);
  // The guide: null is closed, a number is the second it plays from. First visit: it opens by itself.
  const [guide, setGuide] = useState<number | null>(() => (seenGuide() || z.needs_signin || signIn ? null : 0));
  // This sign-in can't be finished any more (too old, or already used): back to the Connect button the words name.
  useEffect(() => {
    if (error?.includes("Tap Connect Zepto")) setSignIn(null);
  }, [error]);
  const closeGuide = () => {
    try {
      localStorage.setItem(GUIDE_SEEN, "1");
    } catch {
      /* it just opens again next time */
    }
    setGuide(null);
  };
  const start = async () => {
    const r = await tap<{ url: string; paste: boolean }>("start");
    if (!r) return;
    // The steps come first, on their own screen; Zepto opens when the person taps step 1, not by itself.
    if (r.paste) setSignIn({ household: f.household.id, url: r.url, opened: false, at: Date.now() });
    else location.href = r.url;
  };
  const done = () => {
    keepSignIn(null);
    onDone();
  };
  const finish = async () => {
    onTry();
    if (await tap("finish", { url: pasted })) done();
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
      onTry();
      if (await tap("finish", { url: text })) done();
    } else setPasteHelp(true);
  };
  if (signIn) {
    const { opened } = signIn;
    const link = signInLink(signIn.url);
    // One step on the screen at a time: first open Zepto, then paste. The paste box shows only when the
    // one-tap paste didn't work, so the screen never carries a box and two buttons nobody needs yet.
    return (
      <>
        <ZTop title="Connect Zepto" onBack={() => setSignIn(opened ? { ...signIn, opened: false } : null)} />
        <p className="zp-sub" style={{ margin: "0 4px" }}>
          Step {opened ? 2 : 1} of 3
        </p>
        {!opened && <GuideCard onOpen={() => setGuide(0)} />}
        {guide !== null && <GuideFilm from={guide} onClose={closeGuide} />}
        {!opened ? (
          <div className="zp-step now">
            <span className="num">1</span>
            <div className="body">
              <strong>Sign in on Zepto</strong>
              <span className="zp-sub">
                {link.outside ? `Zepto's own page opens in ${link.browser}, outside Sorted.` : "Zepto's own page opens in a new tab."} Enter your phone number and the OTP.
              </span>
              <a className="zp-btn" href={link.href} {...(link.outside ? {} : { target: "_blank", rel: "noopener noreferrer" })} onClick={() => setSignIn({ ...signIn, opened: true })}>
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
              <button className="zp-link" style={{ background: "none", border: 0, padding: 0, font: "inherit", cursor: "pointer", textAlign: "left" }} onClick={() => setGuide(GUIDE_COPY_AT)}>
                ▶ Watch how (10 seconds)
              </button>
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
  return (
    <>
      <div className="zc-head">
        <h2 className="zp-h2">
          {z.needs_signin ? "Zepto needs you to sign in again" : "Order what's missing in one tap"}
        </h2>
        <div className="zhero">
          <ZeptoBag size={92} />
        </div>
      </div>
      {failed && <div className="error">Zepto's sign-in didn't finish. Try once more.</div>}
      <GuideCard onOpen={() => setGuide(0)} />
      {guide !== null && (
        <GuideFilm
          from={guide}
          onClose={closeGuide}
          action={
            <button
              className="zp-btn"
              disabled={busy !== null}
              onClick={() => {
                closeGuide();
                void start();
              }}
            >
              Got it, {z.needs_signin ? "sign in to Zepto" : "connect Zepto"}
            </button>
          }
        />
      )}
      <div className="zp-card pad" style={{ gap: 14 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <span className="zp-logo">z</span>
          <span>
            <strong style={{ fontSize: 17, fontWeight: 800 }}>Zepto</strong>
            <br />
            <span className="zp-sub">Usually arrives in minutes</span>
          </span>
        </div>
        <Bullet>You sign in on Zepto's own page with your phone and OTP</Bullet>
        <Bullet>Sorted builds the cart from what your menu is missing, in the packs you usually buy</Bullet>
        <Bullet>You see Zepto's exact bill and pay yourself. Sorted never touches money</Bullet>
        <Bullet>Disconnect any time, from the Zepto cart</Bullet>
      </div>
      <button className="zp-btn" disabled={busy !== null} onClick={start}>
        {busy ? "Opening Zepto…" : z.needs_signin ? "Sign in to Zepto again" : "Connect Zepto"}
      </button>
      <button className="zp-btn ghost" onClick={onBack}>
        Later, I'll use the market
      </button>
      <p className="zp-cap">Swiggy Instamart joins when Swiggy opens access</p>
      <ErrorNote error={error} />
    </>
  );
}

/** Zepto is connected: says so, what happens next, and lets them carry on with the app. */
export function AllSet({ z, onContinue, children }: { z: ZeptoFacts; onContinue: () => void; children?: ReactNode }) {
  return (
    <>
      <Hero label="You're all set" sub={`Zepto is connected and delivers to ${z.address_label ?? "your address"}.`} />
      <div className="zp-card pad" style={{ gap: 14 }}>
        <Bullet>Every evening at 7, Sorted puts what tomorrow's food is short of in your Zepto cart</Bullet>
        <Bullet>You check the bill and pay Zepto yourself. Nothing is ordered before that</Bullet>
      </div>
      <button className="zp-btn" onClick={onContinue}>
        Continue
      </button>
      {children}
    </>
  );
}

/** `onTry`: they have picked one, and Zepto is being told. */
export function Address({ f, first, onBack, onTry, onClose }: { f: HomeFacts; first: boolean; onBack: () => void; onTry?: () => void; onClose: () => void }) {
  const { tap, busy, error } = useTap(f.household.id);
  const qc = useQueryClient();
  const pick = async (id: string) => {
    onTry?.();
    if (!(await tap("set_address", { id }))) return;
    forgetShelves(qc, f.household.id);
    onClose();
  };
  const [list, setList] = useState<{ id: string; label: string; line: string }[] | null>(null);
  useEffect(() => {
    void tap<{ addresses: { id: string; label: string; line: string }[] }>("addresses").then((r) => setList(r?.addresses ?? []));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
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
        {list?.length === 0 && !error && <div className="zp-row zp-sub">Zepto has no saved address for this number. Add your home address in the Zepto app, then come back.</div>}
        {list?.map((a) => (
          <button key={a.id} className="zp-row" disabled={busy !== null} onClick={() => void pick(a.id)}>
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
  const want = plain(l.wanted).split(",")[0]!.toLowerCase(); // "Chicken, boneless" is said as chicken
  return l.product_name.toLowerCase().includes(want) ? null : `for ${want}`;
}

/** What a line is, with its kind: "Chicken" with boneless cubes in the cart is "Chicken, boneless". */
function lineAsk(l: ZeptoLine): { item_id: string | null; name: string } {
  const ask = { item_id: l.item_id, name: l.wanted };
  const kind = kindOfProduct(l.item_id, l.product_name);
  return kind ? { ...ask, name: nameWithKind(l.wanted.split(",")[0]!, kind) } : ask;
}

/** Words typed into a search box, a moment after the typing stops. */
function useTyped(ms = 250): { q: string; setQ: (s: string) => void; term: string } {
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setTerm(asQuery(q)), ms);
    return () => clearTimeout(t);
  }, [q, ms]);
  return { q, setQ, term: asQuery(q).length < 2 ? "" : term };
}

function SearchBox({ q, onQ, placeholder }: { q: string; onQ: (s: string) => void; placeholder: string }) {
  return (
    <form
      className="zp-search big"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        (document.activeElement as HTMLElement | null)?.blur(); // puts the keyboard away, so the results show
      }}
    >
      <IconSearch />
      <input placeholder={placeholder} value={q} onChange={(e) => onQ(e.target.value)} aria-label="Search Zepto" enterKeyHint="search" autoComplete="off" />
      {q !== "" && (
        <button type="button" className="zp-clear" aria-label="Clear search" onClick={() => onQ("")}>
          {svg(<path d="M5 5l14 14M19 5 5 19" />, 12, 3.2)}
        </button>
      )}
    </form>
  );
}

/** Does the name have every word typed? "Chicken boneless" should not lead with curry cut because it costs less. */
const hasAll = (name: string, typed: string) => typed.split(" ").every((w) => ` ${name.toLowerCase()}`.includes(` ${w}`));

const SHOWN = 8; // results before "Show more"

/** Add anything else without leaving the cart. What the phone already knows shows as you type; Zepto's full answer follows. */
function CartSearch({ household, z, onCard }: { household: string; z: ZeptoFacts; onCard: (p: CardProduct & { add?: EditProduct }) => void }) {
  const qc = useQueryClient();
  const cart = useCartEdits(household, z.lines);
  const { q, setQ, term } = useTyped();
  const [every, setEvery] = useState(false);
  useEffect(() => setEvery(false), [term]);
  const past = useQuery(shelfQuery(household, ""));
  const shelf = useQuery({ ...shelfQuery(household, term), enabled: term !== "" });
  const typed = asQuery(q);
  const ready = shelf.data !== undefined && term === typed;
  const found = useMemo(() => {
    if (typed.length < 2) return [];
    const all = rankProducts({ item_id: null, name: typed }, ready ? shelf.data! : heldProducts(qc, household, typed), new Set((past.data ?? []).map((p) => p.variantId)));
    // The person is choosing, so every pack is shown: what matches every word first, cheapest first; things that aren't it go last.
    const rank = (p: Ranked) => (!p.fits ? 2 : hasAll(p.name, typed) ? 0 : 1);
    return all.sort((a, b) => rank(a) - rank(b) || (a.fits ? a.pricePaise - b.pricePaise : 0));
  }, [typed, ready, shelf.data, past.data, qc, household]);
  const fits = found.filter((p) => p.fits && hasAll(p.name, typed)).length;
  return (
    <>
      <SearchBox q={q} onQ={setQ} placeholder="Add something else from Zepto" />
      {typed.length >= 2 && (
        <div className="zp-card pad" style={{ gap: 10 }}>
          <span className="zp-lbl" aria-live="polite">
            {ready ? (found.length ? `${typed} on Zepto now · best price first` : `Zepto has no ${typed} near you right now`) : shelf.error ? "Zepto didn't answer" : `Looking for ${typed} on Zepto…`}
          </span>
          {shelf.error && term === typed ? <ErrorNote error={friendlyError(shelf.error)} /> : null}
          {(every ? found : found.slice(0, SHOWN)).map((p, n) => {
            const have = cart.qty(p.variantId);
            return (
              <div key={p.variantId} className={`zp-optwrap${p.inStock ? "" : " out"}`}>
                <Thumb src={p.image} n={n} label={p.name} onOpen={() => onCard({ ...p, add: p.inStock ? p : undefined })} />
                <span className="zp-opt">
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <strong>{p.name}</strong> {ready && n === 0 && fits > 1 && <span className="zp-badge">Best price</span>}
                    {p.why === "Bought before" && <span className="zp-badge">You buy this</span>}
                    <br />
                    <span className="zp-sub">{[p.pack, perUnit(p)?.text].filter(Boolean).join(" · ")}</span>
                    <br />
                    <span className="zp-price">{paiseText(p.pricePaise)}</span>
                  </span>
                  {!p.inStock ? (
                    <span className="zp-sub">Out of stock</span>
                  ) : have > 0 ? (
                    <span className="zp-qty" role="group" aria-label={`Add how many ${p.name}`}>
                      <button onClick={() => cart.set(p, have - 1)} aria-label={have > 1 ? "One less" : `Take out ${p.name}`}>
                        −
                      </button>
                      <b>{have}</b>
                      <button disabled={have >= 20} onClick={() => cart.set(p, have + 1)} aria-label="One more">
                        +
                      </button>
                    </span>
                  ) : (
                    <button className="zp-add" onClick={() => cart.set({ ...p, bought: p.why === "Bought before" }, 1)} aria-label={`Add ${p.name}`}>
                      Add
                    </button>
                  )}
                </span>
              </div>
            );
          })}
          {!every && found.length > SHOWN && (
            <button className="zp-add" onClick={() => setEvery(true)}>
              Show {found.length - SHOWN} more
            </button>
          )}
        </div>
      )}
    </>
  );
}

function Cart({ f, z, onBack, go, note }: { f: HomeFacts; z: ZeptoFacts; onBack: () => void; go: (v: View) => void; note?: ReactNode }) {
  const { tap, busy, error, setError } = useTap(f.household.id);
  const toast = useToast();
  const cart = useCartEdits(f.household.id, z.lines);
  const [card, setCard] = useState<(CardProduct & { add?: EditProduct }) | null>(null);
  const covered = new Set(z.lines.map((l) => l.list_row));
  const uncovered = f.list.filter((r) => !r.bought_at && !r.in_cart && !r.ordered && !covered.has(r.id) && !r.waiting);
  const { total } = cart;
  const kinds = cart.lines.length + cart.adding.length; // how many different things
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

  // Swap opens at once: what Zepto has for each thing in the cart is fetched while the cart is read.
  const lineQueries = z.lines.map((l) => zeptoQuery(lineAsk(l))).join("|");
  useEffect(() => {
    if (lineQueries) void fetchAhead(qc, f.household.id, lineQueries.split("|").slice(0, 10));
  }, [qc, f.household.id, lineQueries]);

  const build = async () => {
    await cart.flush();
    const r = await tap<{ added: number; not_found: string[] }>("build");
    if (!r) return;
    const miss = r.not_found.length ? ` Couldn't find: ${r.not_found.map(plain).join(", ")}.` : "";
    toast.show({ text: r.added ? `Added ${r.added} to your Zepto cart.${miss}` : `Nothing new to add.${miss}` });
  };
  const [billing, setBilling] = useState(false);
  // Plus, minus and Remove show at once; Zepto's cart follows.
  const setQty = (l: ZeptoLine, quantity: number) => cart.set(lineProduct(l), quantity, { wanted: l.wanted });
  const remove = (l: ZeptoLine) => {
    const row = l.list_row || l.item_id ? { row: { id: l.list_row, itemId: l.item_id } } : {};
    cart.set(lineProduct(l), 0);
    toast.show({ text: `Removed ${l.product_name}.`, action: { label: "Undo", run: () => cart.set(lineProduct(l), l.quantity, { ...row, wanted: l.wanted }) } });
  };
  const seeBill = async () => {
    // A tap on plus a moment ago is in Zepto's cart before Zepto is asked for the bill.
    setBilling(true);
    const sent = await cart.flush();
    setBilling(false);
    if (!sent) return;
    // Their own order, still without an answer, is not "someone at home is paying".
    const r = await tap<{ quote: ZeptoQuoteFacts }>("quote", {}, (_why, code) => code === "paying" && Date.now() - (unsureAt.get(f.household.id) ?? 0) < 3 * 60_000 && setError("Zepto still hasn't said whether it took your order. Look in the Zepto app, or try again in a few minutes."));
    if (r) go({ at: "pay", quote: r.quote });
  };
  const [askOff, setAskOff] = useState(false);

  // Below the cart, not above it: it is read from Zepto a moment after the page opens, and must not push the cart down under a thumb.
  const leftovers = others.length > 0 && (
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
      );

  return (
    <>
      <ZTop onBack={onBack} label="Back" />
      <Hero
        label="Your Zepto cart"
        total={kinds ? paiseText(total) : undefined}
        sub={
          kinds
            ? `${cart.count} item${cart.count === 1 ? "" : "s"} · Zepto's fees come on the bill · arrives in minutes`
            : uncovered.length
              ? "Nothing in the cart yet. Every evening at 7, Sorted adds what tomorrow's food is short of. You can also build the cart from your list now."
              : "Nothing here. Your list has nothing to buy. Every evening at 7, Sorted adds what tomorrow's food is short of. Search below, or shop the aisles."
        }
      />
      {note}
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
        <p className="zp-say">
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
        </p>
      )}
      {kinds > 0 && (
        <>
          <div className="section-title">
            {bySorted ? "Added by Sorted" : "In your cart"} · {kinds} item{kinds === 1 ? "" : "s"}
          </div>
          <Unfolds className="zcart" parts=".pic > .ing-img, .zp-thumb" from=".zhero .zbag">
            {cart.lines.map((l, n) => {
              const why = reason(f, l);
              return (
                <div key={l.id} className="zitem">
                  <CutOut itemId={l.item_id} name={l.product_name} image={l.image} n={n} onOpen={() => setCard({ name: l.product_name, brand: l.brand, pack: l.pack, pricePaise: l.price_paise, image: l.image, rating: l.rating, ratingCount: l.rating_count })} />
                  <button className="nm" disabled={busy !== null} onClick={() => go({ at: "brand", line: l })} aria-label={`${l.product_name}. Swap the brand or pack`}>
                    {l.product_name}
                  </button>
                  <small>{[l.pack, paiseText(l.price_paise * l.quantity)].filter(Boolean).join(" · ")}</small>
                  <span className="notes">
                    {why && <small className="why">{why}</small>}
                    {l.usual && <span className="usual">You buy this</span>}
                    {l.why === "Top rated" && !l.usual && <span className="usual">{l.rating ? `Top rated ${l.rating.toFixed(1)}★` : "Top rated"}</span>}
                  </span>
                  <span className="zp-qty" role="group" aria-label={`How many ${l.product_name}`}>
                    {/* At 1, minus takes it out of the cart, as in any shopping app. */}
                    <button onClick={() => (l.quantity <= 1 ? remove(l) : setQty(l, l.quantity - 1))} aria-label={l.quantity <= 1 ? `Remove ${l.product_name}` : "One less"}>
                      −
                    </button>
                    <b>{l.quantity}</b>
                    <button disabled={l.quantity >= 20} onClick={() => setQty(l, l.quantity + 1)} aria-label="One more">
                      +
                    </button>
                  </span>
                  <span className="acts">
                    <button disabled={busy !== null} onClick={() => go({ at: "brand", line: l })} aria-label={`Swap ${l.product_name}`}>
                      Swap
                    </button>
                    <button onClick={() => remove(l)} aria-label={`Remove ${l.product_name}`}>
                      Remove
                    </button>
                  </span>
                </div>
              );
            })}
            {/* Tapped a moment ago and on its way to Zepto's cart: already here, so nobody taps twice. */}
            {cart.adding.map((e, n) => (
              <div key={e.p.variantId} className="zitem busy">
                <CutOut itemId={e.row?.itemId ?? null} name={e.p.name} image={e.p.image} n={cart.lines.length + n} />
                <span className="nm">{e.p.name}</span>
                <small>{[e.p.pack, paiseText(e.p.pricePaise * e.n), "adding…"].filter(Boolean).join(" · ")}</small>
              </div>
            ))}
          </Unfolds>
        </>
      )}
      {uncovered.length > 0 && kinds > 0 && (
        <button className="btn secondary" disabled={busy !== null} onClick={build}>
          {busy === "build" ? "Looking on Zepto…" : `Add ${uncovered.length} more from your list`}
        </button>
      )}
      <div className="zfind">
        <CartSearch household={f.household.id} z={z} onCard={setCard} />
      </div>
      {leftovers}
      <ErrorNote error={cart.error ?? error} />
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
      <Dock>
        {kinds > 0 ? (
          <>
            <button className="btn" disabled={busy !== null || billing} onClick={seeBill}>
              {busy === "quote" || billing ? "Asking Zepto for the bill…" : `See Zepto's bill · ${paiseText(total)}`}
            </button>
            <span className="dock-hint">Nothing is ordered until you hold Pay</span>
          </>
        ) : uncovered.length > 0 ? (
          <button className="btn" disabled={busy !== null} onClick={build}>
            {busy === "build" ? "Looking on Zepto…" : "Build cart from my list"}
          </button>
        ) : (
          <Link className="btn white" to="/groceries">
            Shop on Zepto
          </Link>
        )}
      </Dock>
      {askOff && <DisconnectSheet household={f.household.id} onClose={() => setAskOff(false)} onDone={onBack} />}
      {card && (
        <ProductCard
          p={card}
          onClose={() => setCard(null)}
          action={
            card.add ? (
              <button
                className="zp-add"
                onClick={() => {
                  cart.set(card.add!, cart.qty(card.add!.variantId) + 1);
                  setCard(null);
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

/** "₹47.50 per 100 g", worked out from the pack. Null when the pack can't be read. */
export function perUnit(p: { pack: string | null; name: string; pricePaise: number }): { text: string; value: number } | null {
  const k = parsePack(p.pack) ?? parsePack(p.name);
  const rs = (n: number) => paiseText(n >= 100 ? Math.round(n) * 100 : Math.round(n * 10) * 10);
  if (k?.grams) return { value: p.pricePaise / k.grams, text: `${rs(p.pricePaise / k.grams)} per 100 g` };
  if (k?.ml) return { value: p.pricePaise / k.ml, text: `${rs(p.pricePaise / k.ml)} per 100 ml` };
  if (k?.count) return { value: p.pricePaise / k.count, text: `${rs(p.pricePaise / k.count / 100)} each` };
  return null;
}
const brandOf = (name: string) => name.trim().split(/\s+/)[0] ?? "";

/** A choice in the row of filters, as wide as the words it shows: a phone makes a plain one as wide as its longest option. */
function PickChip({ on, shows, value, label, onPick, children }: { on: boolean; shows: string; value: string; label: string; onPick: (v: string) => void; children: ReactNode }) {
  return (
    <span className={`zp-chip pick${on ? " on" : ""}`}>
      <span aria-hidden="true">{shows}</span>
      <select value={value} aria-label={label} onChange={(e) => onPick(e.target.value)}>
        {children}
      </select>
    </span>
  );
}

function Brand({ f, z, line, onBack }: { f: HomeFacts; z: ZeptoFacts; line: ZeptoLine; onBack: () => void }) {
  const household = f.household.id;
  const { tap, busy, error } = useTap(household);
  const cart = useCartEdits(household, z.lines);
  const [sel, setSel] = useState<EditProduct & { inStock?: boolean; why?: string }>(() => lineProduct(line));
  const [qty, setQty] = useState(() => cart.qty(line.variant_id) || line.quantity);
  const [sort, setSort] = useState<"best" | "rating" | "price" | "per">("best");
  const [under, setUnder] = useState(false);
  const [stock, setStock] = useState(true);
  const [brand, setBrand] = useState("");
  const [pack, setPack] = useState("");
  const [card, setCard] = useState<Ranked | null>(null);
  const want = plain(line.wanted);
  const names = useCatalog().data?.items.find((i) => i.id === line.item_id)?.names;
  // Chicken, milk, rice…: which kind, in a dropdown. It opens on the kind that is in the cart now.
  const kinds = kindsFor(line.item_id);
  const [kind, setKind] = useState(kindOf(lineAsk(line))?.key ?? "");
  const { q, setQ, term } = useTyped();
  const typed = asQuery(q).length >= 2 ? asQuery(q) : "";
  const ask = useMemo(() => {
    if (typed) return { item_id: null, name: typed }; // words typed are looked for as typed
    const k = kinds?.kinds.find((x) => x.key === kind);
    return { item_id: line.item_id, names, name: k ? nameWithKind(line.wanted.split(",")[0]!, k) : line.wanted.split(",")[0]! };
  }, [typed, kind, kinds, line.item_id, line.wanted, names]);
  // "Always buy this brand", as the home chose it before.
  const usual = z.usuals?.[usualKey(ask)] ?? z.usuals?.[usualKey({ item_id: line.item_id, name: line.wanted })] ?? null;
  const [always, setAlways] = useState(usual === line.variant_id);
  const [wasAlways] = useState(always);
  const past = useQuery(shelfQuery(household, ""));
  const shelf = useQuery({ ...shelfQuery(household, typed ? term : zeptoQuery(ask)), enabled: !typed || term !== "" });
  const waiting = shelf.data === undefined || (typed !== "" && term !== typed);
  const products = useMemo(() => {
    if (waiting) return null;
    const list = rankProducts(ask, shelf.data!, new Set([...(past.data ?? []).map((p) => p.variantId), ...(usual ? [usual] : [])]));
    return typed ? [...list].sort((a, b) => Number(hasAll(b.name, typed)) - Number(hasAll(a.name, typed))) : list;
  }, [waiting, ask, typed, shelf.data, past.data, usual]);
  const all = useMemo(() => {
    const list = (products ?? []).filter((p) => p.variantId === line.variant_id || p.fits || (!p.inStock && !/looks like|different/i.test(p.why)));
    // What is in the cart now is always there to go back to, also while Zepto is asked.
    const now = { ...lineProduct(line), mrpPaise: null, inStock: true, fits: true, why: "" } as Ranked;
    return typed || kind !== (kindOf(lineAsk(line))?.key ?? "") || list.some((p) => p.variantId === line.variant_id) ? list : [now, ...list];
  }, [products, line, typed, kind]);
  const cap = 10000; // "Under ₹100"
  const shown = useMemo(() => {
    const list = all.filter((p) => (!under || p.pricePaise < cap) && (!stock || p.inStock) && (!brand || brandOf(p.name) === brand) && (!pack || p.pack === pack));
    if (sort === "rating") return [...list].sort((a, b) => (ratingScore(b) ?? 0) - (ratingScore(a) ?? 0));
    if (sort === "price") return [...list].sort((a, b) => a.pricePaise - b.pricePaise);
    if (sort === "per") return [...list].sort((a, b) => (perUnit(a)?.value ?? 1e9) - (perUnit(b)?.value ?? 1e9));
    return list;
  }, [all, under, stock, brand, pack, sort]);
  const brands = [...new Set(all.map((p) => brandOf(p.name)))].sort();
  const packs = [...new Set(all.map((p) => p.pack).filter((x): x is string => Boolean(x)))];
  const chosen = sel;
  const same = sel.variantId === line.variant_id;
  const changed = !same || qty !== line.quantity || always !== wasAlways;
  const row = line.list_row ? f.list.find((r) => r.id === line.list_row) : null;
  const need = row?.for_date ? `${dayLabel(row.for_date, ist(new Date()).date)}${row.for_meals[0] ? `'s ${row.for_meals[0]}` : ""} needs ${want.toLowerCase()}.` : `For ${want.toLowerCase()}.`;
  const filtered = under || brand || pack || !stock;

  const use = async () => {
    if (!changed) return onBack();
    await cart.flush();
    const { fits: _f, why, ...product } = chosen as Ranked;
    const more = always !== wasAlways || (always && !same) ? { always } : {};
    // Something added from search was wanted by its own name: swapped, it goes by the new one, also on the paid list.
    const renamed = !same && !line.list_row && !line.item_id ? { wanted: chosen.name } : {};
    if (await tap("put", { line: line.id, product: { ...product, why }, quantity: qty, ...more, ...renamed })) onBack();
  };
  const remove = async () => {
    if (await tap("remove", { line: line.id })) onBack();
  };

  return (
    <>
      <ZTop title={want} onBack={onBack} />
      <span className="zp-sub" style={{ fontSize: 13.5 }}>
        {typed ? "Pick one to buy it instead." : `${need} Everything Zepto has near you right now:`}
      </span>
      <SearchBox q={q} onQ={setQ} placeholder={`Swap ${want.split(",")[0]!.toLowerCase()} for…`} />
      <label className="zp-sort">
        Sort by
        <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} aria-label="Sort by">
          <option value="best">Best match</option>
          <option value="rating">Rating: high to low</option>
          <option value="price">Price: low to high</option>
          <option value="per">Price per 100 g</option>
        </select>
      </label>
      <div className="zp-chips">
        {kinds && !typed && (
          <PickChip
            on={kind !== ""}
            shows={kinds.kinds.find((k) => k.key === kind)?.label ?? "Kind"}
            value={kind}
            label={kinds.ask}
            onPick={(v) => {
              setKind(v);
              setBrand("");
              setPack("");
            }}
          >
            <option value="">Kind</option>
            {kinds.kinds.map((k) => (
              <option key={k.key} value={k.key}>
                {k.label}
              </option>
            ))}
          </PickChip>
        )}
        <button className={`zp-chip${under ? " on" : ""}`} aria-pressed={under} onClick={() => setUnder(!under)}>
          Under ₹100
        </button>
        <button className={`zp-chip${sort === "per" ? " on" : ""}`} aria-pressed={sort === "per"} onClick={() => setSort(sort === "per" ? "best" : "per")}>
          Price per 100 g
        </button>
        <PickChip on={brand !== ""} shows={brand || "Brand"} value={brand} onPick={setBrand} label="Brand">
          <option value="">Brand</option>
          {brands.map((b) => (
            <option key={b}>{b}</option>
          ))}
        </PickChip>
        <PickChip on={pack !== ""} shows={pack || "Pack size"} value={pack} onPick={setPack} label="Pack size">
          <option value="">Pack size</option>
          {packs.map((b) => (
            <option key={b}>{b}</option>
          ))}
        </PickChip>
        <button className={`zp-chip${stock ? " on" : ""}`} aria-pressed={stock} onClick={() => setStock(!stock)}>
          In stock
        </button>
      </div>
      {shelf.error ? <ErrorNote error={friendlyError(shelf.error)} /> : products === null && <span className="zp-sub">Looking on Zepto…</span>}
      {shown.map((p, n) => {
        const per = perUnit(p);
        const on = p.variantId === sel.variantId;
        return (
          <div key={p.variantId} className={`zp-pickwrap${on ? " on" : ""}${p.inStock ? "" : " out"}`}>
          <Thumb src={p.image} item={typed ? null : line.item_id} n={n} lg label={p.name} onOpen={() => setCard(p)} />
          <button className={`zp-pick${on ? " on" : ""}`} disabled={!p.inStock} aria-pressed={on} onClick={() => setSel(p)}>
            <span style={{ flex: 1, minWidth: 0 }}>
              <strong style={{ fontSize: 15, fontWeight: 800 }}>{p.name}</strong>
              {(p.why === "Bought before" || p.why === "Top rated") && (
                <>
                  <br />
                  <span className="zp-badge">{p.why === "Top rated" ? "Top rated" : "You buy this"}</span>
                </>
              )}
              <br />
              <span className="zp-sub">{[p.pack, p.inStock ? per?.text : "out of stock"].filter(Boolean).join(" · ")}</span>
              {ratingText(p) && <span className="zp-sub stars">{ratingText(p)}</span>}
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
            <span className="zp-sub">{always ? `Sorted will pick ${chosen.name} every time` : `Sorted picks what you bought before, or else the usual pack, best rated`}</span>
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
      <Dock>
        <button className={`btn${changed ? "" : " white"}`} disabled={busy !== null} onClick={use}>
          {busy === "put" ? "Changing your cart…" : changed ? `Use this · ${paiseText(chosen.pricePaise * qty)}` : "Keep this one"}
        </button>
        <span className="dock-hint">{chosen.name}</span>
      </Dock>
      {card && (
        <ProductCard
          p={card}
          onClose={() => setCard(null)}
          action={
            <button
              className="zp-add"
              onClick={() => {
                setSel(card);
                setCard(null);
              }}
            >
              {card.variantId === sel.variantId ? "Chosen ✓" : "Choose this"}
            </button>
          }
        />
      )}
      <p className="zp-cap">
        Don't want it at all?{" "}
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
  const [quick, setQuick] = useState(false); // let go too soon: say what to do instead of nothing
  useEffect(() => {
    if (!quick) return;
    const t = setTimeout(() => setQuick(false), 2500);
    return () => clearTimeout(t);
  }, [quick]);
  const start = () => {
    if (busy || timer.current) return;
    setQuick(false);
    setHolding(true);
    timer.current = setTimeout(() => {
      stop();
      onHeld();
    }, 1200);
  };
  useEffect(() => stop, []);
  return (
    <button
      className={`btn zp-hold${holding ? " holding" : ""}`}
      disabled={busy}
      onPointerDown={start}
      onPointerUp={() => {
        if (timer.current) setQuick(true);
        stop();
      }}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => (e.key === " " || e.key === "Enter") && !e.repeat && start()}
      onKeyUp={stop}
      onBlur={stop}
    >
      <span className="fill" />
      <span className="t">{busy ? busyLabel : quick ? "Keep your thumb on it to pay" : label}</span>
    </button>
  );
}

function Pay({ f, z, quote, onBack, onOwed }: { f: HomeFacts; z: ZeptoFacts; quote: ZeptoQuoteFacts; onBack: () => void; onOwed: (order: string) => void }) {
  const { tap, busy, error } = useTap(f.household.id);
  const [q, setQ] = useState(quote);
  const [left, setLeft] = useState(QUOTE_MINUTES * 60);
  useEffect(() => {
    const tick = () => setLeft(Math.max(0, Math.round(QUOTE_MINUTES * 60 - (Date.now() - Date.parse(q.at)) / 1000)));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [q]);
  const [notPaid, setNotPaid] = useState<string | null>(null); // why holding Pay didn't place the order
  const [unsure, setUnsure] = useState(false); // Zepto may have the order: Pay is not offered again here
  const again = async () => {
    const r = await tap<{ quote: ZeptoQuoteFacts }>("quote");
    if (r) setQ(r.quote);
    return r?.quote ?? null;
  };
  const pay = async () => {
    setNotPaid(null);
    const was = q.total_paise;
    let why = "";
    let code: string | undefined;
    const r = await tap<{ order_id: string; already?: boolean }>("pay", {}, (said, c) => ((why = said), (code = c)));
    if (r?.already) return onOwed(r.order_id); // an earlier order comes first
    if (r) return; // the screen moves to the payment by itself
    if (code === "pay_unsure") {
      setUnsure(true);
      unsureAt.set(f.household.id, Date.now());
    }
    if (code === "pay_unsure" || code === "paying") return setNotPaid(why); // no new bill: it would fill Zepto's cart again
    // Said until they hold Pay again: the new bill must not slip in without a word.
    const now = await again();
    setNotPaid(`Nothing was ordered. ${why}${now && now.total_paise !== was ? ` It was ${paiseText(was)}, now ${paiseText(now.total_paise)}.` : ""}`);
  };
  const clearOthers = async (variant?: string) => {
    if (await tap("clear_others", variant ? { variant } : {})) await again();
  };
  // More things, for free delivery: into the cart, then Zepto's new bill. Until that is here the old one stays whole.
  const cart = useCartEdits(f.household.id, z.lines);
  const [adding, setAdding] = useState<{ variants: string[]; lines: ZeptoLine[] } | null>(null);
  const [added, setAdded] = useState<Extra[]>([]);
  const [refused, setRefused] = useState<ReadonlySet<string>>(new Set());
  const [tried, setTried] = useState<"added" | "out" | null>(null); // enough was added for free delivery, or taken out again
  const change = async (xs: Extra[], n: number) => {
    setNotPaid(null);
    setAdding({ variants: xs.map((x) => x.p.variantId), lines: z.lines });
    for (const x of xs) cart.set(x.p, n, n > 0 ? { row: x.row, wanted: x.wanted } : undefined);
    const all = await cart.flush();
    const inCart = xs.filter((x) => cart.landed(x.p.variantId)); // Zepto may refuse one of several
    // No new bill: the old one no longer counts, so Pay gives way to asking again.
    if (!(await again())) setQ((was) => ({ ...was, at: new Date(0).toISOString() }));
    setAdding(null);
    return { all, inCart };
  };
  const addExtra = async (xs: Extra[], covers: boolean) => {
    const { all, inCart } = await change(xs, 1);
    setAdded((was) => [...was, ...inCart]);
    setRefused((was) => new Set([...was, ...xs.filter((x) => !inCart.includes(x)).map((x) => x.p.variantId)]));
    if (all && covers) setTried("added");
  };
  const takeOut = async () => {
    if ((await change(added, 0)).all) setTried("out"); // they have tried: nothing more is offered on this bill
  };
  const addedNames = added.map((x) => x.name).join(", ").replace(/, ([^,]*)$/, " and $1");
  const lines = adding?.lines ?? z.lines;
  const items = lineTotal(lines);
  // What is in the real Zepto cart besides this order, by name. Whatever part of Zepto's total is
  // still unexplained after that is shown as a difference, never guessed at.
  const others = q.others ?? [];
  const othersPaise = others.reduce((s, o) => s + (o.pricePaise ?? 0) * o.quantity, 0);
  const inZepto = items + othersPaise;
  const fees = billLines(q, inZepto).filter((b) => !isItemTotal(b.label));
  const extra = q.total_paise - items - fees.reduce((s, b) => s + b.paise, 0) - othersPaise;
  // The week's food budget, when the home set one: what is left counts what was paid to Zepto this week.
  const budget = useFoodBudget(f.household.id);
  const limit = budget.data;
  const budgetLeft = limit ? limit * 100 - paidThisWeek(z.orders, new Date()) : null;
  const leftText = (paise: number) => (paise >= 0 ? paiseText(paise) : `${paiseText(-paise)} over`);
  const until = clockIst(new Date(Date.parse(q.at) + QUOTE_MINUTES * 60_000));
  const count = z.lines.reduce((n, l) => n + l.quantity, 0);
  return (
    <>
      <ZTop onBack={onBack} label="Edit cart" />
      <Hero
        label="Zepto's bill"
        total={paiseText(q.total_paise)}
        sub={`${count} item${count === 1 ? "" : "s"} · arrives in minutes`}
      />
      {notPaid && (
        <div className="zp-banner" role="alert">
          <b>{notPaid}</b>
        </div>
      )}
      <div className="zbill">
        {lines.map((l) => (
          <div key={l.id} className="zp-line">
            <span className="what">
              {plain(l.wanted || l.product_name)}
              {l.pack || l.quantity > 1 ? <small>{`${l.pack ?? ""}${l.quantity > 1 ? ` × ${l.quantity}` : ""}`}</small> : null}
            </span>
            <b>{paiseText(lineTotal([l]))}</b>
          </div>
        ))}
        <button className="zp-link edit" onClick={onBack}>
          Edit cart
        </button>
        <div className="zp-rule" />
        {fees.map((b) => (
          <div key={b.label} className="zp-line" style={b.paise === 0 ? { color: "#b9e39a" } : undefined}>
            <span>{b.label}</span>
            <b>{b.paise === 0 ? "Free" : paiseText(b.paise)}</b>
          </div>
        ))}
        {!tried ? (
          left > 0 && !unsure && !budget.isPending && <DeliveryHelp f={f} z={{ ...z, lines }} quote={q} items={inZepto} busy={adding !== null || busy !== null} adding={adding?.variants ?? []} room={budgetLeft == null ? Infinity : budgetLeft - q.total_paise} refused={refused} more={added.length > 0} onAdd={addExtra} />
        ) : (
          // The guess was wrong: said plainly, with a way back.
          tried === "added" && Boolean(deliveryFee(q, inZepto)) && (
            <div className="zp-others" role="status">
              <span style={{ fontSize: 14.5, lineHeight: 1.4 }}>Zepto still charges delivery with {addedNames} added.</span>
              <button className="zp-add" style={{ alignSelf: "flex-start" }} disabled={adding !== null || busy !== null} onClick={takeOut}>
                {adding ? "Removing…" : added.length > 1 ? "Take them out" : `Take ${addedNames} out`}
              </button>
            </div>
          )
        )}
        <ErrorNote error={cart.error} />
        {others.length > 0 && (
          <div className="zp-others zfloat">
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
        <div className="zp-line">
          <span>To pay</span>
          <b>{paiseText(q.total_paise)}</b>
        </div>
        {budgetLeft != null && (
          <div role="group" aria-label="Food budget" style={{ display: "grid", gap: 4 }}>
            <div className="zp-line">
              <span>Food budget left this week</span>
              <b>{leftText(budgetLeft)}</b>
            </div>
            <div className="zp-line">
              <span>After this order</span>
              <b>{leftText(budgetLeft - q.total_paise)}</b>
            </div>
            <span className="zp-sub" style={{ fontSize: 12.5 }}>
              {paiseText(limit! * 100)} a week, counting what you paid Zepto
            </span>
          </div>
        )}
        <span className="zp-sub">{left > 0 ? `Price held until ${until}` : "This price is more than 10 minutes old"}</span>
      </div>
      {/* Said once: the banner above may already carry it. */}
      <ErrorNote error={error && notPaid?.includes(error) ? null : error} />
      <p className="zp-cap">You pay Zepto directly with any UPI app: GPay, PhonePe and so on. For card or cash on delivery, order in the Zepto app.</p>
      <Dock>
        {unsure ? (
          <button className="btn white" onClick={onBack}>
            Back to cart
          </button>
        ) : left > 0 ? (
          <>
            <HoldButton label={`Hold to pay ${paiseText(q.total_paise)}`} busyLabel={busy === "pay" ? "Placing the order…" : "Asking Zepto…"} busy={busy !== null || adding !== null} onHeld={pay} />
            <span className="dock-hint">Keep your finger on it until it fills. Lift to stop.</span>
          </>
        ) : (
          <button className="btn white" disabled={busy !== null} onClick={again}>
            {busy ? "Asking Zepto…" : "Get Zepto's bill again"}
          </button>
        )}
      </Dock>
    </>
  );
}

/** The order is placed and waits for the UPI payment. Asks Zepto every 4 seconds whether it came. */
function PayNow({ f, order, onBack }: { f: HomeFacts; order: ZeptoOrderFacts; onBack: () => void }) {
  const refresh = useRefreshZepto();
  const refreshKitchen = useRefreshKitchen();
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
  // Zepto's own page, when its link is a web page: Sorted keeps hold of it, to close it once it is paid.
  const page = useRef<Window | null>(null);
  const [away, setAway] = useState(false); // they went off to pay
  const [asking, setAsking] = useState(false); // back again, and Zepto is being asked now
  const upi = /^upi:/i.test(order.pay_link ?? "");
  useEffect(() => {
    let over = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let busy = false;
    // One question at a time, and the next two seconds after the answer.
    const check = async () => {
      if (busy || over) return;
      busy = true;
      clearTimeout(timer);
      const r = await zeptoTap<{ status: string }>(f.household.id, "check", { order: order.id });
      busy = false;
      if (r.ok && r.status !== "awaiting_payment") {
        page.current?.close();
        page.current = null;
        void refreshKitchen(); // what was paid for is at home soon
        await refresh(); // the screen moves on by itself, also when it was paid from another phone
      }
      if (over) return;
      setAsking(false);
      timer = setTimeout(() => void check(), 2000);
    };
    // Coming back from the UPI app: ask at once, not at the next turn.
    const back = () => {
      if (document.visibilityState !== "visible") return setAway(true);
      setAsking(true);
      void check();
    };
    void check();
    document.addEventListener("visibilitychange", back);
    window.addEventListener("pageshow", back);
    return () => {
      over = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("pageshow", back);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order.id]);
  const openPage = (e: { preventDefault: () => void }) => {
    setAway(true);
    if (upi) return; // the link itself opens the UPI app
    const w = window.open(order.pay_link!, "_blank");
    if (!w) return; // not allowed to open it this way: the link opens it as usual
    e.preventDefault();
    // Kept as this window's opener on purpose: a browser lets Sorted close the page only while it is.
    // The link comes from Zepto's own answer to this order, over the home's signed-in connection.
    page.current = w;
  };
  return (
    <>
      <ZTop onBack={onBack} />
      <Hero
        size={84}
        label="Waiting for your payment"
        total={paiseText(order.total_paise)}
        sub="This screen changes by itself once Zepto has the money."
      />
      {order.pay_link ? (
        <>
          {(away || !upi) && (
            <div className="zp-banner" role="status">
              {asking ? (
                <b>Asking Zepto if it's paid…</b>
              ) : (
                <>
                  <b>Paid already? Come back here.</b> {upi ? "" : "Zepto's page doesn't bring you back by itself: close it, or switch to Sorted. "}This screen turns to Paid within seconds.
                </>
              )}
            </div>
          )}
          {qr && (
            <div className="zfloat zqr">
              <span className="zp-lbl">Or scan with any UPI app</span>
              <img src={qr} alt="QR code to pay Zepto" />
            </div>
          )}
        </>
      ) : (
        <div className="zfloat">Zepto placed the order but didn't send a payment link. Open the Zepto app to pay for it there.</div>
      )}
      <p className="zp-cap">Money goes from you straight to Zepto. If nobody pays in 30 minutes, the order is dropped and the things go back to the cart. Once you drop an order, don't pay its old link.</p>
      <Dock>
        {/* A upi: link hands over to the UPI app by itself; opening it in a new tab leaves an empty page to close. */}
        {order.pay_link && (
          <a className="btn" href={order.pay_link} onClick={openPage} {...(upi ? {} : { target: "_blank", rel: "noopener noreferrer" })}>
            {upi ? "Pay with my UPI app" : "Pay on Zepto's page"}
          </a>
        )}
        <button className="btn ghost" disabled={dropping} onClick={drop}>
          {dropping ? "Putting it back…" : "Not paying now · back to cart"}
        </button>
      </Dock>
    </>
  );
}

// ---------- Paid (mockup 29) ----------

function Paid({ f, order, onMore }: { f: HomeFacts; order: ZeptoOrderFacts; onMore: () => void }) {
  const refreshFacts = useRefreshFacts();
  const refreshKitchen = useRefreshKitchen();
  const toast = useToast();
  const [help, setHelp] = useState(false);
  const [back, setBack] = useState<Set<string>>(new Set());
  const at = order.paid_at ?? order.created_at;
  const putBack = async (row: string) => {
    try {
      await rpc("unmark_bought", { p_row: row });
      setBack(new Set([...back, row]));
      void refreshKitchen();
      await refreshFacts();
      toast.show({ text: "It's back on your shopping list." });
    } catch (e) {
      toast.show({ text: friendlyError(e) });
    }
  };
  return (
    <>
      <div className="zpaid">
        <ZeptoBag size={160} tilt={14} />
        <h1 className="hl-big" data-look-ok="the bag hangs behind the words, by design">
          Paid.
          <br />
          On its way.
        </h1>
        <p className="hl-sub">
          <b>
            Paid Zepto {paiseText(order.total_paise)} at {clockIst(at)}.
          </b>{" "}
          Zepto usually arrives in about 10 minutes.
        </p>
      </div>
      <div className="section-title">
        Ticked off your list · {order.items.length} item{order.items.length === 1 ? "" : "s"}
      </div>
      <Unfolds className="ing-grid" parts=".dish-cell > .ing-img" from=".zpaid .zbag">
        {order.items.map((i, n) => (
          <div key={n} className="dish-cell">
            <Ing id={cutoutOf(i.wanted, i.name)} name={plain(i.wanted || i.name)} size={60} />
            <b>{plain(i.wanted || i.name)}</b>
            <span className="st ok">Bought</span>
            <small>{`${i.pack ?? ""}${i.quantity > 1 ? ` × ${i.quantity}` : ""}`}</small>
          </div>
        ))}
      </Unfolds>
      <p className="zp-cap">
        Paid by {order.placed_by ?? "someone at home"}, straight to Zepto.{" "}
        <button className="zp-link" onClick={onMore}>
          Order something else
        </button>
      </p>
      <Dock>
        <Link className="btn white" to="/" replace>
          Done
        </Link>
        <button className="btn ghost" onClick={() => setHelp(true)}>
          Something missing or damaged?
        </button>
      </Dock>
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

// ---------- What was spent ----------

// Every home is offered Zepto ordering, in Groceries. Setting VITE_ZEPTO=0
// at build time hides the offer again (a connected home still sees its cart).
export const INVITE = import.meta.env.VITE_ZEPTO !== "0";

/** What was in each Zepto order, each with a small kraft bag. Opened from All payments. */
export function ZeptoOrders() {
  const { householdId } = useSession();
  const z = useZepto(householdId).data;
  if (!z) return null;
  return (
    <>
      <h3>Zepto orders</h3>
      {z.orders.length > 0 ? (
        <div className="orders">
          {z.orders.slice(0, 8).map((o) => (
            <div key={o.id} className="ord">
              <BagMark />
              <span className="grow">
                <b>
                  {new Date(o.paid_at ?? o.created_at).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kolkata" })} · {o.items.length} item{o.items.length === 1 ? "" : "s"}
                </b>
                <small>
                  {o.items.map((i) => i.name).join(", ")} · paid by {o.placed_by ?? "someone at home"}
                </small>
              </span>
              <b>{paiseText(o.total_paise)}</b>
            </div>
          ))}
        </div>
      ) : (
        <span className="muted">No orders yet.</span>
      )}
      <span className="small muted">Paid by UPI straight to Zepto. Orders made in the Zepto app itself aren't counted here.</span>
    </>
  );
}

/** House: what this home paid Zepto through Sorted this month, who paid it, and what each person's
 *  equal share leaves them owing. */
export function GrocerySpend({ f }: { f: HomeFacts }) {
  const { householdId } = useSession();
  const z = useZepto(householdId).data;
  const people = f.members ?? [];
  if (!z || people.length < 2) return null; // nobody to split with
  const month = ist(new Date()).date.slice(0, 7);
  const mine = z.orders.filter((o) => o.status === "paid" && ist(new Date(o.paid_at ?? o.created_at)).date.startsWith(month));
  if (!mine.length) return null;
  const total = mine.reduce((s, o) => s + o.total_paise, 0);
  const share = total / people.length;
  const me = f.me?.id;
  const initials = (n: string) =>
    n
      .split(/\s+/)
      .map((w) => w[0] ?? "")
      .join("")
      .slice(0, 2)
      .toUpperCase();
  return (
    <section>
      <div className="tab-sec">
        <h2>Zepto groceries, split</h2>
      </div>
      <p className="hl-sub" style={{ margin: "0 0 16px" }}>
        <b>{paiseText(total)}</b> in {mine.length} order{mine.length === 1 ? "" : "s"} this month. Equally, that is <b>{paiseText(Math.round(share))}</b> each.
      </p>
        <div className="mates">
          {people.map((m) => {
            const paid = mine.filter((o) => o.placed_by === m.name).reduce((s, o) => s + o.total_paise, 0);
            const owes = Math.round(share - paid);
            return (
              <div key={m.id} className={`mate${m.id === me ? " me" : ""}`}>
                <span className="av" aria-hidden="true">
                  {m.id === me ? "You" : initials(m.name)}
                </span>
                <b>{m.id === me ? "You" : m.name}</b>
                {owes > 100 ? <small className="o">owes {paiseText(owes)}</small> : paid > 0 ? <small>paid {paiseText(paid)}</small> : <small className="mu">all square</small>}
              </div>
            );
          })}
        </div>
      <span className="small muted">Paid by UPI straight to Zepto. The split is a guide: Sorted never moves money between you.</span>
    </section>
  );
}
