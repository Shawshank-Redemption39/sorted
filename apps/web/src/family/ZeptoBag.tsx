// The kraft paper Zepto bag, the hero of every Zepto moment (cart, bill, paying, paid).
// Ported from the prototype's BAGSVG (sort-my-kitchen/proto/index.html): the inner back wall and
// back handle, the front handle, then the front panel with Zepto's purple marks. It is decoration
// only; the words beside it say what is going on. Styles in shop.css (.zbag).
import { useId, useRef, type CSSProperties } from "react";
import { useBagHome } from "../lib/motion";

const KR = "#B8946C";
const PU = "#5E2E72";

function Rope({ d }: { d: string }) {
  return (
    <>
      <path d={d} fill="none" stroke="#D9C4A0" strokeWidth="5.4" strokeLinecap="round" />
      <path d={d} fill="none" stroke="#A88E68" strokeWidth="5.4" strokeDasharray="1.6 2.6" strokeLinecap="butt" opacity=".75" />
      <path d={d} fill="none" stroke="#F2E6CF" strokeWidth="1.2" opacity=".55" transform="translate(-1 -1)" />
    </>
  );
}

function RingE({ cx, cy }: { cx: number; cy: number }) {
  return (
    <g transform={`translate(${cx} ${cy})`} fill="none" stroke={PU} strokeWidth="5">
      <circle r="33" />
      <path d="M15 6A16 16 0 1 1 15 -7" strokeLinecap="round" />
      <path d="M-14 0H16" />
    </g>
  );
}

const DOTS_TOP = [[66, 128], [72, 120], [136, 170], [142, 178], [131, 178], [70, 178], [63, 184]];
const DOTS_BREAD = [[6, 298], [16, 290], [28, 300], [18, 312], [34, 288], [8, 316]];

/**
 * The bag. `size` is its width in px (it is 1.65 times as tall). `tilt` rotates it (degrees);
 * `float` makes it bob gently (off when the person asked for less motion). `flying` is the bag that
 * is being filled: every other bag takes over from the one on the screen before it (lib/motion).
 */
export function ZeptoBag({ size = 180, tilt = 0, float = true, flying = false, className = "", style }: { size?: number; tilt?: number; float?: boolean; flying?: boolean; className?: string; style?: CSSProperties }) {
  const ref = useRef<HTMLSpanElement>(null);
  useBagHome(ref, !flying && size >= 90);
  const u = useId().replace(/:/g, "");
  const id = (k: string) => `${k}${u}`;
  return (
    <span ref={ref} className={`zbag${float ? " float" : ""} ${className}`} style={{ width: size, height: size * 1.65, ...style }} aria-hidden="true">
      <span className="zbag-in" style={{ rotate: `${tilt}deg` }}>
        <span className="zbag-sh" />
        <svg viewBox="0 0 200 330">
          <defs>
            <linearGradient id={id("kin")} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#A68259" />
              <stop offset="1" stopColor="#6F5235" />
            </linearGradient>
          </defs>
          <Rope d="M58 96 C52 20 148 14 142 96" />
          <path d="M4 104 L9 86 H191 L196 104 Z" fill={`url(#${id("kin")})`} />
          <path d="M9 86 H191" stroke="#C9A77E" strokeWidth="1.6" />
        </svg>
        <span className="zbag-items" />
        <svg viewBox="0 0 200 330">
          <Rope d="M66 112 C58 36 150 30 138 112" />
        </svg>
        <svg viewBox="0 0 200 330">
          <defs>
            <filter id={id("kfib")} x="0" y="0" width="100%" height="100%">
              <feTurbulence type="fractalNoise" baseFrequency="1.1 .35" numOctaves={2} seed={4} />
              <feColorMatrix values="0 0 0 0 .32 0 0 0 0 .22 0 0 0 0 .12 0 0 0 .5 -.12" />
            </filter>
            <linearGradient id={id("kside")} x1="0" x2="1">
              <stop offset="0" stopColor="#000" stopOpacity=".12" />
              <stop offset=".12" stopOpacity="0" />
              <stop offset=".86" stopOpacity="0" />
              <stop offset="1" stopColor="#000" stopOpacity=".16" />
            </linearGradient>
            <linearGradient id={id("ktop")} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#fff" stopOpacity=".16" />
              <stop offset=".25" stopColor="#fff" stopOpacity="0" />
              <stop offset="1" stopColor="#000" stopOpacity=".08" />
            </linearGradient>
            <clipPath id={id("kclip")}>
              <rect x="0" y="100" width="200" height="230" />
            </clipPath>
          </defs>
          <rect x="0" y="100" width="200" height="230" fill={KR} />
          <g clipPath={`url(#${id("kclip")})`} opacity=".93">
            <RingE cx={-2} cy={150} />
            <RingE cx={200} cy={148} />
            <g transform="translate(100 150) rotate(36)" fill={PU}>
              <rect x="-11" y="-48" width="22" height="9" rx="2.5" />
              <rect x="-9" y="-41" width="18" height="16" rx="2" />
              <path d="M-9 -27 C-9 -20 -21 -18 -21 -8 V26 Q-21 34 -13 34 H13 Q21 34 21 26 V-8 C21 -18 9 -20 9 -27Z" />
              <rect x="-13" y="-6" width="5" height="30" rx="2.5" fill={KR} opacity=".55" />
            </g>
            <g fill={PU}>
              {DOTS_TOP.map(([x, y], i) => (
                <circle key={i} cx={x} cy={y} r="1.7" />
              ))}
            </g>
            <text x="100" y="240" textAnchor="middle" fontFamily="Archivo,system-ui,sans-serif" fontWeight="800" fontSize="47" letterSpacing="-1.5" fill={PU}>
              zepto
            </text>
            <path d="M-14 334 V292 C-14 276 2 270 12 275 C21 265 44 267 48 282 C57 288 55 301 46 305 V334" fill="none" stroke={PU} strokeWidth="5" strokeLinejoin="round" />
            <g fill={PU}>
              {DOTS_BREAD.map(([x, y], i) => (
                <circle key={i} cx={x} cy={y} r="1.8" />
              ))}
            </g>
            <path d="M126 272 H210 L164 336 M126 272 V286 H186 L146 336" fill="none" stroke={PU} strokeWidth="5" strokeLinejoin="round" />
          </g>
          <rect x="0" y="100" width="200" height="230" filter={`url(#${id("kfib")})`} opacity=".55" />
          <rect x="0" y="100" width="200" height="230" fill={`url(#${id("kside")})`} />
          <rect x="0" y="100" width="200" height="230" fill={`url(#${id("ktop")})`} />
          <path d="M0 100.6 H200" stroke="#D8BC96" strokeWidth="1.4" />
          <path d="M0 113 H200" stroke="#000" strokeOpacity=".07" strokeWidth="1" />
        </svg>
      </span>
    </span>
  );
}

/** A small kraft bag mark, for a past Zepto order in a list. */
export function BagMark() {
  return <i className="zbag-mark" aria-hidden="true" />;
}
