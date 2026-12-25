// The bottom bar moves with the reading: well down a page it slides away a little with each bit of
// scrolling, and scrolling up brings it back the same way, never all at once.
import { useEffect } from "react";
import { useLocation } from "react-router-dom";

/** Nothing moves in the first stretch of a page. */
const START = 200;
/** More than this at once is the app going back to a place, not a thumb. */
const JUMP = 300;
/** How much scrolling takes the bar from fully there to fully gone. */
const TRAVEL = 220;

export function useDockAway() {
  const { pathname } = useLocation();
  useEffect(() => {
    const body = document.body;
    let away = 0; // 0: there, 1: gone
    let rest: ReturnType<typeof setTimeout> | undefined;
    const last = new WeakMap<Element, number>();
    let reader: Element; // what was scrolled last: the page, or a list over it
    let over: Element | null = null; // the aisle or search that was open then
    const set = (to: number, glide: boolean) => {
      away = to;
      body.classList.toggle("dock-glide", glide);
      body.style.setProperty("--dock-away", to.toFixed(3));
    };
    set(0, false);
    const page = document.scrollingElement!;
    reader = page;
    last.set(page, page.scrollTop);

    const onScroll = (e: Event) => {
      const el = e.target === document ? page : (e.target as Element);
      const room = el.scrollHeight - el.clientHeight;
      if (room <= 0) return; // a row that scrolls sideways
      const y = Math.min(room, Math.max(0, el.scrollTop)); // the iPhone's bounce is not scrolling
      const moved = y - (last.get(el) ?? 0);
      last.set(el, y);
      if (!moved || el.closest(".sheet, .sheet-back, [role=dialog]")) return;
      reader = el;
      over = document.querySelector(".g-over");
      if (moved > JUMP) return;
      const next = y < START && moved > 0 ? away : Math.min(1, Math.max(0, away + moved / TRAVEL));
      // Near the top it is always on its way back, so the top of a page never lacks it.
      set(Math.min(next, y / START), Math.abs(moved) > TRAVEL / 2); // a jump glides too
      clearTimeout(rest);
      // Left halfway, it glides to the nearer end.
      rest = setTimeout(() => away > 0 && away < 1 && set(away < 0.5 ? 0 : 1, true), 160);
    };
    const onFocus = (e: FocusEvent) => {
      if ((e.target as Element).closest?.(".dock") && away > 0) set(0, true);
    };
    // A tap, or going back, can open or close an aisle, or shorten the list that was being read. Then
    // there may be nothing to scroll up, so the bar comes back by itself.
    const onMove = () => {
      if (away > 0) setTimeout(() => away > 0 && (!reader.isConnected || reader.scrollTop < START || document.querySelector(".g-over") !== over) && set(0, true), 350);
    };
    document.addEventListener("click", onMove, true);
    window.addEventListener("popstate", onMove);
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    document.addEventListener("focusin", onFocus);
    return () => {
      clearTimeout(rest);
      document.removeEventListener("click", onMove, true);
      window.removeEventListener("popstate", onMove);
      document.removeEventListener("scroll", onScroll, { capture: true });
      document.removeEventListener("focusin", onFocus);
      body.classList.remove("dock-glide");
      body.style.removeProperty("--dock-away");
    };
  }, [pathname]);
}
