// Week: every meal of a Monday-to-Sunday week, and "Looks good" that anyone at home can tap.
import { Link, useSearchParams } from "react-router-dom";
import { ErrorNote, Top } from "../components/ui";
import { useFacts } from "../lib/data";
import { addDays, dayLabel, isCookDay, ist, mealCard, mealsOfDay, shortDay, weekDays, weekStart, type HomeFacts } from "../lib/engines";
import { useSession } from "../lib/session";
import { MealLine } from "./Home";
import { FamilyNav, useRun } from "./common";

/** Sorted reads meals from yesterday to 10 days ahead, so the week view stops there. */
const AHEAD = 10;

export function Week() {
  const { householdId } = useSession();
  const f = useFacts(householdId).data;
  const [params, setParams] = useSearchParams();
  const { run, error, toast } = useRun();
  if (!f) return <div className="page" />;
  const now = new Date();
  const today = ist(now).date;
  const thisWeek = weekStart(today);
  const start = params.get("w") === "next" ? addDays(thisWeek, 7) : thisWeek;
  const days = weekDays(start).filter((d) => d >= today && d <= addDays(today, AHEAD));
  const approval = (f.approvals ?? []).find((a) => a.week_start === start);
  const cards = days.flatMap((d) => mealsOfDay(f, d).map((m) => mealCard(f, m, now)));
  const cooking = cards.filter((c) => c.state !== "no_cooking" && !/is off|on leave/.test(c.line));
  const planned = cooking.filter((c) => c.meal.dishes.length).length;

  return (
    <div className="page">
      <Top title={start === thisWeek ? "This week" : "Next week"} />
      <div className="chips">
        <button className={`chip${start === thisWeek ? " on" : ""}`} onClick={() => setParams({})}>
          This week
        </button>
        <button className={`chip${start !== thisWeek ? " on" : ""}`} onClick={() => setParams({ w: "next" })}>
          Next week
        </button>
      </div>
      <div className="card">
        <div className="row between">
          <h3>
            {planned} of {cooking.length} meals planned
          </h3>
        </div>
        {approval ? (
          <div className="row between">
            <span className="line go">✓ {approval.by ?? "Someone"} said this week looks good</span>
            <button className="link" onClick={() => run("approve_week", { p_household: f.household.id, p_week_start: start, p_on: false })}>
              Undo
            </button>
          </div>
        ) : (
          <>
            <span className="small muted">Anyone at home can say the week looks good. The others can still comment on the Table.</span>
            <button className="btn" disabled={!planned} onClick={() => run("approve_week", { p_household: f.household.id, p_week_start: start }, "Week approved")}>
              Looks good
            </button>
          </>
        )}
        <ErrorNote error={error} />
      </div>
      {days.map((d) => (
        <WeekDay key={d} f={f} date={d} today={today} />
      ))}
      {days.length < 7 && <p className="small muted center">Days further ahead open here as they come closer.</p>}
      {toast.node}
      <FamilyNav />
    </div>
  );
}

function WeekDay({ f, date, today }: { f: HomeFacts; date: string; today: string }) {
  const now = new Date();
  const off = f.schedule && !isCookDay(date, f.schedule);
  const cards = mealsOfDay(f, date).map((m) => mealCard(f, m, now));
  return (
    <div className="week-day">
      <div className="section-title">
        {date === today ? "Today" : dayLabel(date, today)} · {shortDay(date)} {Number(date.slice(8))}
      </div>
      <div className="card">
        {off && cards.every((c) => !c.meal.dishes.length) ? (
          <p className="muted">{cards[0]?.line ?? "No cooking"}.</p>
        ) : (
          cards.map((c) => <MealLine key={c.meal.meal} c={c} f={f} />)
        )}
        {cards.some((c) => c.state === "not_picked" && !off) && (
          <Link className="btn sm secondary" to={`/pick/${date}/${cards.find((c) => c.state === "not_picked")!.meal.meal}`}>
            Pick {date === today ? "today's" : `${dayLabel(date, today)}'s`} food
          </Link>
        )}
      </div>
    </div>
  );
}
