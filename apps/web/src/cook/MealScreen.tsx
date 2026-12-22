// One meal in one home: the dishes and what they need, and her buttons (Shuru, Ban gaya, Kuch khatam).
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ErrorNote, Sheet, Top, useToast } from "../components/ui";
import { useCatalog } from "../lib/data";
import { Ing, Plate } from "../components/Plate";
import { supabase } from "../lib/supabase";
import { ingredientsOf, isCookDay, ist, mealsOfDay, normalizeName, type CookDish, type CookMealRow, type Ingredient, type Made, type Meal, type TapMissing } from "../lib/engines";
import { asHome, cookTap, markSeen, useCookFacts, useRefreshCook } from "./data";
import { ItemTile, SuppliesLine, itemKey, type ItemState } from "./parts";
import { toCheck } from "./Kal";
import { canSpeak, speak, useWords } from "./words";

export function MealScreen() {
  const { home: homeId, date, meal: mealName } = useParams();
  const w = useWords();
  const nav = useNavigate();
  const q = useCookFacts();
  const refresh = useRefreshCook();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sheet, setSheet] = useState<"made" | "ran_out" | null>(null);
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

  return (
    <div className="page no-nav">
      <Top back="/cook" title={h.household.name} right={f.cook.read_aloud && canSpeak() && decided ? <button className="btn sm secondary" onClick={readOut}><SpeakerIcon /> {w.t("listen")}</button> : undefined} />
      <div className="job-when">
        {dayWord} · {w.meal(meal.meal)} · {h.schedule.arrives_at}
        {decided ? ` · ${w.t("people", { n: meal.people ?? h.household.eaters })}` : ""}
        {decided && meal.spice ? ` · ${w.t(`spice_${meal.spice}`)}` : ""}
      </div>
      {decided && isToday && meal.started_at && !meal.cooked_at && <span className="pill wait big">{w.t("started")}</span>}

      {meal.no_cooking ? (
        <div className="note">{w.t("no_cooking")}</div>
      ) : !decided ? (
        <div className="note">
          {w.t("not_decided")}. {w.t("shows_when_decided")}.
        </div>
      ) : (
        <>
          {meal.dishes.map((d) => (
            <DishCard key={d.position} dish={d} />
          ))}
          {meal.keep_food ? <div className="note">{w.t("keep_food", { n: meal.keep_food })}</div> : null}
          <SuppliesLine meal={meal} />
          {meal.cooked_at && <div className="pill go big">✓ {w.t("cooked")}</div>}
        </>
      )}

      {decided && isToday && isCookDay(date, h.schedule) && (
        <div className="bottom-bar">
          {!sheet && <ErrorNote error={error} />}
          {!meal.started_at && !meal.cooked_at && (
            <button className="btn" disabled={busy} onClick={() => run({ type: "started", household_id: h.household.id, meal: meal.meal as Meal }, w.t("family_told"))}>
              {w.t("start")}
            </button>
          )}
          {meal.started_at && !meal.cooked_at && (
            <button className="btn" disabled={busy} onClick={() => setSheet("made")}>
              {w.t("done")}
            </button>
          )}
          <button className="btn secondary" disabled={busy} onClick={() => setSheet("ran_out")}>
            {w.t("ran_out")}
          </button>
        </div>
      )}
      {decided && !isToday && toCheck([meal]).length > 0 && (
        <div className="bottom-bar">
          <Link className="btn" to={`/cook/home/${h.household.id}/check/${date}`}>
            {w.t("check_supplies")}
          </Link>
        </div>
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
      <Top back="/cook" />
      <h2>{w.t("meal_not_found")}</h2>
      <p className="cook-lead muted">{w.t("meal_not_found_how")}</p>
      <div className="bottom-bar">
        <Link className="btn" to="/cook" replace>
          {w.t("tab_today")}
        </Link>
      </div>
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

/** A dish and what it needs. "Poora saaman dekho" adds the masalas and garnish from Sorted's recipe. */
function DishCard({ dish }: { dish: CookDish }) {
  const w = useWords();
  const [open, setOpen] = useState(false);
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
  return (
    <div className="card cook-dish">
      <div className="dish-top">
        <Plate name={dish.name} id={dish.dish_id} size={84} />
        <div className="dish-name grow">{w.dish(dish)}</div>
      </div>
      {(dish.left_out ?? []).length > 0 && <div className="line act">{w.t("leave_out", { items: w.list((dish.left_out ?? []).map(w.item)) })}</div>}
      {!full.data || !open ? (
        <>
          {dish.ingredients.length > 0 && (
            <div className="needs">
              <span className="small muted">{w.t("needs")}</span>
              <div className="row wrap">
                {dish.ingredients.map((i) => (
                  <span className="ing" key={itemKey(i)}>
                    <Ing id={i.item_id} name={i.name} size={28} />
                    {w.item(i)}
                  </span>
                ))}
              </div>
            </div>
          )}
          {open && full.isError && <div className="line act">{w.t("error_generic")}</div>}
          {dish.dish_id && (
            <button type="button" className="go-link left" disabled={open && full.isFetching} onClick={() => (open && full.isError ? full.refetch() : setOpen(true))}>
              {open && full.isFetching ? "…" : w.t("full_recipe")}
            </button>
          )}
        </>
      ) : (
        <>
        {(["main", "masala", "garnish"] as const).map((role) =>
          full.data[role].length ? (
            <div className="needs" key={role}>
              <span className="small muted">{w.t(`role_${role}`)}</span>
              <div className="row wrap">
                {full.data[role].map((i) => (
                  <span className="ing" key={itemKey(i)}>
                    <Ing id={i.item_id} name={i.name} size={28} />
                    {w.item(i)}
                  </span>
                ))}
              </div>
            </div>
          ) : null,
        )}
          <button type="button" className="go-link left" onClick={() => setOpen(false)}>
            {w.t("less_recipe")}
          </button>
        </>
      )}
    </div>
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
      <div className="tiles">
        {shown.map((i) => (
          <ItemTile key={itemKey(i)} item={i} state={marks[itemKey(i)] ?? "have"} onChange={(s) => setMarks({ ...marks, [itemKey(i)]: s })} />
        ))}
      </div>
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
                + {w.item(ing)}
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
