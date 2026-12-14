export type { Household, Member, CookLink, Cook, StockRow, Level } from "../../../../packages/shared/src/index.ts";

export interface ItemRow {
  id: string;
  name: string;
  names: string[];
  tracked_as: "count" | "level";
  unit: string;
  shelf: string;
  freshness: "fast" | "week" | "long";
  shelf_life_days: number | null;
  daily_use: number | null;
  typical_price_inr: number | null;
  price_per: string | null;
  diet: "veg" | "egg" | "nonveg";
  root_veg: boolean;
  onion_garlic: boolean;
  assumed_present: boolean;
  tags: string[];
}

export interface DishRow {
  id: string;
  name: string;
  name_hi: string | null;
  cuisine: string;
  meals: string[];
  tags: string[];
  video_search: string;
}

export interface StockChangeRow {
  id: string;
  item_id: string;
  reason: string;
  note: string | null;
  by_name: string | null;
  count_before: number | null;
  gauge_before: number | null;
  count_after: number | null;
  gauge_after: number | null;
  undo_of: string | null;
  undone_by: string | null;
  created_at: string;
}
