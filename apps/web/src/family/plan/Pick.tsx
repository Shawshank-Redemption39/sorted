// Pick meals: suggestions from what is in the kitchen, things to use soon first.
// Tap the dishes you want, adjust who is eating, and send it to the cook.
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ErrorNote, Spinner, Stepper, Top } from "../../components/ui";
import { rpc, useInvalidate, usePeople } from "../../lib/data";
import { isStaple, suggestMeals, toBuyFor, type Suggestion } from "../../lib/engines";
import { todayIST } from "../../lib/kitchen";
import { AVOID_LABEL, MEAL_LABEL, cutoffText, mealAt, shortDay, useMealsAndCook, usePlanningFacts, youtube, type Meal } from "../../lib/planning";
import { useSession } from "../../lib/session";
import { friendlyError, supabase } from "../../lib/supabase";

export function Pick() {
  const { date = todayIST(), meal = "dinner" } = useParams();
  const m = meal as Meal;
  const { home, active } = useSession();
  const nav = useNavigate();
  const facts = usePlanningFacts(home?.id);
  const people = usePeople(home?.id);
  const { cookFor } = useMealsAndCook(home?.id);
  const invalidate = useInvalidate();
  const now = useMemo(() => new Date(), []);

  const [batches, setBatches] = useState<Suggestion[][]>([]);
  const [picked, setPicked] = useState<string[]>([]); // recipe ids, in the order tapped
  const [out, setOut] = useState<string[]>([]); // member ids not eating
  const [guests, setGuests] = useState(0);
  const [shownId, setShownId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const started = useRef(false);

  const existing = mealAt(facts.data, date, m);
  const today = todayIST();
  const cook = cookFor(m);
  const cookName = cook?.cook?.name ?? null;

  // First batch of suggestions, and what was planned before.
  useEffect(() => {
    if (!facts.data || started.current) return;
    started.current = true;
    const first = suggestMeals(facts.data, { date, meal: m, now });
    setBatches([first]);
    if (existing && existing.status !== "skipped") {
      setPicked(existing.recipe_ids);
      setGuests(existing.guests ?? 0);
    }
    if (home && first.length) {
      supabase
        .from("suggestions_shown")
        .insert({ household_id: home.id, for_date: date, meal: m, shown_to: "family", options: first.map((s) => ({ recipe_id: s.recipe_id, dish_id: s.dish_id, score: s.score, missing: s.missing, reason: s.reason })) })
        .select("id")
        .single()
        .then(({ data }) => setShownId((data as { id: string } | null)?.id ?? null));
    }
  }, [facts.data, date, m, now, existing, home]);

  if (!home || !active) return null;
  if (facts.isLoading || !facts.data) return <Spinner />;
  const f = facts.data;

  const members = (people.data ?? []).filter((p) => p.status === "active");
  const eaters = Math.max(guests ? 0 : 1, home.default_eaters - out.length);
  const total = eaters + guests;
  const shown = batches.flat();
  const recipeById = new Map(f.recipes.map((r) => [r.id, r]));
  const dishById = new Map(f.dishes.map((d) => [d.id, d]));
  const staples = f.recipes.filter((r) => {
    const d = dishById.get(r.dish_id);
    return d && isStaple(d) && d.meals.includes(m) && !r.label;
  });
  // Dishes planned before that are not in this list (for example the cook's pick) still show as picked.
  const extra = picked.filter((rid) => !shown.some((s) => s.recipe_id === rid) && !staples.some((s) => s.id === rid));
  const toBuy = toBuyFor(f, picked, total, `${shortDay(date)} ${MEAL_LABEL[m].toLowerCase()}`, now);
  const itemName = (id: string) => (f.items.find((i) => i.id === id)?.name ?? id).replace(/\s*\(.*\)$/, "").toLowerCase();
  const toggle = (rid: string) => setPicked((p) => (p.includes(rid) ? p.filter((x) => x !== rid) : [...p, rid]));
  const sendsNow = Boolean(cook) && date === today;
  const noGos = [...home.avoid.filter((a) => a !== "eggetarian_ok").map((a) => AVOID_LABEL[a] ?? a), ...home.avoid_items.map(itemName)];
  const nonvegOff = home.nonveg_off_days.length ? `no non-veg on ${home.nonveg_off_days.join(", ")}` : null;

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await rpc("plan_meal", {
        p_household: home!.id,
        p_date: date,
        p_meal: m,
        p_recipes: picked,
        p_eaters: eaters,
        p_guests: guests,
        p_shown: shownId,
        p_to_buy: toBuy.map((t) => ({ item: t.item_id, quantity: t.quantity, why: t.why })),
      });
      if (sendsNow) await rpc("send_menu_to_cook", { p_household: home!.id, p_date: date });
      await invalidate("planning", "shopping");
      const names = picked.map((rid) => dishById.get(recipeById.get(rid)?.dish_id ?? "")?.name.toLowerCase()).filter(Boolean).join(", ");
      const list = toBuy.length ? ` Added ${toBuy.map((t) => itemName(t.item_id)).join(", ")} to your list.` : "";
      setDone(
        sendsNow
          ? `Sent to ${cookName}: ${names} for ${total}.${list}`
          : cook
            ? `Planned: ${names} for ${total}. It goes to ${cookName} by ${cutoffText(home!, m)}.${list}`
            : `Planned: ${names} for ${total}.${list}`,
      );
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  async function noCooking() {
    setBusy(true);
    try {
      await rpc("clear_meal", { p_household: home!.id, p_date: date, p_meal: m, p_no_cooking: true });
      await invalidate("planning");
      nav(-1);
    } catch (e) {
      setError(friendlyError(e));
      setBusy(false);
    }
  }

  const title = `${date === today ? "Today's" : shortDay(date)} ${MEAL_LABEL[m].toLowerCase()}`;
  const missingText = (s: Suggestion) => (s.missing.length ? `Need to buy: ${s.missing.map(itemName).join(", ")}` : "Everything is at home");

  return (
    <div className="page no-nav">
      <Top title={title} back />

      <div className="card" style={{ padding: "10px 10px 10px 14px", gap: 8 }}>
        <div className="row between">
          <div className="stack tight" style={{ gap: 1 }}>
            <strong>Cooking for {total}</strong>
            <span className="small muted">
              {out.length ? `${members.filter((p) => out.includes(p.id)).map((p) => p.username).join(", ")} not eating` : `Usual ${home.default_eaters}`}
              {guests ? `, +${guests} guest${guests > 1 ? "s" : ""}` : ""}
            </span>
          </div>
          <span className="stack tight" style={{ alignItems: "center", gap: 2 }}>
            <Stepper value={guests} onChange={setGuests} min={0} max={20} />
            <span className="small muted" style={{ fontSize: 11, fontWeight: 700 }}>
              GUESTS
            </span>
          </span>
        </div>
        {members.length > 1 && (
          <div className="wrap">
            {members.map((p) => (
              <button key={p.id} type="button" className={`chip sm${out.includes(p.id) ? " on" : ""}`} onClick={() => setOut((o) => (o.includes(p.id) ? o.filter((x) => x !== p.id) : [...o, p.id]))}>
                {p.username} out
              </button>
            ))}
          </div>
        )}
      </div>

      <p className="small muted" style={{ margin: 0 }}>
        From what's in your kitchen. Things to use soon come first.
      </p>
      {(noGos.length > 0 || nonvegOff) && (
        <div className="notice row between" style={{ fontWeight: 500 }}>
          <span>
            <b>No-go's on:</b> {[...noGos, ...(nonvegOff ? [nonvegOff] : [])].join(", ")}
          </span>
          <Link to="/settings" style={{ color: "inherit", fontWeight: 800 }}>
            Edit
          </Link>
        </div>
      )}

      {shown.length === 0 && <div className="card muted">No dishes fit yet. Tick some usual dishes or cuisines in Settings, or add what's in your kitchen.</div>}

      {extra.map((rid) => {
        const r = recipeById.get(rid);
        const d = r && dishById.get(r.dish_id);
        if (!d) return null;
        return <DishCard key={rid} name={d.name} tag={null} soon={null} stock="Already planned" ok on onToggle={() => toggle(rid)} video={d.video_search} />;
      })}
      {shown.map((s) => (
        <DishCard key={s.recipe_id} name={s.name} tag={s.is_new ? "New" : s.tag} soon={s.soon_text} stock={missingText(s)} ok={!s.missing.length} on={picked.includes(s.recipe_id)} onToggle={() => toggle(s.recipe_id)} video={s.video_search} />
      ))}
      {shown.length > 0 && (
        <button className="btn secondary" style={{ borderStyle: "dashed", color: "var(--green)" }} onClick={() => setBatches((b) => [...b, suggestMeals(f, { date, meal: m, now, exclude: shown.map((s) => s.dish_id) })])}>
          Show more ideas
        </button>
      )}

      {staples.length > 0 && (
        <div className="stack tight">
          <span className="section-title">With it</span>
          <div className="wrap">
            {staples.map((r) => (
              <button key={r.id} type="button" className={`chip${picked.includes(r.id) ? " on" : ""}`} onClick={() => toggle(r.id)}>
                {dishById.get(r.dish_id)?.name}
              </button>
            ))}
          </div>
        </div>
      )}

      <button className="btn ghost" onClick={noCooking} disabled={busy}>
        No cooking for this meal
      </button>

      <div className="bottom-bar">
        <ErrorNote error={error} />
        {done ? (
          <>
            <div className="row" style={{ alignItems: "flex-start", color: "var(--green-dark)", fontWeight: 700, fontSize: 14 }}>
              <span>✓</span>
              <span>{done}</span>
            </div>
            <div className="row">
              <Link className="btn secondary" to="/">
                Home
              </Link>
              <Link className="btn" to="/plan">
                Week plan
              </Link>
            </div>
          </>
        ) : (
          <>
            <span className="small" style={{ fontWeight: 600 }}>
              {picked.length === 0
                ? "Tap the dishes you want."
                : `${picked.length} dish${picked.length > 1 ? "es" : ""} for ${total} · ${toBuy.length ? `${toBuy.length} to buy (${toBuy.map((t) => itemName(t.item_id)).join(", ")})` : "nothing to buy"}`}
            </span>
            <button className="btn" disabled={!picked.length || busy} onClick={save}>
              {busy ? "Saving…" : sendsNow ? `Send to ${cookName}` : "Save plan"}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function DishCard(p: { name: string; tag: string | null; soon: string | null; stock: string; ok: boolean; on: boolean; onToggle: () => void; video: string }) {
  return (
    <div className={`dish-card${p.on ? " on" : ""}`}>
      <button type="button" className="dish-main" onClick={p.onToggle} aria-pressed={p.on}>
        <span className="stack tight grow" style={{ gap: 6 }}>
          <span className="row" style={{ gap: 8, flexWrap: "wrap" }}>
            <strong style={{ fontSize: 16 }}>{p.name}</strong>
            {p.tag && <span className="tag">{p.tag[0]!.toUpperCase() + p.tag.slice(1)}</span>}
          </span>
          {p.soon && <span className="pill use_soon" style={{ alignSelf: "flex-start" }}>{p.soon}</span>}
          <span className="small" style={{ fontWeight: 600, color: p.ok ? "var(--green)" : "var(--warn)" }}>
            {p.stock}
          </span>
        </span>
        <span className={`round-tick${p.on ? " on" : ""}`}>{p.on ? "✓" : ""}</span>
      </button>
      <a className="dish-video" href={youtube(p.video)} target="_blank" rel="noreferrer">
        ▶ Watch the recipe on YouTube
      </a>
    </div>
  );
}
