import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { ScrollToTop } from "./lib/ScrollToTop";
import { QueryClient } from "@tanstack/react-query";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { KEEP_MS, keepOptions } from "./lib/keep";
import { App } from "./App";
import { SessionProvider } from "./lib/session";
import { healStuckViewport } from "./lib/iosViewport";
import "./styles.css";
import "./cutout.css";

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

const queryClient = new QueryClient({
  // gcTime: kept in memory as long as the phone keeps its copy (lib/keep.ts), or the copy would be thrown away.
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: true, staleTime: 10_000, gcTime: KEEP_MS } },
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <PersistQueryClientProvider client={queryClient} persistOptions={keepOptions}>
      <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, "")}>
        <ScrollToTop />
        <SessionProvider>
          <App />
        </SessionProvider>
      </BrowserRouter>
    </PersistQueryClientProvider>
  </StrictMode>,
);
