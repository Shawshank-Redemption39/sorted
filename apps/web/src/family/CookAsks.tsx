import { addDays, dayName, ist, type HomeFacts, type ListRow } from "../lib/engines";
import { flash } from "../components/Flash";
import { ErrorNote } from "../components/ui";
import { useRun } from "./common";
import { StackRow } from "../components/Cutout";
import "./plan.css";

/**
 * What the cook asked for on WhatsApp (a tap, a typed line or a voice note), waiting for the
 * family's OK. Nothing here goes into the Zepto cart until someone taps Approve.
 */
export function CookAsks({ f, lead }: { f: HomeFacts; lead?: boolean }) {
  const { run: runFn, busy, error } = useRun();
  // The card goes away with its last item, so what was done is said by the app-wide toast.
  const run = async (fn: string, args: Record<string, unknown>, done: string) => {
    if (await runFn(fn, args)) flash(done);
  };
  // Already in the Zepto cart or ordered: someone at home took it, so there is nothing to approve.
  const waiting = f.list.filter((r) => r.waiting && !r.bought_at && !r.in_cart && !r.ordered);
  if (!waiting.length) return null;
  const cook = f.cook?.name ?? "Your cook";
  const today = ist(new Date()).date;
  // Grouped by the day that needs them: today first, then the next cooking day, then "any time".
  const groups = new Map<string, ListRow[]>();
  for (const r of [...waiting].sort((a, b) => (a.for_date ?? "9999").localeCompare(b.for_date ?? "9999"))) {
    const key = r.for_date ?? "";
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return (
    <div className="card float cook-asks">
      <h3>{cook} asked for {waiting.length === 1 ? "1 thing" : `${waiting.length} things`}</h3>
      <p className="small muted">Sent on WhatsApp. Approve and it goes into the Zepto cart; remove what you don't need.</p>
      {[...groups].map(([date, rows]) => (
        <div key={date || "any"} className="stack-list">
          <span className="ask-day">{!date ? "Ran out" : date === today ? "For today" : date === addDays(today, 1) ? "For tomorrow" : `For ${dayName(date)}`}</span>
          {rows.map((r) => (
            <StackRow
              key={r.id}
              id={r.item_id}
              name={r.name}
              amt={r.status === "low" ? "Running low" : "Ran out"}
              side={
                <>
                  <button className="btn sm ghost" disabled={busy} onClick={() => run("remove_from_list", { p_row: r.id }, `Removed ${r.name}`)} aria-label={`Remove ${r.name}`}>
                    Remove
                  </button>
                  <button className="mini" disabled={busy} onClick={() => run("approve_cook_items", { p_household: f.household.id, p_rows: [r.id] }, `${r.name} approved`)}>
                    Approve
                  </button>
                </>
              }
            />
          ))}
        </div>
      ))}
      {waiting.length > 1 && (
        <button className={lead ? "btn secondary" : "btn"} disabled={busy} onClick={() => run("approve_cook_items", { p_household: f.household.id, p_rows: null }, `Approved ${waiting.length} things`)}>
          Approve all {waiting.length}
        </button>
      )}
      <ErrorNote error={error} />
    </div>
  );
}
