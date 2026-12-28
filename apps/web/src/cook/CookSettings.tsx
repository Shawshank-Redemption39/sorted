// Her settings: language, read aloud, and signing out. Nothing comes to her unless she asks.
import { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { ErrorNote, Sheet } from "../components/ui";
import { rpc } from "../lib/data";
import { useSession } from "../lib/session";
import { useCookFacts, useRefreshCook } from "./data";
import { CookTop, LanguageChips } from "./CookSide";
import { canSpeak, speak, useWords } from "./words";
import { Sign } from "../components/Sign";

export function CookSettings() {
  const w = useWords();
  const nav = useNavigate();
  const qc = useQueryClient();
  const f = useCookFacts().data;
  const refresh = useRefreshCook();
  const { signOut } = useSession();
  // Back goes to the tab she opened settings from.
  const from = (useLocation().state as { from?: string } | null)?.from ?? "/cook";
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!f) return <div className="page no-nav" />;

  async function toggleReadAloud() {
    const on = !f!.cook.read_aloud;
    setBusy(true);
    setError(null);
    try {
      await rpc("cook_save_settings", { p_read_aloud: on });
      await refresh();
      if (on) speak(w.lang, w.t("read_aloud_sub"));
    } catch (e) {
      setError(w.t(/fetch|network/i.test(String((e as Error)?.message)) ? "offline" : "error_generic"));
    } finally {
      setBusy(false);
    }
  }

  async function leave() {
    await rpc("cook_sign_out").catch(() => {});
    await signOut();
    qc.removeQueries({ queryKey: ["cook-facts"] });
    nav("/cook", { replace: true });
  }

  return (
    <div className="page no-nav cook-settings">
      <CookTop back={from} />
      <h1 className="hl-big">{w.t("settings")}</h1>
      <section className="cook-sec">
        <h2 className="cook-h">{w.t("language")}</h2>
        <LanguageChips />
      </section>
      {canSpeak() && (
        <section className="cook-sec">
          <button type="button" className={`leave-home${f.cook.read_aloud ? " on" : ""}`} aria-pressed={f.cook.read_aloud} disabled={busy} onClick={toggleReadAloud}>
            <span className="lh-ic" aria-hidden="true">
              <SpeakerIcon />
            </span>
            <span className="lh-t">
              <b>{w.t("read_aloud")}</b>
              <span>{w.t("read_aloud_sub")}</span>
            </span>
            <span className="lh-tick" aria-hidden="true">{f.cook.read_aloud && <Sign of="tick" size={16} weight={3} />}</span>
          </button>
        </section>
      )}
      <ErrorNote error={error} />
      <section className="cook-sec">
        <span className="st ok">
          {w.t("whatsapp_linked")}
          {f.cook.phone_tail ? ` · ••••• ••${f.cook.phone_tail}` : ""}
        </span>
        <span className="small muted">{w.t("never_first")}</span>
      </section>
      <section className="cook-sec">
        <button className="btn ghost cook-out" onClick={() => setAsking(true)}>
          {w.t("sign_out")}
        </button>
      </section>
      {asking && (
        <Sheet onClose={() => setAsking(false)}>
          <h3>{w.t("sign_out_q")}</h3>
          <p className="cook-lead muted">{w.t("sign_out_how")}</p>
          <div className="sheet-foot">
            <button className="btn secondary" onClick={() => setAsking(false)}>
              {w.t("no")}
            </button>
            <button className="btn ghost" onClick={leave}>
              {w.t("sign_out")}
            </button>
          </div>
        </Sheet>
      )}
    </div>
  );
}

function SpeakerIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />
      <path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" />
    </svg>
  );
}
