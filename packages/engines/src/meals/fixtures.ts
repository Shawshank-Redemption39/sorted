// Made-up homes for the engine tests: the Sharma home from the build spec.
// Rekha comes at 10:30 AM, cooks lunch and dinner, and is off on Sunday.
import type { DishInMeal, HomeFacts, Ingredient, ListRow, MealRow } from "../../../shared/src/index.ts";
import { atIst } from "../days/days.ts";

export const ing = (item_id: string, name: string, names: string[] = [], amount: Partial<Ingredient> = {}): Ingredient => ({ item_id, name, names, ...amount });
// How much of each, from catalog/nutrition.yaml: grams in Sorted's recipe for 4 people.
const dal = (g: number) => ({ shelf: "dals", grams4: g });
const grain = (g: number) => ({ shelf: "grains", grams4: g });
const veg = (g: number, piece_g?: number) => ({ shelf: "vegetables", grams4: g, ...(piece_g ? { piece_g, counted: true } : {}) });

export const DISHES: Record<string, DishInMeal> = {
  matar_paneer: { position: 0, dish_id: "matar_paneer", home_dish_id: null, name: "Matar paneer", ingredients: [ing("paneer", "Paneer", ["पनीर", "cottage cheese", "panir"], { shelf: "dairy", grams4: 250 }), ing("green_peas", "Green peas", ["matar", "mattar", "मटर"], veg(250)), ing("tomato", "Tomato", ["tamatar", "टमाटर"], veg(180, 90))] },
  roti: { position: 1, dish_id: "roti", home_dish_id: null, name: "Roti", ingredients: [ing("atta", "Wheat flour (atta)", ["gehu ka atta", "आटा"], grain(400))] },
  rajma: { position: 0, dish_id: "rajma", home_dish_id: null, name: "Rajma", ingredients: [ing("rajma", "Rajma", ["राजमा", "kidney beans"], dal(200)), ing("onion", "Onion", ["pyaz", "pyaaz"], veg(200, 100)), ing("tomato", "Tomato", ["tamatar", "टमाटर"], veg(180, 90))] },
  jeera_rice: { position: 1, dish_id: "jeera_rice", home_dish_id: null, name: "Jeera rice", ingredients: [ing("rice", "Rice", ["chawal", "चावल"], grain(300))] },
  aloo_gobi: { position: 0, dish_id: "aloo_gobi", home_dish_id: null, name: "Aloo gobi", ingredients: [ing("potato", "Potato", ["aloo", "alu"], veg(450, 150)), ing("cauliflower", "Cauliflower", ["gobi", "phool gobi"], veg(500, 500))] },
  kadhi: { position: 0, dish_id: null, home_dish_id: "hd1", name: "Nani's kadhi", ingredients: [] },
};

let n = 0;
export function meal(date: string, m: MealRow["meal"], dishes: (keyof typeof DISHES)[], extra: Partial<MealRow> = {}): MealRow {
  return {
    id: `meal-${++n}`,
    date,
    meal: m,
    no_cooking: null,
    dishes: dishes.map((d, i) => ({ ...DISHES[d]!, position: i })),
    picked_at: dishes.length ? atIst("2026-12-14", "20:00").toISOString() : null,
    picked_by: dishes.length ? "Priya" : null,
    checked_at: null,
    checked_by: null,
    check_sent_at: null,
    with_cook_at: null,
    menu_sent_at: null,
    started_at: null,
    cooked_at: null,
    ...extra,
  };
}

export function row(name: string, item_id: string, for_date: string, for_meals: MealRow["meal"][], extra: Partial<ListRow> = {}): ListRow {
  return { id: `row-${++n}`, item_id, name, status: "out", for_date, for_meals, needed_by: null, source: "cook", added_by: "Rekha", created_at: "2026-12-15T05:00:00Z", bought_at: null, bought_by: null, ...extra };
}

export function sharma(meals: MealRow[] = [], list: ListRow[] = [], extra: Partial<HomeFacts> = {}): HomeFacts {
  return {
    now: new Date().toISOString(),
    household: { id: "H1", name: "Sharma ghar", house_code: "KX7M42RD", eaters: 4, setup_step: 3 },
    cook: { id: "C1", name: "Rekha", phone: "+919800000001", consent_at: "2026-12-01T00:00:00Z" },
    schedule: { arrives_at: "10:30", days_off: ["sun"], leave_dates: [], meals: ["lunch", "dinner"] },
    meals,
    list,
    events: [],
    last_cook_message_at: null,
    ...extra,
  };
}

/** India time on a December 2026 day: at(15, "10:35") is Tue 15 Dec, 10:35 AM. */
export const at = (day: number, time: string) => atIst(`2026-12-${String(day).padStart(2, "0")}`, time);
export const D = (day: number) => `2026-12-${String(day).padStart(2, "0")}`;
