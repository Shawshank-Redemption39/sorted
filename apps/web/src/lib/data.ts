// Reading and writing through the database's own rules. Every write goes through
// a database function so the privacy rules and history are applied in one place.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "./supabase";
import type { DishRow, ItemRow, StockChangeRow } from "./types";
import type { StockRow } from "./engines";

export function useItems() {
  return useQuery({
    queryKey: ["items"],
    staleTime: 60 * 60 * 1000,
    queryFn: async (): Promise<ItemRow[]> => {
      const { data, error } = await supabase
        .from("items")
        .select("id, name, names, tracked_as, unit, shelf, freshness, shelf_life_days, daily_use, typical_price_inr, price_per, diet, root_veg, onion_garlic, assumed_present, tags")
        .order("name");
      if (error) throw error;
      return data as ItemRow[];
    },
  });
}

export function useDishes() {
  return useQuery({
    queryKey: ["dishes"],
    staleTime: 60 * 60 * 1000,
    queryFn: async (): Promise<DishRow[]> => {
      const { data, error } = await supabase.from("dishes").select("id, name, name_hi, cuisine, meals, tags, video_search").order("name");
      if (error) throw error;
      return data as DishRow[];
    },
  });
}

export function useStock(householdId: string | undefined) {
  return useQuery({
    queryKey: ["stock", householdId],
    enabled: Boolean(householdId),
    queryFn: async (): Promise<StockRow[]> => {
      const { data, error } = await supabase.from("current_stock").select("*").eq("household_id", householdId!);
      if (error) throw error;
      return data as StockRow[];
    },
  });
}

export function useChanges(householdId: string | undefined, itemId?: string) {
  return useQuery({
    queryKey: ["changes", householdId, itemId ?? "all"],
    enabled: Boolean(householdId),
    queryFn: async (): Promise<StockChangeRow[]> => {
      let q = supabase
        .from("stock_changes")
        .select("id, item_id, reason, note, by_name, count_before, gauge_before, count_after, gauge_after, undo_of, undone_by, created_at")
        .eq("household_id", householdId!)
        .order("created_at", { ascending: false })
        .limit(itemId ? 20 : 30);
      if (itemId) q = q.eq("item_id", itemId);
      const { data, error } = await q;
      if (error) throw error;
      return data as StockChangeRow[];
    },
  });
}

export interface PersonRow {
  id: string;
  username: string;
  role: "admin" | "member";
  status: "waiting" | "active" | "removed";
  notifications: boolean;
  created_at: string;
}

export function usePeople(householdId: string | undefined) {
  return useQuery({
    queryKey: ["people", householdId],
    enabled: Boolean(householdId),
    refetchInterval: 15000,
    queryFn: async (): Promise<PersonRow[]> => {
      const { data, error } = await supabase
        .from("members")
        .select("id, username, role, status, notifications, created_at")
        .eq("household_id", householdId!)
        .neq("status", "removed")
        .order("created_at");
      if (error) throw error;
      return data as PersonRow[];
    },
  });
}

export interface CookLinkRow {
  id: string;
  status: "invited" | "waiting" | "active" | "paused" | "removed";
  meals: string[];
  slot_start: string | null;
  slot_end: string | null;
  can_edit_stock: boolean;
  requested_at: string;
  cook: { name: string; phone: string; language: string } | null;
}

export function useCookLinks(householdId: string | undefined) {
  return useQuery({
    queryKey: ["cook-links", householdId],
    enabled: Boolean(householdId),
    refetchInterval: 15000,
    queryFn: async (): Promise<CookLinkRow[]> => {
      const { data, error } = await supabase
        .from("links")
        .select("id, status, meals, slot_start, slot_end, can_edit_stock, requested_at, cook:cooks(name, phone, language)")
        .eq("household_id", householdId!)
        .neq("status", "removed")
        .order("requested_at");
      if (error) throw error;
      return data as unknown as CookLinkRow[];
    },
  });
}

export function useInvalidate() {
  const qc = useQueryClient();
  return (...keys: string[]) => Promise.all(keys.map((k) => qc.invalidateQueries({ queryKey: [k] })));
}

export async function rpc<T = unknown>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}

export const SHELF_LABEL: Record<string, string> = {
  vegetables: "Vegetables",
  fruits: "Fruits",
  dairy: "Dairy",
  grains: "Grains and atta",
  dals: "Dals",
  masalas: "Masalas",
  oils: "Oils and ghee",
  packaged: "Packaged",
  meat_fish: "Meat and fish",
  bakery: "Bread and bakery",
};

export const CUISINE_LABEL: Record<string, string> = {
  north_indian: "North Indian",
  south_indian: "South Indian",
  gujarati: "Gujarati",
  maharashtrian: "Maharashtrian",
  bengali: "Bengali",
  basics: "Everyday basics",
};

export const REASON_LABEL: Record<string, string> = {
  setup: "Set up",
  cooked: "Cooked",
  bought: "Bought",
  cook_said: "Cook said",
  family_edit: "Changed",
  daily_use: "Daily use",
  weekly_check: "Weekly check",
  undo: "Undone",
  spoiled: "Thrown away",
};
