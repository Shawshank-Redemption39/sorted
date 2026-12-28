// One meal in one home: the dishes and what they need, and her buttons (Shuru, Ban gaya, Kuch khatam).
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ErrorNote, Sheet, useToast } from "../components/ui";
import { Dock } from "../components/Cutout";
import { useCatalog } from "../lib/data";
import { Unfolds } from "../lib/motion";
import { Ing, Plate, sideScale } from "../components/Plate";
import { supabase } from "../lib/supabase";
import { ingredientsOf, isCookDay, isEverydaySide, laterMeals, videoLink, ist, mealsOfDay, normalizeName, type CookDish, type CookMealRow, type Ingredient, type Made, type Meal, type TapMissing } from "../lib/engines";
import { asHome, cookTap, markSeen, useCookFacts, useRefreshCook } from "./data";
import { Arrow, ItemTile, SuppliesLine, itemKey, type ItemState } from "./parts";
import { CookTop } from "./CookSide";
import { toCheck } from "./Kal";
import { canSpeak, speak, useWords } from "./words";
import { Sign } from "../components/Sign";

export function MealScreen() {
  const { home: homeId, date, meal: mealName } = useParams();
  const w = useWords();
  const nav = useNavigate();
  const q = useCookFacts();
  const refresh = useRefreshCook();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sheet, setSheet] = useState<"made" | "ran_out" | "other" | null>(null);
  const f = q.data;
  const h = f?.homes.find((x) => x.household.id === homeId);
  const now = new Date();
  const today = ist(now).date;
  const meal = useMemo(() => {
    if (!h || !f || !date) return null;
    const m = (mealsOfDay(asHome(h, f.now), date) as CookMealRow[]).find((x) => x.meal === mealName);
    return m ? { ...m, supplies: m.supplies ?? [] } : null;
  }, [h, f, date, mealName]);

  useEffect(() => {
    if (meal?.id) markSeen(meal.id, meal.picked_at);
  }, [meal?.id, meal?.picked_at]);

  if (!f) return <div className="page no-nav" />;
  if (!h || !meal || !date) return <NotHere />;

  const isToday = date === today;
  const decided = meal.dishes.length > 0 && !meal.no_cooking;
  const dayWord = isToday ? w.t("today") : w.dayName(date);

  /** Sends a tap; true when it went through. `done` is the toast to show on this screen. */
  async function run(tap: Parameters<typeof cookTap>[0], done?: string): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      const r = await cookTap(tap);
      await refresh();
      if (!r.ok) {
        setError(w.t(r.error === "menu_changed" ? "menu_changed_retry" : "error_generic"));
        return false;
      }
      if (done) toast.show({ text: done });
      setSheet(null);
      return true;
    } catch (e) {
      setError(w.t(/fetch|network/i.test(String((e as Error)?.message)) ? "offline" : "error_generic"));
      return false;
    } finally {
      setBusy(false);
    }
  }

  const closeSheet = () => {
    setSheet(null);
    setError(null);
  };

  const readOut = () =>
    speak(w.lang, [h.household.name, w.meal(meal.meal), w.t("people", { n: meal.people ?? h.household.eaters }), ...(meal.spice ? [w.t(`spice_${meal.spice}`)] : []), ...meal.dishes.map((d) => `${w.dish(d)}. ${w.t("needs")}: ${w.list(d.ingredients.map(w.item))}`)].join(". "));

  const canCook = decided && isToday && isCookDay(date, h.schedule);
  const asking = canCook && Boolean(meal.started_at) && !meal.cooked_at; // "Rajma ban gaya?"
  const names = meal.dishes.map((d) => w.dish(d));
  const title = meal.no_cooking ? w.t("no_cooking") : !decided ? w.t("not_decided") : asking ? w.t("dish_done_q", { dish: w.list(names) }) : w.list(names);
  const first = meal.dishes[0];

  return (
    <div className={`page no-nav cook-mealpage${asking ? " asking" : ""}`}>
      <CookTop back="/cook" right={f.cook.read_aloud && canSpeak() && decided ? <button className="mini cook-listen" onClick={readOut}><SpeakerIcon /> {w.t("listen")}</button> : undefined} />
      <div className="meal-stage" aria-hidden="true">
        {asking && (
          <svg className="steam" width="130" height="110" viewBox="0 0 130 110">
            <path d="M30 104c-14-18 14-26 0-46s12-30 4-50" />
            <path d="M66 104c-14-20 16-28 0-50s14-30 4-48" />
            <path d="M100 104c-12-16 12-24 0-42s10-26 4-44" />
          </svg>
        )}
        <span className="meal-plate">
          {decided && first ? <Plate name={first.name} id={first.dish_id} size={230} /> : <span className="plate-empty stone" style={{ width: 200, height: 200 }} />}
        </span>
        {decided &&
          meal.dishes.slice(1, 3).map((d, i) => (
            <span key={d.position} className={`meal-side s${i}`}>
              <Plate name={d.name} id={d.dish_id} size={Math.round(230 * sideScale(d))} />
            </span>
          ))}
      </div>
      <div className="aaj-head">
        <h1 className={`hl-big${title.length > 22 ? " mid" : ""}`}>{title}</h1>
        <p className="hl-sub">
          {asking ? (
            w.t("home_will_know", { home: h.household.name })
          ) : (
            <>
              <b>{h.household.name}</b> · {dayWord} · {w.meal(meal.meal)} · {h.schedule.arrives_at}
              {decided ? ` · ${w.t("people", { n: meal.people ?? h.household.eaters })}` : ""}
              {decided && meal.spice ? ` · ${w.t(`spice_${meal.spice}`)}` : ""}
            </>
          )}
        </p>
        {asking && (
          <p className="hl-sub tight">
            {dayWord} · {w.meal(meal.meal)} · {w.t("people", { n: meal.people ?? h.household.eaters })}
            {meal.spice ? ` · ${w.t(`spice_${meal.spice}`)}` : ""}
          </p>
        )}
        <div className="meal-states">
          {decided && isToday && meal.started_at && !meal.cooked_at && <span className="st way">{w.t("started")}</span>}
          {meal.cooked_at && <span className="st ok">{w.t("cooked")}</span>}
          {decided && <SuppliesLine meal={meal} />}
        </div>
      </div>

      {!decided && !meal.no_cooking && <p className="cook-lead muted">{w.t("shows_when_decided")}.</p>}
      {decided && (
        <>
          {meal.keep_food ? <div className="note">{w.t("keep_food", { n: meal.keep_food })}</div> : null}
          {meal.dishes.map((d) => (
            <DishCard
              key={d.position}
              dish={d}
              named={meal.dishes.length > 1}
              busy={busy}
              canConfirm={!meal.cooked_at && !isEverydaySide(d.name)}
              onAnswer={(ok) => run({ type: "dish", household_id: h.household.id, date, meal: meal.meal, position: d.position, name: d.name, ok }, w.t(ok ? "dish_confirmed" : "dish_told"))}
            />
          ))}
        </>
      )}

      {canCook && (
        <section className="cook-sec">
          <button className="btn secondary" disabled={busy} onClick={() => setSheet("ran_out")}>
            {w.t("ran_out")}
          </button>
          {/* Another day's dish was cooked: the cook says which, the two days change places and the family is told. */}
          {meal.cooked_at && (
            <button className="btn ghost" disabled={busy} onClick={() => setSheet("other")}>
              {w.t("made_other")}
            </button>
          )}
        </section>
      )}

      {canCook && !meal.cooked_at && (
        <Dock>
          {!sheet && <ErrorNote error={error} />}
          {!meal.started_at ? (
            <button className="btn" disabled={busy} onClick={() => run({ type: "started", household_id: h.household.id, meal: meal.meal as Meal }, w.t("family_told"))}>
              {w.t("start")} <Arrow />
            </button>
          ) : (
            <>
              <button className="btn" disabled={busy} onClick={() => setSheet("made")}>
                {w.t("yes_done")} <Arrow />
              </button>
              <Link className="btn ghost" to="/cook">
                {w.t("not_now")}
              </Link>
            </>
          )}
        </Dock>
      )}
      {decided && !isToday && toCheck([meal]).length > 0 && (
        <Dock>
          <Link className="btn" to={`/cook/home/${h.household.id}/check/${date}`}>
            {w.t("check_supplies")} <Arrow />
          </Link>
        </Dock>
      )}

      {sheet === "made" && (
        <MadeSheet
          dishes={meal.dishes}
          busy={busy}
          error={error}
          onClose={closeSheet}
          onSend={(made) =>
            run({ type: "cooked", household_id: h.household.id, meal: meal.meal as Meal, made: made.map((m, i) => ({ meal: meal.meal as Meal, position: meal.dishes[i]!.position, made: m })) }).then(
              // Only on success: on a failure the sheet stays open with the reason in it.
              (ok) => ok && nav("/cook", { state: { toast: w.t("thanks") } }),
            )
          }
        />
      )}
      {sheet === "other" && (
        <Sheet onClose={() => setSheet(null)}>
          <h2>{w.t("made_other_ask")}</h2>
          {(laterMeals(asHome(h, f.now), now) as CookMealRow[]).map((m) => (
            <button
              key={m.id}
              type="button"
              className="other-day"
              disabled={busy}
              onClick={() => run({ type: "swap", household_id: h.household.id, meal: meal.meal as Meal, other_id: m.id! }, w.t("family_told"))}
            >
              <Plate name={m.dishes[0]!.name} id={m.dishes[0]!.dish_id} size={64} />
              <span className="grow stack tight">
              <span className="small muted">
                {w.dayName(m.date)} · {w.meal(m.meal)}
              </span>
              <b>{w.list(m.dishes.map(w.dish))}</b>
              </span>
            </button>
          ))}
          <ErrorNote error={error} />
          <button className="btn secondary" disabled={busy} onClick={() => run({ type: "swap", household_id: h.household.id, meal: meal.meal as Meal, other_id: null }, w.t("family_told"))}>
            {w.t("made_other_none")}
          </button>
        </Sheet>
      )}
      {sheet === "ran_out" && (
        <RanOutSheet
          suggestions={ingredientsOf(meal.dishes)}
          busy={busy}
          error={error}
          onClose={closeSheet}
          onSend={(missing) => run({ type: "ran_out", household_id: h.household.id, missing }, w.t("family_told"))}
        />
      )}
      {toast.node}
    </div>
  );
}

/** A link to a meal that isn't there (an old link, or a home she no longer cooks for). */
function NotHere() {
  const w = useWords();
  return (
    <div className="page no-nav">
      <CookTop back="/cook" />
      <div className="meal-stage" aria-hidden="true">
        <span className="meal-plate">
          <span className="plate-empty stone" style={{ width: 180, height: 180 }} />
        </span>
      </div>
      <div className="aaj-head">
        <h1 className="hl-big mid">{w.t("meal_not_found")}</h1>
        <p className="hl-sub">{w.t("meal_not_found_how")}</p>
      </div>
      <Dock>
        <Link className="btn" to="/cook" replace>
          {w.t("tab_today")}
        </Link>
      </Dock>
    </div>
  );
}

function SpeakerIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />
      <path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" />
    </svg>
  );
}

/** A dish and what it needs, as big ingredient dishes. "Poora saaman dekho" adds the masalas and
 *  garnish from Sorted's recipe. */
function DishCard({ dish, named, busy, canConfirm, onAnswer }: { dish: CookDish; named: boolean; busy: boolean; canConfirm: boolean; onAnswer: (ok: boolean) => void }) {
  const w = useWords();
  const [open, setOpen] = useState(false);
  const [unsure, setUnsure] = useState(false);
  const main = dish.ingredients.filter((i) => i.role !== "masala" && i.role !== "garnish").slice(0, 4);
  const full = useQuery({
    queryKey: ["cook-recipe", dish.dish_id],
    enabled: open && Boolean(dish.dish_id),
    staleTime: Infinity,
    queryFn: async () => {
      const { data, error } = await supabase.from("recipes").select("recipe_ingredients(role, items(id, name, names))").eq("catalog_key", dish.dish_id!).maybeSingle();
      if (error) throw error;
      const rows = ((data as any)?.recipe_ingredients ?? []) as { role: "main" | "masala" | "garnish"; items: { id: string; name: string; names: string[] } | null }[];
      const by = (role: string): Ingredient[] => rows.filter((r) => r.role === role && r.items).map((r) => ({ item_id: r.items!.id, name: r.items!.name, names: r.items!.names }));
      return { main: by("main"), masala: by("masala"), garnish: by("garnish") };
    },
  });
  const grid = (items: Ingredient[]) => (
    <Unfolds className="need-grid" parts=".need > .ing-img">
      {items.map((i) => (
        <span className="need" key={itemKey(i)}>
          <Ing id={i.item_id} name={i.name} size={64} />
          <b>{w.item(i)}</b>
        </span>
      ))}
    </Unfolds>
  );
  return (
    <section className="cook-sec cook-dish">
      {named && (
        <div className="dish-top">
          <Plate name={dish.name} id={dish.dish_id} size={64} />
          <h2 className="cook-h">{w.dish(dish)}</h2>
        </div>
      )}
      {/* Each dish is confirmed by name, so two dishes with alike names are never mixed up. */}
      {canConfirm && dish.confirmed_at && <span className="st ok">{w.t("dish_confirmed")}</span>}
      {canConfirm && !dish.confirmed_at && (
        <div className="dish-ask">
          {unsure && (
            <div className="note">
              {main.length > 0 && <span>{w.t("dish_made_with", { items: w.list(main.map(w.item)) })} </span>}
              <a className="go-link" href={videoLink(dish.name)} target="_blank" rel="noreferrer">
                {w.t("dish_video")} <Sign of="next" text />
              </a>
            </div>
          )}
          <div className="row">
            <button type="button" className="btn sm" disabled={busy} onClick={() => onAnswer(true)}>
              {w.t("dish_ok")}
            </button>
            {!unsure && (
              <button
                type="button"
                className="btn sm secondary"
                disabled={busy}
                onClick={() => {
                  setUnsure(true);
                  onAnswer(false);
                }}
              >
                {w.t("dish_not_clear")}
              </button>
            )}
          </div>
        </div>
      )}
      {(dish.left_out ?? []).length > 0 && <span className="st no">{w.t("leave_out", { items: w.list((dish.left_out ?? []).map(w.item)) })}</span>}
      {!full.data || !open ? (
        <>
          {dish.ingredients.length > 0 && (
            <>
              <span className="section-title">{w.t("needs")}</span>
              {grid(dish.ingredients)}
            </>
          )}
          {open && full.isError && <span className="st no">{w.t("error_generic")}</span>}
          {dish.dish_id && (
            <button type="button" className="mini cook-more" disabled={open && full.isFetching} onClick={() => (open && full.isError ? full.refetch() : setOpen(true))}>
              {open && full.isFetching ? "…" : w.t("full_recipe")}
            </button>
          )}
        </>
      ) : (
        <>
          {(["main", "masala", "garnish"] as const).map((role) =>
            full.data[role].length ? (
              <div className="stack tight" key={role}>
                <span className="section-title">{w.t(`role_${role}`)}</span>
                {grid(full.data[role])}
              </div>
            ) : null,
          )}
          <button type="button" className="mini cook-more" onClick={() => setOpen(false)}>
            {w.t("less_recipe")}
          </button>
        </>
      )}
    </section>
  );
}

/** After Ban gaya: kam, theek ya zyada for each dish. Three taps, no numbers. */
function MadeSheet({ dishes, busy, error, onClose, onSend }: { dishes: CookDish[]; busy: boolean; error: string | null; onClose: () => void; onSend: (made: Made[]) => void }) {
  const w = useWords();
  const [made, setMade] = useState<Made[]>(() => dishes.map(() => "same"));
  return (
    <Sheet onClose={onClose}>
      <h3>{w.t("how_much")}</h3>
      {dishes.map((d, i) => (
        <div className="stack tight" key={d.position}>
          <b>{w.dish(d)}</b>
          <div className="toggle3">
            {(["less", "same", "more"] as const).map((m) => (
              <button key={m} type="button" className={made[i] === m ? "on" : ""} aria-pressed={made[i] === m} onClick={() => setMade(made.map((x, j) => (j === i ? m : x)))}>
                {w.t(`made_${m}`)}
              </button>
            ))}
          </div>
        </div>
      ))}
      <div className="sheet-foot">
        <ErrorNote error={error} />
        <button className="btn" disabled={busy} onClick={() => onSend(made)}>
          {w.t("send")}
        </button>
      </div>
    </Sheet>
  );
}

/** Kuch khatam: tap what ran out, from this meal's items or by searching every item. */
export function RanOutSheet({
  suggestions,
  busy,
  error,
  onClose,
  onSend,
  title,
  home,
  vegetables,
}: {
  suggestions: Ingredient[];
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onSend: (missing: TapMissing[]) => void;
  title?: string;
  home?: string; // named when the cook opens this outside one home's meal
  vegetables?: boolean; // offer the vegetable shelf to tap, before any search
}) {
  const w = useWords();
  const catalog = useCatalog();
  const [marks, setMarks] = useState<Record<string, ItemState>>({});
  const [extra, setExtra] = useState<Ingredient[]>([]);
  const [find, setFind] = useState("");
  const shown = [...suggestions, ...extra.filter((e) => !suggestions.some((s) => itemKey(s) === itemKey(e)))];
  const needle = normalizeName(find);
  const found =
    needle.length >= 2
      ? (catalog.data?.items ?? [])
          .filter((i) => !shown.some((s) => s.item_id === i.id) && [i.name, ...i.names].some((n) => normalizeName(n).includes(needle)))
          .slice(0, 6)
      : vegetables
        ? (catalog.data?.items ?? []).filter((i) => i.shelf === "vegetables" && !shown.some((s) => s.item_id === i.id)).slice(0, 40)
        : [];
  const missing: TapMissing[] = shown.filter((i) => (marks[itemKey(i)] ?? "have") !== "have").map((i) => ({ item_id: i.item_id, name: i.name, status: marks[itemKey(i)] as "out" | "low" }));
  return (
    <Sheet onClose={onClose}>
      <h3>{title ?? w.t("what_ran_out")}</h3>
      {home && <p className="small muted">{home}</p>}
      {(shown.length > 0 || vegetables) && <p className="small muted">{w.t("tap_to_mark")}</p>}
      {shown.length > 0 && (
        <div className="ck-grid small">
          {shown.map((i) => (
            <ItemTile key={itemKey(i)} item={i} size={64} state={marks[itemKey(i)] ?? "have"} onChange={(s) => setMarks({ ...marks, [itemKey(i)]: s })} />
          ))}
        </div>
      )}
      <input className="input" placeholder={w.t("search_item")} value={find} onChange={(e) => setFind(e.target.value)} />
      {found.length > 0 && (
        <div className="row wrap">
          {found.map((i) => {
            const ing = { item_id: i.id, name: i.name, names: i.names };
            return (
              <button
                key={i.id}
                type="button"
                className="chip"
                onClick={() => {
                  setExtra([...extra, ing]);
                  setMarks({ ...marks, [i.id]: "out" });
                  setFind("");
                }}
              >
                <Sign of="plus" text /> {w.item(ing)}
              </button>
            );
          })}
        </div>
      )}
      {catalog.data && needle.length >= 2 && found.length === 0 && <div className="no-match">{w.t("no_match")}</div>}
      <div className="sheet-foot">
        <ErrorNote error={error} />
        <button className="btn" disabled={busy || missing.length === 0} onClick={() => onSend(missing)}>
          {missing.length ? w.t("send_n", { n: missing.length }) : w.t("send")}
        </button>
      </div>
    </Sheet>
  );
}
