// Pieces the cook's screens share: a meal as a plate row, the supplies line, the ingredient dish
// the cook taps (hai, khatam, kam hai).
import { Link } from "react-router-dom";
import type { CookDish, CookHomeFacts, CookMealRow, Ingredient } from "../lib/engines";
import { Ing, Plate } from "../components/Plate";
import { useCatalog } from "../lib/data";
import { changedSinceSeen } from "./data";
import { useWords } from "./words";

/** What she is told about the shopping for one meal, in one line. */
export function SuppliesLine({ meal }: { meal: CookMealRow }) {
  const w = useWords();
  const catalog = useCatalog();
  const waiting = meal.supplies.filter((s) => !s.bought);
  const came = meal.supplies.filter((s) => s.bought);
  // An item from outside this meal's dishes (added with "Kuch khatam") takes its names from the catalog,
  // so "Doodh" stays "Doodh" and not the catalog's English "Milk".
  const namesFor = (itemId: string | null) => {
    const own = namesOf(meal, itemId);
    return own.length || !itemId ? own : (catalog.data?.items.find((i) => i.id === itemId)?.names ?? []);
  };
  const name = (s: { item_id: string | null; name: string }) => w.item({ item_id: s.item_id, name: s.name, names: namesFor(s.item_id) });
  if (waiting.length) return <span className="st no">{w.t("not_arrived", { items: w.list(waiting.map(name)) })}</span>;
  if (came.length) return <span className="st ok">{w.t("arrived", { items: w.list(came.map(name)) })}</span>;
  if (meal.checked_at && meal.dishes.length) return <span className="st ok">{w.t("all_supplies")}</span>;
  return null;
}

function namesOf(meal: CookMealRow, itemId: string | null): string[] {
  if (!itemId) return [];
  for (const d of meal.dishes) for (const i of d.ingredients) if (i.item_id === itemId) return i.names;
  return [];
}

/** A dish as the shared plate pieces want it: its main ingredients put on a plain plate when there's no photo. */
export const plateIngs = (d: CookDish) => d.ingredients.map((i) => i.item_id ?? i.name);

/** The meal's plates: the first dish big, the others smaller at its side. An empty plate if not decided. */
export function MealPlates({ dishes, size = 92 }: { dishes: CookDish[]; size?: number }) {
  const box = { width: size + Math.round(size * 0.3), height: size };
  if (!dishes.length)
    return (
      <span className="cm-plates" style={box} aria-hidden="true">
        <span className="plate-empty stone" style={{ width: size, height: size }} />
      </span>
    );
  const [first, ...rest] = dishes;
  return (
    <span className="cm-plates" style={box} aria-hidden="true">
      <Plate name={first!.name} id={first!.dish_id} ings={plateIngs(first!)} size={size} />
      {rest.slice(0, 2).map((d, i) => (
        <span key={d.position} className={`cm-side s${i}`}>
          <Plate name={d.name} id={d.dish_id} ings={plateIngs(d)} size={Math.round(size * 0.5)} />
        </span>
      ))}
    </span>
  );
}

/** One meal in one home: its plates, the home and time, the dishes, and where it stands. */
export function MealCard({ home, meal, to, showState = true, showHome = true }: { home: CookHomeFacts; meal: CookMealRow; to?: string; showState?: boolean; showHome?: boolean }) {
  const w = useWords();
  const decided = meal.dishes.length > 0 && !meal.no_cooking;
  const body = (
    <>
      <MealPlates dishes={decided ? meal.dishes : []} />
      <span className="cm-text">
        <span className="cm-k">
          {[showHome ? home.household.name : null, w.meal(meal.meal), home.schedule.arrives_at].filter(Boolean).join(" · ")}
        </span>
        {meal.no_cooking ? (
          <b className="muted">{w.t("no_cooking")}</b>
        ) : decided ? (
          <>
            <b>{meal.dishes.map((d) => w.dish(d)).join(", ")}</b>
            <span className="cm-sub">
              {w.t("people", { n: meal.people ?? home.household.eaters })}
              {meal.spice ? ` · ${w.t(`spice_${meal.spice}`)}` : ""}
            </span>
          </>
        ) : (
          <>
            <b className="muted">{w.t("not_decided")}</b>
            <span className="cm-sub">{w.t("shows_when_decided")}</span>
          </>
        )}
        {showState && meal.cooked_at ? (
          <span className="st ok">{w.t("cooked")}</span>
        ) : showState && meal.started_at ? (
          <span className="st way">{w.t("started")}</span>
        ) : null}
        {decided && changedSinceSeen(meal.id, meal.picked_at) && !meal.started_at && <span className="st no">{w.t("menu_changed")}</span>}
        {decided && !meal.cooked_at && <SuppliesLine meal={meal} />}
      </span>
    </>
  );
  return to && decided ? (
    <Link className="cook-meal" to={to}>
      {body}
      <span className="chev" aria-hidden="true" />
    </Link>
  ) : (
    <div className="cook-meal">{body}</div>
  );
}

export type ItemState = "have" | "low" | "out";
const NEXT: Record<ItemState, ItemState> = { have: "out", out: "low", low: "have" };

/** An ingredient the cook can tap, as a big dish with its name and a pill: Hai, Khatam, Kam hai. */
export function ItemTile({ item, state, onChange, size = 88 }: { item: Ingredient; state: ItemState; onChange: (s: ItemState) => void; size?: number }) {
  const w = useWords();
  return (
    <button type="button" className={`ck-tile ${state}`} onClick={() => onChange(NEXT[state])} aria-label={`${w.item(item)}: ${w.t(`item_${state}`)}`}>
      <span className="ck-pic">
        <Ing id={item.item_id} name={item.name} size={size} />
      </span>
      <b>{w.item(item)}</b>
      <span className="ck-st">{w.t(`item_${state}`)}</span>
    </button>
  );
}

export const itemKey = (i: Ingredient) => i.item_id ?? `name:${i.name.toLowerCase()}`;

/** The arrow on a pill that goes somewhere. */
export function Arrow() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}
