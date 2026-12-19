// iPhone, app added to the Home Screen: the first time the keyboard opens, iOS shrinks the
// screen area it gives the app and never grows it back. The bottom bar then floats about 59px
// above the bottom, with content showing under it, until the app is force-quit.
// (Known WebKit behaviour on iOS 17 and 18; see the write-up linked in the pull request.)
//
// The cure: remember the tallest the screen has been. When typing ends and the screen is still
// shorter than that, hide and show the app's full-height box in one step, which makes iOS
// measure the screen again. Nothing is painted in between, so nothing flickers.

const standalone = () => window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;

export function healStuckViewport() {
  if (!/iP(hone|ad|od)/.test(navigator.userAgent) && !(navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) return;
  if (!standalone()) return;
  let tallest = window.innerHeight;
  let wide = window.innerWidth;
  const measure = () => {
    // Turning the phone starts again: heights from the other way up don't count.
    if (window.innerWidth !== wide) {
      wide = window.innerWidth;
      tallest = window.innerHeight;
    } else tallest = Math.max(tallest, window.innerHeight);
  };
  const typing = () => {
    const a = document.activeElement;
    return a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement || a instanceof HTMLSelectElement;
  };
  const heal = () => {
    if (typing() || window.innerHeight >= tallest - 4) return;
    const box = document.querySelector<HTMLElement>(".app");
    if (!box) return;
    const y = window.scrollY;
    const was = box.style.display;
    box.style.display = "none";
    void box.offsetHeight; // make iOS lay the page out now
    box.style.display = was;
    window.scrollTo(0, y);
  };
  const soon = () => {
    setTimeout(heal, 140);
    setTimeout(heal, 600); // the keyboard's closing animation can outlast the first try
  };
  window.addEventListener("resize", measure);
  document.addEventListener("focusout", soon);
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && soon());
}
