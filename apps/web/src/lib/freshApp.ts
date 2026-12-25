// Keeps an app that is left open up to date. A phone keeps Sorted on it, and by itself the browser looks
// for a new version only when the page is loaded: a tab left open for hours would go on showing the old
// one. So Sorted also looks when the person comes back to it, and now and then while it is open.
//
// The new version shows by loading the page again. That waits for a moment when nothing can be lost: one of
// the main pages, with nothing open over it, nothing being typed, and no touch in the last few seconds.
const LOOK_EVERY = 10 * 60_000;
const LOOK_AGAIN = 30_000;
const QUIET = 2_000;

const MAIN = ["/", "/more", "/week", "/groceries", "/house", "/cook"];

function canReload(touched: number): boolean {
  if (document.visibilityState === "visible" && Date.now() - touched < QUIET) return false;
  const path = location.pathname.slice(import.meta.env.BASE_URL.replace(/\/$/, "").length).replace(/(.)\/$/, "$1") || "/";
  if (!MAIN.includes(path) || [...new URLSearchParams(location.search).keys()].some((k) => k !== "more")) return false;
  if (document.querySelector(".sheet, .g-over, [role=dialog]")) return false;
  return !document.activeElement?.matches("input, textarea, select");
}

export function keepFresh() {
  if (!("serviceWorker" in navigator)) return;
  const sw = navigator.serviceWorker;
  let looked = Date.now(); // the page itself has just been loaded, which looks too
  let touched = 0;
  const look = (every: number) => {
    if (document.visibilityState !== "visible" || Date.now() - looked < every) return;
    looked = Date.now();
    sw.getRegistration().then((r) => r?.update()).catch(() => {}); // no internet: the next look finds it
  };
  const back = () => look(LOOK_AGAIN);
  document.addEventListener("visibilitychange", back);
  window.addEventListener("pageshow", back);
  setInterval(() => look(LOOK_EVERY), 60_000);
  for (const e of ["pointerdown", "keydown", "scroll"]) window.addEventListener(e, () => (touched = Date.now()), { passive: true, capture: true });

  // The first install on a phone takes over a page that is already the newest: nothing to load again.
  let had = Boolean(sw.controller);
  let waiting = false;
  sw.addEventListener("controllerchange", () => {
    if (!had) {
      had = true;
      return;
    }
    if (waiting) return;
    waiting = true;
    const go = () => {
      if (!canReload(touched)) return;
      clearInterval(t);
      location.reload();
    };
    const t = setInterval(go, 1000);
    go();
  });
}
