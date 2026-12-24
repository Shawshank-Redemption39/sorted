// Today. One screen, built around two questions: what are we eating next, and does anything
// need me? (Design picked on 23 Dec: "Next meal first".)
//
//   - the next meal, as plates floating over the page
//   - the single thing that needs you, as the big orange line, with its one pill at the bottom
//   - today's and the next cooking day's meals in a row: tap one to see it above
//   - what the home spent this month and who paid: real payments, never an estimate
//
// Today looks no further than the next day the cook comes. Later days are planned in Week.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { FirstPrompts } from "./FirstPrompts";
import { CookAsks } from "./CookAsks";
import { JoinAsks } from "./JoinAsks";
import { ChangeAsks } from "./ApproveFood";
import { Chip, ErrorNote, Sheet, useToast } from "../components/ui";
import { Plate, Plates } from "../components/Plate";
import { Circle, Dock, FloatPlate, ingsOf } from "../components/Cutout";
import { rpc, useFacts, usePeople } from "../lib/data";
import { cookConfirmed, cookNotes, cookUnsure, swappedToday, dayName, homePlan, ist, monthName, needsApproval, notesFor, notesLine, payDue, peopleFor, rupeesText, type HomeAsk, type HomeFacts, type HomeMeal, type HomeSpend, type MealCard, type MealState, type SpendPayment, firstPlanDays } from "../lib/engines";
import { DishLinks, SettingsGear, capital, useRun } from "./common";
import { useSession } from "../lib/session";
import { useSuggestDays } from "../lib/suggest";
import { WHAT_WORDS, paymentWords, useRefreshSpend, useSpend } from "../lib/spend";
import "./today.css";

export const TONE: Record<MealState, "go" | "wait" | "act" | "off"> = {
  not_picked: "act",
  waiting_check: "wait",
  check_yourself: "act",
  all_there: "go",
  needs_buying: "act",
  ready: "go",
  with_cook: "wait",
  cooking: "wait",
  in_cart: "go",
  cooked: "go",
  not_cooked: "off",
  no_cooking: "off",
};

export function Home() {
  const { householdId, active, refresh } = useSession();
  const q = useFacts(householdId);
  const f = q.data;
  const toast = useToast();
  useNewEvents(f, toast.show);
  useSuggestDays(f);
  useEffect(() => {
    if (!householdId) return;
    const t = setTimeout(() => rpc("mark_events_seen", { p_household: householdId }).then(refresh), 4000);
    return () => clearTimeout(t);
  }, [householdId, refresh]);
  if (!f) return <div className="page" />;
  const now = new Date();
  // A new home's first plan is two cooking days (setup ends on "Plan Tue and Wed"); after that Today
  // asks about the next day only.
  const firstDays = firstPlanDays(f, now);
  const plan = homePlan(f, now, firstDays);

  // Matches the count on Groceries: on the list, not bought, not yet in the cart.
  const toBuy = f.list.filter((r) => !r.bought_at && !r.in_cart && !r.ordered).length;

  return (
    <div className="page home">
      <div className="home-top">
        <Circle to="/week" icon="calendar" label="This week" orange />
        <span className="where">
          <small>
            {greeting(now)}
            {active?.username ? `, ${capital(active.username)}` : ""} · {now.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", timeZone: "Asia/Kolkata" }).replace(",", "")}
          </small>
          <b>{f.household.name}</b>
        </span>
        <span className="circles">
          <Circle to="/groceries" icon="bag" label="Groceries" badge={toBuy || undefined} />
          <SettingsGear />
        </span>
      </div>

      <NextMeal f={f} meals={plan.meals} first={plan.hero}>
        <NeedsYou f={f} asks={plan.asks} calm={plan.calm} />
      </NextMeal>
      <Spent f={f} />

      <FirstPrompts f={f} />
      {toast.node}
    </div>
  );
}

// ---------- The next meal ----------

/** Two plates a row must fit a 320px phone: never wider than half the page's inner width. */
function plateSize(n: number) {
  const half = Math.floor((Math.min(window.innerWidth, 480) - 48) / 2);
  return n <= 1 ? Math.min(232, half * 2 - 24) : Math.min(n === 2 ? 168 : 150, half);
}

/** The next meal, as floating plates. Under it the thing that needs you (`children`), then today's
 *  and the next cooking day's meals in a row: tap one to see it up here. */
function NextMeal({ f, meals, first, children }: { f: HomeFacts; meals: HomeMeal[]; first: number; children: ReactNode }) {
  const { householdId } = useSession();
  const { run, busy, error } = useRun();
  // The person's own tap wins until the next meal itself changes (say, lunch gets cooked).
  const [picked, setPicked] = useState<{ key: string; from: number } | null>(null);
  const keyOf = (m: HomeMeal) => `${m.card.meal.date}/${m.card.meal.meal}`;
  const shown = (picked && picked.from === first ? meals.find((m) => keyOf(m) === picked.key) : null) ?? meals[first];
  if (!shown) {
    return (
      <>
        <section className="focus next-meal" aria-label="Today">
          <span className="kicker-k nm-kicker">Today</span>
          <div className="plate-field one">
            <FloatPlate dish={null} size={200} to="/week" label={<span className="nm-title">Nothing planned</span>} sub="Plan food in Week" />
          </div>
        </section>
        {children}
      </>
    );
  }
  const c = shown.card;
  const m = c.meal;
  const dishes = c.state === "no_cooking" ? [] : m.dishes;
  const notes = c.state !== "no_cooking" ? notesLine(notesFor(f, m.date, m.meal), peopleFor(f, m), m.meal) : null;
  const canChange = !c.locked && c.state !== "cooked" && shown.word !== "Not picked"; // a meal whose time has gone by is not offered
  const n = Math.min(4, dishes.length);
  const off = c.state === "no_cooking" || (c.state === "not_picked" && shown.tone === "off");
  const line = cardLine(f, c);
  return (
    <>
      <section className="focus next-meal" aria-label={shown.kicker}>
        <div className="nm-head">
          <span className="kicker-k nm-kicker">{shown.kicker}</span>
          <span className={`st nm-word ${ST[shown.tone]}`}>{shown.word}</span>
        </div>
        <div className={`plate-field${n <= 1 ? " one" : ""}`} key={keyOf(shown)}>
          {dishes.slice(0, 4).map((x, i) => (
            <FloatPlate key={x.position} i={i} dish={x} size={plateSize(n)} to={m.id ? `/dish/${m.id}/${x.position}` : undefined} ariaLabel={`${x.name}: what goes into it`} label={<span className="nm-title">{x.name}</span>} />
          ))}
          {!dishes.length && (
            <FloatPlate
              dish={null}
              size={200}
              to={off || !canChange ? undefined : `/pick/${m.date}/${m.meal}`}
              label={<span className="nm-title">{off ? "No cooking" : "Nothing picked yet"}</span>}
              sub={off || !canChange ? undefined : `Tap to pick ${m.meal}`}
            />
          )}
        </div>
        <div className="focus-when">
          {(dishes.length > 0 || c.line !== "Not picked yet") && (
            <span className={`line${line.tone === "act" ? " act" : line.tone === "go" ? " go" : ""}`}>
              {line.text}
              {dishes.length > 0 && c.state !== "cooked" && cookConfirmed(m) && <> · {capital(f.cook?.name ?? "The cook")} confirmed it by name</>}
              {c.canUndoCooked && (
                <>
                  {" "}
                  <button className="linkish" disabled={busy} onClick={() => run("undo_cooked", { p_household: householdId, p_date: m.date, p_meal: m.meal })}>
                    Undo
                  </button>
                </>
              )}
            </span>
          )}
          {notes && <span className="nm-line">{capital(notes)}</span>}
          {canChange && dishes.length > 0 && (
            <Link className="nm-change" to={`/pick/${m.date}/${m.meal}`}>
              Change
            </Link>
          )}
        </div>
        <ErrorNote error={error} />
      </section>
      {children}
      <div className="nm-rail" role="tablist" aria-label="Today and the next cooking day">
        {meals.map((x) => {
          const on = x === shown;
          const dish = x.card.state === "no_cooking" ? null : x.card.meal.dishes[0];
          return (
            <button
              key={keyOf(x)}
              role="tab"
              aria-selected={on}
              className={`nm-tile${on ? " on" : ""}`}
              onClick={() => {
                setPicked({ key: keyOf(x), from: first });
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
            >
              <span className="nm-pic">{dish ? <Plate name={dish.name} id={dish.dish_id} ings={ingsOf(dish)} size={68} /> : <span className="plate-empty stone" style={{ width: 68, height: 68 }} aria-hidden="true" />}</span>
              <span className="nm-short">{x.short}</span>
              <span className={`nm-state ${x.tone}`}>{x.word}</span>
            </button>
          );
        })}
        <Link className="nm-tile week" to="/week">
          <span className="nm-pic nm-go" aria-hidden="true">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 7.5A2.5 2.5 0 0 1 6.5 5h11A2.5 2.5 0 0 1 20 7.5v10a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.5v-10ZM4 10h16M8.5 3.5v3M15.5 3.5v3" />
            </svg>
          </span>
          <span className="nm-short">Later days</span>
          <span className="nm-state">Week</span>
        </Link>
      </div>
    </>
  );
}

const ST: Record<HomeMeal["tone"], string> = { go: "ok", act: "no", wait: "way", off: "" };

// ---------- What the home spent, and who paid ----------

const dayWords = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

/** Also on Money, so both screens show the same total and payments. */
export function Spent({ f }: { f: HomeFacts }) {
  const s = useSpend(f.household.id).data;
  const [open, setOpen] = useState<null | "add" | { who: string | null; name: string } | { what: string; name: string } | "all">(null);
  const cook = f.cook?.name ?? "your cook";
  if (!s) return <section className="spent" aria-busy="true" />;
  const month = monthName(s.month);
  const me = f.me?.id;
  // One person in the home: "who paid" says nothing, so the chips show what the money went on.
  const alone = s.people.length <= 1;
  const whatName = (w: string) => (w === "cook" ? `${capital(cook)}'s pay` : WHAT_WORDS[w] ?? "Something else");
  const list: SpendPayment[] =
    open && typeof open === "object" ? s.payments.filter((p) => ("what" in open ? p.what === open.what : open.who ? p.paid_by_id === open.who : !p.paid_by_id || p.paid_by === open.name)) : s.payments;
  return (
    <section className="spent">
      <div className="sp-head">
        <button className="sp-total" onClick={() => setOpen("all")} aria-label={`Spent in ${month}: ${rupeesText(s.total_inr)}. See every payment`}>
          <span className="sp-label">Spent in {month}</span>
          <span className="sp-amount">{rupeesText(s.total_inr)}</span>
        </button>
        <button className="mini" onClick={() => setOpen("add")}>
          + Add
        </button>
      </div>
      {s.total_inr === 0 ? (
        <span className="small muted">
          {s.last_month.total_inr > 0 ? `${monthName(s.last_month.month)} came to ${rupeesText(s.last_month.total_inr)}. ` : ""}
          Zepto orders and {cook}'s pay add themselves. Add anything else you pay for.
        </span>
      ) : (
        <div className="sp-people">
          {alone
            ? s.by_what.map((w) => (
                <button key={w.what} className="sp-chip" onClick={() => setOpen({ what: w.what, name: whatName(w.what) })}>
                  <span className="who">{whatName(w.what)}</span>
                  <span className="amt">{rupeesText(w.total_inr)}</span>
                </button>
              ))
            : s.people.map((p) => (
                <button key={p.id ?? p.name} className={`sp-chip${p.total_inr ? "" : " zero"}`} onClick={() => setOpen({ who: p.id, name: p.name })}>
                  <span className="who">{p.id && p.id === me ? "You" : capital(p.name)} paid</span>
                  <span className="amt">{rupeesText(p.total_inr)}</span>
                </button>
              ))}
        </div>
      )}
      {s.payments.length > 0 && (
        <div className="sp-latest">
          {s.payments.slice(0, 3).map((p) => (
            <div key={`${p.kind}-${p.id}`} className="sp-row">
              <span className="grow">
                {paymentWords(p, cook)}
                <span className="muted">
                  {" · "}
                  {dayWords(p.paid_on)}
                  {!alone && p.paid_by ? ` · ${p.paid_by_id && p.paid_by_id === me ? "you" : capital(p.paid_by)}` : ""}
                </span>
              </span>
              <b>{rupeesText(p.amount_inr)}</b>
            </div>
          ))}
          {s.payments.length > 3 && (
            <button className="link" onClick={() => setOpen("all")}>
              See all {s.payments.length} payments
            </button>
          )}
        </div>
      )}
      {open === "add" && <AddPayment f={f} spend={s} onClose={() => setOpen(null)} />}
      {open && open !== "add" && (
        <Payments
          title={open === "all" ? `Spent in ${month}` : "what" in open ? `${open.name} in ${month}` : `${open.who && open.who === me ? "You" : capital(open.name)} paid in ${month}`}
          list={list}
          cook={capital(cook)}
          me={me}
          showWho={open === "all" || "what" in open}
          onClose={() => setOpen(null)}
        />
      )}
    </section>
  );
}

function Payments({ title, list, cook, me, showWho, onClose }: { title: string; list: SpendPayment[]; cook: string; me: string | undefined; showWho: boolean; onClose: () => void }) {
  const { run, busy, error } = useRun();
  const refreshSpend = useRefreshSpend();
  const total = list.reduce((n, p) => n + p.amount_inr, 0);
  return (
    <Sheet onClose={onClose}>
      <h3>{title}</h3>
      <span className="sp-amount">{rupeesText(total)}</span>
      {list.length === 0 && <span className="small muted">Nothing yet this month.</span>}
      <div className="sp-list">
        {list.map((p) => (
          <div key={`${p.kind}-${p.id}`} className="item">
            <span className="grow stack tight">
              <span className="name">{paymentWords(p, cook)}</span>
              <span className="small muted">
                {dayWords(p.paid_on)}
                {showWho && p.paid_by ? ` · ${p.paid_by_id && p.paid_by_id === me ? "You" : capital(p.paid_by)} paid` : ""}
              </span>
            </span>
            <b>{rupeesText(p.amount_inr)}</b>
            {p.removable && (
              <button
                className="btn sm ghost"
                disabled={busy}
                aria-label={`Remove ${paymentWords(p, cook)}, ${rupeesText(p.amount_inr)}`}
                onClick={async () => {
                  if (await run("remove_payment", { p_payment: p.id }, "Removed")) await refreshSpend();
                }}
              >
                Remove
              </button>
            )}
          </div>
        ))}
      </div>
      <ErrorNote error={error} />
      <span className="small muted">Zepto orders and {cook}'s pay add themselves. This shows who paid. The even split of the Zepto groceries is in Money.</span>
    </Sheet>
  );
}

const WHATS = ["groceries", "vegetables", "milk", "gas", "other"] as const;

function AddPayment({ f, spend, onClose }: { f: HomeFacts; spend: HomeSpend; onClose: () => void }) {
  const { run, busy, error, setError } = useRun();
  const refreshSpend = useRefreshSpend();
  const people = spend.people.filter((p) => p.id);
  const [amount, setAmount] = useState("");
  const [what, setWhat] = useState<(typeof WHATS)[number]>("groceries");
  const [who, setWho] = useState<string | null>(f.me?.id ?? people[0]?.id ?? null);
  const cook = f.cook?.name ?? "your cook";
  const n = Number(amount);
  const save = async () => {
    if (!Number.isInteger(n) || n < 1 || n > 200000) return setError("Type the amount in rupees, like 240");
    if (await run("add_payment", { p_household: f.household.id, p_amount_inr: n, p_what: what, p_paid_by: who })) {
      await refreshSpend();
      onClose();
    }
  };
  return (
    <Sheet onClose={onClose}>
      <h3>Add something you paid for</h3>
      <label className="sp-field">
        <span className="small muted">How much</span>
        <span className="sp-input">
          <span aria-hidden="true">₹</span>
          <input inputMode="numeric" pattern="[0-9]*" autoFocus value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="0" aria-label="Amount in rupees" />
        </span>
      </label>
      <span className="small muted">What for</span>
      <div className="chips" role="group" aria-label="What for">
        {WHATS.map((w) => (
          <Chip key={w} on={what === w} onClick={() => setWhat(w)}>
            {WHAT_WORDS[w]}
          </Chip>
        ))}
      </div>
      {people.length > 1 && (
        <>
          <span className="small muted">Who paid</span>
          <div className="chips" role="group" aria-label="Who paid">
            {people.map((p) => (
              <Chip key={p.id} on={who === p.id} onClick={() => setWho(p.id)}>
                {p.id === f.me?.id ? "You" : capital(p.name)}
              </Chip>
            ))}
          </div>
        </>
      )}
      <ErrorNote error={error} />
      <button className="btn" disabled={busy || !amount} onClick={save}>
        Save
      </button>
      <span className="small muted">Zepto orders and {cook}'s pay add themselves.</span>
    </Sheet>
  );
}

// ---------- The one thing that needs you ----------

type Need = { key: string; kicker: string; title: string; sub: string; act: ReactNode; sheet?: ReactNode };

/** How long a just-given answer ("Dinner marked as cooked") stays, with its Undo. */
const SHOW_MS = 3000;

/**
 * The big orange line under the plates. It holds one thing at a time, most urgent first, with one
 * pill at the bottom of the screen; when several wait it says "1 of 3" and "Next" shows the others.
 * When nothing waits it says so ("Friday is sorted"), and there is no pill.
 */
function NeedsYou({ f, asks, calm }: { f: HomeFacts; asks: HomeAsk[]; calm: { title: string; sub: string } | null }) {
  const { isAdmin, householdId } = useSession();
  const people = usePeople(f.household.id);
  const { run, busy, error, toast } = useRun();
  const [at, setAt] = useState(0);
  const [sheet, setSheet] = useState<string | null>(null);
  // What was just answered about a meal ("cooked" / "not cooked"): shown in the bar for a moment, with a way back.
  const [said, setSaid] = useState<{ date: string; meal: string; cooked: boolean } | null>(null);
  const cook = capital(f.cook?.name ?? "your cook");
  const today = ist(new Date()).date;
  const needs: Need[] = [];
  const see = (key: string, label = "See") => (
    <button className="btn sm" onClick={() => setSheet(key)}>
      {label}
    </button>
  );

  // 1. Someone waiting at the door (admins only).
  const joiners = isAdmin ? (people.data ?? []).filter((p) => p.status === "waiting") : [];
  if (joiners.length) {
    needs.push({ key: "join", kicker: "Your home", title: joiners.length === 1 ? `${capital(joiners[0]!.username)} wants to join` : `${joiners.length} people want to join`, sub: "Let them in, or decline", act: see("join"), sheet: <JoinAsks f={f} /> });
  }
  // 2. Someone asks to change food you approved.
  const changes = (f.change_requests ?? []).filter((r) => r.status === "open" && r.ask_to_id === f.me?.id);
  if (changes.length) {
    const r = changes[0]!;
    needs.push({ key: "change", kicker: "A request", title: `${capital(r.asked_by ?? "Someone")} wants a change`, sub: `${r.date === today ? "Today's" : `${dayName(r.date)}'s`} ${r.meal}`, act: see("change"), sheet: <ChangeAsks f={f} /> });
  }
  // 3. The food itself, for today and the next cooking day only; the cook's own asks sit after today's.
  const waiting = f.list.filter((r) => r.waiting && !r.bought_at && !r.in_cart && !r.ordered);
  const cookNeed: Need | null = waiting.length
    ? {
        key: "cook",
        kicker: `From ${cook}`,
        title: `${cook} asked for ${waiting.length === 1 ? waiting[0]!.name : `${waiting.length} things`}`,
        sub: waiting.length === 1 ? "Approve it, or remove it" : waiting.map((r) => r.name).slice(0, 3).join(", ") + (waiting.length > 3 ? ` and ${waiting.length - 3} more` : ""),
        act: see("cook"),
        sheet: <CookAsks f={f} />,
      }
    : null;
  let cookPlaced = false;
  for (const a of asks) {
    if (cookNeed && !cookPlaced && a.date !== today) {
      needs.push(cookNeed);
      cookPlaced = true;
    }
    const kicker = a.kind === "cooked" ? "Today" : `For ${a.when}`;
    if (a.kind === "cooked") {
      const say = async (cooked: boolean) => {
        // The answer shows at once, so nothing else flashes in the bar while it is being saved.
        setSaid({ date: a.date, meal: a.meal ?? "meal", cooked });
        if (!(await run("say_cooked", { p_household: householdId, p_date: a.date, p_meal: a.meal, p_cooked: cooked }))) setSaid(null);
      };
      needs.push({
        key: `cooked-${a.meal}`,
        kicker,
        title: a.title,
        sub: a.sub,
        act: (
          <span className="ny-two">
            <button className="btn sm" disabled={busy} onClick={() => say(true)}>
              Yes
            </button>
            <button className="btn sm secondary" disabled={busy} onClick={() => say(false)}>
              No
            </button>
          </span>
        ),
      });
    } else {
      const to = a.kind === "pick" ? `/pick/${a.date}/${a.meal}?flow=1` : a.kind === "approve" ? `/tomorrow/${a.date}` : a.kind === "check" ? `/check/${a.date}` : "/list";
      needs.push({
        key: `${a.kind}-${a.date}`,
        kicker,
        title: a.title,
        sub: a.sub,
        act: (
          <Link className="btn sm" to={to}>
            {a.action}
          </Link>
        ),
      });
    }
  }
  if (cookNeed && !cookPlaced) needs.push(cookNeed);
  // The cook made another day's food today: what was made and what moved, kept for the day.
  const swapped = swappedToday(f, new Date());
  if (swapped && localStorage.getItem("sorted.seen.swapped") !== swapped.id) {
    needs.unshift({
      key: "swapped",
      kicker: cook,
      title: swapped.title,
      sub: f.meals.some((m) => m.date === today && m.swapped_with) ? "The plan changed to match" : "The plan is back as it was",
      act: see("swapped"),
      sheet: (
        <>
          <h3>{swapped.title}</h3>
          <span className="small muted">{swapped.body}</span>
          <Link className="btn secondary" to="/week" onClick={() => setSheet(null)}>
            Open Week
          </Link>
          <button
            className="btn"
            onClick={() => {
              localStorage.setItem("sorted.seen.swapped", swapped.id);
              setSheet(null);
            }}
          >
            Got it
          </button>
        </>
      ),
    });
  }
  // The cook wasn't sure which dish was meant: stays for the day, until they confirm or someone here has seen it.
  const unsure = cookUnsure(f, new Date());
  if (unsure && localStorage.getItem("sorted.seen.unsure") !== unsure.id) {
    needs.unshift({
      key: "unsure",
      kicker: cook,
      title: unsure.title,
      sub: "A quick call clears it up",
      act: see("unsure"),
      sheet: (
        <>
          <h3>{unsure.title}</h3>
          <span className="small muted">{unsure.body}</span>
          <button
            className="btn"
            onClick={() => {
              localStorage.setItem("sorted.seen.unsure", unsure.id);
              setSheet(null);
            }}
          >
            Got it
          </button>
        </>
      ),
    });
  }
  // Words from the cook that Sorted couldn't put on the list: kept for the day until someone here has read them.
  // Each one is shown in turn: "Got it" on one brings up the next.
  const seenNotes = (() => {
    try {
      return new Set<string>(JSON.parse(localStorage.getItem("sorted.seen.notes") ?? "[]"));
    } catch {
      return new Set<string>();
    }
  })();
  const note = cookNotes(f, new Date()).find((n) => !seenNotes.has(n.id) && localStorage.getItem("sorted.seen.note") !== n.id);
  if (note) {
    needs.unshift({
      key: "note",
      kicker: cook,
      title: note.title,
      sub: note.body ?? "Read what was said",
      act: see("note"),
      sheet: (
        <>
          <h3>{note.title}</h3>
          <span className="small muted">{note.body}</span>
          <button
            className="btn"
            onClick={() => {
              localStorage.setItem("sorted.seen.notes", JSON.stringify([...seenNotes, note.id].slice(-30)));
              setSheet(null);
            }}
          >
            Got it
          </button>
        </>
      ),
    });
  }
  // 4. The cook's pay, from the 1st until it is marked paid.
  const due = payDue(f.pay, today);
  if (due?.remind && f.cook) {
    needs.push({
      key: "pay",
      kicker: `${cook}'s pay`,
      title: `Pay ${cook} for ${monthName(due.month.month)}`,
      sub: `${due.month.amount_inr !== null ? `${rupeesText(due.month.amount_inr)} · ` : ""}${due.month.days_worked} days cooked`,
      act: (
        <Link className="btn sm" to="/money#pay">
          Pay
        </Link>
      ),
    });
  }

  const i = needs.length ? Math.min(at, needs.length - 1) : 0;
  const need = needs[i];
  const open = sheet ? needs.find((n) => n.key === sheet) : null;
  // The answer just given shows for a few seconds, then the page moves on to the next thing.
  useEffect(() => {
    if (!said) return;
    const t = setTimeout(() => setSaid(null), SHOW_MS);
    return () => clearTimeout(t);
  }, [said]);
  // A sheet whose ask has been answered closes by itself.
  useEffect(() => {
    if (sheet && !open) setSheet(null);
  }, [sheet, open]);

  return (
    <>
      {said ? (
        <div className={`needs-you calm${said.cooked ? "" : " no"}`} role="status">
          <h1 className="hl-big ny-title">
            {capital(said.meal)} marked as {said.cooked ? "cooked" : "not cooked"}
          </h1>
          <Dock>
            <button
              className="btn sm secondary ny-undo"
              disabled={busy}
              onClick={async () => {
                const was = said;
                // The answer stays up until the undo has landed, so nothing else flashes in between.
                await run("undo_cooked", { p_household: householdId, p_date: was.date, p_meal: was.meal });
                setSaid(null);
              }}
            >
              Undo
            </button>
          </Dock>
        </div>
      ) : need ? (
        <div className="needs-you" role="region" aria-label="Needs you">
          <span className="kicker-k ny-kicker">
            {need.kicker}
            {needs.length > 1 && (
              <>
                {" · "}
                {i + 1} of {needs.length}
                <button className="ny-next" onClick={() => setAt((i + 1) % needs.length)} aria-label="Show the next thing">
                  Next ›
                </button>
              </>
            )}
          </span>
          <h1 className="hl-big ny-title">{need.title}</h1>
          {(error || need.sub) && <p className={`hl-sub ny-sub${error ? " error" : ""}`}>{error ?? need.sub}</p>}
          <Dock>{need.act}</Dock>
        </div>
      ) : calm ? (
        <div className="needs-you calm" role="status">
          <h1 className="hl-big ny-title">{calm.title}</h1>
          <p className="hl-sub ny-sub">{calm.sub}</p>
        </div>
      ) : null}
      {open?.sheet && <Sheet onClose={() => setSheet(null)}>{open.sheet}</Sheet>}
      {toast.node}
    </>
  );
}

/** A meal card's one line. Two things the plan's words can't know are said here: food Sorted
 *  suggested isn't picked by anyone yet, and a cook with no WhatsApp number checks nothing. */
function cardLine(f: HomeFacts, c: MealCard): { text: string; tone: "go" | "wait" | "act" | "off" } {
  if (c.meal.suggested && needsApproval(c.meal) && !c.locked) return { text: "Sorted's idea. Not picked yet", tone: "act" };
  if ((c.state === "waiting_check" || c.state === "check_yourself") && !f.cook?.phone) return { text: "You check the ingredients yourself", tone: "act" };
  return { text: c.line, tone: TONE[c.state] };
}

function CardLine({ f, c, children }: { f: HomeFacts; c: MealCard; children?: ReactNode }) {
  const { text, tone } = cardLine(f, c);
  return (
    <span className={`line${tone === "act" ? " act" : tone === "go" ? " go" : ""}`}>
      {text}
      {children}
    </span>
  );
}

export function MealLine({ c, f }: { c: MealCard; f: HomeFacts }) {
  const { householdId } = useSession();
  const { run, busy, error } = useRun();
  const canChange = !c.locked && c.state !== "cooked" && !c.askCooked;
  const notes = notesLine(notesFor(f, c.meal.date, c.meal.meal), peopleFor(f, c.meal), c.meal.meal);
  return (
    <div className="meal">
      <Plates dishes={c.state === "no_cooking" ? [] : c.meal.dishes} size={c.meal.dishes.length > 1 ? 60 : 72} />
      <div className="grow stack tight">
        <span className="what-row">
          <span className="what">{c.meal.meal[0]!.toUpperCase() + c.meal.meal.slice(1)}</span>
          {canChange && (
            <Link className="change" to={`/pick/${c.meal.date}/${c.meal.meal}`}>
              {c.meal.dishes.length ? "Change" : "Pick"}
            </Link>
          )}
        </span>
        <DishLinks m={c.meal} />
        {!c.askCooked && (
          <CardLine f={f} c={c}>
            {c.canUndoCooked && (
              <>
                {" "}
                <button className="linkish" disabled={busy} onClick={() => run("undo_cooked", { p_household: householdId, p_date: c.meal.date, p_meal: c.meal.meal })}>
                  Undo
                </button>
              </>
            )}
          </CardLine>
        )}
        {c.askCooked && (
          <div className="ask-cooked">
            <b>Was {c.meal.meal} cooked?</b>
            <div className="row2">
              <button className="btn sm secondary" disabled={busy} onClick={() => run("say_cooked", { p_household: householdId, p_date: c.meal.date, p_meal: c.meal.meal, p_cooked: true })}>
                Yes
              </button>
              <button className="btn sm secondary" disabled={busy} onClick={() => run("say_cooked", { p_household: householdId, p_date: c.meal.date, p_meal: c.meal.meal, p_cooked: false })}>
                No
              </button>
            </div>
          </div>
        )}
        {error && <span className="error">{error}</span>}
        {notes && c.state !== "no_cooking" && <span className="line">{capital(notes)}</span>}
      </div>
    </div>
  );
}

/** A new update from the cook shows as a toast, and as a phone alert if allowed. */
function useNewEvents(f: HomeFacts | undefined, show: (t: { text: string }) => void) {
  const last = useRef<string | null>(null);
  useEffect(() => {
    const newest = f?.events[0];
    if (!newest) return;
    if (last.current && last.current !== newest.id) {
      show({ text: newest.title });
      if (typeof Notification !== "undefined" && Notification.permission === "granted" && document.visibilityState !== "visible") {
        new Notification(newest.title, { body: newest.body ?? undefined, icon: "/icon-192.png" });
      }
    }
    last.current = newest.id;
  }, [f?.events, show]);
}

function greeting(now: Date) {
  const h = Number(now.toLocaleString("en-GB", { hour: "numeric", hour12: false, timeZone: "Asia/Kolkata" }));
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

