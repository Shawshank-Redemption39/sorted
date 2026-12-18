// The cook's side of the app. Chosen at sign-in: she arrives here from her WhatsApp login link,
// or by tapping "I'm the cook" on the welcome screen.
import { useEffect, useRef, useState } from "react";
import { Navigate, NavLink, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { Icon, Spinner } from "../components/ui";
import { rpc } from "../lib/data";
import { ensureSession } from "../lib/supabase";
import { LANGUAGE_NAMES, COOK_LANGUAGES, type CookLanguage } from "../lib/engines";
import { useCookFacts, useRefreshCook } from "./data";
import { storedLanguage, useWords, WordsProvider } from "./words";
import { Aaj } from "./Aaj";
import { Kal } from "./Kal";
import { MealScreen } from "./MealScreen";
import { CheckScreen } from "./CheckScreen";
import { Leave } from "./Leave";
import { MereGhar } from "./MereGhar";
import { Hisaab } from "./Hisaab";
import { CookSettings } from "./CookSettings";

const LOGIN_HASH = "#cook-login=";
export const isCookLoginLink = (hash: string) => hash.startsWith(LOGIN_HASH);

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
    <div className="page no-nav">
      <div className="hero">
        <div className="logo">S</div>
        <span className="small muted">{t("cook_app")}</span>
        <h2>{t("hello")}</h2>
      </div>
      {problem === "old" && <div className="error">{t("login_old")}</div>}
      {problem === "locked" && <div className="error">{t("login_locked")}</div>}
      <div className="card">
        <div className="section-title">{t("language")}</div>
        <LanguageChips />
      </div>
      <div className="card">
        <h3>{t("login_title")}</h3>
        <p className="cook-lead">{t("login_how")}</p>
        {number ? (
          <a className="btn wa" href={`https://wa.me/${number}?text=Login`} target="_blank" rel="noreferrer">
            <Icon name="whatsapp" /> {t("login_button")}
          </a>
        ) : (
          <p className="note">{t("login_no_number")}</p>
        )}
        <p className="small muted">{t("never_first")}</p>
      </div>
      <div style={{ flex: 1 }} />
      <button className="btn ghost" onClick={() => nav("/")}>
        {t("im_family")}
      </button>
    </div>
  );
}

export function CookNav() {
  const { t } = useWords();
  return (
    <nav className="nav">
      <NavLink to="/cook" end>
        <Icon name="pick" />
        {t("tab_today")}
      </NavLink>
      <NavLink to="/cook/kal">
        <Icon name="calendar" />
        {t("tab_tomorrow")}
      </NavLink>
      <NavLink to="/cook/ghar">
        <Icon name="home" />
        {t("tab_homes")}
      </NavLink>
      <NavLink to="/cook/hisaab">
        <Icon name="rupee" />
        {t("tab_pay")}
      </NavLink>
    </nav>
  );
}
