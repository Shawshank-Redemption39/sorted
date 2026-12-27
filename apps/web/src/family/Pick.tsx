import { useEffect, useMemo, useRef, useState } from "react";
import { Navigate, useLocation, useNavigate, useParams } from "react-router-dom";
import { Chip, ErrorNote, Icon, Sheet, Top } from "../components/ui";
import { flash } from "../components/Flash";
import { rpc, useCatalog, useFacts, useHomeDishes, useRefreshFacts, type CatalogItem, type DishOption } from "../lib/data";
import { addDays, checkDeadline, dayLabel, dayName, homeSummary, ist, isCookDay, isLocked, mealsOfDay, needsApproval, normalizeName, planDays, pronouns, shortDay, whenLabel, type HomeFacts, type Meal, type NoCooking } from "../lib/engines";
import { useSession } from "../lib/session";
import { askWords, capital, isNotAgain, myAsk } from "./common";
import { Plate } from "../components/Plate";
import { CALENDAR_DAYS, Eating, useWho, type Spice } from "./Eating";
import { plateFor, rupees, useFood } from "../lib/food";
import { useTrail } from "../lib/back";
import { friendlyError } from "../lib/supabase";
import { Sign } from "../components/Sign";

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
  const { householdId } = useSession();
  const f = useFacts(householdId).data;
  if (!f) return null;
  const s = homeSummary(f, new Date());
  const soon = s.soon.find((d) => d.cards.some((c) => c.state === "not_picked"));
  const day = soon ?? s.next;
  const meal = day.cards.find((c) => c.state === "not_picked")?.meal.meal ?? day.cards[0]?.meal.meal ?? "lunch";
  return <Navigate to={`/pick/${day.date}/${meal}`} replace />;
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
  // From "Pick {Day}'s food" in Meals: lunch, then dinner, then "Approve {Day}?". Picking never approves.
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
  // The day being picked is in sight, however far ahead it is.
  const dayRow = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = dayRow.current;
    const on = row?.querySelector<HTMLElement>(".on");
    if (row && on) row.scrollLeft = on.offsetLeft - row.offsetLeft - (row.clientWidth - on.clientWidth) / 2;
  }, []);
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
    return list.slice(0, q ? 60 : 200);
  }, [all, search, meal]);

  const who = useWho(f, date, meal);
  const notes = who.notes;
  // The database works this out once the meal exists; before that, or while a tap is still being saved, the same sum here.
  const people = (who.saving ? undefined : row?.people) ?? Math.max(1, f.household.eaters - notes.filter((n) => n.kind === "out").length + notes.filter((n) => n.kind === "guest").reduce((n, x) => n + x.count, 0));
  /** "For 4 · about ₹180 · 480 kcal a plate", only when Sorted has the numbers for this dish. */
  const facts = (d: DishOption) => {
    if (!food) return null;
    const p = plateFor(food, { dish_id: d.dish_id, ingredients: d.ingredients }, people);
    if (!p.kcal) return null;
    return `For ${people}${p.cost != null ? ` · about ${rupees(p.cost * people)}` : ""} · ${p.kcal} kcal a plate`;
  };
  const total = (() => {
    if (!food || !chosen.length) return null;
    const plates = chosen.map((k) => byKey.get(k)).filter((d): d is DishOption => Boolean(d)).map((d) => plateFor(food, { dish_id: d.dish_id, ingredients: d.ingredients }, people));
    const kcal = plates.reduce((n, p) => n + p.kcal, 0);
    const cost = plates.every((p) => p.cost != null) ? plates.reduce((n, p) => n + (p.cost ?? 0), 0) * people : null;
    return `${chosen.length} ${chosen.length === 1 ? "dish" : "dishes"} for ${people}${cost != null ? ` · about ${rupees(cost)}` : ""}${kcal ? ` · ${kcal} kcal a plate` : ""}`;
  })();
  const toggle = (k: string) => setChosen((c) => (c.includes(k) ? c.filter((x) => x !== k) : [...c, k]));
  const staples = useMemo(() => STAPLES.map((id) => byKey.get(`d:${id}`)).filter((d): d is DishOption => Boolean(d && d.meals.includes(meal))), [byKey, meal]);

  const locked = row ? isLocked(row, now) || Boolean(row.cooked_at) : false;
  const deadline = f.schedule ? checkDeadline(date, f.schedule) : null;
  const cookComes = f.schedule ? isCookDay(date, f.schedule) : false;
  const late = !deadline || deadline <= now;
  const when = !cookComes
    ? `${cook} isn't coming ${date === today ? "today" : `on ${dayLabel(date, today)}`}. You'll check the ingredients yourself.`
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

  /** After a save: the next step of the same job, or back to where it was started (that place in Meals). */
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

  const days = Array.from({ length: CALENDAR_DAYS }, (_, i) => addDays(today, i));
  return (
    <div className="page">
      <Top back title="Pick food" />
      <div className="days" ref={dayRow}>
        {days.map((d) => {
          const offDay = f.schedule && !isCookDay(d, f.schedule);
          return (
            <button key={d} className={`day${d === date ? " on" : ""}${offDay ? " off" : ""}`} onClick={() => nav(`/pick/${d}/${meal}`, { replace: true, state: loc.state })}>
              <div className="d">{d === today ? "Today" : shortDay(d)}</div>
              <div className="n">{Number(d.slice(8))}</div>
            </button>
          );
        })}
      </div>
      <div className="chips">
        {meals.map((m) => (
          <Chip key={m} on={m === meal} onClick={() => nav(`/pick/${date}/${m}`, { replace: true, state: loc.state })}>
            {m[0]!.toUpperCase() + m.slice(1)}
          </Chip>
        ))}
      </div>
      <div className={late && cookComes && date !== today ? "note" : "small muted"}>{when}</div>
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
          <div className="card not-cooking">
            <span className="label">Not cooking this {meal}?</span>
            <div className="chips">
              <Chip onClick={() => save("eating_out")}>Eating out</Chip>
              <Chip onClick={() => save("away")}>We're away</Chip>
              <Chip onClick={() => save("family_cooks")}>We'll cook</Chip>
              {row?.no_cooking && !approver && <Chip onClick={() => save(null)}>Undo no cooking</Chip>}
            </div>
          </div>

          <Eating f={f} who={who} people={people} spice={spice} setSpice={setSpice} when={date === today ? "today" : dayLabel(date, today)} cook={cook} />
          <div className="card staples">
            <span className="label">Everyday staples, one tap</span>
            <div className="chips">
              {staples.map((d) => (
                <Chip key={d.key} on={chosen.includes(d.key)} onClick={() => toggle(d.key)}>
                  <Sign of={chosen.includes(d.key) ? "tick" : "plus"} text />{" "}
                  {STAPLE_LABEL[d.dish_id ?? ""] ?? d.name}
                </Chip>
              ))}
            </div>
          </div>

          <div className="card">
            <div className="row between">
              <h3>
                {dayLabel(date, today)} {meal}
              </h3>
              <span className="small muted">{people} people</span>
            </div>
            {chosen.length ? (
              <div className="picked">
                {chosen.map((k) => (
                  <Chip key={k} on={false} onClick={() => setChosen(chosen.filter((x) => x !== k))}>
                    {byKey.get(k)?.name ?? "…"} <Sign of="cross" text says="remove" />
                  </Chip>
                ))}
              </div>
            ) : (
              <p className="muted small">Add roti, rice or dal above, then pick a main below.</p>
            )}
            {row?.no_cooking && <p className="small muted">Marked as no cooking. Picking a dish undoes that.</p>}
          </div>

          <input className="input" placeholder="Search dishes or an ingredient (paneer, aloo…)" value={search} onChange={(e) => setSearch(e.target.value)} />
          <button className="btn sm secondary" onClick={() => setAdding(true)}>
            <span>
              <Sign of="plus" text /> Add your own dish
            </span>
          </button>
          <div className="stack">
            {catalog.isLoading && <p className="muted">Loading dishes…</p>}
            {!catalog.isLoading && search.trim() && !shown.length && <p className="muted small">Nothing matches "{search.trim()}". Try another word, or add your own dish above.</p>}
            {shown.map((d) => (
              <DishRow key={d.key} d={d} facts={facts(d)} notAgain={isNotAgain(f, d)} on={chosen.includes(d.key)} onClick={() => toggle(d.key)} />
            ))}
          </div>
          {total && <div className="bar-space" />}
          <div className="bottom-bar">
            <ErrorNote error={error} />
            {total && <div className="bar-sum">{total}</div>}
            <button className="btn" disabled={busy || (!chosen.length && (!startKeys.length || Boolean(approver)))} onClick={() => save()}>
              {busy
                ? "Saving…"
                : approver && chosen.length
                  ? `Ask ${approver}`
                  : chosen.length && flow && (flowNext || endsInApprove)
                    ? flowNext
                      ? `Next: ${dayName(date)} ${flowNext}`
                      : `Next: approve ${dayName(date)}`
                    : chosen.length
                      ? `Save ${date === today ? "today's" : dayLabel(date, today)} ${meal}`
                      : startKeys.length && !approver
                        ? "Clear this meal"
                        : "Pick a dish to save"}
            </button>
          </div>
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

function DishRow({ d, on, notAgain, facts, onClick }: { d: DishOption; on: boolean; notAgain?: boolean; facts: string | null; onClick: () => void }) {
  return (
    <button className={`dish card-dish${on ? " on" : ""}`} aria-pressed={on} onClick={onClick}>
      <Plate name={d.name} size={48} />
      <span className="grow stack tight">
        <span className="name">{d.name}</span>
        {d.own && <span className="why">Your own dish</span>}
        {notAgain && <span className="why warn">Someone said “not again”</span>}
        {facts && <span className="facts">{facts}</span>}
        <span className="ings">{d.ingredients.length ? d.ingredients.map((i) => i.name.replace(/ \(.*\)$/, "")).join(", ") : "No ingredient list"}</span>
      </span>
      <span className="tick round">{on && <Icon name="check" />}</span>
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
