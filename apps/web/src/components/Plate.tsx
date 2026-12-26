// The food on its plate, as the app shows it. What each dish looks like is in plateArt.ts.
import { memo } from "react";
import { plateSvg, thaliSvg } from "./plateArt";

/** The shared colours. Drawn once, in App. */
export function PlateDefs() {
  return (
    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true">
      <defs>
        <linearGradient id="pl-st" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fdfcfa" />
          <stop offset=".38" stopColor="#d3d0c9" />
          <stop offset=".55" stopColor="#eeece7" />
          <stop offset="1" stopColor="#9c978d" />
        </linearGradient>
        <linearGradient id="pl-st2" x1="1" y1="1" x2="0" y2="0">
          <stop offset="0" stopColor="#f7f5f1" />
          <stop offset=".5" stopColor="#cbc7bf" />
          <stop offset="1" stopColor="#a7a298" />
        </linearGradient>
        <radialGradient id="pl-fl" cx=".4" cy=".34" r=".75">
          <stop offset="0" stopColor="#f3f1ec" />
          <stop offset=".7" stopColor="#dedbd4" />
          <stop offset="1" stopColor="#c4c0b7" />
        </radialGradient>
        <radialGradient id="pl-sh" cx=".42" cy=".36" r=".66">
          <stop offset="0" stopColor="#fff" stopOpacity=".22" />
          <stop offset=".6" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#2a0f00" stopOpacity=".34" />
        </radialGradient>
      </defs>
    </svg>
  );
}

// The drawings are made only of numbers and colours from this file; a dish's name never goes into them.
export const Plate = memo(function Plate({ name, size = 44 }: { name: string; size?: number }) {
  return <svg className="plate" width={size} height={size} viewBox="0 0 100 100" aria-hidden="true" dangerouslySetInnerHTML={{ __html: plateSvg(name) }} />;
});

/** The big thali on Meals: every dish of the meal on it, or empty steel when nothing is cooking. */
export const Thali = memo(function Thali({ names }: { names: string[] }) {
  return <svg className="thali" viewBox="0 0 300 300" aria-hidden="true" dangerouslySetInnerHTML={{ __html: thaliSvg(names) }} />;
}, (a, b) => a.names.join("|") === b.names.join("|"));

/** Up to three plates overlapping, for a meal's dishes; an empty dashed circle when nothing is picked. */
export function Plates({ names, size = 44 }: { names: string[]; size?: number }) {
  if (!names.length) return <span className="plate-empty" style={{ width: size, height: size }} aria-hidden="true" />;
  return (
    <span className="plates" aria-hidden="true">
      {names.slice(0, 3).map((n, i) => (
        <Plate key={i} name={n} size={size} />
      ))}
    </span>
  );
}
