// Her settings: language, read aloud, and signing out. Nothing comes to her unless she asks.
import { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { ErrorNote, Sheet, Top } from "../components/ui";
import { rpc } from "../lib/data";
import { useSession } from "../lib/session";
import { useCookFacts, useRefreshCook } from "./data";
import { LanguageChips } from "./CookSide";
import { canSpeak, speak, useWords } from "./words";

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
    <div className="page no-nav">
      <Top back={from} title={w.t("settings")} />
      <div className="card">
        <span className="label">{w.t("language")}</span>
        <LanguageChips />
      </div>
      {canSpeak() && (
        <button type="button" className={`dish${f.cook.read_aloud ? " on" : ""}`} aria-pressed={f.cook.read_aloud} disabled={busy} onClick={toggleReadAloud}>
          <span className="tick">{f.cook.read_aloud ? "✓" : ""}</span>
          <span className="stack tight">
            <span className="name">{w.t("read_aloud")}</span>
            <span className="ings">{w.t("read_aloud_sub")}</span>
          </span>
        </button>
      )}
      <ErrorNote error={error} />
      <div className="card flat">
        <span className="line go">
          {w.t("whatsapp_linked")}
          {f.cook.phone_tail ? ` · ••••• ••${f.cook.phone_tail}` : ""}
        </span>
        <span className="small muted">{w.t("never_first")}</span>
      </div>
      <div style={{ flex: 1 }} />
      <button className="btn ghost" onClick={() => setAsking(true)}>
        {w.t("sign_out")}
      </button>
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
