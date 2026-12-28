// The check for a cooking day: every main ingredient as a big dish. The cook taps what has run out and
// tells the home, or says everything is there. The same step as answering the bot's check on WhatsApp.
// After sending, the dishes the cook marked float on a thank-you screen.
import { useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { ErrorNote } from "../components/ui";
import { Dock } from "../components/Cutout";
import { Ing } from "../components/Plate";
import { addDays, ingredientsOf, ist, mealsOfDay, type CookMealRow, type Ingredient, type TapMissing } from "../lib/engines";
import { asHome, cookTap, useCookFacts, useRefreshCook } from "./data";
import { CookTop } from "./CookSide";
import { Arrow, ItemTile, itemKey, type ItemState } from "./parts";
import { useWords } from "./words";
import { Sign } from "../components/Sign";

export function CheckScreen() {
  const { home: homeId, date } = useParams();
  const w = useWords();
  const nav = useNavigate();
  const f = useCookFacts().data;
  const refresh = useRefreshCook();
  const [marks, setMarks] = useState<Record<string, ItemState>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [told, setTold] = useState<{ home: string; items: Ingredient[] } | null>(null);
  const h = f?.homes.find((x) => x.household.id === homeId);
  if (told) return <Told home={told.home} items={told.items} onDone={() => nav("/cook/kal", { replace: true })} />;
  if (!f) return <div className="page no-nav" />;
  if (!h || !date) return <Navigate to="/cook/kal" replace />;
  const today = ist(new Date()).date;
  const meals = (mealsOfDay(asHome(h, f.now), date) as CookMealRow[]).filter((m) => m.id && m.dishes.length && !m.no_cooking && !m.started_at && !m.cooked_at);
  const items = ingredientsOf(meals.flatMap((m) => m.dishes));
  const marked = items.filter((i) => (marks[itemKey(i)] ?? "have") !== "have");
  const missing: TapMissing[] = marked.map((i) => ({ item_id: i.item_id, name: i.name, status: marks[itemKey(i)] as "out" | "low" }));
  const day = date === today ? w.t("today") : date === addDays(today, 1) ? w.t("tomorrow") : w.dayName(date);

  async function send() {
    setBusy(true);
    setError(null);
    try {
      const r = await cookTap({ type: "check", household_id: h!.household.id, date: date!, picked: Object.fromEntries(meals.map((m) => [m.id, m.picked_at])), missing });
      await refresh();
      if (r.ok) setTold({ home: h!.household.name, items: marked });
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
    <div className="page no-nav cook-check">
      <CookTop back="/cook/kal" />
      <div className="aaj-head">
        <h1 className="hl-big mid">{w.t("what_ran_out")}</h1>
        <p className="hl-sub">
          <b>{h.household.name}</b> · {day}
          {meals.map((m) => ` · ${w.meal(m.meal)}: ${m.dishes.map((d) => w.dish(d)).join(", ")}`).join("")}
        </p>
      </div>
      {meals.length === 0 ? (
        <>
          <div className="note">{w.t("not_decided")}</div>
          <Dock>
            <Link className="btn" to="/cook/kal" replace>
              {w.t("tomorrow_menu")}
            </Link>
          </Dock>
        </>
      ) : (
        <>
          <p className="small muted">{w.t("tap_to_mark")}</p>
          <div className="ck-grid">
            {items.map((i) => (
              <ItemTile
                key={itemKey(i)}
                item={i}
                state={marks[itemKey(i)] ?? "have"}
                onChange={(s) => {
                  setError(null);
                  setMarks({ ...marks, [itemKey(i)]: s });
                }}
              />
            ))}
          </div>
          <Dock>
            <ErrorNote error={error} />
            <button className="btn" disabled={busy} onClick={send}>
              {missing.length ? w.t("tell_home_n", { home: h.household.name, n: missing.length }) : <span><Sign of="tick" text /> {w.t("all_there")}</span>} <Arrow />
            </button>
          </Dock>
        </>
      )}
    </div>
  );
}

/** The home was told: what the cook marked floats over the page, and one button goes on. */
function Told({ home, items, onDone }: { home: string; items: Ingredient[]; onDone: () => void }) {
  const w = useWords();
  const shown = items.slice(0, 3);
  return (
    <div className="page no-nav cook-told">
      <div className={`told-art n${shown.length}`} aria-hidden="true">
        {shown.length ? (
          shown.map((i, k) => (
            <span key={itemKey(i)} className={`ta t${k}`}>
              <Ing id={i.item_id} name={i.name} size={[196, 140, 112][k]} />
            </span>
          ))
        ) : (
          <span className="ta t0 tick">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="m5 12.5 4.5 4.5L19 7.5" />
            </svg>
          </span>
        )}
      </div>
      <div className="aaj-head">
        <h1 className="hl-big">{w.t("told_thanks")}</h1>
        <p className="hl-sub">{items.length ? w.t("told_items", { home, items: w.list(items.map((i) => w.item(i))) }) : w.t("told_all", { home })}</p>
      </div>
      <Dock>
        <button className="btn" onClick={onDone}>
          {w.t("ok")}
        </button>
      </Dock>
    </div>
  );
}
