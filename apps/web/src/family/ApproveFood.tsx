// Someone asks to change food another person approved: that person allows it or keeps it as it was.
import { flash } from "../components/Flash";
import { ErrorNote } from "../components/ui";
import { checkDeadline, dayName, whenLabel, type ChangeRequest, type HomeFacts, type MealRow } from "../lib/engines";
import { capital, useRun } from "./common";

const NO_COOKING: Record<string, string> = { eating_out: "Eating out", away: "Away", cook_leave: "Cook on leave", family_cooks: "We cook" };

function mealLine(m: MealRow) {
  return m.no_cooking ? NO_COOKING[m.no_cooking] ?? "No cooking" : m.dishes.map((d) => capital(d.name)).join(", ");
}

/** Requests to change food you approved, and your own asks still waiting. */
export function ChangeAsks({ f }: { f: HomeFacts }) {
  const { run, busy, error } = useRun();
  const me = f.me?.id;
  const open = (f.change_requests ?? []).filter((r) => r.status === "open");
  const mine = open.filter((r) => r.ask_to_id === me);
  const waiting = open.filter((r) => r.asked_by_id === me);
  if (!mine.length && !waiting.length) return null;
  // The sheet closes with the last answer, so the app itself says what was done.
  const decide = async (r: ChangeRequest, allow: boolean, said: string) => {
    if (await run("decide_meal_change", { p_request: r.id, p_allow: allow })) flash(said);
  };
  const now = new Date();
  const current = (r: ChangeRequest) => f.meals.find((m) => m.date === r.date && m.meal === r.meal);
  const to = (r: ChangeRequest) => (r.no_cooking ? NO_COOKING[r.no_cooking] ?? "No cooking" : r.names.map(capital).join(", "));
  return (
    <>
      {mine.map((r) => {
        const m = current(r);
        const deadline = f.schedule ? checkDeadline(r.date, f.schedule) : null;
        const when = `${dayName(r.date)} ${r.meal}`;
        return (
          <div key={r.id} className="card ask approve-card">
            <h3>{capital(r.asked_by ?? "Someone")} wants a change</h3>
            <span className="small">
              <b>{capital(when)}</b>
              {deadline && deadline > now ? ` · ${capital(f.cook?.name ?? "your cook")} checks it ${whenLabel(deadline)}` : ""}
            </span>
            <div className="approve-meal">
              <span className="mk">From</span>
              <span className="name">{m ? mealLine(m) : "Nothing yet"}</span>
            </div>
            <div className="approve-meal">
              <span className="mk">To</span>
              <span className="name">{to(r)}</span>
            </div>
            <button className="btn" disabled={busy} onClick={() => decide(r, true, `Changed ${when}`)}>
              Allow the change
            </button>
            <button className="btn ghost" disabled={busy} onClick={() => decide(r, false, `Kept ${m ? mealLine(m) : "it"}`)}>
              Keep {m ? mealLine(m) : "it as it is"}
            </button>
          </div>
        );
      })}
      {waiting.map((r) => (
        <div key={r.id} className="note">
          Waiting for {capital(r.ask_to ?? "them")} to OK your change to {dayName(r.date)}'s {r.meal}: {to(r)}.
        </div>
      ))}
      <ErrorNote error={error} />
    </>
  );
}
