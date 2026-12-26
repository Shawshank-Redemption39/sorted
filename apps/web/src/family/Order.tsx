// One meal, and what it is missing. One button: it saves the meal, says yes to it, and puts what is
// missing in the Zepto cart, then opens Zepto's bill. Tap a thing that is already in the kitchen to
// leave it out. Nothing is paid here: that is a hold on the next screen.
import { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { flash } from "../components/Flash";
import { ErrorNote, Spinner, Top } from "../components/ui";
import { Ing } from "../components/Plate";
import { Dock, MealPlate, StackRow } from "../components/Cutout";
import { factsQuery, rpc, useCatalog, useFacts, useHomeDishes, useKitchen, useRefreshFacts, type DishOption } from "../lib/data";
import { capital, isNotAgain } from "./common";
import { cookCanCheck, ingredientAmount, ingredientsOf, isCookDay, isLocked, itemKey, listWords, mealsOfDay, mealWhat, neededBy, needLines, peopleFor, type HomeFacts, type Ingredient, type Meal } from "../lib/engines";
import { plateFor, useFood } from "../lib/food";
import { useTrail } from "../lib/back";
import { carryPlate, pour, useOpening } from "../lib/motion";
import { useSession } from "../lib/session";
import { friendlyError } from "../lib/supabase";
import { useZepto, zeptoTap, useRefreshZepto } from "../lib/zepto";
import { useQueryClient } from "@tanstack/react-query";
import { ZeptoBag } from "./ZeptoBag";
import "./today.css";

export function Order() {
  const { date, meal } = useParams() as { date: string; meal: Meal };
  const [params] = useSearchParams();
  const { householdId } = useSession();
  const f = useFacts(householdId).data;
  const keys = params.get("d")?.split(",").filter(Boolean);
  if (!f) return <div className="page" />;
  return (
    <div className="page no-nav today today-order">
      <Top
        back
        right={
          <Link className="date-chip" to={`/find/${date}/${meal}`}>
            Other dishes
          </Link>
        }
      />
      <OrderBody f={f} date={date} meal={meal} keys={keys} />
    </div>
  );
}

/** The plate opens and what it needs comes out (its own piece, so it runs when there is a dish to open). */
function DishOpens() {
  useOpening(".order-body", ".order-head .meal-plate", ".stack-row > .ing-img, .at-home .ing-img");
  return null;
}

const say = (i: Ingredient) => i.name.toLowerCase();
const plain = (n: string) => capital(n.replace(/ \(.*\)$/, ""));

export function OrderBody({ f, date, meal, keys }: { f: HomeFacts; date: string; meal: Meal; keys?: string[] }) {
  const catalog = useCatalog().data;
  const own = useHomeDishes(f.household.id).data;
  const food = useFood(f.household.id).data;
  const kitchen = useKitchen(f.household.id, true).data;
  const z = useZepto(f.household.id).data;
  const refresh = useRefreshFacts();
  const refreshZepto = useRefreshZepto();
  const qc = useQueryClient();
  const nav = useNavigate();
  const trail = useTrail();
  const [flip, setFlip] = useState<string[]>([]); // things tapped over to the other side
  const [open, setOpen] = useState(false); // what's at home, shown only when asked for
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const now = new Date();
  const row = mealsOfDay(f, date).find((m) => m.meal === meal)!;
  if (!row) return null;
  const planned = row.dishes.map((d) => (d.home_dish_id ? `h:${d.home_dish_id}` : `d:${d.dish_id}`));
  const byKey = new Map([...(own ?? []), ...(catalog?.dishes ?? [])].map((d) => [d.key, d]));
  const changed = Boolean(keys?.length && [...keys].sort().join() !== [...planned].sort().join());
  if (changed && !catalog) return <Spinner />;
  // The plan's own dishes carry what this home leaves out or adds; a new pick comes from the catalog.
  const dishes = changed ? keys!.map((k) => byKey.get(k)).filter((d): d is DishOption => Boolean(d)) : row.dishes;
  if (!dishes.length) return null;
  const people = peopleFor(f, row);
  const what = mealWhat(date, meal, now);
  const cook = capital(f.cook?.name ?? "your cook");
  const lines = needLines(f, changed ? { ...row, checked_at: null } : row, ingredientsOf(dishes), now, kitchen);
  const flipped = (k: string) => flip.includes(k);
  const toggle = (k: string) => setFlip((x) => (x.includes(k) ? x.filter((y) => y !== k) : [...x, k]));
  const need = lines.filter((l) => (l.where === "need") !== flipped(l.key) && l.where !== "cart");
  const home = lines.filter((l) => (l.where === "home") !== flipped(l.key) && l.where !== "cart");
  const cart = lines.filter((l) => l.where === "cart");
  const kcal = food ? dishes.reduce((n, d) => n + plateFor(food, d, people).kcal, 0) : 0;
  const amount = (i: Ingredient) => {
    const d = dishes.find((x) => x.ingredients.some((y) => itemKey(y) === itemKey(i)));
    const a = ingredientAmount(i, people, say, d?.dish_id);
    return a ? `About ${a.replace(new RegExp(` ${say(i).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`), "")}` : undefined;
  };
  const linked = Boolean(z?.connected && !z.needs_signin && z.has_address);
  const approver = row.approved_by_id && row.approved_by_id !== f.me?.id && (f.members ?? []).some((m) => m.id === row.approved_by_id) ? capital(row.approved_by ?? "someone") : null;
  const locked = isLocked(row, now) || Boolean(row.cooked_at);
  const warn = dishes.some((d) => isNotAgain(f, d));

  async function go() {
    setError(null);
    setBusy("Saving…");
    // What is missing flies into the bag while it is saved and found; it drains away again if it doesn't work out.
    const bag = linked && need.length && !(changed && approver) ? pour(document.querySelector(".today"), "Finding it on Zepto…", (size) => <ZeptoBag size={size} flying />) : null;
    let toBill = false;
    const p = { p_household: f.household.id, p_date: date };
    try {
      if (changed) {
        const list = dishes.map((d) => (d.home_dish_id ? { home_dish_id: d.home_dish_id } : { dish_id: d.dish_id }));
        if (approver) {
          // Someone else said yes to this meal: they are asked, and nothing is bought until they answer.
          await rpc("ask_meal_change", { ...p, p_meal: meal, p_dishes: list, p_no_cooking: null });
          await refresh();
          flash(`Asked ${approver}. It changes once ${approver} says yes.`);
          return trail.finish();
        }
        await rpc("plan_meal", { ...p, p_meal: meal, p_dishes: list });
      }
      // This tap is the yes. The day's other meal is left alone while it is only Sorted's idea.
      const others = mealsOfDay(f, date).filter((m) => m.meal !== meal);
      const alone = others.some((m) => m.suggested && !m.no_cooking);
      if (!alone && !row.approved_by_id) await rpc("confirm_day", p);
      const by = f.schedule && isCookDay(date, f.schedule) ? neededBy(date, f.schedule).toISOString() : null;
      const add = need.filter((l) => !l.row).map((l) => ({ item_id: l.item.item_id, name: l.item.name, for_meals: [meal] }));
      const pickedToo = others.every((m) => m.no_cooking || !m.dishes.length || !m.suggested);
      // The cook won't be by before then, so what was tapped here is the kitchen check.
      if (!cookCanCheck(f, date, now) && pickedToo) await rpc("family_check", { ...p, p_missing: add.map((x) => ({ ...x, status: "out" })), p_needed_by: by });
      else if (add.length) await rpc("add_for_day", { ...p, p_items: add, p_needed_by: by });
      // Things on the list that turned out to be in the kitchen.
      for (const l of home) if (l.row) await rpc("mark_bought", { p_row: l.row.id });
      const asked = need.filter((l) => l.row?.waiting).map((l) => l.row!.id);
      if (asked.length) await rpc("approve_cook_items", { p_household: f.household.id, p_rows: asked });
      await refresh();
      if (!need.length) {
        flash(`${capital(what)} is sorted.`);
        carryPlate();
        return trail.finish();
      }
      if (!linked) {
        flash(`${need.length} on your list for ${what}`);
        return trail.swapTo("/groceries");
      }
      setBusy("Finding it on Zepto…");
      const fresh = await qc.fetchQuery({ ...factsQuery(f.household.id), staleTime: 0 });
      const want = new Set(need.map((l) => l.key));
      const rows = fresh.list.filter((r) => !r.bought_at && !r.in_cart && !r.ordered && want.has(itemKey(r))).map((r) => r.id);
      const r = await zeptoTap<{ added: number; not_found: string[] }>(f.household.id, "build", { rows });
      await refreshZepto();
      if (!r.ok) return setError(r.error);
      if (r.not_found.length) flash(`Zepto doesn't have ${listWords(r.not_found.map((n) => n.toLowerCase()))} right now. Still on your list.`);
      if (!r.added && !cart.length) return trail.finish();
      await bag?.poured;
      toBill = true;
      if (trail.next.steps > 2 || keys) trail.swapTo("/zepto?bill");
      else nav("/zepto?bill");
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      if (!toBill) bag?.undo();
      else setTimeout(() => bag?.undo(), 8000); // nothing to do once the bill's own bag has taken over
      setBusy(null);
    }
  }

  const [main, ...sides] = dishes;
  return (
    <div className="order-body">
      <DishOpens />
      <div className="order-head">
        <MealPlate dishes={dishes} size={216} />
        <h1 className="hl-big">{main!.name}</h1>
        <p className="hl-sub">
          {sides.length > 0 && `With ${listWords(sides.map((d) => d.name.toLowerCase()))}. `}
          {capital(what)} for {people}
          {kcal ? ` · ${kcal} kcal each` : ""}
        </p>
        {warn && <p className="hl-sub warn">Someone at home said “not again” to this.</p>}
      </div>
      {locked ? (
        <p className="note">{cook} has already started cooking, so this meal can't be changed now.</p>
      ) : (
        <>
          {need.length > 0 && (
            <section className="order-sec" aria-label="To buy" data-buy>
              <div className="section-title">To buy</div>
              <div className="stack-list">
                {need.map((l) => (
                  <StackRow
                    key={l.key}
                    id={l.item.item_id}
                    name={plain(l.item.name)}
                    amt={l.row?.waiting ? `${cook} asked for it` : amount(l.item)}
                    side={
                      <button className="mini" onClick={() => toggle(l.key)} aria-label={`${plain(l.item.name)} is at home`}>
                        Have it
                      </button>
                    }
                  />
                ))}
              </div>
            </section>
          )}
          {cart.length > 0 && (
            <section className="order-sec" aria-label="On Zepto">
              <div className="section-title">In the bag already</div>
              <div className="home-row">
                {cart.map((l) => (
                  <span key={l.key} className="home-ing">
                    <Ing id={l.item.item_id} name={l.item.name} size={56} />
                    {plain(l.item.name)}
                  </span>
                ))}
              </div>
            </section>
          )}
          {home.length > 0 && (
            <section className="order-sec" aria-label="At home">
              <button className="at-home" aria-expanded={open} onClick={() => setOpen(!open)}>
                <span className="pile" aria-hidden="true">
                  {home.slice(0, 3).map((l) => (
                    <Ing key={l.key} id={l.item.item_id} name={l.item.name} size={44} />
                  ))}
                </span>
                <span className="grow">
                  <b>{need.length ? `${home.length} ${home.length === 1 ? "thing" : "things"} at home` : "Everything is at home"}</b>
                  <small>{open ? "Tap what has run out" : "Something ran out?"}</small>
                </span>
                <span className={`chev${open ? " up" : ""}`} aria-hidden="true" />
              </button>
              {open && (
                <div className="home-row">
                  {home.map((l) => (
                    <button key={l.key} className="home-ing" onClick={() => toggle(l.key)} aria-label={`${plain(l.item.name)} ran out: buy it`}>
                      <Ing id={l.item.item_id} name={l.item.name} size={56} />
                      {plain(l.item.name)}
                    </button>
                  ))}
                </div>
              )}
            </section>
          )}
          <Dock>
            <ErrorNote error={error} />
            <button className="btn" disabled={busy !== null || !z} onClick={go}>
              {busy ?? (changed && approver ? `Ask ${approver}` : need.length ? `${linked ? "Order" : "Buy"} ${need.length === 1 ? plain(need[0]!.item.name).toLowerCase() : `${need.length} things`}` : cart.length && linked ? "See the bill" : "Looks good")}
            </button>
            {need.length > 0 && linked && !(changed && approver) && <span className="dock-hint">You see the price before you pay</span>}
          </Dock>
        </>
      )}
    </div>
  );
}
