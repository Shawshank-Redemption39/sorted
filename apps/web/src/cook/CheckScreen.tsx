// The check for a cooking day: every main ingredient as a tile. She taps what is short and sends,
// or says everything is there. The same step as answering the bot's check on WhatsApp.
import { useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { ErrorNote, Top } from "../components/ui";
import { addDays, ingredientsOf, ist, mealsOfDay, type CookMealRow, type TapMissing } from "../lib/engines";
import { asHome, cookTap, useCookFacts, useRefreshCook } from "./data";
import { ItemTile, itemKey, type ItemState } from "./parts";
import { useWords } from "./words";

export function CheckScreen() {
  const { home: homeId, date } = useParams();
  const w = useWords();
  const nav = useNavigate();
  const f = useCookFacts().data;
  const refresh = useRefreshCook();
  const [marks, setMarks] = useState<Record<string, ItemState>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const h = f?.homes.find((x) => x.household.id === homeId);
  if (!f) return <div className="page no-nav" />;
  if (!h || !date) return <Navigate to="/cook/kal" replace />;
  const today = ist(new Date()).date;
  const meals = (mealsOfDay(asHome(h, f.now), date) as CookMealRow[]).filter((m) => m.id && m.dishes.length && !m.no_cooking && !m.started_at && !m.cooked_at);
  const items = ingredientsOf(meals.flatMap((m) => m.dishes));
  const missing: TapMissing[] = items.filter((i) => (marks[itemKey(i)] ?? "have") !== "have").map((i) => ({ item_id: i.item_id, name: i.name, status: marks[itemKey(i)] as "out" | "low" }));
  const day = date === today ? w.t("today") : date === addDays(today, 1) ? w.t("tomorrow") : w.dayName(date);

  async function send() {
    setBusy(true);
    setError(null);
    try {
      const r = await cookTap({ type: "check", household_id: h!.household.id, date: date!, picked: Object.fromEntries(meals.map((m) => [m.id, m.picked_at])), missing });
      await refresh();
      if (r.ok) nav("/cook/kal", { replace: true, state: { told: true } });
      else {
        setMarks({});
        setError(w.t(r.error === "menu_changed" ? "menu_changed_retry" : "error_generic"));
      }
    } catch (e) {
      setError(w.t(/fetch|network/i.test(String((e as Error)?.message)) ? "offline" : "error_generic"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page no-nav">
      <Top back="/cook/kal" title={h.household.name} />
      <h2>{w.t("check_title", { day })}</h2>
      {meals.map((m) => (
        <div className="job-when" key={m.meal}>
          {w.meal(m.meal)}: {m.dishes.map((d) => w.dish(d)).join(", ")}
        </div>
      ))}
      {meals.length === 0 ? (
        <>
          <div className="note">{w.t("not_decided")}</div>
          <div className="bottom-bar">
            <Link className="btn" to="/cook/kal" replace>
              {w.t("tomorrow_menu")}
            </Link>
          </div>
        </>
      ) : (
        <>
          <p className="small muted">{w.t("tap_to_mark")}</p>
          <div className="tiles">
            {items.map((i) => (
              <ItemTile key={itemKey(i)} item={i} state={marks[itemKey(i)] ?? "have"} onChange={(s) => {
                  setError(null);
                  setMarks({ ...marks, [itemKey(i)]: s });
                }} />
            ))}
          </div>
          <div className="bottom-bar">
            <ErrorNote error={error} />
            <button className="btn" disabled={busy} onClick={send}>
              {missing.length ? w.t("send_n", { n: missing.length }) : `✓ ${w.t("all_there")}`}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
