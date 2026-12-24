// The parts of Week where everyone at home has a say: who is out, late or bringing guests,
// adding a dish, and a thank-you for the cook. (These used to be a tab of their own, "The Table";
// it did much the same job as Week, so it was folded in.)
import { useEffect, useMemo, useRef, useState } from "react";
import { Chip, ErrorNote, Sheet, Stepper } from "../components/ui";
import { useCatalog, useFacts, useHomeDishes, type DishOption } from "../lib/data";
import { addDays, dayLabel, isCookDay, isLocked, ist, mealsOfDay, normalizeName, pronouns, shortDay, type HomeFacts, type Meal, type NoteKind, type Suggestion } from "../lib/engines";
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
      <div className="card">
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

function SuggestionCard({ f, s, today }: { f: HomeFacts; s: Suggestion; today: string }) {
  const { run, error, busy } = useRun();
  const [text, setText] = useState("");
  const mine = s.by_id === f.me?.id;
  return (
    <div className="card">
      <div className="stack tight">
        <h3>{s.name}</h3>
        <span className="small muted">
          {dayLabel(s.date, today)} {s.meal} · {mine ? "you" : (s.by ?? "someone")} suggested
          {isNotAgain(f, s) ? " · someone said “not again” to this lately" : ""}
        </span>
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
      <button className="btn sm" disabled={busy} onClick={() => run("add_suggestion_to_plan", { p_suggestion: s.id }, `${s.name} is in the plan`)}>
        Add to plan
      </button>
      {(mine || f.me?.role === "admin") && (
        <button className="link" onClick={() => run("drop_suggestion", { p_suggestion: s.id })}>
          Remove this suggestion
        </button>
      )}
      <ErrorNote error={error} />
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
      <div className="days">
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
      <input className="input" placeholder="Search dishes" value={q} onChange={(e) => setQ(e.target.value)} />
      <ErrorNote error={error} />
      <div className="stack">
        {q.trim() && !shown.length && <p className="muted small">Nothing matches "{q.trim()}". Try another word.</p>}
        {shown.map((d) => (
          <button key={d.key} className="dish" disabled={busy || locked || has(d)} onClick={() => add(d)}>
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

const NOTE_WORDS: Record<NoteKind, string> = { out: "I'm out", guest: "Guests", late: "Late, keep my food" };

/** Out tonight, a guest, or late. They change how many eat, and the cook sees the number. */
export function KitchenNotes({ f, initialDate }: { f: HomeFacts; initialDate?: string }) {
  const { run, error, busy } = useRun();
  const now = new Date();
  const today = ist(now).date;
  const meals: Meal[] = f.schedule?.meals.length ? f.schedule.meals : ["lunch", "dinner"];
  const days = Array.from({ length: 11 }, (_, i) => addDays(today, i)); // as far ahead as Week shows
  const [date, setDate] = useState(initialDate && initialDate >= today ? initialDate : today);
  const [meal, setMeal] = useState<Meal>(meals[meals.length - 1]!);
  // The day this was opened for can be past the edge of the row.
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    strip.current?.querySelector(".on")?.scrollIntoView({ block: "nearest", inline: "center" });
  }, []);
  const notes = (f.notes ?? []).filter((n) => n.date === date && n.meal === meal);
  const mine = (k: NoteKind) => notes.find((n) => n.kind === k && n.member_id === f.me?.id);
  const guests = mine("guest")?.count ?? 0;
  const row = f.meals.find((m) => m.date === date && m.meal === meal);
  const people = row?.people ?? Math.max(1, f.household.eaters - notes.filter((n) => n.kind === "out").length + notes.filter((n) => n.kind === "guest").reduce((s, n) => s + n.count, 0));
  const set = (kind: NoteKind, count: number) => run("set_meal_note", { p_household: f.household.id, p_date: date, p_meal: meal, p_kind: kind, p_count: count });
  return (
    <div className="card">
      <div className="days" ref={strip}>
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
      <div className="chips">
        <Chip on={Boolean(mine("out"))} onClick={() => !busy && set("out", mine("out") ? 0 : 1)}>
          {NOTE_WORDS.out}
        </Chip>
        <Chip on={Boolean(mine("late"))} onClick={() => !busy && set("late", mine("late") ? 0 : 1)}>
          {NOTE_WORDS.late}
        </Chip>
      </div>
      <div className="row between">
        <span>Guests</span>
        <Stepper value={guests} min={0} max={10} onChange={(n) => !busy && set("guest", n)} />
      </div>
      {notes.length > 0 && (
        <span className="small muted">
          {notes.map((n) => (n.kind === "out" ? `${n.by ?? "Someone"} is out` : n.kind === "guest" ? `${n.by ?? "Someone"}: ${n.count} guest${n.count > 1 ? "s" : ""}` : `keep food for ${n.by ?? "someone"}`)).join(" · ")}
        </span>
      )}
      <span className="line">
        {dayLabel(date, today)} {meal} for {people}. {cookOf(f)[0]!.toUpperCase() + cookOf(f).slice(1)} sees this number.
      </span>
      <ErrorNote error={error} />
    </div>
  );
}
