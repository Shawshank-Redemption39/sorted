// The cook's taps in the app: Shuru, Ban gaya, what's missing, chhutti, and her Haan for a new home.
// Each tap runs the same rules as her WhatsApp message would (packages/engines/src/conversation)
// and is carried out by the same bot_* database functions, so the family is told the same way.
// Runtime-neutral (Deno in Supabase, Node in tests and the local stack).
//
// Nothing the app sends is trusted: the home must be hers and agreed to, meals are looked up
// here, and item names come from the catalog or from that home's own dishes.

import { CONSENT_VERSION, dishTap, doneCooking, laterMeals, swapMade, reportMissing, startCooking, takeLeave, type OpenQuestion, type Piece } from "../../../packages/engines/src/conversation/index.ts";
import { addDays, ist, isCookDay } from "../../../packages/engines/src/days/index.ts";
import { mealsOfDay } from "../../../packages/engines/src/meals/index.ts";
import type { CookTap, HomeFacts, IsoDate, Made, Meal, Missing, TapError, TapMissing, TapResult } from "../../../packages/shared/src/index.ts";
import { carryOut, loadHomes, type BotDeps, type CatalogItem } from "./bot.ts";

export type { CookTap, TapError, TapMissing, TapResult };

export type CookAppDeps = Pick<BotDeps, "rpc" | "items" | "now">;

interface UserCook {
  cook: { id: string };
  phone: string | null;
  open_question: OpenQuestion | null;
  household_ids: string[];
}

const MEALS: Meal[] = ["breakfast", "lunch", "dinner"];
const MADE: Made[] = ["less", "same", "more"];
const isDate = (s: unknown): s is IsoDate => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
const fail = (error: TapError): TapResult => ({ ok: false, error });

export async function handleCookTap(deps: CookAppDeps, userId: string, raw: unknown): Promise<TapResult> {
  const now = deps.now?.() ?? new Date();
  const who = await deps.rpc<UserCook | null>("bot_cook_for_user", { p_user: userId });
  if (!who?.cook) return fail("not_cook");
  const tap = raw as CookTap;
  if (!tap || typeof tap !== "object" || typeof tap.type !== "string") return fail("bad_request");
  const mine = new Set(who.household_ids);
  const today = ist(now).date;

  // Her Haan for a home that added her: the same consent the bot records.
  if (tap.type === "consent") {
    if (!mine.has(tap.household_id)) return fail("not_your_home");
    await deps.rpc("bot_set_consent", { p_cook: who.cook.id, p_version: CONSENT_VERSION, p_households: [tap.household_id] });
    return { ok: true, said: [] };
  }

  if (tap.type === "leave") {
    const ids = Array.isArray(tap.household_ids) ? [...new Set(tap.household_ids)] : [];
    if (!ids.length || !ids.every((id) => mine.has(id))) return fail("not_your_home");
    if (!isDate(tap.date) || tap.date < today || tap.date > addDays(today, 14)) return fail("bad_date");
    const homes = (await loadHomes(deps, ids)).filter((h) => h.cook?.consent_at);
    if (homes.length !== ids.length) return fail("not_your_home");
    return finish(deps, who, takeLeave(homes, tap.date, now, "app"), null);
  }

  if (!mine.has(tap.household_id)) return fail("not_your_home");
  const [home] = await loadHomes(deps, [tap.household_id]);
  if (!home?.cook?.consent_at) return fail("not_your_home");
  const meal = "meal" in tap && tap.meal !== undefined ? tap.meal : undefined;
  if (meal !== undefined && !MEALS.includes(meal)) return fail("bad_request");

  switch (tap.type) {
    case "started":
      return finish(deps, who, startCooking(home, now, meal), home);
    case "cooked": {
      const made = (Array.isArray(tap.made) ? tap.made : []).filter((x) => x && MEALS.includes(x.meal) && Number.isInteger(x.position) && MADE.includes(x.made));
      return finish(deps, who, doneCooking(home, now, meal, made), home);
    }
    case "check": {
      if (!isDate(tap.date) || tap.date < today || tap.date > addDays(today, 10)) return fail("bad_date");
      if (home.schedule && !isCookDay(tap.date, home.schedule)) return fail("bad_date");
      const meals = mealsOfDay(home, tap.date).filter((m) => m.id && m.dishes.length && !m.no_cooking && !m.started_at && !m.cooked_at);
      if (!meals.length) return fail("menu_changed");
      // The family changed the menu while she was looking: she checks again.
      const picked = tap.picked && typeof tap.picked === "object" ? tap.picked : {};
      if (!meals.every((m) => m.id in picked && (picked[m.id] ?? null) === (m.picked_at ?? null))) return fail("menu_changed");
      const missing = await cleanMissing(deps, home, tap.missing, meals.flatMap((m) => m.dishes));
      if (!missing) return fail("bad_request");
      // She has just been shown these meals, exactly as the bot's check message would show them.
      const ids = meals.map((m) => m.id);
      const piece = reportMissing(home, { date: tap.date, meal_ids: ids, missing }, now);
      return finish(deps, who, { replies: piece.replies, actions: [{ type: "check_sent", household_id: home.household.id, meal_ids: ids }, ...piece.actions] }, home);
    }
    case "dish": {
      // One dish, by name. The meal and the dish are looked up here; a dish changed since is not confirmed.
      if (!isDate(tap.date) || tap.date < today || tap.date > addDays(today, 10)) return fail("bad_date");
      const row = mealsOfDay(home, tap.date).find((m) => m.meal === tap.meal && m.id && !m.no_cooking && !m.cooked_at);
      if (!row || !Number.isInteger(tap.position) || !row.dishes.some((d) => d.position === tap.position && d.name === tap.name)) return fail("menu_changed");
      return finish(deps, who, dishTap(home, row, tap.position, tap.ok === true, now), home);
    }
    case "swap": {
      // "Kuch aur banaya": the same step as the WhatsApp list. Only a cooked meal of today and a planned later one change places.
      const mine = mealsOfDay(home, today).find((m) => m.meal === tap.meal && m.id && m.cooked_at);
      if (!mine) return fail("menu_changed");
      if (tap.other_id !== null && !laterMeals(home, now).some((m) => m.id === tap.other_id)) return fail("menu_changed");
      return finish(deps, who, swapMade(home, mine.id!, tap.other_id, now), home);
    }
    case "ran_out": {
      const missing = await cleanMissing(deps, home, tap.missing, home.meals.flatMap((m) => m.dishes));
      if (!missing) return fail("bad_request");
      if (!missing.length) return fail("nothing_to_report");
      return finish(deps, who, reportMissing(home, { date: null, meal_ids: [], missing }, now), home);
    }
    default:
      return fail("bad_request");
  }
}

/** Only catalog items, or things typed into this home's own dishes. Names come from here, never from the app. */
async function cleanMissing(deps: CookAppDeps, _home: HomeFacts, raw: unknown, dishes: { ingredients: { item_id: string | null; name: string }[] }[]): Promise<Missing[] | null> {
  if (!Array.isArray(raw) || raw.length > 40) return null;
  const items: CatalogItem[] = await deps.items();
  const catalog = new Map(items.map((i) => [i.id, i.name]));
  const typed = new Map<string, string>();
  for (const d of dishes) for (const i of d.ingredients) if (!i.item_id) typed.set(i.name.trim().toLowerCase(), i.name);
  const out: Missing[] = [];
  for (const x of raw as TapMissing[]) {
    if (!x || (x.status !== "out" && x.status !== "low")) return null;
    if (x.item_id) {
      const name = catalog.get(x.item_id);
      if (!name) return null;
      if (!out.some((o) => o.item_id === x.item_id)) out.push({ item_id: x.item_id, name, status: x.status });
    } else {
      const name = typed.get(String(x.name ?? "").trim().toLowerCase());
      if (!name) return null;
      if (!out.some((o) => !o.item_id && o.name === name)) out.push({ item_id: null, name, status: x.status });
    }
  }
  return out;
}

async function finish(deps: CookAppDeps, who: UserCook, piece: Piece, home: HomeFacts | null): Promise<TapResult> {
  await carryOut(deps, who.cook.id, piece.actions);
  // A WhatsApp question about the same home is answered now: don't leave it hanging.
  const q = who.open_question;
  const answered = piece.actions.some((a) => a.type === "check_answer" || a.type === "report_missing");
  if (home && answered && q && "household_id" in q && q.household_id === home.household.id) {
    await deps.rpc("bot_set_open_question", { p_cook: who.cook.id, p_question: null });
  }
  return { ok: true, said: piece.replies.map((r) => r.body) };
}
