import { ErrorNote } from "../components/ui";
import { pronouns, type HomeFacts } from "../lib/engines";
import { cookOf, useRun } from "./common";

/** A thank-you reaches the cook as a count in her Hisaab. Never a message from Sorted. */
export function ThankCook({ f }: { f: HomeFacts }) {
  const { run, error, toast, busy } = useRun();
  const cook = cookOf(f);
  return (
    <div className="card">
      <h3>Thank {cook}</h3>
      <span className="small muted">{cook[0]!.toUpperCase() + cook.slice(1)} sees how many thank-yous came from {f.household.name} this month, in {pronouns(f.cook?.gender).their} Hisaab. Never a message from Sorted.</span>
      {f.thanks?.mine_today ? (
        <span className="line go">✓ You thanked {pronouns(f.cook?.gender).them} today</span>
      ) : (
        <button className="btn secondary" disabled={busy || !f.cook} onClick={() => run("thank_cook", { p_household: f.household.id }, `Thank-you sent to ${cook}`)}>
          Thank {cook}
        </button>
      )}
      {f.thanks?.this_month ? <span className="small muted">{f.thanks.this_month} thank-you{f.thanks.this_month === 1 ? "" : "s"} from your home this month</span> : null}
      <ErrorNote error={error} />
      {toast.node}
    </div>
  );
}
