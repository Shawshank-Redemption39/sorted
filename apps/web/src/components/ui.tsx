import { useEffect, useState, type ReactNode } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { goBack, useBackCloses } from "../lib/back";
import { useDockAway } from "../lib/dockAway";
import { Sign } from "./Sign";

/** `back`: ‹ returns to the page the person came from. A path is where it goes when there is none. */
export function Top({ title, back, right }: { title?: ReactNode; back?: string | true; right?: ReactNode }) {
  const nav = useNavigate();
  return (
    <div className="top">
      {back && (
        <button className="back" aria-label="Back" onClick={() => goBack(nav, back === true ? "/" : back)}>
          <Sign of="back" size={22} weight={2.2} />
        </button>
      )}
      {title && <h1>{title}</h1>}
      {right && <div className="right">{right}</div>}
    </div>
  );
}

export function Chip({ on, onClick, children }: { on?: boolean; onClick?: () => void; children: ReactNode }) {
  return (
    <button type="button" className={`chip${on ? " on" : ""}`} onClick={onClick} aria-pressed={on}>
      {children}
    </button>
  );
}

export function Stepper({ value, onChange, min = 1, max = 20 }: { value: number; onChange: (n: number) => void; min?: number; max?: number }) {
  return (
    <div className="stepper">
      <button type="button" aria-label="Fewer" disabled={value <= min} onClick={() => onChange(value - 1)}>
        <Sign of="minus" size={20} />
      </button>
      <span className="val">{value}</span>
      <button type="button" aria-label="More" disabled={value >= max} onClick={() => onChange(value + 1)}>
        <Sign of="plus" size={20} />
      </button>
    </div>
  );
}

/** The family's three tabs: Meals, Groceries and House, in one block fixed to the bottom. `strip` is
 *  the dark band on top of it, for the one thing to do next on this tab (or the cart, on Groceries).
 *  Screens inside a tab keep it lit. */
export function BottomNav({ listCount, houseCount, strip }: { listCount?: number; houseCount?: number; strip?: ReactNode }) {
  const { pathname } = useLocation();
  useDockAway();
  const inside = (paths: string[]) => (paths.some((p) => pathname === p || pathname.startsWith(p + "/")) ? "active" : undefined);
  const badge = (n: number | undefined, what: string) => (n ? <span className="badge" aria-label={`${n} ${what}`}>{n}</span> : null);
  return (
    <div className={`dock${strip ? " with-strip" : ""}`}>
      {strip}
      <nav className="nav three" aria-label="Main">
        <NavLink to="/" end className={inside(["/pick", "/check", "/tomorrow", "/dish"])}>
          <Icon name="meals" />
          Meals
        </NavLink>
        <NavLink to="/groceries" className={inside(["/list", "/zepto", "/at-home"])}>
          <Icon name="basket" />
          Groceries{badge(listCount, "to buy")}
        </NavLink>
        <NavLink to="/house" className={inside(["/money"])}>
          <Icon name="home" />
          House{badge(houseCount, "waiting for you")}
        </NavLink>
      </nav>
    </div>
  );
}

/** The dark band above the tabs: what to do, and one button. */
export function Strip({ title, sub, kicker, act, tone }: { title: ReactNode; sub?: ReactNode; kicker?: ReactNode; act?: ReactNode; tone?: "go" | "no" }) {
  return (
    <div className={`strip${tone ? ` ${tone}` : ""}`} role={tone ? "status" : undefined}>
      <span className="strip-text">
        {kicker && <span className="strip-kicker">{kicker}</span>}
        <b>{title}</b>
        {sub && <small>{sub}</small>}
      </span>
      {act}
    </div>
  );
}

export type IconName = "meals" | "right" | "plus" | "home" | "pick" | "list" | "settings" | "check" | "bell" | "whatsapp" | "copy" | "calendar" | "rupee" | "table" | "basket" | "kitchen" | "heart";

export function Icon({ name }: { name: IconName }) {
  const p = { width: 22, height: 22, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.9, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
  switch (name) {
    case "basket":
      return <svg {...p}><path d="M4 9.5h16l-1.6 9.5H5.6L4 9.5Z" /><path d="M8.5 9.5 12 4l3.5 5.5" /><path d="M9.5 13v3M14.5 13v3" /></svg>;
    case "meals":
      return <svg {...p}><path d="M3 11h18a9 9 0 0 1-6 8.5V21H9v-1.5A9 9 0 0 1 3 11Z" /><path d="M8 7c0-2 2-2 2-4M14 7c0-2 2-2 2-4" /></svg>;
    case "right":
      return <svg {...p} width={18} height={18}><path d="m8.5 5 7 7-7 7" /></svg>;
    case "plus":
      return <svg {...p}><path d="M12 5v14M5 12h14" /></svg>;
    case "home":
      return <svg {...p}><path d="M3 11.5 12 4l9 7.5" /><path d="M5.5 10v9.5h13V10" /></svg>;
    case "pick":
      return <svg {...p}><path d="M4 13h16a8 8 0 0 1-16 0Z" /><path d="M9 9c0-2 1.5-2 1.5-4M13 9c0-2 1.5-2 1.5-4" /></svg>;
    case "list":
      return <svg {...p}><path d="M9 6h11M9 12h11M9 18h11" /><path d="m3.5 6 1 1 2-2M3.5 12l1 1 2-2M3.5 18l1 1 2-2" /></svg>;
    case "settings":
      return <svg {...p}><circle cx="12" cy="12" r="3" /><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" /></svg>;
    case "check":
      return <svg {...p}><path d="m5 12.25 4.5 4.5 9.5-9.5" /></svg>;
    case "bell":
      return <svg {...p}><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15Z" /><path d="M10 20.5a2 2 0 0 0 4 0" /></svg>;
    case "whatsapp":
      return <svg {...p}><path d="M4 20l1.3-3.8A8 8 0 1 1 8 19Z" /><path d="M9 9.5c0 3 2.5 5.5 5.5 5.5l1-1.5-2-1-1 1c-1 0-2.5-1.5-2.5-2.5l1-1-1-2Z" /></svg>;
    case "calendar":
      return <svg {...p}><rect x="4" y="5.5" width="16" height="14.5" rx="2.5" /><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" /></svg>;
    case "rupee":
      return <svg {...p}><path d="M7 5h10M7 9.5h10M7 5h3a4.5 4.5 0 0 1 0 9H7l7 6" /></svg>;
    case "table":
      return <svg {...p}><ellipse cx="12" cy="9" rx="9" ry="3.5" /><path d="M5 11.5V19M19 11.5V19M12 12.5V20" /></svg>;
    case "kitchen":
      return <svg {...p}><rect x="5" y="3.5" width="14" height="17" rx="2.5" /><path d="M5 10h14M9 6.5v1.5M9 13v3" /></svg>;
    case "heart":
      return <svg {...p}><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z" /></svg>;
    case "copy":
      return <svg {...p}><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8" /></svg>;
  }
}

/** One line of a list that opens something: a name, a quiet line under it, and an arrow. */
export function RowLink({ title, sub, to, onClick }: { title: ReactNode; sub?: ReactNode; to?: string; onClick?: () => void }) {
  const inside = (
    <>
      <span className="grow stack tight">
        <b>{title}</b>
        {sub && <span className="sub">{sub}</span>}
      </span>
      <Icon name="right" />
    </>
  );
  return to ? (
    <Link className="row-link" to={to}>
      {inside}
    </Link>
  ) : (
    <button className="row-link" onClick={onClick}>
      {inside}
    </button>
  );
}

/** The phone's back closes it. `backLeaves`: the page behind is already finished, so back leaves that page instead. */
export function Sheet({ onClose, backLeaves, children }: { onClose: () => void; backLeaves?: boolean; children: ReactNode }) {
  useBackCloses(onClose, !backLeaves);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  // A quick second tap on the button that closed it must not land on what was behind that button.
  useEffect(
    () => () => {
      const shield = document.createElement("div");
      shield.className = "tap-shield";
      document.body.append(shield);
      setTimeout(() => shield.remove(), 350);
    },
    [],
  );
  return (
    <div className="sheet-back" onClick={onClose}>
      <div className="sheet" role="dialog" onClick={(e) => e.stopPropagation()}>
        <div className="handle" />
        {children}
      </div>
    </div>
  );
}

export interface ToastMsg {
  text: string;
  action?: { label: string; run: () => void };
}

export function useToast() {
  const [toast, setToast] = useState<ToastMsg | null>(null);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(t);
  }, [toast]);
  const node = toast ? (
    <div className="toast" role="status">
      <span>{toast.text}</span>
      {toast.action && (
        <button
          onClick={() => {
            toast.action!.run();
            setToast(null);
          }}
        >
          {toast.action.label}
        </button>
      )}
    </div>
  ) : null;
  return { show: setToast, node };
}

export function Spinner() {
  return (
    <div className="splash">
      <div className="spinner" />
    </div>
  );
}

export function ErrorNote({ error }: { error: string | null | undefined }) {
  return error ? <div className="error">{error}</div> : null;
}

/** "veg" dot, as Indian packs show it. Every catalog dish in the pilot list is marked. */
export function StateDot({ tone }: { tone: "go" | "wait" | "act" | "off" }) {
  return <span className={`sdot ${tone}`} aria-hidden />;
}
