// "What's for dinner?": four plates to tap. Each is a whole meal, with how much of it has to be bought.
import { useEffect, useMemo, useRef, useState } from "react";
import { FloatPlate, MealPlate } from "../components/Cutout";
import { useCatalog, useKitchen, type DishOption } from "../lib/data";
import { addDays, asMeal, ingredientsOf, mealIdeas, needLines, type HomeFacts, type MealRow, type SuggestDish } from "../lib/engines";
import { driftOut, useArrive } from "../lib/motion";
import { platePhoto } from "../components/Plate";
import { Sign } from "../components/Sign";

const PAGE = 4;

export const orderPath = (date: string, meal: string, keys?: string[]) => `/order/${date}/${meal}${keys?.length ? `?d=${keys.join(",")}` : ""}`;

/** The dishes as the picker of ideas wants them. */
export function suggestDishes(dishes: DishOption[]): SuggestDish[] {
  return dishes
    .filter((d) => d.dish_id && d.diet)
    .map((d) => ({ dish_id: d.dish_id!, meals: d.meals, tags: d.tags ?? [], diet: d.diet!, jain_safe: Boolean(d.jain_safe), has_onion_garlic: Boolean(d.has_onion_garlic) }));
}

const plateSize = () => Math.round(Math.max(118, Math.min((Math.min(window.innerWidth, 480) - 56) / 2, (window.innerHeight - 380) / 2.7, 172)));

/** As big as fits, also after the phone is turned or the window changes. */
function usePlateSize() {
  const [size, setSize] = useState(plateSize);
  useEffect(() => {
    const fit = () => setSize(plateSize());
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);
  return size;
}

export function Ideas({ f, meal, what }: { f: HomeFacts; meal: MealRow; what: string }) {
  const catalog = useCatalog().data;
  const kitchen = useKitchen(f.household.id).data;
  const [page, setPage] = useState(0);
  const now = new Date();
  const plans = useMemo(() => {
    if (!catalog) return null;
    const byId = new Map(catalog.dishes.filter((d) => d.dish_id).map((d) => [d.dish_id!, d]));
    // Only mains with their own picture are offered here; the rest are a search away.
    const dishes = suggestDishes(catalog.dishes.filter((d) => d.tags?.includes("side") || platePhoto(d.name, d.dish_id)));
    const home = { diet: f.household.diet ?? ("veg" as const), no_onion_garlic: Boolean(f.household.no_onion_garlic), regulars: f.household.regulars ?? [] };
    const around = f.meals.filter((m) => m !== meal && !(m.date === meal.date && m.meal === meal.meal) && m.date >= addDays(meal.date, -3) && m.date <= addDays(meal.date, 1));
    // Mains only: roti and rice may come every day.
    const recent = around
      .sort((a, b) => (a.date < b.date ? 1 : -1))
      .map((m) => m.dishes[0]?.dish_id)
      .filter((x): x is string => Boolean(x));
    const avoid = (f.not_again ?? []).filter((k) => k.startsWith("d:")).map((k) => k.slice(2));
    const x = { home, dishes, meal: meal.meal, date: meal.date, recent, avoid };
    const ideas = mealIdeas(x, 12);
    // Sorted's own idea for this meal, already on the plan, comes first.
    const first = meal.dishes[0]?.dish_id;
    const main = first ? dishes.find((d) => d.dish_id === first) : undefined;
    const all = main ? [asMeal(main, x), ...ideas.filter((i) => i[0] !== first)].slice(0, 12) : ideas;
    return all.map((ids) => ids.map((id) => byId.get(id)!).filter(Boolean)).filter((l) => l.length);
  }, [catalog, f, meal]);
  const pages = plans ? Math.max(1, Math.floor(plans.length / PAGE)) : 1;
  const shown = plans?.slice((page % pages) * PAGE, (page % pages) * PAGE + PAGE);
  // Four plates and the question fit the screen without a scroll, on small phones too.
  const size = usePlateSize();
  const plates = useRef<HTMLDivElement>(null);
  useArrive(plates, plans ? page : null);
  return (
    <>
      <div className="ideas" ref={plates} key={page} style={{ "--s": `${size}px` } as React.CSSProperties}>
        {shown?.map((dishes, i) => {
          const buy = needLines(f, { ...meal, checked_at: null }, ingredientsOf(dishes), now, kitchen).filter((l) => l.where === "need").length;
          const [main, ...sides] = dishes;
          return (
            <FloatPlate
              key={main!.key}
              i={i}
              dish={null}
              size={0}
              art={<MealPlate dishes={dishes} size={size} />}
              to={orderPath(meal.date, meal.meal, dishes.map((d) => d.key))}
              ariaLabel={`${dishes.map((d) => d.name).join(" and ")}, ${buy ? `${buy} to buy` : "all at home"}`}
              label={
                <>
                  {main!.name}
                  {sides.length > 0 && <span className="with"> <Sign of="plus" text /> {sides.map((d) => (d.dish_id === "plain_rice" ? "rice" : d.name.toLowerCase())).join(", ")}</span>}
                </>
              }
              sub={buy ? `${buy} to buy` : "All at home"}
              tone={buy ? "act" : "ok"}
            />
          );
        })}
      </div>
      <header className="today-head ask">
        <h1 className="hl-big">What's for {what}?</h1>
        <p className="hl-sub">
          Tap a plate.
          {pages > 1 && (
            <button className="more-ideas" onClick={() => (driftOut(plates.current), setPage((p) => p + 1))}>
              Show me others
            </button>
          )}
        </p>
      </header>
    </>
  );
}
