// The cut-out look's shared pieces: round buttons, floating plates, the dock for the one pill,
// and the ingredient stack row. Styles in cutout.css.
import type { CSSProperties, ReactNode } from "react";
import { Link } from "react-router-dom";
import { Ing, Plate } from "./Plate";

type DishLike = { name: string; dish_id?: string | null; ingredients?: { item_id: string | null; name: string }[] };
export const ingsOf = (d: DishLike) => (d.ingredients ?? []).map((i) => i.item_id ?? i.name);

/** A plate floating on the page: the dish (or an empty stoneware plate), its name, a status line. */
export function FloatPlate({
  dish,
  size,
  to,
  state,
  onClick,
  label,
  sub,
  tone,
  day,
  i = 0,
  ariaLabel,
  style,
}: {
  dish: DishLike | null;
  size: number;
  to?: string;
  /** Passed on with the link: which step of a job this is (lib/back). */
  state?: unknown;
  onClick?: () => void;
  label?: ReactNode;
  sub?: ReactNode;
  tone?: "ok" | "mu" | "act";
  day?: string;
  i?: number;
  ariaLabel?: string;
  style?: CSSProperties;
}) {
  const body = (
    <>
      <span className="bob" style={{ "--d": `${5.2 + (i % 3) * 0.9}s`, "--dl": `-${i * 1.3}s` } as CSSProperties}>
        <span>{dish ? <Plate name={dish.name} id={dish.dish_id} ings={ingsOf(dish)} size={size} /> : <span className="plate-empty stone" style={{ width: size, height: size }} />}</span>
      </span>
      {day && <span className="day-k">{day}</span>}
      {label && <b>{label}</b>}
      {sub && <small className={tone === "act" ? "" : tone ?? ""}>{sub}</small>}
    </>
  );
  if (to)
    return (
      <Link className="float-plate" to={to} state={state} aria-label={ariaLabel} style={style}>
        {body}
      </Link>
    );
  if (onClick)
    return (
      <button type="button" className="float-plate" onClick={onClick} aria-label={ariaLabel} style={style}>
        {body}
      </button>
    );
  return (
    <span className="float-plate" style={style}>
      {body}
    </span>
  );
}

/** One ingredient as a big stoneware dish, its name and amount, and whatever goes on the right. */
export function StackRow({ id, name, amt, side, out, children }: { id?: string | null; name: string; amt?: ReactNode; side?: ReactNode; out?: boolean; children?: ReactNode }) {
  return (
    <div className={`stack-row${out ? " out" : ""}`}>
      <Ing id={id} name={name} size={76} />
      <span className="nm">
        <b>{name}</b>
        {amt && <span className="amt">{amt}</span>}
        {children}
      </span>
      {side && <span className="side">{side}</span>}
    </div>
  );
}

/** The floating bottom pill (and an optional line or text link under it). */
export function Dock({ children }: { children: ReactNode }) {
  return <div className="dock">{children}</div>;
}

const ICONS = {
  calendar: <path d="M4 7.5A2.5 2.5 0 0 1 6.5 5h11A2.5 2.5 0 0 1 20 7.5v10a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.5v-10ZM4 10h16M8.5 3.5v3M15.5 3.5v3" />,
  bag: <path d="M5.5 8.5h13l-1 11.5h-11l-1-11.5ZM9 8.5V7a3 3 0 0 1 6 0v1.5" />,
  search: <path d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14Zm9 2-3.5-3.5" />,
};

/** A round button with an icon: orange for the screen's way back or main tool, white otherwise. */
export function Circle({ to, icon, label, orange, badge }: { to: string; icon: keyof typeof ICONS; label: string; orange?: boolean; badge?: number }) {
  return (
    <Link className={`circle${orange ? " or" : ""}`} to={to} aria-label={badge ? `${label}, ${badge}` : label}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {ICONS[icon]}
      </svg>
      {badge ? <span className="badge">{badge}</span> : null}
    </Link>
  );
}
