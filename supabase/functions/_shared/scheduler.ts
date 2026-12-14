// The scheduler: one job every 5 minutes picks up whatever is due.
// Runtime-neutral like bot.ts: everything outside comes in through SchedulerDeps.
//   morning_menu  one message per cook covering all her homes, in visit order
//   menu_cutoff   a meal decided by the family goes to the cook; an undecided one gets the cook's 1/2/3
//   use_soon_nudge  a morning alert in the app when something should be used today or tomorrow
//   weekly_check  a Sunday alert asking the family to confirm what is still at home
// It also closes meals whose time has passed: marked cooked, ingredients taken out of stock.

import { morningMenuText, pickMealQuestion, QUESTION_LIFETIME_MS, type OpenQuestion } from "../../../packages/engines/src/conversation/index.ts";
import { cookFallback, cookedChanges, ENGINE_VERSION, nameList, useSoonItems, type CookedIngredientRow, type PlanningFacts } from "../../../packages/engines/src/suggest/index.ts";

export interface SchedulerDeps {
  rpc<T = unknown>(fn: string, args: Record<string, unknown>): Promise<T>;
  now?(): Date;
  log?(...args: unknown[]): void;
}

interface DueTask {
  id: string;
  task: string;
  household_id: string | null;
  cook_id: string | null;
  payload: Record<string, string>;
  attempts: number;
}

type Meal = "breakfast" | "lunch" | "dinner";

const MIN = 60_000;

/** No cook messages late at night: 10:30 PM to 6:30 AM in India. Returns when it is fine to send again, or null if it is fine now. */
export function quietUntil(now: Date): Date | null {
  const ist = new Date(now.getTime() + 330 * MIN);
  const minutes = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  if (minutes >= 22 * 60 + 30 || minutes < 6 * 60 + 30) {
    const wake = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate(), 6, 30) - 330 * MIN);
    return minutes >= 6 * 60 + 30 ? new Date(wake.getTime() + 24 * 60 * MIN) : wake;
  }
  return null;
}

export async function tick(deps: SchedulerDeps): Promise<{ planned: number; ran: number; closed: number }> {
  const planned = await deps.rpc<number>("sched_plan_tasks", {});
  const tasks = await deps.rpc<DueTask[]>("sched_take_due", { p_limit: 20 });
  for (const t of tasks) {
    try {
      const retryAt = await runTask(deps, t);
      await deps.rpc("sched_finish", { p_task: t.id, p_state: "done", p_error: null, p_retry_at: retryAt ? retryAt.toISOString() : null });
    } catch (e) {
      deps.log?.("task failed", t.task, t.id, e);
      const giveUp = t.attempts >= 3;
      await deps.rpc("sched_finish", {
        p_task: t.id,
        p_state: "failed",
        p_error: String((e as Error)?.message ?? e).slice(0, 500),
        p_retry_at: giveUp ? null : new Date((deps.now?.() ?? new Date()).getTime() + 10 * MIN).toISOString(),
      });
    }
  }
  const closed = await closeMeals(deps);
  return { planned, ran: tasks.length, closed };
}

/** Runs one task. Returns a time to try again, or null when it is finished. */
async function runTask(deps: SchedulerDeps, t: DueTask): Promise<Date | null> {
  const now = deps.now?.() ?? new Date();
  switch (t.task) {
    case "morning_menu": {
      if (!t.cook_id) return null;
      const quiet = quietUntil(now);
      if (quiet) return quiet;
      const menu = await deps.rpc<{ cook_name: string; homes: { name: string; slot_start: string | null; lines: string[] }[] }>("bot_cook_menu", {
        p_cook: t.cook_id,
        p_date: t.payload.date ?? null,
      });
      if (!menu.homes.length) return null;
      await deps.rpc("bot_queue_out", { p_cook: t.cook_id, p_body: morningMenuText(menu.cook_name, menu.homes), p_household: null, p_type: "menu" });
      await deps.rpc("sched_mark_menu_sent", { p_cook: t.cook_id, p_date: t.payload.date });
      return null;
    }
    case "menu_cutoff":
      return t.household_id ? cutoff(deps, t, now) : null;
    case "use_soon_nudge": {
      if (!t.household_id) return null;
      const f = await deps.rpc<PlanningFacts>("planning_facts", { p_household: t.household_id, p_date: t.payload.date ?? null });
      const soon = useSoonItems(f, now);
      if (!soon.length) return null;
      await deps.rpc("sched_add_alert", {
        p_household: t.household_id,
        p_kind: "use_soon",
        p_title: `Use the ${nameList(soon.map((s) => s.name))} soon`,
        p_body: "Pick a dish that uses it before it spoils.",
        p_link: "/plan",
        p_dedupe: `usesoon:${t.payload.date}`,
      });
      return null;
    }
    case "weekly_check": {
      if (!t.household_id) return null;
      await deps.rpc("sched_add_alert", {
        p_household: t.household_id,
        p_kind: "weekly_check",
        p_title: "Quick kitchen check",
        p_body: "Tap through the things we are least sure about. It takes a minute.",
        p_link: "/check",
        p_dedupe: `weekly:${t.payload.date}`,
      });
      return null;
    }
    default:
      return null;
  }
}

interface CutoffFacts {
  home_name: string;
  home_status: string;
  eaters: number;
  status: string | null;
  day_word: string;
  cooks: { cook_id: string; name: string; open_question: OpenQuestion | null }[];
}

async function cutoff(deps: SchedulerDeps, t: DueTask, now: Date): Promise<Date | null> {
  const home = t.household_id!;
  const date = t.payload.date ?? "";
  const meal = t.payload.meal as Meal;
  const f = await deps.rpc<CutoffFacts>("sched_cutoff_facts", { p_household: home, p_date: date, p_meal: meal });
  if (f.home_status !== "active" || !f.cooks.length) return null;
  if (f.status === "sent_to_cook" || f.status === "cooked" || f.status === "skipped") return null;
  const quiet = quietUntil(now);
  if (quiet) return quiet;

  if (f.status === "picked") {
    // The family decided: make sure the cook has it.
    await deps.rpc("send_menu_to_cook", { p_household: home, p_date: date });
    return null;
  }

  // Nobody picked: the cook chooses from what is at home.
  const cook = f.cooks[0]!;
  const busy = cook.open_question && new Date(cook.open_question.expires_at) > now;
  if (busy && t.attempts < 6) return new Date(now.getTime() + 10 * MIN);

  const facts = await deps.rpc<PlanningFacts>("planning_facts", { p_household: home, p_date: date });
  const options = cookFallback(facts, { date, meal, now });
  if (!options.length) {
    await deps.rpc("bot_queue_out", {
      p_cook: cook.cook_id,
      p_body: `*${f.home_name}*: ${f.day_word} ${meal === "lunch" ? "dopahar" : meal === "dinner" ? "raat" : "nashte"} ka khana abhi tay nahi hua. Ghar mein jo hai, usse kuch bana lijiye.`,
      p_household: home,
      p_type: "text",
    });
    return null;
  }
  const shownId = await deps.rpc<string>("sched_record_shown", {
    p_household: home,
    p_date: date,
    p_meal: meal,
    p_shown_to: "cook",
    p_options: options.map((o) => ({ recipe_id: o.recipe_id, dish_id: o.dish_id, score: o.score, missing: o.missing, reason: o.reason, engine: ENGINE_VERSION })),
  });
  const question: Extract<OpenQuestion, { type: "pick_meal" }> = {
    type: "pick_meal",
    household_id: home,
    household_name: f.home_name,
    date,
    meal,
    day_word: f.day_word,
    options: options.map((o, i) => ({ number: i + 1, recipe_id: o.recipe_id, name: o.name })),
    shown_id: shownId,
    expires_at: new Date(now.getTime() + QUESTION_LIFETIME_MS).toISOString(),
  };
  await deps.rpc("bot_set_open_question", { p_cook: cook.cook_id, p_question: question });
  await deps.rpc("bot_queue_out", { p_cook: cook.cook_id, p_body: pickMealQuestion(question, f.eaters), p_household: home, p_type: "text" });
  return null;
}

interface MealToClose {
  id: string;
  household_id: string;
  eaters: number;
  dishes: string | null;
  ingredients: CookedIngredientRow[];
}

/** Meals whose time has passed are marked cooked, and what they used comes out of stock. */
export async function closeMeals(deps: SchedulerDeps): Promise<number> {
  const meals = await deps.rpc<MealToClose[]>("sched_meals_to_close", { p_limit: 50 });
  let n = 0;
  for (const m of meals) {
    try {
      const changes = cookedChanges(m.ingredients, m.eaters, (m.dishes ?? "the meal").toLowerCase());
      if (await deps.rpc<boolean>("mark_meal_cooked", { p_meal_plan: m.id, p_changes: changes })) n++;
    } catch (e) {
      deps.log?.("could not close meal", m.id, e);
    }
  }
  return n;
}
