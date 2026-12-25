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
import { rpc, useFacts, useRefreshFacts } from "../lib/data";
import { cartTotalPaise, dayLabel, ist, kindOf, kindsFor, paiseText, parsePack, QUOTE_MINUTES, type HomeFacts, type Ranked, type ZeptoFacts, type ZeptoLine, type ZeptoOrderFacts, type ZeptoQuoteFacts } from "../lib/engines";
import { goBack, useBackCloses } from "../lib/back";
import { useSession } from "../lib/session";
import { friendlyError } from "../lib/supabase";
import { useRefreshZepto, useZepto, zeptoTap } from "../lib/zepto";
import { FamilyNav } from "./common";
import { ProductCard, type CardProduct } from "./ProductCard";
import { Ing, ingPhoto } from "../components/Plate";
import { Dock } from "../components/Cutout";
import { BagMark, ZeptoBag } from "./ZeptoBag";
import "./zepto.css";
import "./shop.css";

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
export const IconSearch = () => svg(<><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4 4" /></>, 18, 1.8);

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

/** Sorted's own cut-out for any word of a name ("Tomato Hybrid" is tomato), if it has one. */
export function cutoutOf(...names: (string | null | undefined)[]): string | null {
  for (const n of names) {
    if (!n) continue;
    for (const w of [n, ...n.split(/[\s,()]+/)]) {
      const k = ingPhoto(w)?.split("/").pop()?.replace(".webp", "");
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
    for (const w of [n, ...n.split(/[\s,()]+/)]) {
      const src = ingPhoto(w);
      const k = src?.split("/").pop()?.replace(".webp", "");
      if (k && PRODUCE.has(k)) return k;
    }
  }
  return null;
}
function CutOut({ itemId, name, image, n, onOpen }: { itemId: string | null; name: string; image: string | null; n: number; onOpen: () => void }) {
  const k = produceOf(itemId, name);
  if (!k) return <Thumb src={image} n={n} lg label={name} onOpen={onOpen} />;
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
      <div className="page zp-purple">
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
      <div className="page zp-purple">
        <div className="zp">
          <ZTop onBack={() => setBilling(false)} label="Back" />
          <Hero label="Getting the bill…" sub="Zepto adds its fees, then you see one total." />
        </div>
      </div>
    );
  const waiting = z.order?.status === "awaiting_payment" ? z.order : null;
  const paid = z.order?.status === "paid" && Date.now() - Date.parse(z.order.paid_at ?? z.order.created_at) < RECENT ? z.order : null;
  let body: ReactNode;
  if (!z.connected || z.needs_signin) body = <Connect f={f} z={z} failed={signin === "failed"} onBack={home} onDone={() => setParams({}, { replace: true })} />;
  else if (!z.has_address || view.at === "address") body = <Address f={f} first={!z.has_address} onBack={z.has_address ? cart : home} onClose={cart} />;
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
function keptSignIn(household: string): SignInStep | null {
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

export function Connect({ f, z, failed, onBack, onDone }: { f: HomeFacts; z: ZeptoFacts; failed: boolean; onBack: () => void; onDone: () => void }) {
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
        {bullet("You sign in on Zepto's own page with your phone and OTP")}
        {bullet("Sorted builds the cart from what your menu is missing, in the packs you usually buy")}
        {bullet("You see Zepto's exact bill and pay yourself. Sorted never touches money")}
        {bullet("Disconnect any time, from the Zepto cart")}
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

export function Address({ f, first, onBack, onClose }: { f: HomeFacts; first: boolean; onBack: () => void; onClose: () => void }) {
  const { tap, busy, error } = useTap(f.household.id);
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
          <button key={a.id} className="zp-row" disabled={busy !== null} onClick={async () => (await tap("set_address", { id: a.id })) && onClose()}>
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

  const count = z.lines.reduce((n, l) => n + l.quantity, 0);
  return (
    <>
      <ZTop onBack={onBack} label="Back to Groceries" />
      <Hero
        label="Your Zepto cart"
        total={z.lines.length ? paiseText(total) : undefined}
        sub={
          z.lines.length
            ? `${count} item${count === 1 ? "" : "s"} · Zepto's fees come on the bill · arrives in minutes`
            : uncovered.length
              ? "Nothing in the cart yet. Every evening at 7, Sorted adds what tomorrow's food is short of. You can also build the cart from your list now."
              : "Nothing here. Your list has nothing to buy. Every evening at 7, Sorted adds what tomorrow's food is short of. Search below, or shop the aisles."
        }
      />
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
      {z.lines.length > 0 && (
        <>
          <div className="section-title">
            {bySorted ? "Added by Sorted" : "In your cart"} · {z.lines.length} item{z.lines.length === 1 ? "" : "s"}
          </div>
          <div className="zcart">
            {z.lines.map((l, n) => {
              const why = reason(f, l);
              return (
                <div key={l.id} className={`zitem${changing === l.id ? " busy" : ""}`}>
                  <CutOut itemId={l.item_id} name={l.product_name} image={l.image} n={n} onOpen={() => setCard({ name: l.product_name, brand: l.brand, pack: l.pack, pricePaise: l.price_paise, image: l.image })} />
                  <button className="nm" disabled={busy !== null} onClick={() => go({ at: "brand", line: l })} aria-label={`${l.product_name}. Swap the brand or pack`}>
                    {l.product_name}
                  </button>
                  <small>{[l.pack, paiseText(l.price_paise * l.quantity)].filter(Boolean).join(" · ")}</small>
                  {l.usual && <span className="usual">You buy this</span>}
                  {why && <small className="why">{why}</small>}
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
                  <span className="acts">
                    <button disabled={busy !== null} onClick={() => go({ at: "brand", line: l })} aria-label={`Swap ${l.product_name}`}>
                      Swap
                    </button>
                    <button disabled={busy !== null} onClick={() => remove(l)} aria-label={`Remove ${l.product_name}`}>
                      Remove
                    </button>
                  </span>
                </div>
              );
            })}
          </div>
        </>
      )}
      {uncovered.length > 0 && z.lines.length > 0 && (
        <button className="btn secondary" disabled={busy !== null} onClick={build}>
          {busy === "build" ? "Looking on Zepto…" : `Add ${uncovered.length} more from your list`}
        </button>
      )}
      <div className="zfind">
        <form
          className="zp-search"
          onSubmit={(e) => {
            e.preventDefault();
            void search();
          }}
        >
          <IconSearch />
          <input placeholder="Add anything from Zepto" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search Zepto" enterKeyHint="search" />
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
        {z.lines.length > 0 ? (
          <>
            <button className="btn" disabled={busy !== null} onClick={seeBill}>
              {busy === "quote" ? "Asking Zepto for the bill…" : `See Zepto's bill · ${paiseText(total)}`}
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
      <Dock>
        {chosen && sel === line.variant_id && qty === line.quantity && always === wasAlways ? (
          <button className="btn white" onClick={onBack}>
            Keep it · back to the cart
          </button>
        ) : (
          <button className="btn" disabled={busy !== null || !chosen || !chosen.inStock} onClick={use}>
            {busy === "put" ? "Changing your cart…" : chosen ? `Use this · ${paiseText(chosen.pricePaise * qty)}` : "Pick one above"}
          </button>
        )}
        {chosen && <span className="dock-hint">{chosen.name}</span>}
      </Dock>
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
      className={`btn zp-hold${holding ? " holding" : ""}`}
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
  const count = z.lines.reduce((n, l) => n + l.quantity, 0);
  return (
    <>
      <ZTop onBack={onBack} label="Edit cart" />
      <Hero
        label="Zepto's bill"
        total={paiseText(q.total_paise)}
        sub={`${count} item${count === 1 ? "" : "s"} · arrives in minutes`}
      />
      <div className="zbill">
        {z.lines.map((l) => (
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
          <div key={b.label} className="zp-line">
            <span>{b.label}</span>
            <b>{b.paise === 0 ? "Free" : paiseText(b.paise)}</b>
          </div>
        ))}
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
        <span className="zp-sub">{left > 0 ? `Price held until ${until}` : "This price is more than 10 minutes old"}</span>
      </div>
      <ErrorNote error={error} />
      <p className="zp-cap">You pay Zepto directly with any UPI app: GPay, PhonePe and so on.</p>
      <Dock>
        {left > 0 ? (
          <>
            <HoldButton label={`Hold to pay ${paiseText(q.total_paise)}`} busyLabel={busy === "pay" ? "Placing the order…" : "Asking Zepto…"} busy={busy !== null} onHeld={pay} />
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
      <ZTop onBack={onBack} />
      <Hero
        size={84}
        label="Waiting for your payment"
        total={paiseText(order.total_paise)}
        sub="This screen changes by itself once Zepto has the money."
      />
      {order.pay_link ? (
        qr && (
          <div className="zfloat zqr">
            <span className="zp-lbl">Or scan with any UPI app</span>
            <img src={qr} alt="QR code to pay Zepto" />
          </div>
        )
      ) : (
        <div className="zfloat">Zepto placed the order but didn't send a payment link. Open the Zepto app to pay for it there.</div>
      )}
      <p className="zp-cap">Money goes from you straight to Zepto. If nobody pays in 30 minutes, the order is dropped and the things go back to the cart. Once you drop an order, don't pay its old link.</p>
      <Dock>
        {/* A upi: link hands over to the UPI app by itself; opening it in a new tab leaves an empty page to close. */}
        {order.pay_link && (
          <a className="btn" href={order.pay_link} {...(/^upi:/i.test(order.pay_link) ? {} : { target: "_blank", rel: "noopener noreferrer" })}>
            Pay with my UPI app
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
  const toast = useToast();
  const [help, setHelp] = useState(false);
  const [back, setBack] = useState<Set<string>>(new Set());
  const at = order.paid_at ?? order.created_at;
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
      <div className="zpaid">
        <ZeptoBag size={160} tilt={14} />
        <h1 className="hl-big">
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
      <div className="ing-grid">
        {order.items.map((i, n) => (
          <div key={n} className="dish-cell">
            <Ing id={cutoutOf(i.wanted, i.name)} name={plain(i.wanted || i.name)} size={60} />
            <b>{plain(i.wanted || i.name)}</b>
            <span className="st ok">Bought</span>
            <small>{`${i.pack ?? ""}${i.quantity > 1 ? ` × ${i.quantity}` : ""}`}</small>
          </div>
        ))}
      </div>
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
    <Link className={`kit-zepto${waiting ? " card float" : ""}`} to={waiting ? "/zepto?order=waiting" : z.lines.length || paid ? "/zepto" : "/groceries"}>
      <ZeptoBag size={40} float={false} />
      <span className="grow">
        <b>{title}</b>
        <span className="line">{line}</span>
      </span>
      <span className="go">{z.connected ? "Open" : "Connect"}</span>
    </Link>
  );
}

/** Money: what this home paid Zepto through Sorted this month, who paid it, and what each person's
 *  equal share leaves them owing; then the orders behind it, each with a small kraft bag. */
export function GrocerySpend({ f }: { f: HomeFacts }) {
  const { householdId } = useSession();
  const z = useZepto(householdId).data;
  if (!z) return null;
  const month = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(0, 7);
  const inIst = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const mine = z.orders.filter((o) => inIst(o.paid_at ?? o.created_at).startsWith(month));
  if (!z.connected && !z.orders.length)
    return !INVITE ? null : (
      <section className="stack">
        <div className="section-title">Groceries</div>
        <Link className="kit-zepto" to="/groceries">
          <ZeptoBag size={40} float={false} />
          <span className="grow">
            <b>Connect Zepto in Groceries</b>
            <span className="line">What you spend there shows here, with who paid and who owes.</span>
          </span>
          <span className="go">Connect</span>
        </Link>
      </section>
    );
  const total = mine.reduce((s, o) => s + o.total_paise, 0);
  const people = f.members?.length ? f.members : [];
  const share = people.length ? total / people.length : 0;
  const me = f.me?.id;
  const initials = (n: string) =>
    n
      .split(/\s+/)
      .map((w) => w[0] ?? "")
      .join("")
      .slice(0, 2)
      .toUpperCase();
  return (
    <section className="stack" style={{ gap: 22 }}>
      <div className="money-big">
        <span className="k">Groceries this month, on Zepto through Sorted</span>
        <span className="n">{paiseText(total)}</span>
        <span className="s">
          {mine.length ? `${mine.length} order${mine.length === 1 ? "" : "s"}` : "No orders yet this month"}
          {people.length > 1 && total > 0 ? ` · split equally, ${paiseText(Math.round(share))} each` : ""}
        </span>
      </div>
      {people.length > 0 && (
        <div className="mates">
          {people.map((m) => {
            const paid = mine.filter((o) => o.placed_by === m.name).reduce((s, o) => s + o.total_paise, 0);
            const owes = people.length > 1 ? Math.round(share - paid) : 0;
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
      )}
      {z.orders.length > 0 && (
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
      )}
      <span className="small muted">Paid by UPI straight to Zepto. Orders made in the Zepto app itself aren't counted here. The split is a guide: Sorted never moves money between you.</span>
    </section>
  );
}
