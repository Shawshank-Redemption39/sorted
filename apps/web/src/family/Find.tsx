// "Other dishes": one search field and the dishes. A tap opens that meal, with its rice or roti.
// Planning several dishes, a no-cooking day, or who eats is on the full page (from Week), one link away.
import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { FloatPlate } from "../components/Cutout";
import { platePhoto } from "../components/Plate";
import { Spinner, Top } from "../components/ui";
import { useCatalog, useFacts, useHomeDishes, type DishOption } from "../lib/data";
import { asMeal, fitsDiet, ist, mealWhat, type Meal } from "../lib/engines";
import { useTrail } from "../lib/back";
import { useSession } from "../lib/session";
import { orderPath, suggestDishes } from "./Ideas";
import { dishMatches } from "./Pick";
import "./plan.css";
import "./today.css";

export function Find() {
  const { date, meal } = useParams() as { date: string; meal: Meal };
  const { householdId } = useSession();
  const f = useFacts(householdId).data;
  const catalog = useCatalog().data;
  const own = useHomeDishes(householdId).data;
  const nav = useNavigate();
  const trail = useTrail();
  const [q, setQ] = useState("");
  const list = useMemo(() => {
    if (!f || !catalog) return null;
    const home = { diet: f.household.diet ?? ("veg" as const), no_onion_garlic: Boolean(f.household.no_onion_garlic) };
    const likes = new Set(f.household.regulars ?? []);
    const fits = new Set(suggestDishes(catalog.dishes).filter((d) => fitsDiet(d, home) && !d.tags.includes("side")).map((d) => d.dish_id));
    const all = [...(own ?? []), ...catalog.dishes.filter((d) => fits.has(d.dish_id!))];
    const rank = (d: DishOption) => (d.own ? 0 : 2) - (likes.has(d.dish_id ?? "") ? 1 : 0) - (platePhoto(d.name, d.dish_id) ? 0.5 : 0);
    const term = q.trim();
    return all.filter((d) => (term ? dishMatches(d, term) : d.meals.includes(meal))).sort((a, b) => rank(a) - rank(b)).slice(0, term ? 40 : 24);
  }, [f, catalog, own, q, meal]);
  if (!f) return <div className="page" />;
  const open = (d: DishOption) => {
    const s = d.dish_id && catalog ? suggestDishes(catalog.dishes) : [];
    const main = s.find((x) => x.dish_id === d.dish_id);
    const keys = main ? asMeal(main, { home: { diet: f.household.diet ?? "veg", no_onion_garlic: Boolean(f.household.no_onion_garlic), regulars: [] }, dishes: s, meal }).map((id) => `d:${id}`) : [d.key];
    nav(orderPath(date, meal, keys), { state: trail.next });
  };
  return (
    <div className="page no-nav today find-page">
      <Top back />
      <h1 className="hl-big">What would you like?</h1>
      <input className="find-q" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rajma, paneer, chawal…" aria-label="Search dishes" autoFocus={window.matchMedia("(hover: hover)").matches} />
      {!list ? (
        <Spinner />
      ) : (
        <div className="find-grid">
          {list.map((d, i) => (
            <FloatPlate key={d.key} i={i} dish={{ name: d.name, dish_id: d.dish_id }} size={132} label={d.name} onClick={() => open(d)} />
          ))}
        </div>
      )}
      {list && !list.length && <p className="hl-sub">No dish by that name yet. Add it as your own on the full page.</p>}
      <Link className="find-more" to={`/pick/${date}/${meal}`}>
        Not cooking {date === ist(new Date()).date ? "" : "for "}{mealWhat(date, meal, new Date())}, or several dishes?
      </Link>
    </div>
  );
}
