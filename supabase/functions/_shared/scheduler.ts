// The scheduler: one job every 5 minutes picks up whatever is due.
// Runtime-neutral like bot.ts: everything outside comes in through SchedulerDeps.
//   (the cook is never messaged first: she types a home's name and the bot answers)
//   use_soon_nudge  a morning alert in the app when something should be used today or tomorrow
//   weekly_check  a Sunday alert asking the family to confirm what is still at home
// It also closes meals whose time has passed: marked cooked, ingredients taken out of stock.

import { cookedChanges, nameList, useSoonItems, type CookedIngredientRow, type PlanningFacts } from "../../../packages/engines/src/suggest/index.ts";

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
    case "morning_menu":
    case "menu_cutoff":
      return null; // old tasks from before the cook-asks-first change: nothing to send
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
