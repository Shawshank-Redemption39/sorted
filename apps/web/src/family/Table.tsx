// The Table: where everyone at home has a say. Anyone can approve the week or add a suggested
// dish to the plan; the others comment. Notes for the kitchen change how many eat, and a
// thank-you reaches the cook as a count in her Hisaab.
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Chip, ErrorNote, Sheet, Stepper, Top } from "../components/ui";
import { useCatalog, useFacts, useHomeDishes, type DishOption } from "../lib/data";
import { addDays, dayLabel, isCookDay, ist, normalizeName, shortDay, weekStart, type HomeFacts, type Meal, type NoteKind, type Suggestion } from "../lib/engines";
import { useSession } from "../lib/session";
import { FamilyNav, cookOf, isNotAgain, useRun } from "./common";

export function Table() {
  const { householdId } = useSession();
  const f = useFacts(householdId).data;
  const { run, error, toast, busy } = useRun();
  const [suggesting, setSuggesting] = useState(false);
  if (!f) return <div className="page" />;
  const today = ist(new Date()).date;
  const thisWeek = weekStart(today);
  const approvedThis = (f.approvals ?? []).some((a) => a.week_start === thisWeek);
  const weekToApprove = approvedThis ? addDays(thisWeek, 7) : thisWeek;
  const approval = (f.approvals ?? []).find((a) => a.week_start === weekToApprove);
  const open = (f.suggestions ?? []).filter((s) => s.status === "open");
  const decided = (f.suggestions ?? []).filter((s) => s.status === "added");
  const cook = cookOf(f);

  return (
    <div className="page">
      <Top title="The Table" />
      <p className="small muted">Suggest dishes, comment, and say who's eating. Anyone at home can approve; nobody waits on a vote.</p>

      <div className="section-title">Out, late or guests? Tell the kitchen</div>
      <KitchenNotes f={f} />

      <div className="card">
        <h3>
          {weekToApprove === thisWeek ? "This week" : "Next week"}
          {approval ? "" : " · ready to approve"}
        </h3>
        {approval ? (
          <span className="line go">✓ {approval.by ?? "Someone"} approved it</span>
        ) : (
          <>
            <span className="small muted">Any one of you can approve. The others can comment.</span>
            <div className="row two">
              <Link className="btn secondary" to={weekToApprove === thisWeek ? "/week" : "/week?w=next"}>
                See the week
              </Link>
              <button className="btn" disabled={busy} onClick={() => run("approve_week", { p_household: f.household.id, p_week_start: weekToApprove }, "Week approved")}>
                Approve
              </button>
            </div>
          </>
        )}
      </div>

      <div className="row between">
        <div className="section-title">Suggestions</div>
        <button className="btn sm ghost" style={{ width: "auto" }} onClick={() => setSuggesting(true)}>
          + Suggest a dish
        </button>
      </div>
      {!open.length && !decided.length && <p className="muted small">Nothing suggested yet. Suggest a dish for any meal in the next ten days.</p>}
      {open.map((s) => (
        <SuggestionCard key={s.id} f={f} s={s} today={today} />
      ))}
      {decided.map((s) => (
        <div key={s.id} className="card flat">
          <b>{s.name}</b>
          <span className="line go">
            In the plan for {dayLabel(s.date, today)} {s.meal} · {s.decided_by ?? "someone"} added it
          </span>
        </div>
      ))}

      <div className="card">
        <h3>Thank {cook}</h3>
        <span className="small muted">She sees how many thank-yous came from {f.household.name} this month, in her Hisaab. Never a message from Sorted.</span>
        {f.thanks?.mine_today ? (
          <span className="line go">✓ You thanked her today</span>
        ) : (
          <button className="btn secondary" disabled={busy || !f.cook} onClick={() => run("thank_cook", { p_household: f.household.id }, `Thank-you sent to ${cook}`)}>
            Thank {cook}
          </button>
        )}
        {f.thanks?.this_month ? <span className="small muted">{f.thanks.this_month} thank-you{f.thanks.this_month === 1 ? "" : "s"} from your home this month</span> : null}
      </div>
      <ErrorNote error={error} />
      {suggesting && <SuggestSheet f={f} onClose={() => setSuggesting(false)} />}
      {toast.node}
      <FamilyNav />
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
          Take it off the Table
        </button>
      )}
      <ErrorNote error={error} />
    </div>
  );
}

function SuggestSheet({ f, onClose }: { f: HomeFacts; onClose: () => void }) {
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
  const suggest = async (d: DishOption) => {
    const ok = await run("suggest_dish", { p_household: f.household.id, p_date: date, p_meal: meal, p_dish: d.home_dish_id ? { home_dish_id: d.home_dish_id } : { dish_id: d.dish_id } }, `${d.name} is on the Table`);
    if (ok) onClose();
  };
  return (
    <Sheet onClose={onClose}>
      <h3>Suggest a dish</h3>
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
      <input className="input" placeholder="Search dishes" value={q} onChange={(e) => setQ(e.target.value)} />
      <ErrorNote error={error} />
      <div className="stack">
        {shown.map((d) => (
          <button key={d.key} className="dish" disabled={busy} onClick={() => suggest(d)}>
            <span className="grow stack tight">
              <span className="name">
                {d.name}
                {d.own && <span className="small muted"> · yours</span>}
              </span>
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
function KitchenNotes({ f }: { f: HomeFacts }) {
  const { run, error, busy } = useRun();
  const now = new Date();
  const today = ist(now).date;
  const meals: Meal[] = f.schedule?.meals.length ? f.schedule.meals : ["lunch", "dinner"];
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i));
  const [date, setDate] = useState(today);
  const [meal, setMeal] = useState<Meal>(meals[meals.length - 1]!);
  const notes = (f.notes ?? []).filter((n) => n.date === date && n.meal === meal);
  const mine = (k: NoteKind) => notes.find((n) => n.kind === k && n.member_id === f.me?.id);
  const guests = mine("guest")?.count ?? 0;
  const row = f.meals.find((m) => m.date === date && m.meal === meal);
  const people = row?.people ?? Math.max(1, f.household.eaters - notes.filter((n) => n.kind === "out").length + notes.filter((n) => n.kind === "guest").reduce((s, n) => s + n.count, 0));
  const set = (kind: NoteKind, count: number) => run("set_meal_note", { p_household: f.household.id, p_date: date, p_meal: meal, p_kind: kind, p_count: count });
  return (
    <div className="card">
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
