// One dish in one meal: what it uses, leaving something out or adding something (this meal
// only, or always for this home), what the cook will be told, and after the meal, how it was.
// The dish leads with its picture: a table photo, or its stoneware plate with what goes into it.
import { Fragment, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { flash } from "../components/Flash";
import { Chip, ErrorNote, Top } from "../components/ui";
import { Plate as PlatePic } from "../components/Plate";
import { Dock, StackRow } from "../components/Cutout";
import { useCatalog, useFacts } from "../lib/data";
import { dayLabel, isLocked, ist, menuLine, normalizeName, peopleFor, pronouns, type FamilyDish, type HomeFacts, type Ingredient, type MealRow } from "../lib/engines";
import { goBack } from "../lib/back";
import { useOpening } from "../lib/motion";
import { useSession } from "../lib/session";
import { plateFor, rupees, useFood } from "../lib/food";
import { amountText, type Plate } from "../lib/engines";
import { RateDish, capital, cookOf, useRun } from "./common";
import { Sign } from "../components/Sign";

const keyOf = (i: { item_id: string | null; name: string }) => i.item_id ?? i.name.toLowerCase();
const ROLES = [
  ["main", "Main"],
  ["garnish", "To garnish"],
  ["masala", "Masalas and pastes"],
] as const;
const MADE = { less: "less than usual", same: "the usual amount", more: "more than usual" } as const;

export function Dish() {
  const { mealId, position } = useParams() as { mealId: string; position: string };
  const { householdId } = useSession();
  const f = useFacts(householdId).data;
  if (!f) return <div className="page" />;
  const m = f.meals.find((x) => x.id === mealId);
  const d = m?.dishes.find((x) => x.position === Number(position)) as FamilyDish | undefined;
  if (!m || !d) {
    return (
      <div className="page no-nav">
        <Top back title="Dish" />
        <div className="note">This dish is no longer in the plan.</div>
      </div>
    );
  }
  return <DishInner key={`${m.id}-${d.position}-${m.picked_at}`} f={f} m={m} d={d} />;
}

function DishInner({ f, m, d }: { f: HomeFacts; m: MealRow; d: FamilyDish }) {
  const nav = useNavigate();
  const now = new Date();
  const today = ist(now).date;
  const cook = cookOf(f);
  const base = d.base ?? d.ingredients;
  const baseKeys = new Set(base.map(keyOf));
  const startOut = base.filter((i) => !d.ingredients.some((x) => keyOf(x) === keyOf(i))).map(keyOf);
  const startAdded = d.ingredients.filter((i) => !baseKeys.has(keyOf(i)));
  useOpening(".dish-page", ".dish-float", ".stack-row > .ing-img");
  const [out, setOut] = useState<string[]>(startOut);
  const [added, setAdded] = useState<Ingredient[]>(startAdded);
  // A new change starts as "this meal only": a one-off never quietly becomes the home's rule.
  const startAlways = Boolean((startOut.length || startAdded.length) && !d.this_meal_only);
  const [always, setAlways] = useState(startAlways);
  const [q, setQ] = useState("");
  const catalog = useCatalog();
  const food = useFood(f.household.id).data;
  const { run, error, toast, busy } = useRun();
  const people = peopleFor(f, m);
  const dishWith = (o: string[], a: Ingredient[]) => ({ dish_id: d.dish_id, ingredients: [...base.filter((i) => !o.includes(keyOf(i))), ...a], left_out: base.filter((i) => o.includes(keyOf(i))) });
  const full = food ? plateFor(food, { dish_id: d.dish_id, ingredients: [...base, ...added], left_out: [] }, people) : null;
  const nowPlate = food ? plateFor(food, dishWith(out, added), people) : null;
  const wasPlate = food ? plateFor(food, dishWith(startOut, startAdded), people) : null;
  const amountOf = (i: Ingredient) => {
    const l = i.item_id ? full?.lines.find((x) => x.item_id === i.item_id) : null;
    return l ? amountText(l) : "";
  };
  const fats = (full?.lines ?? []).filter((l) => l.role === "masala" && food?.items.get(l.item_id)?.shelf === "oils" || ["butter", "ghee"].includes(l.item_id) && l.role === "masala");
  const fatsNames = new Set(fats.map((l) => l.name));
  // Salt, turmeric and the like: part of the dish, always at home, never checked or bought.
  const everyday = (d.dish_id ? catalog.data?.everyday?.[d.dish_id] ?? [] : []).filter((n) => !fatsNames.has(n));
  // Approved by someone else: only they can change it (the database checks this too).
  const approver = m.approved_by_id && m.approved_by_id !== f.me?.id && (f.members ?? []).some((x) => x.id === m.approved_by_id) ? capital(m.approved_by ?? "someone") : null;
  const started = isLocked(m, now) || Boolean(m.cooked_at);
  const locked = started || Boolean(approver);
  const changed = out.join() !== startOut.join() || added.map(keyOf).join() !== startAdded.map(keyOf).join() || always !== startAlways;
  const matches = useMemo(() => {
    const k = normalizeName(q);
    if (!k) return [];
    return (catalog.data?.items ?? []).filter((i) => normalizeName([i.name, ...i.names].join(" ")).includes(k) && !baseKeys.has(i.id) && !added.some((a) => a.item_id === i.id)).slice(0, 6);
  }, [q, catalog.data, added, baseKeys]);

  // What her menu will say with these changes.
  const preview: MealRow = { ...m, dishes: m.dishes.map((x) => (x.position === d.position ? { ...d, left_out: base.filter((i) => out.includes(keyOf(i))) } : x)) };
  const when = `${m.date === today ? "Today's" : `${dayLabel(m.date, today)}'s`} ${m.meal}`;

  const save = async () => {
    const ok = await run(
      "save_dish_change",
      {
        p_household: f.household.id,
        p_meal: m.id,
        p_position: d.position,
        p_dish_id: d.dish_id,
        p_home_dish_id: d.home_dish_id,
        p_left_out: out,
        p_added: added.map((a) => (a.item_id ? { item_id: a.item_id } : { name: a.name })),
        p_always: always,
      },
    );
    const sees = f.cook?.phone ? ` ${Cook} sees it.` : "";
    if (!ok) return;
    flash(always ? `Saved for every ${d.name.toLowerCase()} from now on.${sees}` : `Saved for ${when}.${sees}`);
    goBack(nav, "/week");
  };

  const people1 = people === 1 ? "person" : "people";
  const macro = (p: Plate) => `${p.kcal} kcal · ${Math.round(p.protein)} g protein · ${Math.round(p.carbs)} g carbs · ${Math.round(p.fat)} g fat`;
  const differs = changed && wasPlate && nowPlate && (wasPlate.kcal !== nowPlate.kcal || wasPlate.cost !== nowPlate.cost);
  const Cook = cook[0]!.toUpperCase() + cook.slice(1);

  return (
    <div className="page no-nav dish-page">
      <Top back />
      <div className="dish-float" aria-hidden="true">
        <PlatePic name={d.name} id={d.dish_id} size={250} />
      </div>

      <div className="dish-title">
        <span className="kicker">
          {when} · for {people} {people1}
          {m.picked_by ? ` · picked by ${m.picked_by}` : ""}
        </span>
        <h2>{d.name}</h2>
        {nowPlate && (
          <span className="macros">
            {macro(nowPlate)}
            <br />
            {nowPlate.cost != null ? `About ${rupees(nowPlate.cost)} a plate` : "A plate, one person"}
          </span>
        )}
        {differs && <span className="was">Was {macro(wasPlate!)}{wasPlate!.cost != null ? ` · about ${rupees(wasPlate!.cost)}` : ""}</span>}
      </div>

      {m.cooked_at && (
        <div className="card">
          <h3>How was it?</h3>
          <RateDish f={f} m={m} position={d.position} onRate={(r) => run("rate_dish", { p_meal: m.id, p_position: d.position, p_rating: r })} />
          {d.made && (
            <span className="line">
              {Cook} said {pronouns(f.cook?.gender).they} made {MADE[d.made]}.
            </span>
          )}
          <span className="small muted">Only “Loved it” reaches {cook}, as a count. Dislikes stay at home and shape what Sorted suggests.</span>
        </div>
      )}

      <div className="section-title">What it uses</div>
      {!locked && base.length > 0 && <span className="small muted stack-hint">Tap Leave out on anything you don't want.</span>}
      <div className="stack-list">
        {ROLES.map(([role, title]) => {
          const group = base.filter((i) => (i.role ?? "main") === role);
          if (!group.length) return null;
          return (
            <Fragment key={role}>
              {role !== "main" && <div className="section-title">{title}</div>}
              {group.map((i) => {
                const isOut = out.includes(keyOf(i));
                return (
                  <StackRow
                    key={keyOf(i)}
                    id={i.item_id}
                    name={i.name}
                    out={isOut}
                    amt={isOut ? "Left out" : amountOf(i)}
                    side={
                      !locked && (
                        <button className={`mini${isOut ? " back-in" : ""}`} onClick={() => setOut(isOut ? out.filter((k) => k !== keyOf(i)) : [...out, keyOf(i)])}>
                          {isOut ? "Add back" : "Leave out"}
                        </button>
                      )
                    }
                  />
                );
              })}
            </Fragment>
          );
        })}
        {added.map((i) => (
          <StackRow
            key={keyOf(i)}
            id={i.item_id}
            name={i.name}
            amt={amountOf(i) ? `${amountOf(i)} · added` : "Added by you"}
            side={
              !locked && (
                <button className="mini" onClick={() => setAdded(added.filter((a) => keyOf(a) !== keyOf(i)))}>
                  Remove
                </button>
              )
            }
          />
        ))}
        {fats.map((l) => (
          <StackRow key={l.item_id} id={l.item_id} name={l.name} amt={`${amountText(l)} · in the tadka`} />
        ))}
        {everyday.length > 0 && (
          <p className="everyday-line">
            <span className="muted">Always at home: </span>
            {everyday.join(", ")}
          </p>
        )}
        {!base.length && !added.length && <p className="muted small">No ingredient list for this dish yet. Add the main things below, so {cook} knows what to check.</p>}
        {!locked && (
          <div className="add-ing">
            <input id="add-ing" className="input search" placeholder="Add an ingredient" aria-label="Add an ingredient" value={q} onChange={(e) => setQ(e.target.value)} />
            {(matches.length > 0 || q.trim()) && (
              <div className="chips">
                {matches.map((i) => (
                  <Chip
                    key={i.id}
                    onClick={() => {
                      setAdded([...added, { item_id: i.id, name: i.name, names: i.names }]);
                      setQ("");
                    }}
                  >
                    <Sign of="plus" text /> {i.name}
                  </Chip>
                ))}
                {q.trim() && !matches.some((x) => normalizeName(x.name) === normalizeName(q)) && (
                  <Chip
                    onClick={() => {
                      setAdded([...added, { item_id: null, name: q.trim(), names: [] }]);
                      setQ("");
                    }}
                  >
                    <Sign of="plus" text /> "{q.trim()}"
                  </Chip>
                )}
              </div>
            )}
          </div>
        )}
      </div>
      <span className="small muted foot">
        Amounts for {people} {people1}, from {d.dish_id ? "Sorted's recipe" : "your list"}. Salt and everyday masalas are never on the shopping list. Estimates use India's food tables (IFCT 2017) and {nowPlate?.lines.some((l) => l.zeptoPrice) ? "your Zepto prices where known" : "typical city prices"}
        {!d.dish_id ? "; your own dish, so amounts are a guess" : ""}.{nowPlate?.unknown.length ? ` Not counted: ${nowPlate.unknown.join(", ")}.` : ""}
      </span>

      {approver && !started ? (
        <>
          <div className="note">{approver} approved this meal, so only {approver} can change it.</div>
          <Dock>
            <Link className="btn" to={`/pick/${m.date}/${m.meal}`}>
              Ask {approver} for a change
            </Link>
          </Dock>
        </>
      ) : locked ? (
        <div className="note">{m.cooked_at ? "This meal is cooked." : `${Cook} has started cooking. This dish can't be changed now.`}</div>
      ) : changed ? (
        <>
          <div className="card">
            <span className="label">Keep this change for</span>
            <div className="row two">
              <button className={`choice${!always ? " on" : ""}`} onClick={() => setAlways(false)}>
                {when} only
              </button>
              <button className={`choice${always ? " on" : ""}`} onClick={() => setAlways(true)}>
                Every time, at {f.household.name}
              </button>
            </div>
          </div>
          <div className="script">
            <span className="small muted">{Cook}'s menu will say:</span>
            <br />“{menuLine(f, preview)}”
          </div>
          <ErrorNote error={error} />
          <Dock>
            <button className="btn" disabled={busy} onClick={save}>
              {busy ? "Saving…" : f.cook?.phone ? `Save, ${cook} sees it` : "Save the change"}
            </button>
            <button
              className="btn ghost"
              onClick={() => {
                setOut(startOut);
                setAdded(startAdded);
                setAlways(startAlways);
              }}
            >
              Undo my changes
            </button>
          </Dock>
        </>
      ) : (
        <>
          <ErrorNote error={error} />
          <Dock>
            <Link className="btn secondary" to={`/pick/${m.date}/${m.meal}`}>
              Change the whole {m.meal}
            </Link>
          </Dock>
        </>
      )}
      {toast.node}
    </div>
  );
}
