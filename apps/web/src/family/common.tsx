// Small pieces the family's pages share, and running a database function with an error line and a toast.
import { useState } from "react";
import { Link } from "react-router-dom";
import { Chip, useToast } from "../components/ui";
import { flash } from "../components/Flash";
import { rpc, useRefreshFacts } from "../lib/data";
import { askCookedAt, dishKey, ist, mealCard, needsApproval, planDays, tally, type ChangeRequest, type FamilyDish, type HomeFacts, type Meal, type MealRow, type Rating } from "../lib/engines";
import { friendlyError } from "../lib/supabase";

/** Does this meal still wait for someone's yes? Once its time has gone by, nobody need approve it. */
export const waitsForApproval = (f: HomeFacts, m: MealRow, now = new Date()) =>
  m.dishes.length > 0 && !m.no_cooking && needsApproval(m) && !mealCard(f, m, now).locked && planDays(f, now).includes(m.date) && (m.date !== ist(now).date || now < askCookedAt(m, f.schedule));

/** Run a database function, refresh the home, and show a toast or the error. */
export function useRun() {
  const refresh = useRefreshFacts();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (fn: string, args: Record<string, unknown>, done?: string): Promise<boolean> => {
    setError(null);
    setBusy(true);
    try {
      await rpc(fn, args);
      await refresh();
      // Drawn by the app itself: the pop-up this was tapped in may close with its answer.
      if (done) flash(done);
      return true;
    } catch (e) {
      // Refused: the home may have let this person go. Its facts say so, and the session moves on.
      if ((e as { code?: string }).code === "42501") void refresh();
      setError(friendlyError(e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { run, error, setError, busy, toast };
}

/** My request to change a meal someone else approved, while they haven't answered it. */
export const myAsk = (f: HomeFacts, date: string, meal: Meal) => (f.change_requests ?? []).find((r) => r.status === "open" && r.asked_by_id === f.me?.id && r.date === date && r.meal === meal);
export const askWords = (r: ChangeRequest) => (r.no_cooking ? "no cooking" : r.names.map(capital).join(", "));

export const cookOf = (f: HomeFacts) => f.cook?.name ?? "your cook";
/** The letter in someone's circle. A whole character: an emoji is two halves, and one half shows as "�". */
export const initial = (name: string) => ([...name][0] ?? "").toUpperCase();
export const capital = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s);

/** Dish names, each a link to the dish screen when the meal exists. */
export function DishLinks({ m }: { m: MealRow }) {
  if (!m.dishes.length) return null;
  return (
    <span className="dishes">
      {m.dishes.map((d) => (
        <span key={d.position}>
          {m.id ? (
            <Link className="dish-link" to={`/dish/${m.id}/${d.position}`}>
              {d.name}
            </Link>
          ) : (
            d.name
          )}
          {(d as FamilyDish).changed ? <span className="small muted"> (changed)</span> : null}
        </span>
      ))}
    </span>
  );
}

const RATINGS: { r: Rating; label: string }[] = [
  { r: "loved", label: "Loved it" },
  { r: "fine", label: "Fine" },
  { r: "not_again", label: "Not again" },
];

/** One tap per dish after a meal. Only "Loved it" ever reaches the cook, as a count. */
export function RateDish({ f, m, position, onRate }: { f: HomeFacts; m: MealRow; position: number; onRate: (r: Rating | null) => void }) {
  const t = tally(f.feedback, m.id, position, f.me?.id);
  return (
    <div className="rate" role="group" aria-label="How was it?">
      {RATINGS.map(({ r, label }) => (
        <Chip key={r} on={t.mine === r} onClick={() => onRate(t.mine === r ? null : r)}>
          {label}
        </Chip>
      ))}
    </div>
  );
}

export function isNotAgain(f: HomeFacts, d: { dish_id: string | null; home_dish_id: string | null }) {
  return (f.not_again ?? []).includes(dishKey(d));
}
