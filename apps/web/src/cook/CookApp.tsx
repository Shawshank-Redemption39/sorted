// The cook's own page, opened from the link the bot sends her. Hindi words, big text,
// one tab per home in visit order: today's menu, recipes, and the home's saamaan.
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Sheet, Spinner, Stepper, useToast } from "../components/ui";
import { rpc, useInvalidate, useItems, useStock } from "../lib/data";
import { LEVEL_TO_GAUGE, viewStock, type Level } from "../lib/engines";
import { ensureSession, friendlyError, supabase } from "../lib/supabase";
import { clock } from "../lib/time";
import { todayIST } from "../lib/kitchen";
import type { ItemRow } from "../lib/types";

const LEVEL_HI: Record<Level, string> = { plenty: "Kaafi hai", some: "Thoda hai", running_out: "Kam hai", out: "Khatam" };
const MEAL_HI: Record<string, string> = { breakfast: "Nashta", lunch: "Lunch", dinner: "Dinner" };

interface CookHome {
  household_id: string;
  name: string;
  link_id: string;
  meals: string[];
  slot_start: string | null;
  slot_end: string | null;
  can_edit_stock: boolean;
}

interface RecipeRef {
  id: string;
  label: string | null;
  dish: { name: string; name_hi: string | null; video_search: string } | null;
}

interface PlanRow {
  id: string;
  meal: string;
  eaters: number;
  guests: number;
  status: string;
  dishes: { position: number; recipe: RecipeRef | null }[];
}

/** Opening the link from WhatsApp: ties this phone to her profile, then shows her homes. */
export function CookLogin() {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const token = params.get("t");
    if (!token) return nav("/cook", { replace: true });
    ensureSession()
      .then(() => rpc<{ status: string }>("cook_claim_login", { p_token: token }))
      .then((r) => {
        if (r.status !== "signed_in") setError("Yeh link purana ho gaya. WhatsApp par Sorted ko 'link' likh kar bhejiye, naya link aa jayega.");
        else {
          localStorage.setItem("sorted-role", "cook");
          nav("/cook", { replace: true });
        }
      })
      .catch((e) => setError(friendlyError(e)));
  }, [params, nav]);
  return error ? (
    <div className="page no-nav cook">
      <div className="error">{error}</div>
    </div>
  ) : (
    <Spinner />
  );
}

export function CookApp() {
  const homes = useQuery({
    queryKey: ["cook-homes"],
    queryFn: async () => {
      await ensureSession();
      return rpc<CookHome[]>("cook_homes", {});
    },
  });
  const [active, setActive] = useState<string | null>(null);
  const list = homes.data ?? [];
  const home = list.find((h) => h.household_id === active) ?? list[0] ?? null;

  if (homes.isLoading) return <Spinner />;
  if (!home)
    return (
      <div className="page no-nav cook">
        <div className="hero">
          <div className="logo">S</div>
          <h2>Namaste</h2>
          <p>Yeh page WhatsApp par aaye link se khulta hai. Sorted ko WhatsApp par <b>link</b> likh kar bhejiye.</p>
          <p className="muted">Agar aap abhi kisi ghar se nahi judi hain, to ghar walon se code maangiye aur bhejiye: JOIN KX7M42RD</p>
        </div>
      </div>
    );

  return (
    <div className="page no-nav cook">
      {list.length > 1 && (
        <div className="tabs">
          {list.map((h) => (
            <button key={h.household_id} className={`chip${h.household_id === home.household_id ? " on" : ""}`} onClick={() => setActive(h.household_id)}>
              {h.name}
            </button>
          ))}
        </div>
      )}
      <div className="stack tight">
        <h2>{home.name}</h2>
        {home.slot_start && (
          <span className="muted">
            Aapka samay: {clock(home.slot_start)} – {clock(home.slot_end)}
          </span>
        )}
      </div>
      <TodayMenu home={home} />
      <Saamaan home={home} />
    </div>
  );
}

function TodayMenu({ home }: { home: CookHome }) {
  const plans = useQuery({
    queryKey: ["cook-plans", home.household_id, todayIST()],
    queryFn: async (): Promise<PlanRow[]> => {
      const { data, error } = await supabase
        .from("meal_plans")
        .select("id, meal, eaters, guests, status, dishes:meal_plan_dishes(position, recipe:recipes(id, label, dish:dishes(name, name_hi, video_search)))")
        .eq("household_id", home.household_id)
        .eq("date", todayIST())
        .in("status", ["picked", "sent_to_cook", "cooked"]);
      if (error) throw error;
      return data as unknown as PlanRow[];
    },
  });
  const [open, setOpen] = useState<{ recipe: RecipeRef; people: number } | null>(null);
  const order = ["breakfast", "lunch", "dinner"];
  const rows = (plans.data ?? []).filter((p) => p.dishes.length).sort((a, b) => order.indexOf(a.meal) - order.indexOf(b.meal));
  return (
    <div className="card">
      <h3>Aaj ka menu</h3>
      {rows.length === 0 && <p className="muted">Abhi tay nahi hua. Tay hote hi yahan aur WhatsApp par dikhega.</p>}
      {rows.map((p) => (
        <div key={p.id} className="stack tight">
          <div className="sub muted" style={{ fontWeight: 800 }}>
            {MEAL_HI[p.meal]} · {p.eaters + p.guests} log
          </div>
          {[...p.dishes]
            .sort((a, b) => a.position - b.position)
            .filter((d) => d.recipe)
            .map((d) => (
              <button key={d.recipe!.id} className="choice" onClick={() => setOpen({ recipe: d.recipe!, people: p.eaters + p.guests })}>
                <span>
                  <div className="title" style={{ fontSize: 20 }}>
                    {d.recipe!.dish?.name_hi ?? d.recipe!.dish?.name}
                  </div>
                  <div className="sub">
                    {d.recipe!.dish?.name}
                    {d.recipe!.label ? ` · ${d.recipe!.label}` : ""}
                  </div>
                </span>
              </button>
            ))}
        </div>
      ))}
      {open && <RecipeSheet recipe={open.recipe} people={open.people} onClose={() => setOpen(null)} />}
    </div>
  );
}

function RecipeSheet({ recipe, people, onClose }: { recipe: RecipeRef; people: number; onClose: () => void }) {
  const items = useItems();
  const ingredients = useQuery({
    queryKey: ["recipe-ingredients", recipe.id],
    queryFn: async () => {
      const { data, error } = await supabase.from("recipe_ingredients").select("item_id, role, amount_kind, amount_count").eq("recipe_id", recipe.id);
      if (error) throw error;
      return data as { item_id: string; role: string; amount_kind: string; amount_count: number | null }[];
    },
  });
  const name = (id: string) => {
    const i = items.data?.find((x) => x.id === id);
    return i ? (i.names.find((n) => /[ऀ-ॿ]/.test(n)) ?? i.name) : id;
  };
  const dish = recipe.dish;
  const video = `https://www.youtube.com/results?search_query=${encodeURIComponent(dish?.video_search ?? `${dish?.name} recipe in hindi`)}`;
  return (
    <Sheet onClose={onClose}>
      <h2>{dish?.name_hi ?? dish?.name}</h2>
      <p className="muted">
        {dish?.name} · {people} log
      </p>
      <div className="card">
        <h3>Saamaan</h3>
        {(ingredients.data ?? [])
          .sort((a, b) => ["main", "garnish", "masala"].indexOf(a.role) - ["main", "garnish", "masala"].indexOf(b.role))
          .map((i) => (
            <div key={i.item_id} className="row between" style={{ fontSize: 18 }}>
              <span>{name(i.item_id)}</span>
              <span className="muted small">{i.amount_kind === "count" ? i.amount_count : i.amount_kind === "lot" ? "zyada" : "thoda"}</span>
            </div>
          ))}
      </div>
      <a className="btn" href={video} target="_blank" rel="noreferrer">
        Recipe video dekhiye
      </a>
    </Sheet>
  );
}

function Saamaan({ home }: { home: CookHome }) {
  const items = useItems();
  const stock = useStock(home.household_id);
  const [openItem, setOpenItem] = useState<ItemRow | null>(null);
  const toast = useToast();
  const rows = useMemo(() => {
    const byId = new Map((items.data ?? []).map((i) => [i.id, i]));
    const now = new Date();
    const order: Record<Level, number> = { out: 0, running_out: 1, some: 2, plenty: 3 };
    return (stock.data ?? [])
      .filter((r) => byId.has(r.item_id))
      .map((r) => ({ item: byId.get(r.item_id)!, view: viewStock(r, byId.get(r.item_id)!, now) }))
      .sort((a, b) => order[a.view.level] - order[b.view.level] || a.item.name.localeCompare(b.item.name));
  }, [items.data, stock.data]);

  return (
    <div className="card flat">
      <div style={{ padding: "16px 16px 8px" }}>
        <h3>Ghar ka saamaan</h3>
        {home.can_edit_stock && <p className="small muted">Kisi cheez par dabaiye aur batayiye kitna hai.</p>}
      </div>
      {rows.length === 0 && <div className="list-row muted">Abhi kuch nahi likha gaya.</div>}
      {rows.map(({ item, view }) => (
        <button key={item.id} className="list-row" disabled={!home.can_edit_stock} onClick={() => setOpenItem(item)} style={{ fontSize: 18 }}>
          <div className="grow">
            <div className="title">{item.names.find((n) => /[ऀ-ॿ]/.test(n)) ?? item.name}</div>
            <div className="sub">{item.name}</div>
          </div>
          <span className={`pill ${view.level}`}>{LEVEL_HI[view.level]}</span>
        </button>
      ))}
      {openItem && (
        <CookItemSheet
          item={openItem}
          home={home}
          onClose={() => setOpenItem(null)}
          onDone={(t) => {
            setOpenItem(null);
            toast.show({ text: t });
          }}
        />
      )}
      {toast.node}
    </div>
  );
}

function CookItemSheet({ item, home, onClose, onDone }: { item: ItemRow; home: CookHome; onClose: () => void; onDone: (text: string) => void }) {
  const invalidate = useInvalidate();
  const [level, setLevel] = useState<Level | null>(null);
  const [count, setCount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const isCount = item.tracked_as === "count";
  async function save() {
    try {
      await rpc("record_stock_change", {
        p_household: home.household_id,
        p_item: item.id,
        p_reason: "cook_said",
        ...(isCount ? { p_set_count: count } : { p_set_gauge: LEVEL_TO_GAUGE[level!] }),
      });
      await invalidate("stock");
      onDone(`${home.name} ko bata diya`);
    } catch (e) {
      setError(friendlyError(e));
    }
  }
  return (
    <Sheet onClose={onClose}>
      <h2>{item.names.find((n) => /[ऀ-ॿ]/.test(n)) ?? item.name}</h2>
      <p className="muted">Kitna bacha hai?</p>
      {isCount ? (
        <div className="row between">
          <span style={{ fontSize: 18 }}>{item.unit}</span>
          <Stepper value={count} onChange={setCount} max={99} />
        </div>
      ) : (
        <div className="levels cook-levels">
          {(["plenty", "some", "running_out", "out"] as Level[]).map((l) => (
            <button key={l} className={`${l}${level === l ? " on" : ""}`} onClick={() => setLevel(l)}>
              {LEVEL_HI[l]}
            </button>
          ))}
        </div>
      )}
      {error && <div className="error">{error}</div>}
      <button className="btn" disabled={!isCount && !level} onClick={save}>
        {home.name} ko batayein
      </button>
    </Sheet>
  );
}
