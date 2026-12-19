import { useMemo, useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router-dom";
import { Chip, ErrorNote, Icon, Sheet, Top } from "../components/ui";
import { rpc, useCatalog, useFacts, useHomeDishes, useRefreshFacts, type CatalogItem, type DishOption } from "../lib/data";
import { addDays, checkDeadline, dayLabel, homeSummary, ist, isCookDay, isLocked, mealsOfDay, normalizeName, pronouns, shortDay, whenLabel, type HomeFacts, type Meal, type NoCooking } from "../lib/engines";
import { useSession } from "../lib/session";
import { FamilyNav, isNotAgain } from "./common";
import { friendlyError } from "../lib/supabase";

/** Everyday sides a family adds to most meals, so nobody has to search for "steamed rice". */
const STAPLES = ["roti", "plain_rice", "dal_tadka", "jeera_rice", "raita", "green_salad"];
const STAPLE_LABEL: Record<string, string> = { roti: "Roti", plain_rice: "Rice", dal_tadka: "Dal", jeera_rice: "Jeera rice", raita: "Raita", green_salad: "Salad" };
/** Everyday words people type for the staples. */
const ALIASES: Record<string, string> = { chawal: "steamed rice", chaawal: "steamed rice", rice: "rice", chapati: "roti", chapatti: "roti", phulka: "roti", fulka: "roti", daal: "dal", dahi: "raita" };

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
  if (!f) return null;
  return <PickInner key={`${date}-${meal}`} f={f} date={date} meal={meal} />;
}

function PickInner({ f, date, meal }: { f: HomeFacts; date: string; meal: Meal }) {
  const nav = useNavigate();
  const refresh = useRefreshFacts();
  const catalog = useCatalog();
  const own = useHomeDishes(f.household.id);
  const now = new Date();
  const today = ist(now).date;
  const row = mealsOfDay(f, date).find((m) => m.meal === meal);
  const startKeys = (row?.dishes ?? []).map((d) => (d.home_dish_id ? `h:${d.home_dish_id}` : `d:${d.dish_id}`));
  const [chosen, setChosen] = useState<string[]>(startKeys);
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cook = f.cook?.name ?? "Your cook";
  const p = pronouns(f.cook?.gender);
  const meals: Meal[] = f.schedule?.meals.length ? f.schedule.meals : ["lunch", "dinner"];

  const all = useMemo(() => [...(own.data ?? []), ...(catalog.data?.dishes ?? [])], [own.data, catalog.data]);
  const byKey = useMemo(() => new Map(all.map((d) => [d.key, d])), [all]);
  const shown = useMemo(() => {
    const q = normalizeName(ALIASES[normalizeName(search)] ?? search);
    const list = q ? all.filter((d) => normalizeName(`${d.name} ${d.hi ?? ""} ${d.ingredients.map((i) => [i.name, ...i.names].join(" ")).join(" ")}`).includes(q)) : all.filter((d) => d.own || d.meals.includes(meal));
    return list.slice(0, q ? 60 : 200);
  }, [all, search, meal]);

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

  async function save(noCooking?: NoCooking | null) {
    setBusy(true);
    setError(null);
    try {
      if (noCooking !== undefined) await rpc("set_no_cooking", { p_household: f.household.id, p_date: date, p_meal: meal, p_reason: noCooking });
      else {
        const dishes = chosen.map((k) => byKey.get(k)).filter(Boolean).map((d) => (d!.home_dish_id ? { home_dish_id: d!.home_dish_id } : { dish_id: d!.dish_id }));
        await rpc("plan_meal", { p_household: f.household.id, p_date: date, p_meal: meal, p_dishes: dishes });
      }
      await refresh();
      const next = mealsOfDay(f, date).find((m) => m.meal !== meal && !m.dishes.length && !m.no_cooking && meals.indexOf(m.meal) > meals.indexOf(meal));
      nav(next ? `/pick/${date}/${next.meal}` : late && cookComes && date !== today ? `/check/${date}` : "/", { replace: true });
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  const days = Array.from({ length: 9 }, (_, i) => addDays(today, i));
  return (
    <div className="page">
      <Top title="Pick food" />
      <div className="days">
        {days.map((d) => {
          const offDay = f.schedule && !isCookDay(d, f.schedule);
          return (
            <button key={d} className={`day${d === date ? " on" : ""}${offDay ? " off" : ""}`} onClick={() => nav(`/pick/${d}/${meal}`, { replace: true })}>
              <div className="d">{d === today ? "Today" : shortDay(d)}</div>
              <div className="n">{Number(d.slice(8))}</div>
            </button>
          );
        })}
      </div>
      <div className="chips">
        {meals.map((m) => (
          <Chip key={m} on={m === meal} onClick={() => nav(`/pick/${date}/${m}`, { replace: true })}>
            {m[0]!.toUpperCase() + m.slice(1)}
          </Chip>
        ))}
      </div>
      <div className={late && cookComes && date !== today ? "note" : "small muted"}>{when}</div>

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
              {row?.no_cooking && <Chip onClick={() => save(null)}>Undo no cooking</Chip>}
            </div>
          </div>

          <div className="card staples">
            <span className="label">Everyday staples, one tap</span>
            <div className="chips">
              {staples.map((d) => (
                <Chip key={d.key} on={chosen.includes(d.key)} onClick={() => toggle(d.key)}>
                  {chosen.includes(d.key) ? "✓ " : "+ "}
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
              <span className="small muted">{row?.people ?? f.household.eaters} people</span>
            </div>
            {chosen.length ? (
              <div className="picked">
                {chosen.map((k) => (
                  <Chip key={k} on={false} onClick={() => setChosen(chosen.filter((x) => x !== k))}>
                    {byKey.get(k)?.name ?? "…"} ✕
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
            + Add your own dish
          </button>
          <div className="stack">
            {catalog.isLoading && <p className="muted">Loading dishes…</p>}
            {shown.map((d) => (
              <DishRow key={d.key} d={d} notAgain={isNotAgain(f, d)} on={chosen.includes(d.key)} onClick={() => toggle(d.key)} />
            ))}
          </div>
          <ErrorNote error={error} />
          <div className="bottom-bar" style={{ bottom: "calc(84px + env(safe-area-inset-bottom))" }}>
            <button className="btn" disabled={busy || (!chosen.length && !startKeys.length)} onClick={() => save()}>
              {busy ? "Saving…" : chosen.length ? `Save ${dayLabel(date, today)} ${meal}` : "Clear this meal"}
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
      <FamilyNav />
    </div>
  );
}

function DishRow({ d, on, notAgain, onClick }: { d: DishOption; on: boolean; notAgain?: boolean; onClick: () => void }) {
  return (
    <button className={`dish${on ? " on" : ""}`} onClick={onClick}>
      <span className="tick">{on && <Icon name="check" />}</span>
      <span className="grow stack tight">
        <span className="name">
          {d.name}
          {d.own && <span className="small muted"> · yours</span>}
          {notAgain && <span className="small muted"> · someone said “not again”</span>}
        </span>
        <span className="ings">{d.ingredients.length ? d.ingredients.map((i) => i.name.replace(/ \(.*\)$/, "")).join(", ") : "No ingredient list"}</span>
      </span>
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
