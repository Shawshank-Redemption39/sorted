import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useIsRestoring, useQuery, useQueryClient } from "@tanstack/react-query";
import { ensureSession, supabase } from "./supabase";
import type { Member } from "./engines";

export interface MyMembership extends Member {
  household_name: string | null;
}

interface SessionValue {
  userId: string | null;
  loading: boolean;
  error: string | null;
  memberships: MyMembership[];
  active: MyMembership | null; // the home this phone is looking at
  householdId: string | null;
  isAdmin: boolean;
  chooseHome: (householdId: string) => void;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
}

const Ctx = createContext<SessionValue | null>(null);
const ACTIVE_KEY = "sorted-active-home";

function savedUserId(): string | null {
  try {
    const id = JSON.parse(localStorage.getItem("sorted-session") ?? "null")?.user?.id;
    return typeof id === "string" ? id : null;
  } catch {
    return null;
  }
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  // While the phone's saved screens are being read back, nothing is known yet: don't send anyone
  // to the front door in that moment, or a link to Week would land on the tour.
  const restoring = useIsRestoring();
  // Read who this phone is from the saved sign-in at once, so the saved screens show without
  // waiting for the network. ensureSession() then confirms it (and refreshes the sign-in if needed).
  const [userId, setUserId] = useState<string | null>(savedUserId);
  const [error, setError] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(() => localStorage.getItem(ACTIVE_KEY));

  useEffect(() => {
    ensureSession().then(setUserId).catch((e) => setError(String(e?.message ?? e)));
  }, []);

  const memberships = useQuery({
    queryKey: ["my-memberships", userId],
    enabled: Boolean(userId),
    refetchInterval: (q) => ((q.state.data as MyMembership[] | undefined)?.some((m) => m.status === "waiting") ? 5000 : false),
    queryFn: async (): Promise<MyMembership[]> => {
      const { data, error } = await supabase
        .from("members")
        .select("id, household_id, username, role, status, tour_seen_at, events_seen_at")
        .contains("auth_user_ids", [userId!])
        .neq("status", "removed")
        .order("created_at");
      if (error) throw error;
      // A waiting person cannot read the home yet, so its name comes from the join answer we saved.
      const names = JSON.parse(localStorage.getItem("sorted-home-names") ?? "{}") as Record<string, string>;
      return (data ?? []).map((m) => ({ ...(m as Member), household_name: names[m.household_id] ?? null }));
    },
  });

  const list = memberships.data ?? [];
  const active = list.find((m) => m.household_id === activeId && m.status === "active") ?? list.find((m) => m.status === "active") ?? list[0] ?? null;

  const chooseHome = useCallback((id: string) => {
    localStorage.setItem(ACTIVE_KEY, id);
    setActiveId(id);
  }, []);

  const refresh = useCallback(async () => {
    await qc.invalidateQueries({ queryKey: ["my-memberships"] });
    await qc.invalidateQueries({ queryKey: ["facts"] });
  }, [qc]);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    localStorage.removeItem(ACTIVE_KEY);
    localStorage.removeItem("sorted-screens");
    qc.clear();
    setUserId(await ensureSession());
  }, [qc]);

  const value = useMemo<SessionValue>(
    () => ({
      userId,
      loading: !userId || restoring || memberships.isLoading,
      error: error ?? (memberships.error ? String((memberships.error as Error).message) : null),
      memberships: list,
      active,
      householdId: active?.status === "active" ? active.household_id : null,
      isAdmin: active?.role === "admin" && active.status === "active",
      chooseHome,
      refresh,
      signOut,
    }),
    [userId, restoring, memberships.isLoading, memberships.error, error, list, active, chooseHome, refresh, signOut],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useSession outside SessionProvider");
  return v;
}

export function rememberHomeName(householdId: string, name: string) {
  const names = JSON.parse(localStorage.getItem("sorted-home-names") ?? "{}") as Record<string, string>;
  names[householdId] = name;
  localStorage.setItem("sorted-home-names", JSON.stringify(names));
}
