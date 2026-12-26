import { useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { ErrorNote, Top } from "../components/ui";
import { flash } from "../components/Flash";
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
    <div className="page no-nav">
      <div className="hero">
        <div className="logo">S</div>
        <h2>Your kitchen, sorted.</h2>
        <p className="muted">You pick the food in the app. Your cook checks the ingredients on WhatsApp during the visit. You buy what's missing. No more last-minute phone call.</p>
      </div>
      <div style={{ flex: 1 }} />
      <div className="stack">
        <Link className="btn" to={code ? `/join?code=${encodeURIComponent(code)}` : "/create"}>
          {code ? "Join this home" : "Set up my home"}
        </Link>
        <Link className="btn secondary" to={code ? "/create" : "/join"}>
          {code ? "Set up a new home instead" : "Join my family's home"}
        </Link>
        <p className="small muted center">No passwords. You pick a name, and the home's admin lets you in once.</p>
        <Link className="btn ghost" to="/cook">
          Main cook hoon · I'm the cook
        </Link>
      </div>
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
    <div className="page no-nav">
      <Top back="/" />
      <h2>Set up your home</h2>
      <p className="muted">You'll be the admin. You add your cook and let family members in.</p>
      <div className="field">
        <label htmlFor="home">What do you call your home?</label>
        <input id="home" className="input" placeholder="Sharma ghar" value={home} maxLength={60} onChange={(e) => setHome(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="name">Your name</label>
        <input id="name" className="input" placeholder="Priya" value={name} maxLength={30} onChange={(e) => setName(e.target.value)} />
        {name.trim().length > 1 && !username && <span className="small wrong">Use only letters and numbers, like Priya.</span>}
        <span className="small muted">This is how your family sees you. Use the same name to come back on another phone.</span>
      </div>
      <ErrorNote error={error} />
      <p className="small muted">By continuing you agree that Sorted keeps your meals, list and your cook's messages to run this pilot for your home.</p>
      <div className="bottom-bar">
        <button className="btn" disabled={!username || !home.trim() || busy} onClick={submit}>
          {busy ? "Setting up…" : "Continue"}
        </button>
      </div>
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
        nav("/waiting", { replace: true, state: { home: r.household_name } });
      }
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page no-nav">
      <Top back="/" />
      <h2>Join your family's home</h2>
      <p className="muted">Ask whoever set up Sorted for the house code. If you've joined before, use the same name, and someone at home lets you back in.</p>
      <div className="field">
        <label htmlFor="code">House code</label>
        <input id="code" className="input code" placeholder="KX7M-42RD" value={code} autoCapitalize="characters" autoComplete="off" onChange={(e) => setCode(e.target.value)} />
        {clean ? (
          <span className="small muted">{formatHouseCode(clean)}</span>
        ) : (
          code.replace(/[\s\-_.]/g, "").length >= 8 && <span className="small wrong">A house code has 8 letters and numbers, like KX7M-42RD, and never O, I, L, 0 or 1.</span>
        )}
      </div>
      <div className="field">
        <label htmlFor="name">Your name</label>
        <input id="name" className="input" placeholder="Rohan" value={name} maxLength={30} onChange={(e) => setName(e.target.value)} />
        {name.trim().length > 1 && !username && <span className="small wrong">Use only letters and numbers, like Priya.</span>}
      </div>
      <ErrorNote error={error} />
      <div className="bottom-bar">
        <button className="btn" disabled={!clean || !username || busy} onClick={submit}>
          {busy ? "Asking…" : "Ask to join"}
        </button>
      </div>
    </div>
  );
}

export function Waiting() {
  const { memberships, signOut } = useSession();
  const waiting = memberships.filter((m) => m.status === "waiting");
  const nav = useNavigate();
  const back = Boolean(waiting[0]?.return_of); // a known person on a new phone: anyone at home lets them in
  const asked = (useLocation().state as { home?: string } | null)?.home;
  const at = waiting[0]?.household_name ?? asked;
  const home = at ? <b>{at}</b> : "the home";
  return (
    <div className="page no-nav">
      <div className="hero">
        <div className="logo">⏳</div>
        <h2>{back ? "Waiting to be let back in" : "Waiting for the admin"}</h2>
        {back ? (
          <p className="muted">
            <b>{waiting[0]?.username}</b> is already in {home}. Ask anyone at home to open House in Sorted and tap Let in, or do it yourself on your old phone. This page then opens by itself.
          </p>
        ) : (
          <p className="muted">
            We've asked {home}'s admin to let you in as <b>{waiting[0]?.username}</b>. This page opens by itself once they approve.
          </p>
        )}
        <p className="small muted">Tip: send them a quick message so they know to open Sorted.</p>
      </div>
      <div style={{ flex: 1 }} />
      <div className="stack">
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
