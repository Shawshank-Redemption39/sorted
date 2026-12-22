// Pieces the cook's screens share: a meal card, the supplies line, the three-way item tile.
import { Link } from "react-router-dom";
import type { CookHomeFacts, CookMealRow, Ingredient } from "../lib/engines";
import { Ing, Plates } from "../components/Plate";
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
  if (waiting.length) return <div className="line act">{w.t("not_arrived", { items: w.list(waiting.map(name)) })}</div>;
  if (came.length) return <div className="line go">{w.t("arrived", { items: w.list(came.map(name)) })}</div>;
  if (meal.checked_at && meal.dishes.length) return <div className="line go">{w.t("all_supplies")}</div>;
  return null;
}

function namesOf(meal: CookMealRow, itemId: string | null): string[] {
  if (!itemId) return [];
  for (const d of meal.dishes) for (const i of d.ingredients) if (i.item_id === itemId) return i.names;
  return [];
}

/** One meal in one home, as a card she can tap. */
export function MealCard({ home, meal, to, showState = true }: { home: CookHomeFacts; meal: CookMealRow; to?: string; showState?: boolean }) {
  const w = useWords();
  const decided = meal.dishes.length > 0 && !meal.no_cooking;
  const body = (
    <>
      <div className="row between">
        <div className="job-home">{home.household.name}</div>
        {showState && meal.cooked_at ? <span className="pill go">✓ {w.t("cooked")}</span> : showState && meal.started_at ? <span className="pill wait">{w.t("started")}</span> : null}
      </div>
      <div className="job-when">
        {home.schedule.arrives_at} · {w.meal(meal.meal)}
        {decided ? ` · ${w.t("people", { n: meal.people ?? home.household.eaters })}` : ""}
        {decided && meal.spice ? ` · ${w.t(`spice_${meal.spice}`)}` : ""}
      </div>
      <div className="job-food">
        <Plates names={decided ? meal.dishes.map((d) => d.name) : []} size={56} />
        <div className="stack tight grow">
          {meal.no_cooking ? (
            <div className="job-dishes muted">{w.t("no_cooking")}</div>
          ) : decided ? (
            <div className="job-dishes">{meal.dishes.map((d) => w.dish(d)).join(", ")}</div>
          ) : (
            <>
              <div className="job-dishes muted">{w.t("not_decided")}</div>
              <div className="line">{w.t("shows_when_decided")}</div>
            </>
          )}
        </div>
      </div>
      {decided && changedSinceSeen(meal.id, meal.picked_at) && !meal.started_at && <div className="line act">{w.t("menu_changed")}</div>}
      {decided && !meal.cooked_at && <SuppliesLine meal={meal} />}
    </>
  );
  return to && decided ? (
    <Link className="card job" to={to}>
      {body}
    </Link>
  ) : (
    <div className="card job">{body}</div>
  );
}

export type ItemState = "have" | "low" | "out";
const NEXT: Record<ItemState, ItemState> = { have: "out", out: "low", low: "have" };

/** An ingredient she can tap: hai, nahi hai, kam hai. */
export function ItemTile({ item, state, onChange }: { item: Ingredient; state: ItemState; onChange: (s: ItemState) => void }) {
  const w = useWords();
  return (
    <button type="button" className={`tile ${state}`} onClick={() => onChange(NEXT[state])} aria-label={`${w.item(item)}: ${w.t(`item_${state}`)}`}>
      <span className="tile-pic">
        <Ing id={item.item_id} name={item.name} size={38} />
      </span>
      <span className="tile-name">{w.item(item)}</span>
      <span className="tile-state">{w.t(`item_${state}`)}</span>
    </button>
  );
}

export const itemKey = (i: Ingredient) => i.item_id ?? `name:${i.name.toLowerCase()}`;
