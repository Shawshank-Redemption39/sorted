// The food moves: one engine for every flight in the app, ported from the prototype
// (sort-my-kitchen/proto/index.html), with its curves.
//   - tap a plate: the other plates drift away, the plate glides to its place, parts in two, and what
//     goes into the dish comes out of it and settles into the list (useOpening)
//   - order: the screen floods purple from the corner, the paper bag rises, and what is missing is
//     tossed into it while Zepto is asked (pour, ZeptoBag's useBagHome)
//   - the bag is one bag: it glides from screen to screen instead of blinking (useBagHome)
//   - add something in Groceries: it hops into the cart bar (watchFood)
// Rules: it is decoration only. Every page works and can be tapped without waiting for it, it only
// moves copies of pictures (never words) on a layer nothing can read or tap, and it is all off when
// the phone asks for less motion. A move is sampled from a curve, so it never stops in mid-air.
import { useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { createRoot, type Root } from "react-dom/client";

export const still = () => typeof matchMedia === "undefined" || matchMedia("(prefers-reduced-motion: reduce)").matches || !("animate" in Element.prototype);

type Ease = (t: number) => number;
const out: Ease = (t) => 1 - (1 - t) ** 4; // quick start, long soft landing
const inOut: Ease = (t) => (t < 0.5 ? 8 * t ** 4 : 1 - (-2 * t + 2) ** 4 / 2); // gentle at both ends
const leave: Ease = (t) => t ** 2.6; // slow start, leaves fast
const swell: Ease = (t) => 0.5 * t + 0.5 * (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2); // a wave rolling in, moving from the first moment
const spring: Ease = (t) => 1 - Math.exp(-8 * t) * (Math.cos(8 * t) + Math.sin(8 * t)); // settles with a small overshoot
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const clamp = (v: number) => Math.min(1, Math.max(0, v));

/** A page fades in as it opens; not when something on it is still flying in from the page before. */
const noFade = (el: Element) => el.closest<HTMLElement>(".page")?.style.setProperty("animation", "none");

/** Where something is: the middle of it on the screen, its size, turn, tilt and how solid it is. */
interface Pos {
  x: number;
  y: number;
  s: number;
  r: number;
  rx: number;
  o: number;
}
const at = (x: number, y: number, more: Partial<Pos> = {}): Pos => ({ x, y, s: 1, r: 0, rx: 0, o: 1, ...more });
const css = (p: Pos) => `translate(${p.x.toFixed(2)}px,${p.y.toFixed(2)}px)${p.rx ? ` perspective(800px) rotateX(${p.rx.toFixed(2)}deg)` : ""} rotate(${p.r.toFixed(2)}deg) scale(${p.s.toFixed(4)})`;

interface How {
  dur: number;
  ease?: Ease;
  /** Bends the path sideways, as a part of the distance. */
  arc?: number;
  delay?: number;
  fade?: Ease;
}
/** Moves something from one place to another along a curve. Places are offsets from where it lies now. */
function go(el: Element, a: Pos, b: Pos, { dur, ease = inOut, arc = 0, delay = 0, fade }: How): Promise<unknown> {
  const n = Math.max(14, Math.round(dur / 14));
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const [cx, cy] = [(a.x + b.x) / 2 - dy * arc, (a.y + b.y) / 2 + dx * arc];
  const frames: Keyframe[] = [];
  for (let i = 0; i <= n; i++) {
    const k = ease(i / n);
    const u = 1 - k;
    const x = arc ? u * u * a.x + 2 * u * k * cx + k * k * b.x : a.x + dx * k;
    const y = arc ? u * u * a.y + 2 * u * k * cy + k * k * b.y : a.y + dy * k;
    frames.push({ transform: css({ x, y, s: mix(a.s, b.s, k), r: mix(a.r, b.r, k), rx: mix(a.rx, b.rx, k), o: 1 }), opacity: clamp(mix(a.o, b.o, fade ? fade(i / n) : clamp(k))) });
  }
  return el.animate(frames, { duration: dur, delay, easing: "linear", fill: "both" }).finished.catch(() => {});
}

// ---------- The layer things fly on ----------

/** A layer over the page for one flight. It can't be tapped or read, and it takes itself away. */
function stage(ms = 4000): HTMLElement {
  const el = document.createElement("div");
  el.className = "fly-stage";
  el.setAttribute("aria-hidden", "true");
  document.body.append(el);
  setTimeout(() => el.remove(), ms);
  return el;
}
interface Seen {
  node: HTMLElement;
  x: number;
  y: number;
  w: number;
  h: number;
}
/** A copy of a picture and where it is on the screen now. */
function copy(el: Element): Seen {
  const r = el.getBoundingClientRect();
  const node = el.cloneNode(true) as HTMLElement;
  for (const img of [node, ...node.querySelectorAll("img")]) if (img instanceof HTMLImageElement) ((img.loading = "eager"), (img.decoding = "sync"));
  node.removeAttribute("id");
  return { node, x: r.left + r.width / 2, y: r.top + r.height / 2, w: (el as HTMLElement).offsetWidth || r.width, h: (el as HTMLElement).offsetHeight || r.height };
}
/** Puts a copy on the layer, its middle at 0,0: `go` then says where on the screen it is. */
function lay(on: HTMLElement, c: Seen, cls = ""): HTMLElement {
  const box = document.createElement("span");
  box.className = `fly ${cls}`;
  Object.assign(box.style, { width: `${c.w}px`, height: `${c.h}px`, left: `${-c.w / 2}px`, top: `${-c.h / 2}px` });
  box.append(c.node);
  on.append(box);
  return box;
}
const onScreen = (r: DOMRect) => r.width > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;

/** Out through the nearest edge, on a gentle curve. */
function edge(x: number, y: number) {
  const [ex, ey] = [x - innerWidth / 2, y - innerHeight * 0.4];
  const len = Math.hypot(ex, ey) || 1;
  const far = Math.max(innerWidth, innerHeight) * 0.85;
  return { x: x + (ex / len) * far, y: y + (ey / len) * far, side: ex > 0 ? 1 : -1, len };
}

// ---------- A plate that was tapped ----------

const PLATE = ".meal-plate, .plate-img";
let tapped: { hero: Seen; others: Seen[]; at: number } | null = null;

/** Remembers the plate under a tap, so the next page can carry on with it. */
function remember(hero: Element, others: Element[] = []) {
  tapped = { hero: copy(hero), others: others.map(copy), at: performance.now() };
}
/** The order was given: its plate lands on the next page. */
export function carryPlate() {
  const el = document.querySelector(".order-head .meal-plate");
  if (!still() && el && onScreen(el.getBoundingClientRect())) remember(el);
}
function takeTapped() {
  const t = tapped;
  tapped = null;
  return t && performance.now() - t.at < 1500 ? t : null;
}

/** Listens for taps on food, once for the whole app. */
export function watchFood(): () => void {
  const on = (e: Event) => {
    if (still() || !(e.target instanceof Element)) return;
    const tap = e.target.closest("a, button");
    if (!tap) return;
    if (tap instanceof HTMLAnchorElement && /\/zepto(\?|$)/.test(tap.href)) return leavePage();
    if (tap.matches(".g-add:not(.on), .g-pic") && !tap.closest(".on")) return hop(tap);
    const plate = tap.querySelector(PLATE);
    if (!plate || plate.getBoundingClientRect().width < 60) return;
    const rest = [...document.querySelectorAll(".float-plate")].filter((x) => x !== tap && onScreen(x.getBoundingClientRect())).map((x) => x.querySelector(PLATE));
    remember(plate, rest.filter((x): x is Element => Boolean(x)).slice(0, 8));
  };
  document.addEventListener("click", on, true);
  return () => document.removeEventListener("click", on, true);
}

/** On the way to a purple page: the page that is left stays under the purple until it is covered. */
let left: { page: HTMLElement; at: number } | null = null;
function leavePage() {
  const page = document.querySelector<HTMLElement>(".page:not(.zp-purple)");
  if (!page) return;
  const node = page.cloneNode(true) as HTMLElement;
  Object.assign(node.style, { marginTop: `${-scrollY}px`, animation: "none" });
  for (const x of node.querySelectorAll("[id]")) x.removeAttribute("id");
  left = { page: node, at: performance.now() };
}

/** Groceries: what was added hops into the cart bar. */
function hop(tap: Element) {
  const from = tap.closest(".g-tile, .g-row")?.querySelector(".g-pic > *, .g-ph > *");
  if (!from || !tap.closest(".groc, .g-over") || (tap as HTMLButtonElement).disabled) return;
  const c = copy(from);
  setTimeout(() => {
    // The bar comes with the first thing in it: until then, to where it will be.
    const bar = document.querySelector(".strip");
    if (!bar) return;
    const pics = (bar.querySelector(".g-stack") ?? bar).getBoundingClientRect();
    const layer = stage(1500);
    const box = lay(layer, c);
    void toss(box, at(c.x, c.y), at(pics.left + Math.min(pics.width, 90) / 2, pics.top + pics.height / 2, { s: 34 / Math.max(c.w, 1), o: 1 })).then(() => {
      layer.remove();
      bar.animate([{ scale: "1" }, { scale: "1.03 0.96" }, { scale: "1" }], { duration: 320, easing: "ease-out" });
    });
  }, 30);
}

/** One throw: up and over, then down, only ever faster, so it never hangs in the air. Resolves on landing. */
function toss(el: Element, a: Pos, b: Pos, { delay = 0, arrive = 0 } = {}): Promise<unknown> {
  const p1 = { x: a.x + (b.x - a.x) * 0.1, y: Math.min(a.y - 24, b.y - 96) };
  const p2 = { x: b.x, y: b.y - 72 };
  const N = 120;
  const pts = Array.from({ length: N + 1 }, (_, i) => {
    const [u, v] = [i / N, 1 - i / N];
    const w = [v * v * v, 3 * v * v * u, 3 * v * u * u, u * u * u] as const;
    return { x: w[0] * a.x + w[1] * p1.x + w[2] * p2.x + w[3] * b.x, y: w[0] * a.y + w[1] * p1.y + w[2] * p2.y + w[3] * b.y };
  });
  const len = [0];
  for (let i = 1; i <= N; i++) len.push(len[i - 1]! + Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y));
  const all = len[N]!;
  const dur = Math.min(640, Math.max(340, 240 + all * 0.8));
  const n = Math.round(dur / 12);
  const frames: Keyframe[] = [];
  for (let i = 0, j = 0; i <= n; i++) {
    const t = i / n;
    const d = all * t * t * (1.5 - 0.5 * t);
    while (j < N - 1 && len[j + 1]! < d) j++;
    const k = clamp((d - len[j]!) / (len[j + 1]! - len[j]! || 1));
    const e = 1 - (1 - t) ** 3;
    frames.push({ transform: css({ x: mix(pts[j]!.x, pts[j + 1]!.x, k), y: mix(pts[j]!.y, pts[j + 1]!.y, k), s: mix(a.s, b.s, e), r: mix(a.r, b.r, e), rx: 0, o: 1 }) });
  }
  return el.animate(frames, { duration: dur, delay: Math.max(delay, arrive - dur), easing: "linear", fill: "both" }).finished.catch(() => {});
}

// ---------- Pages that carry on with the plate ----------

/** The dish opens: the tapped plate glides to `hero`, parts in two, and the pictures in `parts` come out of
 *  it into their places. Without a tapped plate (a link, a refresh) they come out of the plate that is there. */
export function useOpening(page: string, hero: string, parts: string) {
  useLayoutEffect(() => {
    const root = document.querySelector(page);
    const plate = root?.querySelector(hero);
    if (still() || !root || !plate) return;
    const from = takeTapped();
    const p = plate.getBoundingClientRect();
    const [x, y] = [p.left + p.width / 2, p.top + p.height / 2];
    let wait = 0;
    if (from) {
      const layer = stage(2600);
      const h = from.hero;
      const turn = plate.matches(".dish-float") ? 12 : 0;
      for (const o of from.others) {
        const e = edge(o.x, o.y);
        void go(lay(layer, o), at(o.x, o.y), at(e.x, e.y, { s: 0.82, r: e.side * 16, o: 0 }), { dur: 600, ease: leave, arc: e.side * -0.14, delay: e.len * 0.25, fade: leave });
      }
      const glide = 440;
      const box = lay(layer, h);
      // A plate on its own (from the search) becomes the main plate of the meal it lands in.
      const spot = (h.node.matches("img") && plate.querySelector<HTMLElement>(".plate-img")) || (plate as HTMLElement);
      const q = spot.getBoundingClientRect();
      const land = at(q.left + q.width / 2, q.top + q.height / 2, { s: spot.offsetWidth / h.w, r: turn });
      const seat = plate as HTMLElement;
      const whole = copy(seat);
      const rest = at(x, y, { r: turn });
      seat.style.visibility = "hidden";
      // The plate parts across the middle, lets out what goes into it, and closes again.
      void go(box, at(h.x, h.y), land, { dur: glide, arc: h.x > innerWidth / 2 ? -0.1 : 0.1 }).then(() => {
        const halves = [-1, 1].map((side) => {
          const half = lay(layer, { ...whole, node: whole.node.cloneNode(true) as HTMLElement }, side < 0 ? "half half-top" : "half half-bottom");
          const n = 40;
          const frames = Array.from({ length: n + 1 }, (_, i) => {
            const t = i / n;
            const open = t < 0.42 ? out(t / 0.42) : 1 - inOut((t - 0.42) / 0.58);
            return { transform: css({ ...rest, y: y + side * open * p.height * (side < 0 ? 0.2 : 0.1), rx: side * open * 26 }) };
          });
          return half.animate(frames, { duration: 720, easing: "linear", fill: "both" }).finished;
        });
        box.style.visibility = "hidden";
        void Promise.allSettled(halves).then(() => {
          seat.style.visibility = "";
          layer.remove();
        });
      });
      wait = glide + 20;
    }
    unfold([...root.querySelectorAll(parts)], x, y, wait);
    // Once, as the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

/** Pictures come out of one point and spring into their places; the words beside each slide in after it. */
function unfold(els: Element[], x: number, y: number, wait = 0) {
  els
    .filter((el) => onScreen(el.getBoundingClientRect()))
    .slice(0, 12)
    .forEach((el, i) => {
      const r = el.getBoundingClientRect();
      const delay = wait + i * 40;
      void go(el, at(x - r.left - r.width / 2, y - r.top - r.height / 2, { s: 0.5, o: 0, rx: 50 }), at(0, 0, { o: Number(getComputedStyle(el).opacity) || 1 }), { dur: 760, ease: spring, arc: i % 2 ? 0.05 : -0.05, delay, fade: out }).then(() => el.getAnimations().forEach((a) => !(a instanceof CSSAnimation) && a.cancel()));
      for (const say of el.parentElement?.matches(".stack-row") ? [...el.parentElement.children].slice(1) : [])
        say.animate([{ opacity: 0, translate: "-14px 0" }, { opacity: 1, translate: "0 0" }], { duration: 420, delay: delay + 170, easing: "cubic-bezier(0.16, 1, 0.3, 1)", fill: "backwards" });
    });
}
/** The same for a page with no plate to open: the cart's things come out of the bag, a paid order's too.
 *  With nothing to come out of, they come from the top of their own list. */
function useUnfold(root: RefObject<HTMLElement | null>, parts: string, from?: string) {
  useLayoutEffect(() => {
    if (still() || !root.current) return;
    const o = from ? document.querySelector(from)?.getBoundingClientRect() : undefined;
    const r = root.current.getBoundingClientRect();
    unfold([...root.current.querySelectorAll(parts)], o ? o.left + o.width / 2 : r.left + r.width / 2, o ? o.top + o.height / 2 : r.top, 100);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

/** A grid of pictures that unfolds as it opens. */
export function Unfolds({ className, parts, from, children }: { className: string; parts: string; from?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useUnfold(ref, parts, from);
  return (
    <div className={className} ref={ref}>
      {children}
    </div>
  );
}

/** The plates of a page glide in from the edges, the way they left. */
export function useArrive(root: RefObject<HTMLElement | null>, again: unknown) {
  useLayoutEffect(() => {
    if (still() || !root.current) return;
    tapped = null;
    [...root.current.children].forEach((el, i) => {
      const r = el.getBoundingClientRect();
      const e = edge(r.left + r.width / 2, r.top + r.height / 2);
      const off = at((e.x - r.left - r.width / 2) * 0.55, (e.y - r.top - r.height / 2) * 0.55, { s: 0.82, r: e.side * 14, o: 0 });
      void go(el, off, at(0, 0), { dur: 720, ease: out, arc: e.side * 0.14, delay: i * 40, fade: out }).then(() => el.getAnimations().forEach((a) => a.cancel()));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [again]);
}
/** The plates on a page drift out, before others take their place. */
export function driftOut(root: HTMLElement | null) {
  if (still() || !root) return;
  const layer = stage(1200);
  for (const el of root.querySelectorAll(PLATE)) {
    if (!onScreen(el.getBoundingClientRect()) || el.parentElement?.closest(".meal-plate")) continue;
    const c = copy(el);
    const e = edge(c.x, c.y);
    void go(lay(layer, c), at(c.x, c.y), at(e.x, e.y, { s: 0.82, r: e.side * 16, o: 0 }), { dur: 560, ease: leave, arc: e.side * -0.14, fade: leave });
  }
}

/** The one plate of a page: the plate of the page before glides here and grows. */
export function useLanding(ref: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const el = ref.current?.querySelector(PLATE);
    if (still() || !el) return;
    const r = el.getBoundingClientRect();
    const t = takeTapped();
    if (!t) return void go(el, at(0, 0, { s: 0.86, o: 0 }), at(0, 0), { dur: 560, ease: out, fade: out });
    noFade(el);
    void go(el, at(t.hero.x - r.left - r.width / 2, t.hero.y - r.top - r.height / 2, { s: t.hero.w / (el as HTMLElement).offsetWidth }), at(0, 0), { dur: 640, arc: 0.12 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

// ---------- Purple, and the bag ----------

/** Purple grows out of the bottom right corner, or goes back into it. */
function flood(el: Element, on: boolean): Promise<unknown> {
  const far = Math.hypot(innerWidth, innerHeight) * 1.05;
  const n = 24;
  const frames = Array.from({ length: n + 1 }, (_, i) => {
    const k = swell(i / n);
    return { clipPath: `circle(${((on ? k : 1 - k) * far).toFixed(1)}px at ${innerWidth}px ${innerHeight}px)` };
  });
  return el.animate(frames, { duration: on ? 600 : 520, easing: "linear", fill: on ? "none" : "forwards" }).finished.catch(() => {});
}
/** On a purple page: it floods in from the corner, and drains back into it when the page is left. */
export function useFlood(page: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    if (still() || !page.current) return;
    if (!pouring && !landing) {
      noFade(page.current);
      const root = document.documentElement;
      root.classList.add("flooding");
      const under = left && performance.now() - left.at < 1500 ? stage(1500) : null;
      if (under) {
        under.classList.add("fly-under");
        under.inert = true;
        const app = document.createElement("div");
        app.className = "app";
        app.append(left!.page);
        under.append(app);
      }
      left = null;
      void flood(page.current, true).then(() => {
        root.classList.remove("flooding");
        under?.remove();
      });
    }
    return () => {
      document.documentElement.classList.remove("flooding");
      queueMicrotask(() => {
        if (document.querySelector(".zp-purple")) return;
        const layer = stage(900);
        layer.classList.add("fly-purple");
        void flood(layer, false).then(() => layer.remove());
      });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

interface Pour {
  /** Everything is in the bag. */
  poured: Promise<unknown>;
  /** The bag on the next page is where this one goes. */
  land: (home: HTMLElement) => void;
  /** It didn't work out: the purple drains away and the page is there again. */
  undo: () => void;
}
let pouring: Pour | null = null;
/** Bags that wait, unseen, for the flying one to reach them. */
let landing: Set<HTMLElement> | null = null;

const BAG = 190;
/** Purple floods in, the bag rises, and each thing to buy is tossed into it. `bag` draws the bag; its
 *  `.zbag-items` is the space between its back and its front. Null when the phone wants less motion. */
export function pour(page: HTMLElement | null, words: string, bag: (size: number) => ReactNode): Pour | null {
  if (still() || !page) return null;
  pouring?.undo();
  const layer = stage(60_000);
  layer.classList.add("fly-pour");
  const purple = document.createElement("div");
  purple.className = "fly-purple";
  layer.append(purple);
  // The pictures on the page give way to their flying copies, and are back if it doesn't work out.
  const gone: HTMLElement[] = [];
  const lift = (which: string, most: number) =>
    [...page.querySelectorAll<HTMLElement>(which)]
      .filter((e) => onScreen(e.getBoundingClientRect()))
      .slice(0, most)
      .map((e) => {
        const c = copy(e);
        gone.push(e);
        e.style.visibility = "hidden";
        return c;
      });
  const things = lift(".order-sec[data-buy] .stack-row > .ing-img", 7);
  const stay = lift(".order-head .meal-plate, .at-home .ing-img", 5);
  void flood(purple, true);
  // What stays at home leaves to the left.
  stay.forEach((c, i) => void go(lay(layer, c), at(c.x, c.y), at(-innerWidth * 0.5, c.y - innerHeight * 0.05, { s: 0.7, r: -18 }), { dur: 480, arc: 0.12, delay: i * 25 }));

  const w = Math.min(innerWidth * 0.46, BAG);
  const h = w * 1.65;
  const box = document.createElement("span");
  box.className = "fly fly-bag";
  Object.assign(box.style, { width: `${w}px`, height: `${h}px`, left: `${-w / 2}px`, top: `${-h / 2}px` });
  layer.append(box);
  const root: Root = createRoot(box);
  root.render(bag(w));
  const low = at(innerWidth / 2, innerHeight * 0.6);
  const mid = at(innerWidth / 2, innerHeight * 0.44);
  let now = low;
  void go(box, at(innerWidth + w, innerHeight + h, { r: 26, s: 0.9 }), low, { dur: 500, ease: out, arc: -0.2 });

  const size = 0.4 * w;
  const mouth = low.y - h / 2 + 0.2 * h; // just above the rim
  const flights = things.map((c, i) => {
    const el = lay(layer, c);
    const x = low.x + ((i % 3) - 1) * w * 0.12;
    return toss(el, at(c.x, c.y), at(x, mouth - size * 0.6, { s: size / c.w }), { delay: 60 + i * 90, arrive: 540 + i * 120 }).then(() => {
      el.remove();
      // Between the back of the bag and its front: out of sight as it falls in.
      const inside = box.querySelector(".zbag-items");
      if (!inside) return;
      const e = document.createElement("i");
      Object.assign(e.style, { width: `${size}px`, height: `${size}px`, left: `${w / 2 + (x - low.x) - size / 2}px`, top: "0" });
      e.append(c.node);
      inside.append(e);
      const y0 = 0.2 * h - size * 1.1;
      void e.animate([{ transform: `translateY(${y0}px)` }, { transform: `translateY(${h * 0.62}px) scale(0.88)` }], { duration: 190, easing: "cubic-bezier(0.3, 0.3, 0.8, 0.9)", fill: "forwards" }).finished.then(() => e.remove(), () => {});
      box.firstElementChild?.animate([{ scale: "1" }, { scale: "1.035 0.95" }, { scale: "0.99 1.01" }, { scale: "1" }], { duration: 420, delay: 130, easing: "ease-out" });
    });
  });
  const cap = document.createElement("p");
  cap.className = "fly-cap";
  cap.textContent = words;
  layer.append(cap);

  let over = false;
  const end = () => {
    over = true;
    if (pouring === self) pouring = null;
  };
  const clear = () => {
    layer.remove();
    setTimeout(() => root.unmount(), 0);
  };
  const poured = Promise.all(flights)
    .then(() => new Promise((r) => setTimeout(r, things.length ? 240 : 420)))
    .then(async () => {
      if (over) return;
      const from = now;
      now = mid;
      cap.classList.add("on");
      await go(box, from, mid, { dur: 520 });
    });
  const self: Pour = {
    poured,
    land(home) {
      if (over) return;
      end();
      const r = home.getBoundingClientRect();
      landing = new Set([home]);
      home.style.visibility = "hidden";
      noFade(home);
      cap.classList.remove("on");
      void purple.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 320, fill: "forwards" });
      void go(box, now, at(r.left + r.width / 2, r.top + r.height / 2, { s: r.width / w }), { dur: 520 }).then(() => {
        landing?.forEach((el) => (el.style.visibility = ""));
        landing = null;
        clear();
      });
    },
    undo() {
      if (over) return;
      end();
      cap.classList.remove("on");
      gone.forEach((e) => (e.style.visibility = ""));
      void go(box, now, at(innerWidth + w, innerHeight + h, { r: 24, s: 0.9 }), { dur: 480, ease: leave, arc: 0.15 });
      void flood(purple, false).then(clear);
    },
  };
  pouring = self;
  return self;
}

let lastBag: { x: number; y: number; w: number; at: number } | null = null;
/** The bag is one bag: a new page's bag starts from where the last one was, and glides to its place. */
export function useBagHome(ref: RefObject<HTMLElement | null>, on: boolean) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !on || still()) return;
    const r = el.getBoundingClientRect();
    const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
    if (landing) {
      landing.add(el);
      el.style.visibility = "hidden";
    } else if (pouring) {
      if (el.closest(".zp-purple")) pouring.land(el); // Today changes underneath while the bag fills
    } else if (lastBag && performance.now() - lastBag.at < 400 && Math.hypot(lastBag.x - x, lastBag.y - y) > 4) {
      noFade(el);
      void go(el, at(lastBag.x - x, lastBag.y - y, { s: lastBag.w / r.width }), at(0, 0), { dur: 640, arc: 0.12 }).then(() => el.getAnimations().forEach((a) => a.cancel()));
    }
    return () => {
      const q = el.getBoundingClientRect();
      if (q.width) lastBag = { x: q.left + q.width / 2, y: q.top + q.height / 2, w: q.width, at: performance.now() };
    };
  }, [ref, on]);
}
