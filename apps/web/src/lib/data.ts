// Reads and writes. Every write is a database function that checks who is asking.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "./supabase";
import type { HomeFacts, Ingredient, KitchenFacts, Meal } from "./engines";

export async function rpc<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}

/** The read behind useFacts, also started early by the session (lib/session.tsx). */
export const factsQuery = (householdId: string | null | undefined) => ({
  queryKey: ["facts", householdId],
  queryFn: () => rpc<HomeFacts>("home_facts", { p_household: householdId }),
});

/** Everything about the home in one read, refreshed every 15 seconds so the cook's answers show up the same minute. */
export function useFacts(householdId: string | null | undefined) {
  return useQuery({
    ...factsQuery(householdId),
    enabled: Boolean(householdId),
    refetchInterval: 15_000,
    refetchIntervalInBackground: false,
  });
}

/**
 * The kitchen diary. It is big, so it is kept apart from the home's facts and read again only when a
 * page needs it and it is over five minutes old, or after something that changes it (useRefreshKitchen).
 * `now`: the page is about the diary itself, so it is read on every opening.
 */
export function useKitchen(householdId: string | null | undefined, now = false) {
  return useQuery({
    queryKey: ["kitchen", householdId],
    queryFn: () => rpc<KitchenFacts>("kitchen_facts", { p_household: householdId }),
    enabled: Boolean(householdId),
    staleTime: 5 * 60_000,
    refetchOnMount: now ? "always" : true,
  });
}

/** After "it's finished", "we have it", something bought, or a paid order. */
export function useRefreshKitchen() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ["kitchen"] });
}

export function useRefreshFacts() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ["facts"] });
}

export interface DishOption {
  key: string; // "d:rajma" or "h:<uuid>"
  dish_id: string | null;
  home_dish_id: string | null;
  name: string;
  hi: string | null;
  meals: Meal[];
  cuisine: string;
  ingredients: Ingredient[];
  own: boolean;
  /** Catalog dishes only: for Sorted's suggestions and the setup dish list. */
  tags?: string[];
  diet?: "veg" | "egg" | "nonveg";
  jain_safe?: boolean;
  has_onion_garlic?: boolean;
}

export interface CatalogItem {
  id: string;
  name: string;
  names: string[];
  shelf: string;
  price_per?: string | null; // "kg", "bunch": the pack a home usually buys
}

/** Sorted's dishes with their main ingredients, and every item (for typing your own dish or list). Loaded once. */
const CATALOG_KEY = "sorted-catalog-v4";
/** everyday: per dish, the masalas always at home (salt, turmeric, oil...), shown on the dish page but never checked or bought. */
type Catalog = { dishes: DishOption[]; items: CatalogItem[]; everyday?: Record<string, string[]> };
/** The copy saved on this phone last time, so Pick food opens with dishes at once. Read once: it is big, and screens ask on every tap. */
let catalogCopy: { data: Catalog; at: number } | null | undefined;
function savedCatalog(): { data: Catalog; at: number } | undefined {
  if (catalogCopy === undefined) {
    try {
      localStorage.removeItem("sorted-catalog-v3"); // before items had price_per
      const raw = localStorage.getItem(CATALOG_KEY);
      catalogCopy = raw ? (JSON.parse(raw) as { data: Catalog; at: number }) : null;
    } catch {
      catalogCopy = null;
    }
  }
  return catalogCopy ?? undefined;
}

export function useCatalog() {
  const saved = savedCatalog();
  return useQuery({
    queryKey: ["catalog"],
    // Shown straight away from the phone's copy, refreshed quietly when it is over 6 hours old.
    staleTime: 6 * 3600_000,
    initialData: saved?.data,
    initialDataUpdatedAt: saved?.at,
    queryFn: async (): Promise<Catalog> => {
      const [dishes, recipes, items] = await Promise.all([
        supabase.from("dishes").select("id, name, name_hi, cuisine, meals, tags").order("name"),
        supabase.from("recipes").select("catalog_key, dish_id, diet, jain_safe, has_onion_garlic, recipe_ingredients(role, items(id, name, names, assumed_present, shelf))").eq("author_kind", "sorted"),
        supabase.from("items").select("id, name, names, shelf, price_per").order("name"),
      ]);
      for (const r of [dishes, recipes, items]) if (r.error) throw r.error;
      const ings = new Map<string, Ingredient[]>();
      const everyday: Record<string, string[]> = {};
      const flags = new Map<string, { diet: "veg" | "egg" | "nonveg"; jain_safe: boolean; has_onion_garlic: boolean }>();
      for (const r of (recipes.data ?? []) as any[]) {
        if (r.catalog_key !== r.dish_id) continue; // Sorted's main version only
        everyday[r.dish_id] = (r.recipe_ingredients ?? []).filter((x: any) => x.items?.assumed_present).map((x: any) => x.items.name as string);
        flags.set(r.dish_id, { diet: r.diet, jain_safe: r.jain_safe, has_onion_garlic: r.has_onion_garlic });
        ings.set(
          r.dish_id,
          (r.recipe_ingredients ?? [])
            .filter((x: any) => x.role === "main" && x.items && !x.items.assumed_present)
            .map((x: any) => ({ item_id: x.items.id, name: x.items.name, names: x.items.names })),
        );
      }
      const options: DishOption[] = ((dishes.data ?? []) as any[]).map((d) => ({
        key: `d:${d.id}`,
        dish_id: d.id,
        home_dish_id: null,
        name: d.name,
        hi: d.name_hi,
        meals: d.meals,
        cuisine: d.cuisine,
        ingredients: ings.get(d.id) ?? [],
        own: false,
        tags: d.tags ?? [],
        ...(flags.get(d.id) ?? { diet: "veg", jain_safe: false, has_onion_garlic: true }),
      }));
      const catalog = { dishes: options, items: (items.data ?? []) as CatalogItem[], everyday };
      catalogCopy = { data: catalog, at: Date.now() };
      try {
        localStorage.setItem(CATALOG_KEY, JSON.stringify(catalogCopy));
      } catch {
        // a full phone just means no saved copy
      }
      return catalog;
    },
  });
}

export function useHomeDishes(householdId: string | null | undefined) {
  return useQuery({
    queryKey: ["home-dishes", householdId],
    enabled: Boolean(householdId),
    queryFn: async (): Promise<DishOption[]> => {
      const { data, error } = await supabase.from("home_dishes").select("id, name, meals, ingredients").eq("household_id", householdId!).order("name");
      if (error) throw error;
      return (data ?? []).map((d: any) => ({
        key: `h:${d.id}`,
        dish_id: null,
        home_dish_id: d.id,
        name: d.name,
        hi: null,
        meals: d.meals,
        cuisine: "home",
        ingredients: (d.ingredients ?? []).map((i: any) => ({ item_id: i.item_id ?? null, name: i.name, names: [] })),
        own: true,
      }));
    },
  });
}

export interface PersonRow {
  id: string;
  username: string;
  role: "admin" | "member";
  status: "waiting" | "active" | "removed";
  /** Only while waiting: a new phone that says it belongs to this person of the home. */
  return_of: string | null;
}

/** Whether this one at the door is for the person holding this phone to answer: new people are the
 *  admin's, a known person's new phone is anyone's. The database uses the same rule. */
export const atMyDoor = (p: PersonRow, isAdmin: boolean) => p.status === "waiting" && (isAdmin || Boolean(p.return_of));

export function usePeople(householdId: string | null | undefined) {
  return useQuery({
    queryKey: ["people", householdId],
    enabled: Boolean(householdId),
    refetchOnMount: "always", // opening the app or Profile must show who is at the door now
    refetchInterval: 20_000,
    queryFn: async (): Promise<PersonRow[]> => {
      const { data, error } = await supabase.from("members").select("id, username, role, status, return_of, created_at").eq("household_id", householdId!).neq("status", "removed").order("created_at");
      if (error) throw error;
      return data as PersonRow[];
    },
  });
}
