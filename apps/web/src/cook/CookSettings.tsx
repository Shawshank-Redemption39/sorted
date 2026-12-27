// Her settings: language, read aloud, and signing out. Nothing comes to her unless she asks.
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Top } from "../components/ui";
import { rpc } from "../lib/data";
import { useSession } from "../lib/session";
import { useCookFacts, useRefreshCook } from "./data";
import { LanguageChips } from "./CookSide";
import { canSpeak, speak, useWords } from "./words";
import { Sign } from "../components/Sign";

export function CookSettings() {
  const w = useWords();
  const nav = useNavigate();
  const qc = useQueryClient();
  const f = useCookFacts().data;
  const refresh = useRefreshCook();
  const { signOut } = useSession();
  if (!f) return <div className="page no-nav" />;

  async function toggleReadAloud() {
    const on = !f!.cook.read_aloud;
    await rpc("cook_save_settings", { p_read_aloud: on });
    await refresh();
    if (on) speak(w.lang, w.t("read_aloud_sub"));
  }

  async function leave() {
    await rpc("cook_sign_out").catch(() => {});
    await signOut();
    qc.removeQueries({ queryKey: ["cook-facts"] });
    nav("/cook", { replace: true });
  }

  return (
    <div className="page no-nav">
      <Top back="/cook" title={w.t("settings")} />
      <div className="card">
        <div className="section-title">{w.t("language")}</div>
        <LanguageChips />
      </div>
      {canSpeak() && (
        <button type="button" className={`dish${f.cook.read_aloud ? " on" : ""}`} aria-pressed={f.cook.read_aloud} onClick={toggleReadAloud}>
          <span className="tick">{f.cook.read_aloud && <Sign of="tick" weight={3} />}</span>
          <span className="stack tight">
            <span className="name">{w.t("read_aloud")}</span>
            <span className="ings">{w.t("read_aloud_sub")}</span>
          </span>
        </button>
      )}
      <div className="card flat">
        <b>
          {w.t("whatsapp_linked")}
          {f.cook.phone_tail ? ` · ••••• ••${f.cook.phone_tail}` : ""}
        </b>
        <span className="small muted">{w.t("never_first")}</span>
      </div>
      <div style={{ flex: 1 }} />
      <button className="btn ghost" onClick={leave}>
        {w.t("sign_out")}
      </button>
    </div>
  );
}
