// The Kitchen tab: what Sorted can honestly say about what is at home, and where it heard it.
// Nothing is counted by hand. Each line names its source, so it never claims more than it knows:
//   the list      ran out or running low (the cook or the family said so), or bought
//   the cook      she checked a meal's ingredients and did not say it was missing
//   cooking       used in a dish that was cooked
// What upcoming meals need, and nobody has seen yet, is shown as "needed for".

import type { HomeFacts, IsoDate } from "../../../shared/src/index.ts";
import { addDays, dayName, ist } from "../days/days.ts";
import { cooksMeal, sortMeals } from "../meals/meals.ts";

export type KitchenStatus = "out" | "low" | "have" | "needed";

export interface KitchenLine {
  key: string;
  name: string;
  status: KitchenStatus;
  source: string; // "Rekha said it ran out · Tue", "You ticked it off the list · Mon"
  at: number; // when Sorted heard it, for ordering
}

const keyOf = (i: { item_id: string | null; name: string }) => i.item_id ?? i.name.toLowerCase();
const clean = (name: string) => name.replace(/ \(.*\)$/, "");

export function kitchenLines(f: HomeFacts, now: Date): KitchenLine[] {
  const today = ist(now).date;
  const cook = f.cook?.name ?? "Your cook";
  const when = (iso: string) => relDay(ist(new Date(iso)).date, today);
  const best = new Map<string, KitchenLine>();
  const put = (l: KitchenLine) => {
    const old = best.get(l.key);
    if (!old || l.at > old.at) best.set(l.key, l);
  };

  for (const r of f.list) {
    const key = keyOf(r);
    if (r.bought_at) {
      put({ key, name: clean(r.name), status: "have", source: `${r.bought_by ? `${r.bought_by} bought it` : "Bought"} · ${when(r.bought_at)}`, at: Date.parse(r.bought_at) });
    } else {
      const who = r.source === "cook" ? cook : r.added_by ?? "Someone at home";
      // Where it is now: still to buy, in the Zepto cart, or ordered and waiting to be paid.
      const where = r.in_cart ? "in your Zepto cart" : r.ordered ? "ordered on Zepto" : "on the list";
      put({ key, name: clean(r.name), status: r.status, source: `${who} said it ${r.status === "out" ? "ran out" : "is running low"} · ${where}`, at: Date.parse(r.created_at) });
    }
  }

  for (const m of sortMeals(f.meals)) {
    if (m.cooked_at) {
      for (const d of m.dishes)
        for (const i of d.ingredients) put({ key: keyOf(i), name: clean(i.name), status: "have", source: `Used for ${d.name.toLowerCase()} · ${when(m.cooked_at)}`, at: Date.parse(m.cooked_at) });
    } else if (m.checked_at && m.checked_by === "cook") {
      // She checked these and didn't say they were missing: they were there.
      const missing = new Set(f.list.filter((r) => r.for_date === m.date && r.for_meals.includes(m.meal)).map(keyOf));
      for (const d of m.dishes)
        for (const i of d.ingredients)
          if (!missing.has(keyOf(i))) put({ key: keyOf(i), name: clean(i.name), status: "have", source: `${cook} saw it · ${when(m.checked_at)}`, at: Date.parse(m.checked_at) });
    }
  }

  // Upcoming meals: anything nobody has said a word about yet.
  for (const m of sortMeals(f.meals)) {
    if (m.cooked_at || m.no_cooking || m.date < today || !cooksMeal(f, m.meal)) continue;
    for (const d of m.dishes)
      for (const i of d.ingredients) {
        const key = keyOf(i);
        if (best.has(key)) continue;
        best.set(key, { key, name: clean(i.name), status: "needed", source: `Needed for ${m.date === today ? "today's" : relDay(m.date, today)} ${m.meal}`, at: 0 });
      }
  }

  const order: Record<KitchenStatus, number> = { out: 0, low: 1, needed: 2, have: 3 };
  return [...best.values()].sort((a, b) => order[a.status] - order[b.status] || b.at - a.at || a.name.localeCompare(b.name));
}

/** today, yesterday, tomorrow, or the day's name. */
export function relDay(date: IsoDate, today: IsoDate): string {
  if (date === today) return "today";
  if (date === addDays(today, -1)) return "yesterday";
  if (date === addDays(today, 1)) return "tomorrow";
  return dayName(date);
}
