// Adding a dish to any day of the week, by anyone at home, and dishes suggested earlier.
import { useEffect, useMemo, useRef, useState } from "react";
import { Chip, ErrorNote, Sheet, Stepper } from "../components/ui";
import { flash } from "../components/Flash";
import { Link } from "react-router-dom";
import { ConfirmSheet } from "../components/ui";
import { Plate } from "../components/Plate";
import { useCatalog, useHomeDishes, type DishOption } from "../lib/data";
import { addDays, awayOn, awayWords, dayLabel, dayName, isCookDay, isLocked, ist, mealsOfDay, normalizeName, pronouns, shortDay, type Away, type HomeFacts, type Meal, type NoteKind, type Suggestion } from "../lib/engines";
import { askWords, capital, cookOf, isNotAgain, myAsk, useRun } from "./common";

/** Anyone at home adds a dish straight to the plan; nobody has to say yes first (22 Dec). Dishes
 *  suggested before that still show here until someone adds or removes them. */
export function AddDish({ f }: { f: HomeFacts }) {
  const [adding, setAdding] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const today = ist(new Date()).date;
  const open = (f.suggestions ?? []).filter((s) => s.status === "open");
  return (
    <>
      <div className="card float add-dish">
        <h3>Want something else?</h3>
        <span className="small muted">Anyone at home can add a dish to any day.</span>
        <button className="btn secondary" onClick={() => setAdding(true)}>
          + Add a dish
        </button>
        {done && (
          <span className="line go" role="status">
            ✓ {done}
          </span>
        )}
      </div>
      {open.length > 0 && <div className="section-title">Suggested earlier</div>}
      {open.map((s) => (
        <SuggestionCard key={s.id} f={f} s={s} today={today} />
      ))}
      {adding && (
        <AddDishSheet
          f={f}
          onClose={(added) => {
            setAdding(false);
            if (added) setDone(added);
          }}
        />
      )}
    </>
  );
}

function SuggestionCard({ f, s, today }: { f: HomeFacts; s: Suggestion; today: string }) {
  const { run, error, busy } = useRun();
  const [text, setText] = useState("");
  const [dropping, setDropping] = useState(false);
  const mine = s.by_id === f.me?.id;
  return (
    <div className="card float sugg">
      <div className="row sugg-top">
        <span className="sugg-plate">
          <Plate name={s.name} id={s.dish_id} size={88} />
        </span>
        <div className="grow stack tight">
        <h3>{s.name}</h3>
        <span className="small muted">
          {dayLabel(s.date, today)} {s.meal} · {mine ? "you" : (s.by ?? "someone")} suggested
          {isNotAgain(f, s) ? " · someone said “not again” to this lately" : ""}
        </span>
        </div>
      </div>
      {s.comments.map((c) => (
        <div key={c.id} className="comment">
          <b>{c.by ?? "Someone"}</b>
          {c.body}
        </div>
      ))}
      <div className="row">
        <input className="input" placeholder="Comment" maxLength={200} value={text} onChange={(e) => setText(e.target.value)} aria-label={`Comment on ${s.name}`} />
        <button className="btn sm secondary" style={{ width: "auto" }} disabled={!text.trim() || busy} onClick={async () => (await run("comment_suggestion", { p_suggestion: s.id, p_body: text })) && setText("")}>
          Comment
        </button>
      </div>
      <button className="btn sm secondary" style={{ alignSelf: "flex-start" }} disabled={busy} onClick={async () => (await run("add_suggestion_to_plan", { p_suggestion: s.id })) && flash(`${s.name} is in the plan for ${dayLabel(s.date, today)} ${s.meal}`)}>
        Add to {dayLabel(s.date, today)} {s.meal}
      </button>
      {(mine || f.me?.role === "admin") && (
        <button className="link" onClick={() => setDropping(true)}>
          Remove this suggestion
        </button>
      )}
      <ErrorNote error={error} />
      {dropping && (
        <ConfirmSheet
          title={`Remove ${s.name}?`}
          body={`It goes for everyone at home${s.comments.length ? ", with its comments" : ""}. The plan doesn't change.`}
          yes="Remove suggestion"
          no="Keep it"
          danger
          busy={busy}
          onYes={async () => {
            if (await run("drop_suggestion", { p_suggestion: s.id })) flash(`Removed ${s.name}`);
            setDropping(false);
          }}
          onClose={() => !busy && setDropping(false)}
        />
      )}
    </div>
  );
}

function AddDishSheet({ f, onClose }: { f: HomeFacts; onClose: (added?: string) => void }) {
  const catalog = useCatalog();
  const own = useHomeDishes(f.household.id);
  const { run, error, busy } = useRun();
  const today = ist(new Date()).date;
  const meals: Meal[] = f.schedule?.meals.length ? f.schedule.meals : ["lunch", "dinner"];
  const days = Array.from({ length: 10 }, (_, i) => addDays(today, i)).filter((d) => !f.schedule || isCookDay(d, f.schedule));
  const [date, setDate] = useState(days[1] ?? days[0] ?? today);
  const [meal, setMeal] = useState<Meal>(meals[meals.length - 1]!);
  const [q, setQ] = useState("");
  const all = useMemo(() => [...(own.data ?? []), ...(catalog.data?.dishes ?? [])], [own.data, catalog.data]);
  const shown = useMemo(() => {
    const k = normalizeName(q);
    return (k ? all.filter((d) => normalizeName(`${d.name} ${d.hi ?? ""}`).includes(k)) : all.filter((d) => d.own || d.meals.includes(meal))).slice(0, 40);
  }, [all, q, meal]);
  const now = new Date();
  const row = mealsOfDay(f, date).find((m) => m.meal === meal);
  const locked = row ? isLocked(row, now) || Boolean(row.cooked_at) : false;
  // Food someone else approved is theirs to change (the database checks this too), so it goes to them.
  const approver = row?.approved_by_id && row.approved_by_id !== f.me?.id && (f.members ?? []).some((x) => x.id === row.approved_by_id) ? capital(row.approved_by ?? "them") : null;
  // Asked already and not answered: the new dish joins that request, instead of quietly replacing it.
  const asked = approver ? myAsk(f, date, meal) : undefined;
  const askedDishes = asked?.names.map((n) => all.find((d) => d.name === n));
  const joins = Boolean(askedDishes?.length && askedDishes.every(Boolean));
  const base = joins ? (askedDishes as DishOption[]) : (row?.dishes ?? []);
  const has = (d: DishOption) => base.some((x) => (d.home_dish_id ? x.home_dish_id === d.home_dish_id : x.dish_id === d.dish_id));
  const add = async (d: DishOption) => {
    const dishes = [...base, d].map((x) => (x.home_dish_id ? { home_dish_id: x.home_dish_id } : { dish_id: x.dish_id }));
    const ok = await run(approver ? "ask_meal_change" : "plan_meal", { p_household: f.household.id, p_date: date, p_meal: meal, p_dishes: dishes });
    const where = `${dayLabel(date, today)} ${meal}`;
    if (ok) onClose(approver ? `Asked ${approver} to add ${d.name} to ${where}` : `${d.name} is in ${where}`);
  };
  return (
    <Sheet onClose={() => onClose()}>
      <h3>Add a dish</h3>
      <div className="days" style={{ flexShrink: 0 }}>
        {days.map((d) => (
          <button key={d} className={`day${d === date ? " on" : ""}`} onClick={() => setDate(d)}>
            <div className="d">{d === today ? "Today" : shortDay(d)}</div>
            <div className="n">{Number(d.slice(8))}</div>
          </button>
        ))}
      </div>
      <div className="chips">
        {meals.map((m) => (
          <Chip key={m} on={m === meal} onClick={() => setMeal(m)}>
            {m[0]!.toUpperCase() + m.slice(1)}
          </Chip>
        ))}
      </div>
      <span className="small muted">
        {locked
          ? "This meal can't be changed now."
          : approver
            ? asked
              ? `You asked ${approver} for ${askWords(asked)}. ${joins ? "Your dish is added to that request." : "Your new request replaces that one."}`
              : `${approver} approved this meal, so your dish goes to ${approver} to OK.`
            : row?.dishes.length
              ? `Planned: ${row.dishes.map((x) => x.name).join(", ")}. Your dish is added to it.`
              : "Nothing planned for this meal yet."}
      </span>
      <input className="input search" placeholder="Search dishes" value={q} onChange={(e) => setQ(e.target.value)} />
      <ErrorNote error={error} />
      <div className="stack">
        {q.trim() && !shown.length && <p className="muted small">Nothing matches "{q.trim()}". Try another word.</p>}
        {shown.map((d) => (
          <button key={d.key} className="dish" disabled={busy || locked || has(d)} onClick={() => add(d)}>
            <Plate name={d.name} id={d.dish_id} size={60} />
            <span className="grow stack tight">
              <span className="name">
                {d.name}
                {d.own && <span className="small muted"> · yours</span>}
              </span>
              {has(d) && <span className="ings">Already in this meal</span>}
              {isNotAgain(f, d) && <span className="ings">Someone said “not again” lately</span>}
            </span>
          </button>
        ))}
      </div>
    </Sheet>
  );
}
