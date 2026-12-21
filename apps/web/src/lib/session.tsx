import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ensureSession, savedUserId, supabase } from "./supabase";
import { factsQuery } from "./data";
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

export function SessionProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  // Who is signed in is known from the saved session at once; ensureSession confirms it (and
  // refreshes an old sign-in) without holding up the first screen.
  const [userId, setUserId] = useState<string | null>(savedUserId);
  const [error, setError] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(() => localStorage.getItem(ACTIVE_KEY));

  useEffect(() => {
    ensureSession().then(setUserId).catch((e) => setError(String(e?.message ?? e)));
  }, []);

  // The home this phone looked at last is known before the list of homes comes back, so its
  // facts are asked for at the same time instead of one trip later.
  useEffect(() => {
    if (userId && activeId) void qc.prefetchQuery({ ...factsQuery(activeId), staleTime: 10_000 });
  }, [qc, userId, activeId]);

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

  // Remember the home being looked at, so the next open can ask for it straight away.
  const activeHome = active?.status === "active" ? active.household_id : null;
  useEffect(() => {
    if (activeHome && localStorage.getItem(ACTIVE_KEY) !== activeHome) localStorage.setItem(ACTIVE_KEY, activeHome);
  }, [activeHome]);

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
    qc.clear();
    setUserId(await ensureSession());
  }, [qc]);

  const value = useMemo<SessionValue>(
    () => ({
      userId,
      loading: !userId || memberships.isPending,
      error: error ?? (memberships.error ? String((memberships.error as Error).message) : null),
      memberships: list,
      active,
      householdId: active?.status === "active" ? active.household_id : null,
      isAdmin: active?.role === "admin" && active.status === "active",
      chooseHome,
      refresh,
      signOut,
    }),
    [userId, memberships.isPending, memberships.error, error, list, active, chooseHome, refresh, signOut],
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
