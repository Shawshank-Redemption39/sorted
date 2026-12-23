// The cook's side of the app. Chosen at sign-in: she arrives here from her WhatsApp login link,
// or by tapping "I'm the cook" on the welcome screen.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { Icon, Spinner, Top } from "../components/ui";
import { Dock } from "../components/Cutout";
import { WelcomeArt } from "../family/Welcome";
import { rpc } from "../lib/data";
import { ensureSession } from "../lib/supabase";
import { LANGUAGE_NAMES, COOK_LANGUAGES, type CookLanguage } from "../lib/engines";
import { LOGIN_HASH, isCookLoginLink, useCookFacts, useRefreshCook } from "./data";
import { storedLanguage, useWords, WordsProvider } from "./words";
import { Aaj } from "./Aaj";
import { Kal } from "./Kal";
import { MealScreen } from "./MealScreen";
import { CheckScreen } from "./CheckScreen";
import { Leave } from "./Leave";
import { MereGhar } from "./MereGhar";
import { Hisaab } from "./Hisaab";
import { CookSettings } from "./CookSettings";
import "./cook.css";


type LinkState = "none" | "working" | "old" | "locked";

export function CookSide() {
  const loc = useLocation();
  const nav = useNavigate();
  const q = useCookFacts();
  const refresh = useRefreshCook();
  const [link, setLink] = useState<LinkState>(isCookLoginLink(loc.hash) ? "working" : "none");
  const tried = useRef<string | null>(null);

  // She opened her one-time link from WhatsApp: hand it in, then show her day.
  useEffect(() => {
    if (!isCookLoginLink(loc.hash)) return;
    const token = loc.hash.slice(LOGIN_HASH.length);
    if (tried.current === token) return;
    tried.current = token;
    setLink("working");
    (async () => {
      try {
        await ensureSession();
        const r = await rpc<{ status: string }>("cook_login", { p_token: token });
        if (r.status === "ok") {
          await refresh();
          setLink("none");
        } else setLink(r.status === "too_many_tries" ? "locked" : "old");
      } catch {
        setLink("old");
      }
      // The link's secret leaves the address bar either way.
      nav("/cook", { replace: true });
    })();
  }, [loc.hash, nav, refresh]);

  // An old link opened while already signed in changes nothing: forget its problem, so it isn't
  // shown later on the login screen after a logout.
  const signedIn = Boolean(q.data);
  useEffect(() => {
    if (signedIn && (link === "old" || link === "locked")) setLink("none");
  }, [signedIn, link]);

  // The language she picked before signing in becomes her saved one.
  const saved = useRef(false);
  useEffect(() => {
    const mine = q.data?.cook.language;
    const picked = storedLanguage();
    if (!mine || saved.current) return;
    saved.current = true;
    if (mine === "hinglish" && picked !== "hinglish") rpc("cook_save_settings", { p_language: picked }).then(refresh).catch(() => {});
  }, [q.data?.cook.language, refresh]);

  const saveLanguage = (l: CookLanguage) => {
    if (q.data) rpc("cook_save_settings", { p_language: l }).then(refresh).catch(() => {});
  };

  return (
    <WordsProvider server={q.data?.cook.language} onChange={saveLanguage}>
      {link === "working" || q.isLoading ? (
        <Working show={link === "working"} />
      ) : !q.data ? (
        <Login problem={link} />
      ) : (
        <Routes>
          <Route path="/cook" element={<Aaj />} />
          <Route path="/cook/kal" element={<Kal />} />
          <Route path="/cook/ghar" element={<MereGhar />} />
          <Route path="/cook/hisaab" element={<Hisaab />} />
          <Route path="/cook/settings" element={<CookSettings />} />
          <Route path="/cook/leave" element={<Leave />} />
          <Route path="/cook/home/:home/check/:date" element={<CheckScreen />} />
          <Route path="/cook/home/:home/:date/:meal" element={<MealScreen />} />
          <Route path="*" element={<Navigate to="/cook" replace />} />
        </Routes>
      )}
    </WordsProvider>
  );
}

function Working({ show }: { show: boolean }) {
  const { t } = useWords();
  return (
    <div className="page no-nav">
      <Spinner />
      {show && <p className="center muted">{t("login_working")}</p>}
    </div>
  );
}

export function LanguageChips() {
  const { lang, setLang } = useWords();
  return (
    <div className="row wrap" role="group">
      {COOK_LANGUAGES.map((l) => (
        <button key={l} type="button" className={`chip${l === lang ? " on" : ""}`} aria-pressed={l === lang} onClick={() => setLang(l)}>
          {LANGUAGE_NAMES[l]}
        </button>
      ))}
    </div>
  );
}

/** "WhatsApp se login": she sends the first message, the bot replies with her link. */
function Login({ problem }: { problem: LinkState }) {
  const { t } = useWords();
  const nav = useNavigate();
  const number = (import.meta.env.VITE_SORTED_WHATSAPP as string | undefined)?.replace(/\D/g, "");
  return (
    <div className="page no-nav cook-login">
      <WelcomeArt small />
      <div className="stack tight">
        <span className="kicker-k">{t("cook_app")}</span>
        <h1 className="hl-big">{t("hello")}</h1>
      </div>
      {problem === "old" && <div className="error">{t("login_old")}</div>}
      {problem === "locked" && <div className="error">{t("login_locked")}</div>}
      <section className="cook-sec">
        <h2 className="cook-h">{t("login_title")}</h2>
        <p className="cook-lead">{t("login_how")}</p>
        {!number && <p className="note">{t("login_no_number")}</p>}
        <p className="small muted">{t("never_first")}</p>
      </section>
      <section className="cook-sec">
        <span className="section-title">{t("language")}</span>
        <LanguageChips />
      </section>
      <Dock>
        {number && (
          <a className="btn wa" href={`https://wa.me/${number}?text=Login`} target="_blank" rel="noreferrer">
            <Icon name="whatsapp" /> {t("login_button")}
          </a>
        )}
        <button className="btn ghost" onClick={() => nav("/")}>
          {t("im_family")}
        </button>
      </Dock>
    </div>
  );
}

/** The house in the home pill and on Mere ghar. */
export function HouseIcon({ size = 17 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 11 12 4l8 7v9h-5v-6H9v6H4z" />
    </svg>
  );
}

/** The top of a screen the cook reached from Aaj: the orange way back, and an optional white button. */
export function CookTop({ back = "/cook", right }: { back?: string; right?: ReactNode }) {
  const { t } = useWords();
  return <Top back={back} backLabel={t("back")} right={right} />;
}
