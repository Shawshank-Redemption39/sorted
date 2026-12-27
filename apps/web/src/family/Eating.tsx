// Who eats a meal: people tapped off, guests, "keep my food", and trips of a few days. The cook only
// ever sees how many to cook for.
import { useEffect, useRef, useState } from "react";
import { Chip, ErrorNote, Icon, Sheet, Stepper } from "../components/ui";
import { flash } from "../components/Flash";
import { rpc, useRefreshFacts } from "../lib/data";
import { addDays, awayStretches, awayWords, dayName, ist, notesFor, shortDay, type Away, type HomeFacts, type Meal } from "../lib/engines";
import { friendlyError } from "../lib/supabase";
import { capital, cookOf, useRun } from "./common";
import { Sign } from "../components/Sign";

export type Spice = "mild" | "medium" | "hot";
const SPICES: { id: Spice; label: string; heat: number }[] = [
  { id: "mild", label: "Mild", heat: 1 },
  { id: "medium", label: "Medium", heat: 2 },
  { id: "hot", label: "Hot", heat: 3 },
];

function Chillies({ heat }: { heat: number }) {
  return (
    <span className="chillies" aria-hidden="true">
      {[1, 2, 3].map((i) => (
        <svg key={i} viewBox="0 0 12 12" width="10" height="10" className={i <= heat ? "" : "dim"}>
          <path d="M2 10.5C3 6 5.5 3.6 8.4 3.6c.8 0 1.4.5 1.4 1.2C9.8 8 6.5 10.2 2 10.5z" fill="currentColor" />
          <path d="M9 3.6c.2-1 .8-1.600 1.800-1.800" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
        </svg>
      ))}
    </span>
  );
}

/**
 * Who eats this meal, as tapped. A tap shows at once and is saved behind it, one at a time, so the
 * person never waits for it; if it can't be saved it goes back to how it was and says why.
 * `settled` waits for the taps so far, and says whether they were all saved.
 */
export function useWho(f: HomeFacts, date: string, meal: Meal) {
  const refresh = useRefreshFacts();
  const [error, setError] = useState<string | null>(null);
  const [wish, setWish] = useState<Record<string, number>>({}); // "guest" -> how many; a member's id -> 1 out, 0 eating
  const wishRef = useRef(wish);
  const line = useRef<Promise<void>>(Promise.resolve());
  const failed = useRef(0);
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  const show = (w: Record<string, number>) => {
    wishRef.current = w;
    setWish(w);
  };
  const me = f.me?.id ?? null;
  const set = (key: string, value: number) => {
    setError(null);
    show({ ...wishRef.current, [key]: value });
    line.current = line.current.then(async () => {
      if (wishRef.current[key] !== value) return; // a newer tap on the same thing has taken over
      const args = { p_household: f.household.id, p_date: date, p_meal: meal };
      try {
        if (key === "guest") await rpc("set_meal_note", { ...args, p_kind: "guest", p_count: value });
        else await rpc("set_member_out", { ...args, p_member: key, p_out: value === 1 });
        await refresh();
      } catch (e) {
        failed.current++;
        setError(friendlyError(e));
        if (!here.current) flash(friendlyError(e)); // the screen was closed meanwhile
      }
      if (wishRef.current[key] === value) {
        const { [key]: _saved, ...rest } = wishRef.current;
        show(rest);
      }
    });
  };
  const settled = async () => {
    const before = failed.current;
    await line.current;
    return failed.current === before;
  };
  const notes = notesFor(f, date, meal).filter((n) => !(n.kind === "out" && n.member_id && n.member_id in wish) && !(n.kind === "guest" && n.member_id === me && "guest" in wish));
  for (const [key, value] of Object.entries(wish)) if (value > 0) notes.push({ id: `saving:${key}`, date, meal, kind: key === "guest" ? "guest" : "out", count: value, member_id: key === "guest" ? me : key, by: null });
  return { notes, set, settled, error, saving: Object.keys(wish).length > 0 };
}

/** "Cooking for 4": tap a family member off for this meal, add guests, choose how spicy. */
export function Eating({ f, who, people, spice, setSpice, when, cook }: { f: HomeFacts; who: ReturnType<typeof useWho>; people: number; spice: Spice | null; setSpice: (s: Spice) => void; when: string; cook: string }) {
  const { notes, set, error } = who;
  const out = new Set(notes.filter((n) => n.kind === "out").map((n) => n.member_id));
  const guests = notes.find((n) => n.kind === "guest" && n.member_id === f.me?.id)?.count ?? 0;
  const members = f.members ?? [];
  const others = Math.max(0, f.household.eaters - members.length);
  const outNames = members.filter((m) => out.has(m.id)).map((m) => m.name);
  return (
    <div className="card eating">
      <div className="row between">
        <div className="stack tight">
          <h3>Cooking for {people}</h3>
          {outNames.length > 0 && (
            <span className="small muted">
              {outNames.join(" and ")} {outNames.length === 1 ? "is" : "are"} out {when === "today" ? "today" : `on ${when}`}
            </span>
          )}
        </div>
        <div className="row guests">
          <span className="label">Guests</span>
          <Stepper value={guests} min={0} max={10} onChange={(n) => set("guest", n)} />
        </div>
      </div>
      {members.length > 0 && (
        <div className="people">
          {members.map((m) => {
            const off = out.has(m.id);
            return (
              <button key={m.id} className={`person${off ? " off" : ""}`} aria-pressed={!off} onClick={() => set(m.id, off ? 0 : 1)}>
                <span className="avatar">{m.name[0]?.toUpperCase()}</span>
                <span className="stack tight">
                  <span className="pname">{m.name}</span>
                  {off && <span className="psub">Out</span>}
                </span>
                {!off && (
                  <span className="pcheck">
                    <Icon name="check" />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
      <span className="small muted">
        Tap someone off if they're not eating.{others > 0 ? ` ${others} more at home ${others === 1 ? "is" : "are"} counted too.` : ""}
      </span>
      <ErrorNote error={error} />
      <div className="row between spice-head">
        <span className="spice-title">Spice</span>
        <span className="small muted">{cook} sees this with the menu</span>
      </div>
      <div className="spices" role="group" aria-label="Spice">
        {SPICES.map((x) => {
          const on = (spice ?? "medium") === x.id;
          return (
            <button key={x.id} className={`spice${on ? " on" : ""}`} aria-pressed={on} onClick={() => setSpice(x.id)}>
              <Chillies heat={x.heat} />
              {x.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** How far ahead the calendar goes, today included: home_facts reads as many days. */
export const CALENDAR_DAYS = 35;

const fullDay = (d: string) => new Date(`${d}T12:00:00+05:30`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kolkata" });

const shortDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

/** Away for a few days: who, the first day away, and the day they are back. One tap marks every
 *  meal in between, so nobody takes a name off day after day. */
export function AwayForm({ f, from: first, onBack, onSaved }: { f: HomeFacts; from: string; onBack?: () => void; onSaved: () => void }) {
  const { run, error, busy } = useRun();
  const today = ist(new Date()).date;
  const members = f.members ?? [];
  const [who, setWho] = useState<string | null>(f.me?.id ?? members[0]?.id ?? null);
  const [from, setFrom] = useState(first >= today ? first : today);
  const [back, setBack] = useState(addDays(first >= today ? first : today, 2));
  const fromDays = Array.from({ length: CALENDAR_DAYS }, (_, i) => addDays(today, i));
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
      {onBack && (
        <button className="link" style={{ textAlign: "left" }} onClick={onBack}>
          <Sign of="back" text /> Just this meal
        </button>
      )}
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

/** Who is away, now or soon: "Rohan is away till Sunday". A tap offers to bring them back. */
export function AwayLines({ f }: { f: HomeFacts }) {
  const { run, error, busy } = useRun();
  const today = ist(new Date()).date;
  const [open, setOpen] = useState<Away | null>(null);
  const here = awayStretches(f, today);
  if (!here.length) return null;
  const words = (a: Away) => {
    const till = awayWords(a, f.me?.id, today, dayName, shortDate);
    return a.from > today ? till.replace(" away till ", ` away from ${dayName(a.from)}${a.from >= addDays(today, 7) ? `, ${shortDate(a.from)}` : ""} till `) : till;
  };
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
        <button key={a.id} className="tab-link" style={{ textAlign: "left" }} onClick={() => setOpen(a)}>
          <span>
            {words(a)} <Sign of="next" text />
          </span>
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
