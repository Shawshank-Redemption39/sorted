// Everything that isn't "pick a meal, place the order": what someone at home or the cook asked, then
// the way to the week, the shop, the kitchen and money. Today shows only how many asks are waiting.
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ChangeAsks } from "./ApproveFood";
import { CookAsks } from "./CookAsks";
import { JoinAsks } from "./JoinAsks";
import { ErrorNote, Sheet, Top } from "../components/ui";
import { useFacts, usePeople } from "../lib/data";
import { cookNotes, cookUnsure, dayName, homePlan, ist, mealCard, monthName, payDue, rupeesText, swappedToday, type HomeFacts } from "../lib/engines";
import { capital, useRun } from "./common";
import { useSession } from "../lib/session";
import "./today.css";

type Need = { key: string; kicker: string; title: string; sub: string; act: ReactNode; sheet?: ReactNode };

/** What waits for this person's answer, most urgent first. */
export function useNeeds(f: HomeFacts) {
  const { isAdmin, householdId } = useSession();
  const people = usePeople(f.household.id);
  const { run, busy, error, toast } = useRun();
  const [sheet, setSheet] = useState<string | null>(null);
  const cook = capital(f.cook?.name ?? "your cook");
  const today = ist(new Date()).date;
  const asks = homePlan(f, new Date()).asks;
  const needs: Need[] = [];
  const undo: ReactNode[] = [];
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
  // 3. What the cook asked for.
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
  if (cookNeed) needs.push(cookNeed);
  // Was a meal cooked? Once its time has passed and nobody has said.
  for (const a of asks) {
    if (a.kind !== "cooked") continue;
    needs.push({
      key: `cooked-${a.meal}`,
      kicker: "Today",
      title: a.title,
      sub: a.sub,
      act: (
        <span className="ny-two">
          <button className="btn sm" disabled={busy} onClick={() => run("say_cooked", { p_household: householdId, p_date: a.date, p_meal: a.meal, p_cooked: true }, `${capital(a.meal ?? "meal")} marked as cooked`)}>
            Yes
          </button>
          <button className="btn sm secondary" disabled={busy} onClick={() => run("say_cooked", { p_household: householdId, p_date: a.date, p_meal: a.meal, p_cooked: false }, `${capital(a.meal ?? "meal")} marked as not cooked`)}>
            No
          </button>
        </span>
      ),
    });
  }
  // Just answered: it can be taken back for the rest of the day.
  for (const m of f.meals.filter((m) => m.date === today)) {
    const c = mealCard(f, m, new Date());
    if (!c.canUndoCooked) continue;
    undo.push(
      <p key={m.meal} className="small muted more-undo">
        {capital(m.meal)} is marked as {m.cooked_at ? "cooked" : "not cooked"}.{" "}
        <button className="link" disabled={busy} onClick={() => run("undo_cooked", { p_household: householdId, p_date: m.date, p_meal: m.meal })}>
          Undo
        </button>
      </p>,
    );
  }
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

  const open = sheet ? needs.find((n) => n.key === sheet) : null;
  // A sheet whose ask has been answered closes by itself.
  useEffect(() => {
    if (sheet && !open) setSheet(null);
  }, [sheet, open]);
  return { needs, undo, error, node: <>{open?.sheet && <Sheet onClose={() => setSheet(null)}>{open.sheet}</Sheet>}{toast.node}</> };
}

export function More() {
  const { householdId } = useSession();
  const f = useFacts(householdId).data;
  if (!f) return <div className="page" />;
  return <MoreInner f={f} />;
}

function MoreInner({ f }: { f: HomeFacts }) {
  const { needs, undo, error, node } = useNeeds(f);
  const toBuy = f.list.filter((r) => !r.bought_at && !r.in_cart && !r.ordered).length;
  const rows: [string, string, string][] = [
    ["/week", "This week", "Every meal, day by day"],
    ["/groceries", "Groceries", "Shop for anything else"],
    ["/list", "Shopping list", toBuy ? `${toBuy} to buy` : "Nothing to buy"],
    ["/kitchen", "Kitchen", "What's at home"],
    ["/money", "Money", "Who paid what, and the cook's pay"],
    ["/settings", "Profile and home", "People, the cook, Zepto"],
  ];
  return (
    <div className="page no-nav more-page">
      <Top back />
      {needs.length > 0 && (
        <section className="more-asks" aria-label="Waiting for you">
          <h1 className="hl-big">Waiting for you</h1>
          {needs.map((n) => (
            <div key={n.key} className="more-ask">
              <span className="grow">
                <b>{n.title}</b>
                <small>{n.sub}</small>
              </span>
              {n.act}
            </div>
          ))}
        </section>
      )}
      {undo}
      <ErrorNote error={error} />
      <nav className="more-links" aria-label="More">
        {rows.map(([to, name, sub]) => (
          <Link key={to} to={to} aria-label={name}>
            <b>{name}</b>
            <small>{sub}</small>
          </Link>
        ))}
      </nav>
      {node}
    </div>
  );
}
