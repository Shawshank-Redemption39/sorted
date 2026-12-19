import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { QueryClient } from "@tanstack/react-query";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { createSyncStoragePersister } from "@tanstack/query-sync-storage-persister";
import { App } from "./App";
import { SessionProvider } from "./lib/session";
import { healStuckViewport } from "./lib/iosViewport";
import "./styles.css";

// When a new version is published, the new service worker takes over and the
// page reloads once, so nobody keeps seeing yesterday's app until they fully
// close it. The first install (no old version yet) doesn't reload.
if ("serviceWorker" in navigator && navigator.serviceWorker.controller) {
  let reloaded = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (reloaded) return;
    reloaded = true;
    window.location.reload();
  });
}

healStuckViewport();

const DAY = 24 * 3600_000;
const queryClient = new QueryClient({
  // gcTime must be at least as long as the copy kept on the phone, or it is thrown away early.
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: true, staleTime: 10_000, gcTime: 7 * DAY } },
});

// The phone keeps a copy of the home's screens, so the app opens on what it showed last time and
// refreshes everything at once in the background. Zepto's shelf, cart and bills are never kept: those must always be live.
const KEEP = new Set(["my-memberships", "facts", "food", "home-dishes", "people", "food-budget", "meals-between", "cook-facts", "cook-recipe"]);
const persister = createSyncStoragePersister({ storage: window.localStorage, key: "sorted-screens", throttleTime: 1000 });
const persistOptions = {
  persister,
  maxAge: 7 * DAY,
  buster: import.meta.env.VITE_BUILD ?? "1", // a copy from another build is dropped
  dehydrateOptions: { shouldDehydrateQuery: (q: { queryKey: readonly unknown[]; state: { status: string } }) => q.state.status === "success" && KEEP.has(String(q.queryKey[0])) },
};

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <PersistQueryClientProvider client={queryClient} persistOptions={persistOptions} onSuccess={() => void queryClient.invalidateQueries()}>
      <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, "")}>
        <SessionProvider>
          <App />
        </SessionProvider>
      </BrowserRouter>
    </PersistQueryClientProvider>
  </StrictMode>,
);
