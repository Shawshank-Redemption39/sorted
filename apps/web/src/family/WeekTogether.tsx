// The parts of Week where everyone at home has a say: who is out, late or bringing guests,
// suggested dishes with comments, and a thank-you for the cook. (These used to be a tab of their
// own, "The Table"; it did much the same job as Week, so it was folded in.)
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Chip, ConfirmSheet, ErrorNote, Sheet, Stepper, flash } from "../components/ui";
import { Plate } from "../components/Plate";
import { useCatalog, useFacts, useHomeDishes, type DishOption } from "../lib/data";
import { addDays, dayLabel, isCookDay, ist, normalizeName, pronouns, shortDay, type HomeFacts, type Meal, type NoteKind, type Suggestion } from "../lib/engines";
import { cookOf, isNotAgain, useRun } from "./common";

/** Suggested dishes: anyone suggests, anyone comments, anyone adds one to the plan. */
export function Suggestions({ f }: { f: HomeFacts }) {
  const [suggesting, setSuggesting] = useState(false);
  const ingsOf = useDishIngs(f);
  const today = ist(new Date()).date;
  const open = (f.suggestions ?? []).filter((s) => s.status === "open");
  // Added ones stay as a note until their day has passed.
  const decided = (f.suggestions ?? []).filter((s) => s.status === "added" && s.date >= today);
  return (
    <>
      <div className="row between sugg-head">
        <div className="section-title">Suggestions from home</div>
        <button className="btn sm secondary" style={{ width: "auto" }} onClick={() => setSuggesting(true)}>
          + Suggest a dish
        </button>
      </div>
      {!open.length && !decided.length && <p className="muted small">Nothing suggested yet. Anyone at home can suggest a dish for the next ten days, and anyone can add it to the plan.</p>}
      {open.map((s) => (
        <SuggestionCard key={s.id} f={f} s={s} today={today} ings={ingsOf(s)} />
      ))}
      {decided.map((s) => (
        <div key={s.id} className="card decided">
          <div className="row">
            <Plate name={s.name} id={s.dish_id} ings={ingsOf(s)} size={72} />
            <div className="grow stack tight">
              <b>{s.name}</b>
              <span className="line go">
                In the plan for {dayLabel(s.date, today)} {s.meal} · {s.decided_by ?? "someone"} added it
              </span>
            </div>
          </div>
        </div>
      ))}
      {suggesting && <SuggestSheet f={f} onClose={() => setSuggesting(false)} />}
    </>
  );
}

/** A thank-you reaches the cook as a count in her Hisaab. Never a message from Sorted. */
export function ThankCook({ f }: { f: HomeFacts }) {
  const { run, error, toast, busy } = useRun();
  const cook = cookOf(f);
  return (
    <div className="card thank">
      <h3>Thank {cook}</h3>
      <span className="small muted">{cook[0]!.toUpperCase() + cook.slice(1)} sees how many thank-yous came from {f.household.name} this month, in {pronouns(f.cook?.gender).their} Hisaab. Never a message from Sorted.</span>
      {!f.cook ? (
        <Link className="btn secondary" to="/settings/cook">
          Add your cook first
        </Link>
      ) : f.thanks?.mine_today ? (
        <span className="line go">You thanked {pronouns(f.cook?.gender).them} today</span>
      ) : (
        <button className="btn secondary" disabled={busy || !f.cook} onClick={async () => (await run("thank_cook", { p_household: f.household.id })) && flash(`Thank-you sent to ${cook}`)}>
          Thank {cook}
        </button>
      )}
      {f.thanks?.this_month ? <span className="small muted">{f.thanks.this_month} thank-you{f.thanks.this_month === 1 ? "" : "s"} from your home this month</span> : null}
      <ErrorNote error={error} />
      {toast.node}
    </div>
  );
}

/** A suggested dish's ingredients, from the catalog or the home's own dishes, so its plate shows food. */
function useDishIngs(f: HomeFacts) {
  const catalog = useCatalog();
  const own = useHomeDishes(f.household.id);
  return (s: Pick<Suggestion, "dish_id" | "home_dish_id">) => {
    const d = s.home_dish_id ? own.data?.find((x) => x.home_dish_id === s.home_dish_id) : catalog.data?.dishes.find((x) => x.dish_id === s.dish_id);
    return (d?.ingredients ?? []).map((i) => i.item_id ?? i.name);
  };
}

function SuggestionCard({ f, s, today, ings }: { f: HomeFacts; s: Suggestion; today: string; ings: string[] }) {
  const { run, error, busy } = useRun();
  const [text, setText] = useState("");
  const [dropping, setDropping] = useState(false);
  const mine = s.by_id === f.me?.id;
  return (
    <div className="card float sugg">
      <div className="row sugg-top">
        <span className="sugg-plate">
          <Plate name={s.name} id={s.dish_id} ings={ings} size={88} />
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
    const ok = await run("suggest_dish", { p_household: f.household.id, p_date: date, p_meal: meal, p_dish: d.home_dish_id ? { home_dish_id: d.home_dish_id } : { dish_id: d.dish_id } });
    if (ok) {
      flash(`${d.name} is suggested for ${dayLabel(date, today)} ${meal}`);
      onClose();
    }
  };
  return (
    <Sheet onClose={onClose}>
      <h3>Suggest a dish</h3>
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
      <input className="input search" placeholder="Search dishes" value={q} onChange={(e) => setQ(e.target.value)} />
      <span className="small muted">Tap a dish to suggest it for {dayLabel(date, today)} {meal}.</span>
      <ErrorNote error={error} />
      <div className="stack">
        {shown.map((d) => (
          <button key={d.key} className="dish" disabled={busy} onClick={() => suggest(d)}>
            <Plate name={d.name} id={d.dish_id} ings={d.ingredients.map((i) => i.item_id ?? i.name)} size={60} />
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
export function KitchenNotes({ f, initialDate }: { f: HomeFacts; initialDate?: string }) {
  const { run, error, busy } = useRun();
  const now = new Date();
  const today = ist(now).date;
  const meals: Meal[] = f.schedule?.meals.length ? f.schedule.meals : ["lunch", "dinner"];
  // The days the plan reaches (today and ten ahead), on days the cook comes: the same days Week shows.
  const all = Array.from({ length: 11 }, (_, i) => addDays(today, i));
  const cookDays = all.filter((d) => !f.schedule || isCookDay(d, f.schedule));
  const days = cookDays.length ? cookDays : all;
  const [date, setDate] = useState(initialDate && days.includes(initialDate) ? initialDate : days[0]!);
  const [meal, setMeal] = useState<Meal>(meals[meals.length - 1]!);
  const notes = (f.notes ?? []).filter((n) => n.date === date && n.meal === meal);
  const mine = (k: NoteKind) => notes.find((n) => n.kind === k && n.member_id === f.me?.id);
  const guests = mine("guest")?.count ?? 0;
  const row = f.meals.find((m) => m.date === date && m.meal === meal);
  const people = row?.people ?? Math.max(1, f.household.eaters - notes.filter((n) => n.kind === "out").length + notes.filter((n) => n.kind === "guest").reduce((s, n) => s + n.count, 0));
  const set = (kind: NoteKind, count: number) => run("set_meal_note", { p_household: f.household.id, p_date: date, p_meal: meal, p_kind: kind, p_count: count });
  return (
    <div className="card">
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
