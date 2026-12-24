// Going back. Three rules, so nobody lands on a page they never opened:
// 1. The app's ‹ does what the phone's back does: it returns to the page the person came from. A
//    fixed page is only for when there is nothing to go back to (the app was opened on this page).
// 2. Steps of one job (lunch, dinner, approve, what it needs) remember how many steps deep they
//    are, so finishing the job returns to where it was started: Today, or the same place in Week.
// 3. The phone's back closes a pop-up; it doesn't leave the page behind it.
import { useEffect, useRef } from "react";
import { useLocation, useNavigate, type NavigateFunction } from "react-router-dom";

/** `idx` is React Router's count of pages behind this one; `popup` marks the entry a pop-up added. */
type Entry = { idx?: number; popup?: number } | null;
const entry = () => window.history.state as Entry;
/** Pop-ups whose entry is already on its way out. Going back takes a moment, so a pop-up that closes just as
 *  its page goes back (either one first) would otherwise be stepped over twice, landing one page too far. */
const leaving = new Set<number>();

export function goBack(nav: NavigateFunction, fallback: string, steps = 1) {
  const now = entry();
  // A pop-up still open sits on top of its page.
  const popup = now?.popup && !leaving.has(now.popup) ? now.popup : null;
  if ((now?.idx ?? 0) >= steps) {
    if (popup) leaving.add(popup);
    nav(-(steps + (popup ? 1 : 0)));
  } else nav(fallback, { replace: true });
}

/** How this page was reached, when it is one step of a longer job. */
export interface Trail {
  steps?: number;
  /** Opened from "Approve {Day}?" to change one meal: saving returns there. */
  fromApprove?: boolean;
}

export function useTrail() {
  const nav = useNavigate();
  const trail = (useLocation().state as Trail | null) ?? {};
  const steps = trail.steps ?? 1;
  return {
    fromApprove: Boolean(trail.fromApprove),
    /** The next step, as a new page: back returns to this one. */
    next: { steps: steps + 1 } satisfies Trail,
    onTo: (to: string) => nav(to, { state: { steps: steps + 1 } satisfies Trail }),
    /** The next step, in place of this page. */
    swapTo: (to: string) => nav(to, { replace: true, state: { steps } satisfies Trail }),
    back: (fallback = "/") => goBack(nav, fallback),
    /** The job is finished: return to where it was started. */
    finish: (fallback = "/") => goBack(nav, fallback, steps),
  };
}

let last = 0;
const open = new Set<number>();
if (typeof window !== "undefined") {
  window.addEventListener("popstate", () => {
    const id = entry()?.popup;
    // The entry of a pop-up that is long closed (a link inside it was tapped): step over it.
    if (id && !open.has(id)) window.history.back();
  });
}

/** While `on`, the phone's back calls `close` and stays on the page. */
export function useBackCloses(close: () => void, on = true) {
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    if (!on) return;
    const id = ++last;
    let popped = false;
    // A moment later, so that React's double run of effects in development adds one entry, not two.
    let added = false;
    const add = setTimeout(() => {
      added = true;
      open.add(id);
      window.history.pushState({ ...window.history.state, popup: id }, "");
    }, 0);
    const onPop = () => {
      if (!added || entry()?.popup === id) return;
      popped = true;
      open.delete(id);
      latest.current();
    };
    window.addEventListener("popstate", onPop);
    return () => {
      clearTimeout(add);
      window.removeEventListener("popstate", onPop);
      open.delete(id);
      // Closed by a button: take its entry away again, unless the person has already moved on.
      if (added && !popped && entry()?.popup === id && !leaving.has(id)) {
        leaving.add(id);
        window.history.back();
      }
    };
  }, [on]);
}
