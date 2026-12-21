// Sorted fills the days to plan: tomorrow and the day after on the first day, then only the day
// after (planDays). When the home opens the app and a day's meals are empty, each gets a
// suggestion (main plus roti or rice) that fits the home's diet. The meals stay "suggested" until someone taps Looks good. A meal someone picked, or marked
// "not cooking", is never touched (the database checks this too).
import { useEffect, useRef } from "react";
import { addDays, planDays, suggestMeal, type HomeFacts, type Meal, type SuggestDish } from "./engines";
import { rpc, useCatalog, useRefreshFacts } from "./data";

export function useSuggestDays(f: HomeFacts | undefined) {
  const catalog = useCatalog().data;
  const refresh = useRefreshFacts();
  const done = useRef<string | null>(null);
  useEffect(() => {
    if (!f || !catalog || !f.schedule || f.household.setup_step < 3) return;
    const days = planDays(f, new Date());
    const key = `${f.household.id}:${days.join(",")}`;
    if (done.current === key) return;
    done.current = key;
    const meals: Meal[] = f.schedule.meals.length ? f.schedule.meals : ["lunch", "dinner"];
    const dishes: SuggestDish[] = catalog.dishes
      .filter((d) => d.dish_id && d.diet)
      .map((d) => ({ dish_id: d.dish_id!, meals: d.meals, tags: d.tags ?? [], diet: d.diet!, jain_safe: Boolean(d.jain_safe), has_onion_garlic: Boolean(d.has_onion_garlic) }));
    const avoid = (f.not_again ?? []).filter((k) => k.startsWith("d:")).map((k) => k.slice(2));
    const home = { diet: f.household.diet ?? "veg", no_onion_garlic: Boolean(f.household.no_onion_garlic), regulars: f.household.regulars ?? [] };
    const household = f.household.id;
    (async () => {
      let any = false;
      // Days in order, so the second day's suggestions don't repeat the first day's.
      const suggested: string[] = [];
      for (const date of days) {
        const empty = meals.filter((meal) => {
          const m = f.meals.find((x) => x.date === date && x.meal === meal);
          return !m || (!m.dishes.length && !m.no_cooking);
        });
        if (!empty.length) continue;
        const recent = [
          ...suggested,
          ...f.meals
            .filter((m) => m.date >= addDays(date, -3) && m.date <= date)
            .sort((a, b) => (a.date < b.date ? 1 : -1))
            .flatMap((m) => m.dishes.map((d) => d.dish_id).filter((x): x is string => Boolean(x))),
        ];
        const taken: string[] = [];
        for (const meal of empty) {
          const ids = suggestMeal({ home, dishes, meal, date, recent, avoid, taken });
          if (!ids.length) continue;
          taken.push(ids[0]!);
          try {
            if (await rpc<boolean>("suggest_meal", { p_household: household, p_date: date, p_meal: meal, p_dishes: ids.map((id) => ({ dish_id: id })) })) {
              any = true;
              suggested.push(...ids);
            }
          } catch {
            // a meal picked a moment ago, or a locked one: leave it
          }
        }
      }
      if (any) await refresh();
    })();
  }, [f, catalog, refresh]);
}
