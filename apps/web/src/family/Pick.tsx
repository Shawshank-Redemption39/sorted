import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Navigate, useLocation, useNavigate, useParams } from "react-router-dom";
import { Chip, ErrorNote, Icon, Sheet, Stepper, Top } from "../components/ui";
import { flash } from "../components/Flash";
import { rpc, useCatalog, useFacts, useHomeDishes, useRefreshFacts, type CatalogItem, type DishOption } from "../lib/data";
import { addDays, checkDeadline, dayLabel, dayName, homeSummary, ist, isCookDay, isLocked, mealsOfDay, needsApproval, normalizeName, notesFor, planDays, pronouns, shortDay, whenLabel, type HomeFacts, type Meal, type NoCooking } from "../lib/engines";
import { useSession } from "../lib/session";
import { askWords, capital, isNotAgain, myAsk } from "./common";
import { Plate, tablePhoto } from "../components/Plate";
import { Dock, FloatPlate } from "../components/Cutout";
import "./plan.css";
import { plateFor, rupees, useFood } from "../lib/food";
import { useTrail } from "../lib/back";
import { friendlyError } from "../lib/supabase";

/** Everyday sides a family adds to most meals, so nobody has to search for "steamed rice". */
const STAPLES = ["roti", "plain_rice", "dal_tadka", "jeera_rice", "raita", "green_salad"];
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
    const list = q ? all.filter((d) => dishMatches(d, search)) : all.filter((d) => d.own || d.meals.includes(meal));
    // The home's usual dishes first, then the ones with photos, then the rest A to Z.
    const regular = new Set(f.household.regulars ?? []);
    const rank = (d: DishOption) => (d.own ? 0 : d.dish_id && regular.has(d.dish_id) ? 1 : tablePhoto(d.name, d.dish_id) ? 2 : 3);
    if (!q) list.sort((a, b) => rank(a) - rank(b));
    return list.slice(0, q ? 60 : 200);
  }, [all, search, meal, f.household.regulars]);

  const who = useWho(f, date, meal);
  const notes = who.notes;
  // The database works this out once the meal exists; before that, or while a tap is still being saved, the same sum here.
  const people = (who.saving ? undefined : row?.people) ?? Math.max(1, f.household.eaters - notes.filter((n) => n.kind === "out").length + notes.filter((n) => n.kind === "guest").reduce((n, x) => n + x.count, 0));
  /** "For 4 · about ₹180 · 480 kcal a plate", only when Sorted has the numbers for this dish. */
  const facts = (d: DishOption) => {
    if (!food) return null;
    const p = plateFor(food, { dish_id: d.dish_id, ingredients: d.ingredients }, people);
    if (!p.kcal) return null;
    return `${p.kcal} kcal${p.cost != null ? ` · ₹${Math.round(p.cost * people)}` : ""}`;
  };
  const total = (() => {
    if (!food || !chosen.length) return null;
    const plates = chosen.map((k) => byKey.get(k)).filter((d): d is DishOption => Boolean(d)).map((d) => plateFor(food, { dish_id: d.dish_id, ingredients: d.ingredients }, people));
    const kcal = plates.reduce((n, p) => n + p.kcal, 0);
    const cost = plates.every((p) => p.cost != null) ? plates.reduce((n, p) => n + (p.cost ?? 0), 0) * people : null;
    return `${chosen.length} ${chosen.length === 1 ? "dish" : "dishes"} for ${people}${cost != null ? ` · about ${rupees(cost)}` : ""}${kcal ? ` · ${kcal} kcal a plate` : ""}`;
  })();
  // Asking the approver for exactly what's there already would be a request with nothing in it.
  const changedDishes = [...chosen].sort().join() !== [...startKeys].sort().join() || Boolean(row?.no_cooking);
  const toggle = (k: string) => setChosen((c) => (c.includes(k) ? c.filter((x) => x !== k) : [...c, k]));
  const staples = useMemo(() => STAPLES.map((id) => byKey.get(`d:${id}`)).filter((d): d is DishOption => Boolean(d && d.meals.includes(meal))), [byKey, meal]);

  const locked = row ? isLocked(row, now) || Boolean(row.cooked_at) : false;
  const deadline = f.schedule ? checkDeadline(date, f.schedule) : null;
  const cookComes = f.schedule ? isCookDay(date, f.schedule) : false;
  const late = !deadline || deadline <= now;
  // "today's lunch", "Thursday dinner"
  const mealName = date === today ? `today's ${meal}` : `${dayLabel(date, today)} ${meal}`;
  const onWa = Boolean(f.cook?.phone);
  const when = !cookComes
    ? `${cook} isn't coming ${date === today ? "today" : `on ${dayLabel(date, today)}`}. You'll check the ingredients yourself.`
    : !onWa
      ? `${cook} isn't on Sorted's WhatsApp yet. You'll check the ingredients yourself${date === today ? " and tell " + p.them + " the menu" : ""}.`
      : date === today
      ? row?.with_cook_at
        ? `${cook} already has today's menu. ${p.They} get${p.s} one message about the change.`
        : `For today. ${cook} gets it when ${p.they} message${p.s} Sorted.`
      : late
        ? `Too late for ${cook} to check. You'll check the ingredients yourself.`
        : `${cook} can check this on ${whenLabel(deadline!)}.`;

  const theMeal = `${date === today ? "Today" : dayName(date)}'s ${meal}`;
  // Today and the days being planned now end on "Approve {Day}?"; a day further ahead is only saved.
  const endsInApprove = date === today || planDays(f, now).includes(date);

  /** After a save: the next step of the same job, or back to where it was started (Today, or that place in Week). */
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
      if (noCooking && f.cook) setTellCook(true);
      else moveOn(noCooking === undefined && chosen.length > 0, noCooking === null ? `${theMeal} is back on` : `${theMeal} saved`);
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  const days = Array.from({ length: 9 }, (_, i) => addDays(today, i));
  const regulars = new Set(f.household.regulars ?? []);
  // Who picked what's on the plan now: their initial on its plates (the data has one picker a meal).
  const picker = row?.picked_by && row.dishes.length && !row.suggested ? { name: capital(row.picked_by), me: Boolean(f.me && row.picked_by_id === f.me.id) } : null;
  const chosenDishes = chosen.map((k) => byKey.get(k)).filter((d): d is DishOption => Boolean(d));
  const heroSize = chosenDishes.length <= 1 ? 220 : chosenDishes.length === 2 ? 158 : 138;
  return (
    <div className="page pick-page">
      <Top back right={<span className="date-chip">{dateChip(date)}</span>} />
      <h2 className="pick-title">
        {flow || date === today ? "Pick " : "Pick for "}
        {mealName}
      </h2>
      <div className="days">
        {days.map((d) => {
          const offDay = f.schedule && !isCookDay(d, f.schedule);
          return (
            <button key={d} className={`day${d === date ? " on" : ""}${offDay ? " off" : ""}`} aria-pressed={d === date} onClick={() => nav(`/pick/${d}/${meal}`, { replace: true, state: loc.state })}>
              <div className="d">{d === today ? "Today" : shortDay(d)}</div>
              <div className="n">{Number(d.slice(8))}</div>
            </button>
          );
        })}
      </div>
      {meals.length > 1 && (
        <div className="chips">
          {meals.map((m) => (
            <Chip key={m} on={m === meal} onClick={() => nav(`/pick/${date}/${m}${flow ? "?flow=1" : ""}`, { replace: true, state: loc.state })}>
              {m[0]!.toUpperCase() + m.slice(1)}
            </Chip>
          ))}
        </div>
      )}
      <div className={late && cookComes && date !== today ? "note" : "small muted when-line"}>{when}</div>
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
          <div className="not-cooking-row" role="group" aria-label={`Not cooking this ${meal}?`}>
            <span className="label">Not cooking?</span>
            <div className="chips">
              <Chip onClick={() => save("eating_out")}>Eating out</Chip>
              <Chip onClick={() => save("away")}>We're away</Chip>
              <Chip onClick={() => save("family_cooks")}>We'll cook</Chip>
              {row?.no_cooking && !approver && <Chip onClick={() => save(null)}>Undo no cooking</Chip>}
            </div>
          </div>
          {/* The plate so far floats big at the top. Tap a plate to take it off. */}
          <section className="pick-hero" aria-live="polite" aria-label="On the plate">
            {chosen.length ? (
              <>
                <div className={`plate-field${chosenDishes.slice(0, 4).length <= 1 ? " one" : ""}`}>
                  {chosenDishes.slice(0, 4).map((d, i) => (
                    <FloatPlate
                      key={d.key}
                      i={i}
                      dish={d}
                      size={heroSize}
                      onClick={() => setChosen((c) => c.filter((x) => x !== d.key))}
                      ariaLabel={`Take ${d.name} off`}
                      label={d.name}
                      sub={<>× Take off</>}
                      tone="mu"
                    />
                  ))}
                </div>
                {/* More than four: the rest as small chips, each takes its dish off. */}
                {chosen.length > 4 && (
                  <div className="picked">
                    {chosen.slice(4).map((k) => (
                      <button key={k} type="button" className="chip on-plate" onClick={() => setChosen(chosen.filter((x) => x !== k))} aria-label={`Take ${byKey.get(k)?.name ?? "this dish"} off`}>
                        {byKey.get(k)?.name ?? "…"} <span aria-hidden="true">×</span>
                      </button>
                    ))}
                  </div>
                )}
                {picker && !changedDishes ? (
                  <span className="who-line">
                    <span className="avs">
                      <i className={picker.me ? "me" : ""}>{picker.name[0]}</i>
                    </span>
                    {picker.me ? "You picked this" : `${picker.name} picked this`}
                  </span>
                ) : row?.suggested && !changedDishes ? (
                  <span className="who-line">Sorted's idea. Nobody has picked yet</span>
                ) : null}
              </>
            ) : (
              <>
                <FloatPlate dish={null} size={176} label="Nothing on the plate yet" />
                <p className="hl-sub empty-hint">{row?.no_cooking ? "Marked as no cooking. Picking a dish undoes that." : "Tap Roti, Rice or Dal, then pick a main below."}</p>
              </>
            )}
          </section>

          <div className="chips staples-row">
            {staples.map((d) => (
              <Chip key={d.key} on={chosen.includes(d.key)} onClick={() => toggle(d.key)}>
                {chosen.includes(d.key) ? "✓ " : "+ "}
                {STAPLE_LABEL[d.dish_id ?? ""] ?? d.name}
              </Chip>
            ))}
          </div>

          <input className="input search" placeholder="Search dishes or an ingredient (paneer, aloo…)" aria-label="Search dishes" value={search} onChange={(e) => setSearch(e.target.value)} />
          <section className="pick-sec">
            <div className="section-title">{search.trim() ? "Dishes" : `Dishes for ${meal}`}</div>
            {catalog.isLoading && <p className="muted">Loading dishes…</p>}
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
            {!catalog.isLoading && !shown.length && (
              <div className="card flat no-match">
                <p className="muted">No dish called “{search}” yet.</p>
                <button className="btn sm secondary" onClick={() => setAdding(true)}>
                  Add “{search}” as your own dish
                </button>
              </div>
            )}
          </section>
          <button className="btn secondary" onClick={() => setAdding(true)}>
            + Add your own dish
          </button>

          <Eating f={f} who={who} people={people} spice={spice} setSpice={setSpice} when={date === today ? "today" : dayLabel(date, today)} cook={cook} />

          <ErrorNote error={error} />
          <Dock>
            <button className="btn" disabled={busy || (!chosen.length && (!startKeys.length || Boolean(approver))) || Boolean(approver && !changedDishes)} onClick={() => save()}>
              {busy
                ? "Saving…"
                : approver
                  ? chosen.length && changedDishes
                    ? `Ask ${approver}`
                    : `Change a dish to ask ${approver}`
                  : chosen.length && flow && (flowNext || endsInApprove)
                    ? flowNext
                      ? `Next: ${dayName(date)} ${flowNext}`
                      : `Next: approve ${dayName(date)}`
                    : chosen.length
                      ? `Save ${mealName}`
                      : startKeys.length
                        ? "Clear this meal"
                        : "Pick a dish to save"}
            </button>
            {total && <div className="dock-hint">{total}</div>}
          </Dock>
        </>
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

type Spice = "mild" | "medium" | "hot";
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
 */
function useWho(f: HomeFacts, date: string, meal: Meal) {
  const refresh = useRefreshFacts();
  const [error, setError] = useState<string | null>(null);
  const [wish, setWish] = useState<Record<string, number>>({}); // "guest" -> how many; a member's id -> 1 out, 0 eating
  const wishRef = useRef(wish);
  const line = useRef<Promise<void>>(Promise.resolve());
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
        setError(friendlyError(e));
      }
      if (wishRef.current[key] === value) {
        const { [key]: _saved, ...rest } = wishRef.current;
        show(rest);
      }
    });
  };
  const notes = notesFor(f, date, meal).filter((n) => !(n.kind === "out" && n.member_id && n.member_id in wish) && !(n.kind === "guest" && n.member_id === me && "guest" in wish));
  for (const [key, value] of Object.entries(wish)) if (value > 0) notes.push({ id: `saving:${key}`, date, meal, kind: key === "guest" ? "guest" : "out", count: value, member_id: key === "guest" ? me : key, by: null });
  return { notes, set, error, saving: Object.keys(wish).length > 0 };
}

/** "Cooking for 4": tap a family member off for this meal, add guests, choose how spicy. */
function Eating({ f, who, people, spice, setSpice, when, cook }: { f: HomeFacts; who: ReturnType<typeof useWho>; people: number; spice: Spice | null; setSpice: (s: Spice) => void; when: string; cook: string }) {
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
          <Plate name={d.name} id={d.dish_id} size={132} ings={d.ingredients.map((x) => x.item_id ?? x.name)} />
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
        <input id="dn" className="input" placeholder="Nani's kadhi" value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="di">Main ingredients</label>
        <span className="small muted">Only what your cook should check. Skip salt, oil and everyday masalas.</span>
        {ings.length > 0 && (
          <div className="chips">
            {ings.map((x, i) => (
              <Chip key={i} onClick={() => setIngs(ings.filter((_, j) => j !== i))}>
                {x.name} ✕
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
              + {i.name}
            </Chip>
          ))}
          {q.trim() && !matches.some((m) => normalizeName(m.name) === normalizeName(q)) && (
            <Chip
              onClick={() => {
                setIngs([...ings, { item_id: null, name: q.trim() }]);
                setQ("");
              }}
            >
              + "{q.trim()}"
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
