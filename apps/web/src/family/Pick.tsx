import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Navigate, useLocation, useNavigate, useParams } from "react-router-dom";
import { Chip, ErrorNote, Icon, Sheet, Top } from "../components/ui";
import { flash } from "../components/Flash";
import { rpc, useCatalog, useFacts, useHomeDishes, useRefreshFacts, type CatalogItem, type DishOption } from "../lib/data";
import { addDays, checkDeadline, dayLabel, dayName, homeSummary, ist, isCookDay, isLocked, mealsOfDay, needsApproval, normalizeName, planDays, pronouns, shortDay, type HomeFacts, type Meal, type NoCooking } from "../lib/engines";
import { useSession } from "../lib/session";
import { askWords, capital, isNotAgain, myAsk } from "./common";
import { Plate, Plates, wellKnown } from "../components/Plate";
import { Dock } from "../components/Cutout";
import "./plan.css";
import { CALENDAR_DAYS, Eating, useWho, type Spice } from "./Eating";
import { plateFor, rupees, useFood } from "../lib/food";
import { useTrail } from "../lib/back";
import { friendlyError } from "../lib/supabase";
import { Sign } from "../components/Sign";

/** What a family adds to most meals, so nobody has to search for "steamed rice". Each shows at its own meals: chai and coffee at breakfast. */
const STAPLES = ["chai", "coffee", "roti", "plain_rice", "dal_tadka", "jeera_rice", "raita", "green_salad"];
const STAPLE_LABEL: Record<string, string> = { roti: "Roti", plain_rice: "Rice", dal_tadka: "Dal", jeera_rice: "Jeera rice", raita: "Raita", green_salad: "Salad" };
/** Everyday words people type for the staples. */
const ALIASES: Record<string, string> = { chawal: "steamed rice", chaawal: "steamed rice", rice: "rice", chapati: "roti", chapatti: "roti", phulka: "roti", fulka: "roti", daal: "dal", dahi: "raita" };

/** Does a dish match what someone typed? Everyday words count (chawal, phulka, daal), and so do ingredients (paneer, aloo). */
export function dishMatches(d: DishOption, search: string): boolean {
  const q = normalizeName(ALIASES[normalizeName(search)] ?? search);
  if (!q) return true;
  if (q.length === 1 && search.trim().length > 2) return false; // "zzzz" tidies down to one letter, which is in every dish
  return normalizeName(`${d.name} ${d.hi ?? ""} ${d.ingredients.map((i) => [i.name, ...i.names].join(" ")).join(" ")}`).includes(q);
}

/** /pick with no day: open the day the family should pick for now. */
export function PickStart() {
  const { search } = useLocation();
  const { householdId } = useSession();
  const f = useFacts(householdId).data;
  if (!f) return null;
  const s = homeSummary(f, new Date());
  const soon = s.soon.find((d) => d.cards.some((c) => c.state === "not_picked"));
  const day = soon ?? s.next;
  const meal = day.cards.find((c) => c.state === "not_picked")?.meal.meal ?? day.cards[0]?.meal.meal ?? "lunch";
  return <Navigate to={`/pick/${day.date}/${meal}${search}`} replace />;
}

export function Pick() {
  const { date, meal } = useParams() as { date: string; meal: Meal };
  const { householdId } = useSession();
  const f = useFacts(householdId).data;
  // Dishes ticked but not saved, by day and meal, so looking at another day or meal doesn't lose them.
  const drafts = useRef(new Map<string, Draft>());
  if (!f) return null;
  return <PickInner key={`${date}-${meal}`} f={f} date={date} meal={meal} drafts={drafts.current} />;
}

interface Draft {
  chosen: string[];
  spice: Spice | null;
}

function PickInner({ f, date, meal, drafts }: { f: HomeFacts; date: string; meal: Meal; drafts: Map<string, Draft> }) {
  const nav = useNavigate();
  const trail = useTrail();
  const loc = useLocation();
  const refresh = useRefreshFacts();
  const catalog = useCatalog();
  const own = useHomeDishes(f.household.id);
  const food = useFood(f.household.id).data;
  const now = new Date();
  const today = ist(now).date;
  const row = mealsOfDay(f, date).find((m) => m.meal === meal);
  // Approved by someone else: a change goes to them to OK (the database checks this too).
  const approver = row && row.approved_by_id && row.approved_by_id !== f.me?.id && (f.members ?? []).some((x) => x.id === row.approved_by_id) ? capital(row.approved_by ?? "them") : null;
  const asked = approver ? myAsk(f, date, meal) : undefined;
  // From "Pick {Day}'s food" on Today or in Week: lunch, then dinner, then "Approve {Day}?". Picking never approves.
  const flow = new URLSearchParams(loc.search).has("flow");
  const flowNext = flow ? (f.schedule?.meals.length ? f.schedule.meals : (["lunch", "dinner"] as Meal[])).find((m, i, all) => i > all.indexOf(meal)) : undefined;
  const waitsForApprove = !row?.approved_by_id && planDays(f, now).includes(date);
  const startKeys = (row?.dishes ?? []).map((d) => (d.home_dish_id ? `h:${d.home_dish_id}` : `d:${d.dish_id}`));
  const draftKey = `${date}-${meal}`;
  const [chosen, setChosen] = useState<string[]>(() => drafts.get(draftKey)?.chosen ?? startKeys);
  const [spice, setSpice] = useState<Spice | null>(() => drafts.get(draftKey)?.spice ?? row?.spice ?? null);
  const edited = chosen.join() !== startKeys.join() || spice !== (row?.spice ?? null);
  useEffect(() => {
    if (edited) drafts.set(draftKey, { chosen, spice });
    else drafts.delete(draftKey);
  }, [drafts, draftKey, edited, chosen, spice]);
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<"day" | "who" | "off" | "picked" | null>(null);
  const [busy, setBusy] = useState(false);
  const [tellCook, setTellCook] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cook = f.cook?.name ?? "Your cook";
  const p = pronouns(f.cook?.gender);
  const meals: Meal[] = f.schedule?.meals.length ? f.schedule.meals : ["lunch", "dinner"];

  const all = useMemo(() => [...(own.data ?? []), ...(catalog.data?.dishes ?? [])], [own.data, catalog.data]);
  const byKey = useMemo(() => new Map(all.map((d) => [d.key, d])), [all]);
  const shown = useMemo(() => {
    const q = normalizeName(ALIASES[normalizeName(search)] ?? search);
    const list = q ? all.filter((d) => dishMatches(d, search)) : all.filter((d) => (d.own || d.meals.includes(meal)) && !STAPLES.includes(d.dish_id ?? "")); // the staples have their own chips
    // The home's usual dishes first, then the ones everyone knows, then the rest A to Z.
    const regular = new Set(f.household.regulars ?? []);
    const rank = (d: DishOption) => (d.own ? 0 : d.dish_id && regular.has(d.dish_id) ? 1 : wellKnown(d.dish_id) ? 2 : 3);
    if (!q) list.sort((a, b) => rank(a) - rank(b));
    return list.slice(0, q ? 60 : 200);
  }, [all, search, meal, f.household.regulars]);

  const who = useWho(f, date, meal);
  const notes = who.notes;
  // The database works this out once the meal exists; before that, or while a tap is still being saved, the same sum here.
  const people = (who.saving ? undefined : row?.people) ?? Math.max(1, f.household.eaters - notes.filter((n) => n.kind === "out").length + notes.filter((n) => n.kind === "guest").reduce((n, x) => n + x.count, 0));
  /** "₹180 · 480 kcal a plate", for the people eating, only when Sorted has the numbers for this dish. */
  const facts = (d: DishOption) => {
    if (!food) return null;
    const p = plateFor(food, { dish_id: d.dish_id, ingredients: d.ingredients }, people);
    if (!p.kcal) return null;
    return `${p.cost != null ? `${rupees(p.cost * people)} · ` : ""}${p.kcal} kcal a plate`;
  };
  const total = (() => {
    if (!food || !chosen.length) return null;
    const plates = chosen.map((k) => byKey.get(k)).filter((d): d is DishOption => Boolean(d)).map((d) => plateFor(food, { dish_id: d.dish_id, ingredients: d.ingredients }, people));
    const kcal = plates.reduce((n, p) => n + p.kcal, 0);
    const cost = plates.every((p) => p.cost != null) ? plates.reduce((n, p) => n + (p.cost ?? 0), 0) * people : null;
    return [cost != null && rupees(cost), kcal > 0 && `${kcal} kcal a plate`].filter(Boolean).join(" · ") || null;
  })();
  // Asking the approver for exactly what's there already would be a request with nothing in it.
  const changedDishes = [...chosen].sort().join() !== [...startKeys].sort().join() || Boolean(row?.no_cooking);
  const toggle = (k: string) => setChosen((c) => (c.includes(k) ? c.filter((x) => x !== k) : [...c, k]));
  const staples = useMemo(() => STAPLES.map((id) => byKey.get(`d:${id}`)).filter((d): d is DishOption => Boolean(d && d.meals.includes(meal))), [byKey, meal]);

  const locked = row ? isLocked(row, now) || Boolean(row.cooked_at) : false;
  const deadline = f.schedule ? checkDeadline(date, f.schedule) : null;
  const cookComes = f.schedule ? isCookDay(date, f.schedule) : false;
  const late = !deadline || deadline <= now;
  // Said only when it isn't the usual: the cook checks what the day needs on the visit before it.
  const when = !cookComes
    ? `${cook} isn't coming ${date === today ? "today" : `on ${dayLabel(date, today)}`}. You'll check the ingredients yourself.`
    : !f.cook?.phone
      ? `${cook} isn't on Sorted's WhatsApp yet. You'll check the ingredients yourself${date === today ? " and tell " + p.them + " the menu" : ""}.`
      : date === today
      ? row?.with_cook_at
        ? `${cook} already has today's menu. ${p.They} get${p.s} one message about the change.`
        : null
      : late
        ? `Too late for ${cook} to check. You'll check the ingredients yourself.`
        : null;

  /** "Monday lunch", "today's lunch"; a week or more away with its date, as there is another Monday before it. */
  const mealName = date === today ? `today's ${meal}` : `${date >= addDays(today, 7) ? new Date(`${date}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).replace(",", "") : dayName(date)} ${meal}`;
  const theMeal = `${date === today ? "Today" : dayName(date)}'s ${meal}`;
  // Today and the days being planned now end on "Approve {Day}?"; a day further ahead is only saved.
  const endsInApprove = date === today || planDays(f, now).includes(date);

  /** After a save: the next step of the same job, or back to where it was started (that place in Week). */
  function moveOn(picked: boolean, said: string) {
    drafts.delete(draftKey);
    if (flow && flowNext) return trail.onTo(`/pick/${date}/${flowNext}?flow=1`);
    if (!flow && trail.fromApprove) return trail.back();
    const toApprove = picked || mealsOfDay(f, date).some((m) => m.meal !== meal && needsApproval(m));
    if (flow && endsInApprove && toApprove) return trail.onTo(`/tomorrow/${date}`);
    // Picking never approves: a day still being planned ends on its "Approve {Day}?" screen.
    if (!flow && picked && waitsForApprove) return trail.swapTo(`/tomorrow/${date}`);
    if (!flow && picked && (late || !cookComes)) return trail.swapTo(`/check/${date}`);
    flash(said);
    trail.finish();
  }

  const doneOff = () => moveOn(false, `No cooking for ${theMeal.replace("Today", "today")}`);

  async function save(noCooking?: NoCooking | null) {
    setBusy(true);
    setError(null);
    try {
      if (approver) {
        const dishes = chosen.map((k) => byKey.get(k)).filter(Boolean).map((d) => (d!.home_dish_id ? { home_dish_id: d!.home_dish_id } : { dish_id: d!.dish_id }));
        await rpc("ask_meal_change", { p_household: f.household.id, p_date: date, p_meal: meal, p_dishes: noCooking ? [] : dishes, p_no_cooking: noCooking ?? null });
        await refresh();
        drafts.delete(draftKey);
        flash(`Asked ${approver}. ${theMeal} changes once ${approver} says yes.`);
        trail.finish();
        return;
      }
      if (noCooking !== undefined) await rpc("set_no_cooking", { p_household: f.household.id, p_date: date, p_meal: meal, p_reason: noCooking });
      else {
        const dishes = chosen.map((k) => byKey.get(k)).filter(Boolean).map((d) => (d!.home_dish_id ? { home_dish_id: d!.home_dish_id } : { dish_id: d!.dish_id }));
        await rpc("plan_meal", { p_household: f.household.id, p_date: date, p_meal: meal, p_dishes: dishes });
        if (dishes.length && spice !== (row?.spice ?? null)) await rpc("set_meal_spice", { p_household: f.household.id, p_date: date, p_meal: meal, p_spice: spice });
      }
      await refresh();
      // Sorted never messages the cook first, so a meal turned off is the family's to pass on.
      if (noCooking && f.cook) {
        setOpen(null);
        setTellCook(true);
      }
      else moveOn(noCooking === undefined && chosen.length > 0, noCooking === null ? `${theMeal} is back on` : `${theMeal} saved`);
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  /** Another day or meal, in place of this one, once the pop-up's own step back is done. */
  const goTo = (d: string, m: Meal) => {
    setOpen(null);
    if (d === date && m === meal) return;
    window.addEventListener("popstate", () => setTimeout(() => nav(`/pick/${d}/${m}`, { replace: true, state: loc.state })), { once: true });
  };
  const canSave = approver ? chosen.length > 0 && changedDishes : chosen.length > 0 || startKeys.length > 0;
  const regulars = new Set(f.household.regulars ?? []);
  // Who picked what's on the plan now: their initial on its plates (the data has one picker a meal).
  const picker = row?.picked_by && row.dishes.length && !row.suggested ? { name: capital(row.picked_by), me: Boolean(f.me && row.picked_by_id === f.me.id) } : null;
  const chosenDishes = chosen.map((k) => byKey.get(k)).filter((d): d is DishOption => Boolean(d));
  return (
    <div className="page pick-page">
      <Top back right={<span className="date-chip">{dateChip(date)}</span>} />
      <h1 className="pick-h">
        <button className="pick-title" onClick={() => setOpen("day")}>
          <span>
            {capital(mealName)} <Sign of="down" text />
          </span>
        </button>
      </h1>
      {when && <div className={late && cookComes && date !== today ? "note" : "small muted when-line"}>{when}</div>}
      {approver && !locked && (
        <div className="note">
          {asked
            ? `You asked ${approver} for ${askWords(asked)}. If you ask again, the new request replaces that one.`
            : `${approver} approved this meal. Pick the change you want, and it goes to ${approver} to OK.`}
        </div>
      )}

      {locked ? (
        <div className="card">
          <h3>{cook} has already started cooking</h3>
          <p className="muted">This meal can't be changed now.</p>
        </div>
      ) : (
        <>
          <div className="pick-meta">
            <button onClick={() => setOpen("who")}>
              <b>
                For {people}, {spice ?? "medium"} spice <Sign of="down" text />
              </b>
            </button>
            <button onClick={() => setOpen("off")}>Not cooking?</button>
          </div>
          {!open && <ErrorNote error={who.error} />}
          {row?.no_cooking && (
            <div className="pick-off">
              <span>{OFF_WORDS[row.no_cooking] ?? `${cook} is on leave`}</span>
              {!approver && (
                <button className="link" disabled={busy} onClick={() => save(null)}>
                  Undo
                </button>
              )}
            </div>
          )}
          <input className="input search" placeholder="Search dishes" aria-label="Search dishes or an ingredient" value={search} onChange={(e) => setSearch(e.target.value)} />
          {staples.length > 0 && (
            <div className="chips staples-row">
              {staples.map((d) => (
                <Chip key={d.key} on={chosen.includes(d.key)} onClick={() => toggle(d.key)}>
                  <Sign of={chosen.includes(d.key) ? "tick" : "plus"} text /> {STAPLE_LABEL[d.dish_id ?? ""] ?? d.name}
                </Chip>
              ))}
            </div>
          )}
          {catalog.isLoading && <p className="muted">Loading dishes…</p>}
          {!catalog.isLoading && search.trim() && !shown.length && <p className="muted">Nothing matches "{search.trim()}".</p>}
          {shown.length > 0 && (
            <div className="pick-field">
              {shown.map((d, i) => (
                <DishTile
                  key={d.key}
                  i={i}
                  d={d}
                  facts={facts(d)}
                  notAgain={isNotAgain(f, d)}
                  usual={Boolean(d.dish_id && regulars.has(d.dish_id))}
                  picker={startKeys.includes(d.key) ? (row?.suggested ? "idea" : picker) : null}
                  on={chosen.includes(d.key)}
                  onClick={() => toggle(d.key)}
                />
              ))}
            </div>
          )}
          <button className="btn secondary own-dish" onClick={() => setAdding(true)}>
            <Sign of="plus" text /> Add your own dish
          </button>
          {(canSave || error || chosen.length > 0) && (
            <Dock>
              {open !== "off" && <ErrorNote error={error} />}
              {/* What is on the plate so far. Tapping it opens the list, to take one off. */}
              {chosen.length > 0 && (
                <button className="bar-sum" onClick={() => setOpen("picked")}>
                  <Plates dishes={chosenDishes.slice(0, 3)} size={44} />
                  <span className="grow">
                    <b>{chosen.map((k) => byKey.get(k)?.name ?? "…").join(", ")}</b>
                    {total && <span>{total}</span>}
                  </span>
                  <Sign of="down" />
                </button>
              )}
              {canSave && (
                <button className="btn" disabled={busy} onClick={() => save()}>
                  {busy
                    ? "Saving…"
                    : approver
                      ? `Ask ${approver}`
                      : !chosen.length
                        ? "Clear this meal"
                        : flow && flowNext
                          ? `Next: ${dayName(date)} ${flowNext}`
                          : flow && endsInApprove
                            ? `Next: approve ${dayName(date)}`
                            : `Save ${mealName}`}
                </button>
              )}
            </Dock>
          )}
        </>
      )}
      {open === "day" && <WhichMeal f={f} date={date} meal={meal} meals={meals} today={today} onDone={goTo} onClose={() => setOpen(null)} />}
      {open === "who" && (
        <Sheet onClose={() => setOpen(null)}>
          <Eating f={f} who={who} people={people} spice={spice} setSpice={setSpice} />
          <button className="btn" onClick={() => setOpen(null)}>
            Done
          </button>
        </Sheet>
      )}
      {open === "off" && (
        <Sheet onClose={() => setOpen(null)}>
          <h3>Not cooking this {meal}?</h3>
          <div className="plain-list">
            {(["eating_out", "away", "family_cooks"] as const).map((r) => (
              <button key={r} className="item" disabled={busy} onClick={() => save(r)}>
                <span className="name">{OFF_WORDS[r]}</span>
              </button>
            ))}
          </div>
          <ErrorNote error={error} />
          <button className="btn" onClick={() => setOpen(null)}>
            Back to dishes
          </button>
        </Sheet>
      )}
      {open === "picked" && (
        <Sheet onClose={() => setOpen(null)}>
          <h3>{capital(mealName)}</h3>
          <div className="plain-list picked">
            {chosen.map((k) => (
              <div key={k} className="item">
                <Plate name={byKey.get(k)?.name ?? ""} id={byKey.get(k)?.dish_id} size={56} />
                <span className="grow name">{byKey.get(k)?.name ?? "…"}</span>
                <button
                  className="picked-x"
                  aria-label={`Remove ${byKey.get(k)?.name ?? "this dish"}`}
                  onClick={() => {
                    toggle(k);
                    if (chosen.length === 1) setOpen(null);
                  }}
                >
                  <Sign of="cross" />
                </button>
              </div>
            ))}
          </div>
          <button className="btn" onClick={() => setOpen(null)}>
            Done
          </button>
        </Sheet>
      )}
      {adding && (
        <AddDish
          householdId={f.household.id}
          meal={meal}
          items={catalog.data?.items ?? []}
          onClose={() => setAdding(false)}
          onAdded={(id) => {
            setAdding(false);
            own.refetch();
            setChosen((c) => [...c, `h:${id}`]);
          }}
        />
      )}
      {tellCook && (
        <Sheet backLeaves onClose={doneOff}>
          <h3>Let {cook} know, if needed</h3>
          <span className="small muted">
            Sorted won't message {cook} about this. {p.They} find{p.s} out when {p.they} message{p.s} on arriving. If {p.they} also clean{p.s}, {p.they} may still come.
          </span>
          <button className="btn" onClick={doneOff}>
            OK
          </button>
        </Sheet>
      )}
    </div>
  );
}

const OFF_WORDS: Partial<Record<NoCooking, string>> = { eating_out: "Eating out", away: "We're away", family_cooks: "We'll cook" };

/** The day and the meal being picked, behind the page's title. */
function WhichMeal({ f, date, meal, meals, today, onDone, onClose }: { f: HomeFacts; date: string; meal: Meal; meals: Meal[]; today: string; onDone: (d: string, m: Meal) => void; onClose: () => void }) {
  const [d, setD] = useState(date);
  const [m, setM] = useState(meal);
  // The day being picked is in sight, however far ahead it is.
  const dayRow = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = dayRow.current;
    const on = row?.querySelector<HTMLElement>(".on");
    if (row && on) row.scrollLeft = on.offsetLeft - row.offsetLeft - (row.clientWidth - on.clientWidth) / 2;
  }, []);
  return (
    <Sheet onClose={onClose}>
      <h3>Which meal?</h3>
      <div className="days" ref={dayRow}>
        {Array.from({ length: CALENDAR_DAYS }, (_, i) => addDays(today, i)).map((x) => (
          <button key={x} className={`day${x === d ? " on" : ""}${f.schedule && !isCookDay(x, f.schedule) ? " off" : ""}`} aria-pressed={x === d} onClick={() => setD(x)}>
            <div className="d">{x === today ? "Today" : shortDay(x)}</div>
            <div className="n">{Number(x.slice(8))}</div>
          </button>
        ))}
      </div>
      <div className="chips which">
        {meals.map((x) => (
          <Chip key={x} on={x === m} onClick={() => setM(x)}>
            {capital(x)}
          </Chip>
        ))}
      </div>
      <button className="btn" onClick={() => onDone(d, m)}>
        Done
      </button>
    </Sheet>
  );
}

/** "Wed, 24 Dec" for the chip at the top. */
function dateChip(date: string) {
  return new Date(`${date}T12:00:00+05:30`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
}

/** A dish as a floating plate: tap to put it on (or take it off) this meal. Under it, its name and
 *  why it's here: your own dish, one of your usuals, who picked it, or what it uses. */
function DishTile({
  d,
  i,
  on,
  notAgain,
  usual,
  picker,
  facts,
  onClick,
}: {
  d: DishOption;
  i: number;
  on: boolean;
  notAgain?: boolean;
  usual?: boolean;
  picker: { name: string; me: boolean } | "idea" | null;
  facts: string | null;
  onClick: () => void;
}) {
  const ings = d.ingredients.length ? d.ingredients.map((x) => x.name.replace(/ \(.*\)$/, "")).slice(0, 3).join(", ") : "No ingredient list";
  return (
    <button type="button" className={`float-plate ptile${on ? " on" : ""}`} aria-pressed={on} onClick={onClick} title={ings}>
      <span className="bob" style={{ "--d": `${5.2 + (i % 3) * 0.9}s`, "--dl": `-${(i % 7) * 1.3}s` } as CSSProperties}>
        <span className="pv">
          <Plate name={d.name} id={d.dish_id} size={132} />
          <span className="tick" aria-hidden="true">{on && <Icon name="check" />}</span>
        </span>
      </span>
      <b>{d.name}</b>
      {picker === "idea" ? (
        <small className="why">Sorted's idea</small>
      ) : picker ? (
        <small className="why">
          <span className="avs">
            <i className={picker.me ? "me" : ""}>{picker.name[0]}</i>
          </span>
          {picker.me ? "Your pick" : `${picker.name}'s pick`}
        </small>
      ) : d.own ? (
        <small className="why">Your own dish</small>
      ) : usual ? (
        <small className="why">One of your usuals</small>
      ) : null}
      {notAgain && <small className="why warn">Someone said “not again”</small>}
      <small className="mu">{facts ?? ings}</small>
    </button>
  );
}

function AddDish({ householdId, meal, items, onClose, onAdded }: { householdId: string; meal: Meal; items: CatalogItem[]; onClose: () => void; onAdded: (id: string) => void }) {
  const [name, setName] = useState("");
  const [q, setQ] = useState("");
  const [ings, setIngs] = useState<{ item_id: string | null; name: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const matches = useMemo(() => {
    const k = normalizeName(q);
    if (!k) return [];
    return items.filter((i) => normalizeName([i.name, ...i.names].join(" ")).includes(k) && !ings.some((x) => x.item_id === i.id)).slice(0, 6);
  }, [q, items, ings]);
  async function save() {
    try {
      const id = await rpc<string>("add_home_dish", { p_household: householdId, p_name: name, p_meals: [meal], p_ingredients: ings });
      onAdded(id);
    } catch (e) {
      setError(friendlyError(e));
    }
  }
  return (
    <Sheet onClose={onClose}>
      <h3>Add your own dish</h3>
      <div className="field">
        <label htmlFor="dn">Dish name</label>
        <input id="dn" className="input" placeholder="Nani's kadhi" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="di">Main ingredients</label>
        <span className="small muted">Only what your cook should check. Skip salt, oil and everyday masalas.</span>
        {ings.length > 0 && (
          <div className="chips">
            {ings.map((x, i) => (
              <Chip key={i} onClick={() => setIngs(ings.filter((_, j) => j !== i))}>
                {x.name} <Sign of="cross" text says="remove" />
              </Chip>
            ))}
          </div>
        )}
        <input id="di" className="input" placeholder="Type an ingredient" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="chips">
          {matches.map((i) => (
            <Chip
              key={i.id}
              onClick={() => {
                setIngs([...ings, { item_id: i.id, name: i.name }]);
                setQ("");
              }}
            >
              <Sign of="plus" text /> {i.name}
            </Chip>
          ))}
          {q.trim() && !matches.some((m) => normalizeName(m.name) === normalizeName(q)) && (
            <Chip
              onClick={() => {
                setIngs([...ings, { item_id: null, name: q.trim() }]);
                setQ("");
              }}
            >
              <Sign of="plus" text /> "{q.trim()}"
            </Chip>
          )}
        </div>
      </div>
      <ErrorNote error={error} />
      <button className="btn" disabled={!name.trim()} onClick={save}>
        Add dish
      </button>
    </Sheet>
  );
}
