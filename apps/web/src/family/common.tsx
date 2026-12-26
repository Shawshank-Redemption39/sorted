// Small pieces the family's tabs share: the nav with the list count, and running a database
// function with an error line and a toast.
import { flash } from "../components/Flash";
import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { BottomNav, Chip, Icon, useToast } from "../components/ui";
import { atMyDoor, rpc, useFacts, usePeople, useRefreshFacts } from "../lib/data";
import { dishKey, ist, payDue, tally, type ChangeRequest, type FamilyDish, type HomeFacts, type Meal, type MealRow, type Rating } from "../lib/engines";
import { useSession } from "../lib/session";
import { friendlyError } from "../lib/supabase";

export function FamilyNav({ strip }: { strip?: ReactNode }) {
  const { householdId, isAdmin } = useSession();
  const f = useFacts(householdId).data;
  const people = usePeople(householdId).data;
  const due = payDue(f?.pay, ist(new Date()).date);
  return (
    <BottomNav
      strip={strip}
      // The number matches the list in Groceries: things not bought and not yet in the cart.
      listCount={f?.list.filter((r) => !r.bought_at && !r.in_cart && !r.ordered).length}
      // Someone at the door, and the cook's pay once it is due.
      houseCount={(people ?? []).filter((p) => atMyDoor(p, isAdmin)).length + (due?.remind && f?.cook ? 1 : 0)}
    />
  );
}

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
      if (done) {
        flash(null); // an earlier line may no longer be true
        toast.show({ text: done });
      }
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

/** The profile circle: your first letter. Opens your own page (name, alerts, feedback, signing out). */
export function SettingsGear() {
  const { active } = useSession();
  const letter = initial((active?.username ?? "").trim()) || "•";
  return (
    <Link className="avatar" to="/settings" aria-label="Your profile">
      {letter}
    </Link>
  );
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
      {m.dishes.map((d, i) => (
        <span key={d.position}>
          {i > 0 && ", "}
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
