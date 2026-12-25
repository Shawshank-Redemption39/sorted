// The phone keeps a copy of what it last showed, so the app opens on it at once and refreshes
// quietly in the background (the usual 15-second refresh, and straight away on open). Without
// this, every open waited for three trips to the database, one after the other, behind a spinner.
//
// Kept: the home's facts, who is signed in where, the cook's facts, people, the home's own dishes,
// food facts, past meals, the budget, the Zepto status and the kitchen diary. Not kept: Zepto shelves and searches
// (Groceries keeps its own), and Sorted's dish list (kept on its own in lib/data.ts).
// A copy from an older version of the app is dropped, a day's screens saved on an earlier day are
// dropped (nobody ever sees yesterday's Today), and signing out clears it.
import type { Query } from "@tanstack/react-query";
import { createSyncStoragePersister } from "@tanstack/query-sync-storage-persister";
import type { PersistQueryClientOptions, Persister } from "@tanstack/react-query-persist-client";

const KEPT = new Set(["facts", "my-memberships", "cook-facts", "people", "home-dishes", "food", "meals-between", "food-budget", "zepto", "kitchen"]);

/** Screens that change with the day: a copy saved on an earlier day is not shown. */
const BY_DAY = new Set(["facts", "cook-facts", "meals-between"]);

/** Maps (the food facts use them) don't survive JSON on their own. */
function replacer(_key: string, value: unknown) {
  return value instanceof Map ? { __map: [...value.entries()] } : value;
}
function reviver(_key: string, value: unknown) {
  return value && typeof value === "object" && "__map" in value ? new Map((value as { __map: [unknown, unknown][] }).__map) : value;
}

/** Each build gets its own id, so a copy saved by an older app (maybe a different shape) is never shown. */
declare const __BUILD_ID__: string;
const BUILD = typeof __BUILD_ID__ === "string" ? __BUILD_ID__ : "dev";

function safeStorage(): Storage | undefined {
  try {
    const s = window.localStorage;
    s.getItem("x");
    return s;
  } catch {
    return undefined; // private mode or storage turned off: the app just doesn't keep a copy
  }
}

/** The day in India (IST), for "is this copy from today". */
const istDay = (t: number) => new Date(t + 330 * 60_000).toISOString().slice(0, 10);

const stored = createSyncStoragePersister({
  storage: safeStorage(),
  key: "sorted-screens",
  throttleTime: 1000,
  serialize: (c) => JSON.stringify(c, replacer),
  deserialize: (s) => JSON.parse(s, reviver),
});

const persister: Persister = {
  persistClient: stored.persistClient,
  removeClient: stored.removeClient,
  restoreClient: async () => {
    const c = await stored.restoreClient();
    if (!c) return c;
    const today = istDay(Date.now());
    const queries = c.clientState.queries.filter((q) => !BY_DAY.has(String(q.queryKey[0])) || istDay(q.state.dataUpdatedAt) === today);
    return { ...c, clientState: { ...c.clientState, queries } };
  },
};

/** How long the app keeps a screen's data in memory, and so on the phone. */
export const KEEP_MS = 7 * 24 * 3600_000;

export const keepOptions: Omit<PersistQueryClientOptions, "queryClient"> = {
  persister,
  maxAge: KEEP_MS,
  buster: BUILD,
  dehydrateOptions: {
    // An empty list of homes is not kept: opening on Welcome for a moment, before the real list
    // comes back, would look like the home was lost.
    shouldDehydrateQuery: (q: Query) =>
      q.state.status === "success" && KEPT.has(String(q.queryKey[0])) && !(q.queryKey[0] === "my-memberships" && Array.isArray(q.state.data) && q.state.data.length === 0),
  },
};
