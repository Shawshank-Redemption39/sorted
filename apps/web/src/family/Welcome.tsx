import { useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { flash } from "../components/Flash";
import { ErrorNote, Top } from "../components/ui";
import { Ing, Plate } from "../components/Plate";
import { Dock } from "../components/Cutout";
import "./start.css";
import { rpc } from "../lib/data";
import { formatHouseCode, normalizeHouseCode, normalizeUsername } from "../lib/engines";
import { rememberHomeName, useSession } from "../lib/session";
import { friendlyError } from "../lib/supabase";
import { SetupStory, markStorySeen, storySeen } from "./Story";

export function Welcome() {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const code = params.get("code");
  // A new person sees the story first, once, and then adds their home. Skip shows every way in
  // (set up, join, cook). Someone opening a family invite goes straight to joining.
  const [story, setStory] = useState(() => !code && !storySeen());
  if (story) return <SetupStory onDone={() => nav("/create")} onSkip={() => setStory(false)} />;
  return (
    <div className="page no-nav welcome start">
      <div className="welcome-top">
        <Link className="mini" to="/cook">
          Main cook hoon · I'm the cook
        </Link>
      </div>
      <WelcomeArt />
      <div className="start-head">
        <h1 className="hl-big">Your kitchen, sorted.</h1>
        <p className="hl-sub">You pick the food in the app. Your cook checks the ingredients on WhatsApp during the visit. You buy what's missing. No more last-minute phone call.</p>
        <p className="hl-sub">No passwords. You pick a name, and the home's admin lets you in once.</p>
      </div>
      <Dock>
        <Link className="btn" to={code ? `/join?code=${encodeURIComponent(code)}` : "/create"}>
          {code ? "Join this home" : "Set up my home"} <Arrow />
        </Link>
        <Link className="btn ghost" to={code ? "/create" : "/join"}>
          {code ? "Set up a new home instead" : "Join my family's home"}
        </Link>
      </Dock>
    </div>
  );
}

/** The arrow on a pill that goes on. */
export function Arrow() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}

/** Plates and loose ingredients floating over the page: what Sorted is about, before any words. */
export function WelcomeArt({ small }: { small?: boolean }) {
  const k = small ? 0.72 : 1;
  const z = (n: number) => Math.round(n * k);
  return (
    <div className={`welcome-art start-art${small ? " small" : ""}`} aria-hidden="true">
      <span className="wa-p p1"><Plate name="Dal tadka" id="dal_tadka" size={z(232)} /></span>
      <span className="wa-p p2"><Plate name="Aloo paratha" id="aloo_paratha" size={z(140)} /></span>
      <span className="wa-p p3"><Plate name="Rajma" id="rajma" size={z(156)} /></span>
      <span className="wa-i i1"><Ing name="tomato" size={z(70)} /></span>
      <span className="wa-i i2"><Ing name="green_chilli" size={z(58)} /></span>
      <span className="wa-i i3"><Ing name="onion" size={z(64)} /></span>
      <span className="wa-i i4"><Ing name="coriander_leaves" size={z(60)} /></span>
    </div>
  );
}

export function CreateHome() {
  const nav = useNavigate();
  const { refresh, chooseHome } = useSession();
  const [home, setHome] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const username = normalizeUsername(name);

  async function submit() {
    if (!username || !home.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const r = await rpc<{ household_id: string; name: string }>("create_household", { p_name: home.trim(), p_username: username });
      rememberHomeName(r.household_id, r.name);
      chooseHome(r.household_id);
      await refresh();
      nav("/setup/1", { replace: true });
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page no-nav start floaty">
      <span className="start-float" aria-hidden="true">
        <Plate name="Aloo paratha" id="aloo_paratha" size={230} />
      </span>
      <Top back="/" />
      <div className="start-head">
        <h1 className="hl-big mid">Set up your home</h1>
        <p className="hl-sub">You'll be the admin. You add your cook and let family members in.</p>
      </div>
      <div className="field start-field">
        <label htmlFor="home">What do you call your home?</label>
        <input id="home" className="input" placeholder="Sharma ghar" value={home} maxLength={60} onChange={(e) => setHome(e.target.value)} />
      </div>
      <div className="field start-field">
        <label htmlFor="name">Your name</label>
        <input id="name" className="input" placeholder="Priya" value={name} maxLength={30} onChange={(e) => setName(e.target.value)} />
        {name.trim().length > 1 && !username && <span className="small wrong">Use only letters and numbers, like Priya.</span>}
        <span className="small muted">This is how your family sees you. Use the same name to come back on another phone.</span>
      </div>
      <ErrorNote error={error} />
      <p className="small muted">By continuing you agree that Sorted keeps your meals, list and your cook's messages to run this pilot for your home.</p>
      <Dock>
        <button className="btn" disabled={!username || !home.trim() || busy} onClick={submit}>
          {busy ? "Setting up…" : "Continue"} {!busy && <Arrow />}
        </button>
      </Dock>
    </div>
  );
}

const JOIN_ERRORS: Record<string, string> = {
  wrong_code: "That code didn't match a home. Check it with whoever shared it.",
  too_many_tries: "Too many wrong codes from this phone. Please try again in an hour.",
  name_waiting: "Someone with this name is already waiting to be let in there. Use another name, or ask the home's admin.",
  bad_username: "Please use a name between 2 and 30 letters.",
};

export function JoinHome() {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const { refresh, chooseHome, householdId } = useSession();
  const [code, setCode] = useState(params.get("code") ?? "");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const clean = normalizeHouseCode(code);
  const username = normalizeUsername(name);

  async function submit() {
    if (!clean || !username) return;
    setBusy(true);
    setError(null);
    try {
      const r = await rpc<{ status: string; household_id?: string; household_name?: string; member_id?: string; back?: boolean }>("request_join", { p_code: clean, p_username: username });
      if (JOIN_ERRORS[r.status]) {
        setError(JOIN_ERRORS[r.status]!);
        return;
      }
      markStorySeen(); // it is about setting up a new home, not for someone joining one
      await refresh();
      if (r.status === "signed_in" && r.household_id) {
        if (r.household_name) rememberHomeName(r.household_id, r.household_name);
        chooseHome(r.household_id);
        nav("/", { replace: true });
      } else if (householdId) {
        // Already in a home: it stays open, so the wait is said in a line instead of a page.
        nav("/", { replace: true });
        flash(`Asked ${r.household_name ?? "the home"}. ${r.back ? "Someone" : "An admin"} there lets you in`);
      } else {
        // A waiting person can't read the home yet: its name comes along, and is kept for later opens.
        if (r.household_name) sessionStorage.setItem("sorted-waiting-home", r.household_name);
        nav("/waiting", { replace: true, state: { home: r.household_name } });
      }
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page no-nav start floaty">
      <span className="start-float" aria-hidden="true">
        <Plate name="Chole" id="chole" size={230} />
      </span>
      <Top back="/" />
      <div className="start-head">
        <h1 className="hl-big mid">Join your family's home</h1>
        <p className="hl-sub">Ask whoever set up Sorted for the house code. If you've joined before, use the same name and you're straight back in.</p>
      </div>
      <div className="field start-field">
        <label htmlFor="code">House code</label>
        <input id="code" className="input code" placeholder="KX7M-42RD" value={code} autoCapitalize="characters" autoComplete="off" onChange={(e) => setCode(e.target.value)} />
        {clean ? (
          <span className="small muted">{formatHouseCode(clean)}</span>
        ) : (
          code.replace(/[\s\-_.]/g, "").length >= 8 && <span className="small wrong">A house code has 8 letters and numbers, like KX7M-42RD, and never O, I, L, 0 or 1.</span>
        )}
      </div>
      <div className="field start-field">
        <label htmlFor="name">Your name</label>
        <input id="name" className="input" placeholder="Rohan" value={name} maxLength={30} onChange={(e) => setName(e.target.value)} />
        {name.trim().length > 1 && !username && <span className="small wrong">Use only letters and numbers, like Priya.</span>}
      </div>
      <ErrorNote error={error} />
      <Dock>
        <button className="btn" disabled={!clean || !username || busy} onClick={submit}>
          {busy ? "Asking…" : "Ask to join"} {!busy && <Arrow />}
        </button>
      </Dock>
    </div>
  );
}

export function Waiting() {
  const { memberships, signOut } = useSession();
  const waiting = memberships.filter((m) => m.status === "waiting");
  const nav = useNavigate();
  const loc = useLocation();
  const home = waiting[0]?.household_name ?? (loc.state as { home?: string } | null)?.home ?? sessionStorage.getItem("sorted-waiting-home");
  const back = Boolean(waiting[0]?.return_of); // a known person on a new phone: anyone at home lets them in
  const theirs = home ? <b>{home}</b> : "the home";
  return (
    <div className="page no-nav start">
      <WelcomeArt small />
      <div className="start-head">
        <h1 className="hl-big mid">{back ? "Waiting to be let back in" : "Waiting for the admin"}</h1>
        {back ? (
          <p className="hl-sub">
            <b>{waiting[0]?.username}</b> is already in {theirs}. Ask anyone at home to open Sorted, tap the round button and then Let in, or do it yourself on your old phone. This page then opens by itself.
          </p>
        ) : (
          <>
            <p className="hl-sub">
              We've asked {theirs}'s admin to let you in as <b>{waiting[0]?.username}</b>. This page opens by itself once they approve.
            </p>
            <p className="hl-sub">Tip: send them a quick message so they know to open Sorted.</p>
          </>
        )}
      </div>
      <div className="start-more">
        <button className="btn secondary" onClick={() => nav("/join")}>
          Join a different home
        </button>
        <button className="btn ghost" onClick={signOut}>
          Start over on this phone
        </button>
      </div>
    </div>
  );
}
