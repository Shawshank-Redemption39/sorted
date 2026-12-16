// Sorted's own line icons. One stroke weight, rounded ends, drawn on a 24px grid,
// so the app never falls back to emoji or font glyphs that look different on every phone.
import type { ReactNode, SVGProps } from "react";

export type IconName =
  | "home"
  | "plan"
  | "bag"
  | "jar"
  | "bell"
  | "settings"
  | "back"
  | "check"
  | "clock"
  | "play"
  | "up"
  | "down"
  | "plus"
  | "close"
  | "search"
  | "chevron"
  | "leaf"
  | "spark"
  | "pause"
  | "chat";

const PATHS: Record<IconName, ReactNode> = {
  // A thali seen from above: the home of the day's food.
  home: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="9" cy="10" r="2.2" />
      <circle cx="14.5" cy="9.5" r="1.8" />
      <path d="M8.5 15.2c1.8 1 5.2 1 7 0" />
    </>
  ),
  plan: (
    <>
      <rect x="3.5" y="5" width="17" height="15" rx="3" />
      <path d="M3.5 9.5h17M8 3v4M16 3v4" />
      <path d="M8 13.5h3M8 16.5h6" />
    </>
  ),
  bag: (
    <>
      <path d="M5 8.5h14l-1.2 10.2a2 2 0 0 1-2 1.8H8.2a2 2 0 0 1-2-1.8L5 8.5Z" />
      <path d="M9 10.5V7a3 3 0 0 1 6 0v3.5" />
    </>
  ),
  // A steel dabba jar with a lid.
  jar: (
    <>
      <rect x="6" y="3.5" width="12" height="3" rx="1.2" />
      <path d="M7 6.5h10v12a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-12Z" />
      <path d="M7 13h10" />
    </>
  ),
  bell: (
    <>
      <path d="M6.5 16.5V11a5.5 5.5 0 0 1 11 0v5.5l1.5 1.5H5l1.5-1.5Z" />
      <path d="M10 20.5a2 2 0 0 0 4 0" />
    </>
  ),
  settings: (
    <>
      <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
      <circle cx="15" cy="7" r="2" />
      <circle cx="9" cy="17" r="2" />
    </>
  ),
  back: <path d="M14.5 5.5 8 12l6.5 6.5" />,
  chevron: <path d="m9.5 6 6 6-6 6" />,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  play: <path d="M8 5.8v12.4a.8.8 0 0 0 1.2.7l10-6.2a.8.8 0 0 0 0-1.4l-10-6.2a.8.8 0 0 0-1.2.7Z" />,
  up: (
    <>
      <path d="M7.5 10.5v9h-3v-9h3Z" />
      <path d="M7.5 19.5h9.2a2 2 0 0 0 2-1.6l1.1-5.6a2 2 0 0 0-2-2.4H14V6.2a2 2 0 0 0-2-2l-4.5 6.3" />
    </>
  ),
  down: (
    <>
      <path d="M7.5 13.5v-9h-3v9h3Z" />
      <path d="M7.5 4.5h9.2a2 2 0 0 1 2 1.6l1.1 5.6a2 2 0 0 1-2 2.4H14v3.7a2 2 0 0 1-2 2l-4.5-6.3" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  close: <path d="m6.5 6.5 11 11M17.5 6.5l-11 11" />,
  search: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4 4" />
    </>
  ),
  leaf: (
    <>
      <path d="M5 19c0-8 5-13.5 14-14-.3 9-6 14-14 14Z" />
      <path d="M5 19 13 11" />
    </>
  ),
  spark: <path d="M12 3.5v4M12 16.5v4M3.5 12h4M16.5 12h4M6 6l2.5 2.5M15.5 15.5 18 18M18 6l-2.5 2.5M8.5 15.5 6 18" />,
  pause: <path d="M9 6v12M15 6v12" />,
  chat: <path d="M5 18.5V7a2.5 2.5 0 0 1 2.5-2.5h9A2.5 2.5 0 0 1 19 7v6.5a2.5 2.5 0 0 1-2.5 2.5H9l-4 2.5Z" />,
};

export function Icon({ name, size = 22, ...rest }: { name: IconName; size?: number } & SVGProps<SVGSVGElement>) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {PATHS[name]}
    </svg>
  );
}
