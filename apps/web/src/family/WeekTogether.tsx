// The parts of Week where everyone at home has a say: who is out, late or bringing guests,
// adding a dish, and a thank-you for the cook. (These used to be a tab of their own, "The Table";
// it did much the same job as Week, so it was folded in.)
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
  const ingsOf = useDishIngs(f);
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
        <SuggestionCard key={s.id} f={f} s={s} today={today} ings={ingsOf(s)} />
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
            <Plate name={d.name} id={d.dish_id} ings={d.ingredients.map((i) => i.item_id ?? i.name)} size={60} />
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
/** onAway: the several-days form is showing (it has its own button, so the sheet hides "Done"). onSaved: a trip was marked. */
export function KitchenNotes({ f, initialDate, onAway, onSaved }: { f: HomeFacts; initialDate?: string; onAway?: (on: boolean) => void; onSaved?: () => void }) {
  const { run, error, busy } = useRun();
  const [away, setAwayOn] = useState(false);
  const setAway = (on: boolean) => {
    setAwayOn(on);
    onAway?.(on);
  };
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
  if (away) return <AwayForm f={f} from={date} onBack={() => setAway(false)} onSaved={() => (onSaved ? onSaved() : setAway(false))} />;
  return (
    <div className="card">
      <button className="link" style={{ textAlign: "left" }} onClick={() => setAway(true)}>
        Away for a few days? Mark them all at once ›
      </button>
      <div className="days" ref={strip} style={{ flexShrink: 0 }}>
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

const fullDay = (d: string) => new Date(`${d}T12:00:00+05:30`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kolkata" });

const shortDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

/** Away for a few days: who, the first day away, and the day they are back. One tap marks every
 *  meal in between, so nobody takes a name off day after day. */
function AwayForm({ f, from: first, onBack, onSaved }: { f: HomeFacts; from: string; onBack: () => void; onSaved: () => void }) {
  const { run, error, busy } = useRun();
  const today = ist(new Date()).date;
  const members = f.members ?? [];
  const [who, setWho] = useState<string | null>(f.me?.id ?? members[0]?.id ?? null);
  const [from, setFrom] = useState(first >= today ? first : today);
  const [back, setBack] = useState(addDays(first >= today ? first : today, 2));
  const fromDays = Array.from({ length: 11 }, (_, i) => addDays(today, i));
  const backDays = Array.from({ length: 14 }, (_, i) => addDays(from, i + 1));
  const person = members.find((m) => m.id === who);
  const nights = Math.round((Date.parse(back) - Date.parse(from)) / 86_400_000);
  const name = person ? (person.id === f.me?.id ? "You" : capital(person.name)) : "";
  const meals: Meal[] = f.schedule?.meals.length ? f.schedule.meals : ["lunch", "dinner"];
  const save = async () => {
    if (!person) return;
    const said = `${name} ${name === "You" ? "are" : "is"} marked away till ${fullDay(addDays(back, -1))}`;
    if (await run("set_member_away", { p_household: f.household.id, p_member: person.id, p_from: from, p_back: back })) {
      flash(said);
      onSaved();
    }
  };
  return (
    <div className="card">
      <button className="link" style={{ textAlign: "left" }} onClick={onBack}>
        ‹ Just one meal
      </button>
      <span className="label">Who is away?</span>
      <div className="chips">
        {members.map((m) => (
          <Chip key={m.id} on={m.id === who} onClick={() => setWho(m.id)}>
            {m.id === f.me?.id ? "Me" : capital(m.name)}
          </Chip>
        ))}
      </div>
      <span className="label">First day away</span>
      <div className="days" role="group" aria-label="First day away">
        {fromDays.map((d) => (
          <button
            key={d}
            className={`day${d === from ? " on" : ""}`}
            aria-pressed={d === from}
            onClick={() => {
              setFrom(d);
              if (back <= d || back > addDays(d, 14)) setBack(addDays(d, 2));
            }}
          >
            <div className="d">{d === today ? "Today" : shortDay(d)}</div>
            <div className="n">{Number(d.slice(8))}</div>
          </button>
        ))}
      </div>
      <span className="label">Back on</span>
      <div className="days" role="group" aria-label="Back on">
        {backDays.map((d) => (
          <button key={d} className={`day${d === back ? " on" : ""}`} aria-pressed={d === back} onClick={() => setBack(d)}>
            <div className="d">{shortDay(d)}</div>
            <div className="n">{Number(d.slice(8))}</div>
          </button>
        ))}
      </div>
      {person && (
        <span className="line">
          {name} {name === "You" ? "are" : "is"} out of {meals.join(" and ")} for {nights} day{nights === 1 ? "" : "s"}, {fullDay(from)} to {fullDay(addDays(back, -1))}, and back for {meals[0]} on {fullDay(back)}.{" "}
          {capital(cookOf(f))} only sees how many to cook for.
        </span>
      )}
      <ErrorNote error={error} />
      <button className="btn" disabled={busy || !person} onClick={save}>
        Mark away
      </button>
    </div>
  );
}

/** On a day inside someone's stretch: "Rohan is away till Sunday". A tap offers to bring them back. */
export function AwayLines({ f, date }: { f: HomeFacts; date: string }) {
  const { run, error, busy } = useRun();
  const today = ist(new Date()).date;
  const [open, setOpen] = useState<Away | null>(null);
  const here = awayOn(f, today, date);
  if (!here.length) return null;
  const words = (a: Away) => awayWords(a, f.me?.id, today, dayName, shortDate);
  const end = async (a: Away) => {
    // This trip only, from today on: they eat at home again. A later trip stays as it is.
    const mine = a.member_id === f.me?.id;
    if (await run("end_member_away", { p_household: f.household.id, p_trip: a.id })) {
      flash(`${mine ? "You are" : `${capital(a.name)} is`} back in every meal`);
      setOpen(null);
    }
  };
  return (
    <>
      {here.map((a) => (
        <button key={a.id} className="link" style={{ textAlign: "left" }} onClick={() => setOpen(a)}>
          {words(a)} ›
        </button>
      ))}
      {open && (
        <Sheet onClose={() => setOpen(null)}>
          <h3>{words(open)}</h3>
          <span className="small muted">
            Away from {fullDay(open.from)} to {fullDay(open.until)}, back on {fullDay(open.back)}. To bring them back for just one meal, tap them in on that meal's Pick or Change.
          </span>
          <ErrorNote error={error} />
          <button className="btn" disabled={busy} onClick={() => end(open)}>
            {open.from > today ? "Not going after all" : "Back now"}
          </button>
          <button className="btn secondary" onClick={() => setOpen(null)}>
            Keep as it is
          </button>
        </Sheet>
      )}
    </>
  );
}
