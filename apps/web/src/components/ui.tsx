import { useEffect, useState, type ReactNode } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";

export function Top({ title, back, right, backLabel = "Back" }: { title?: ReactNode; back?: string | true; right?: ReactNode; backLabel?: string }) {
  const nav = useNavigate();
  return (
    <div className="top">
      {back && (
        <button className="back" aria-label={backLabel} onClick={() => (back === true ? (window.history.state?.idx > 0 ? nav(-1) : nav("/")) : nav(back))}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M14.5 5.5 8 12l6.5 6.5" />
          </svg>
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
        −
      </button>
      <span className="val">{value}</span>
      <button type="button" aria-label="More" disabled={value >= max} onClick={() => onChange(value + 1)}>
        +
      </button>
    </div>
  );
}

/** The family's three tabs: Today, Week and Groceries. Settings and the home's people live behind
 *  the profile circle on Today. Screens inside a tab keep it lit. The number on Groceries is what
 *  is still to buy. */
export function BottomNav({ listCount }: { listCount?: number }) {
  const { pathname } = useLocation();
  const inside = (paths: string[]) => (paths.some((p) => pathname === p || pathname.startsWith(p + "/")) ? "active" : undefined);
  return (
    <nav className="nav three" aria-label="Main">
      <NavLink to="/" end className={inside(["/eat", "/money", "/settings", "/dish", "/tomorrow"])}>
        <Icon name="home" />
        Today
      </NavLink>
      <NavLink to="/week" className={inside(["/pick", "/check"])}>
        <Icon name="calendar" />
        Week
      </NavLink>
      <NavLink to="/groceries" className={inside(["/list", "/kitchen", "/zepto"])}>
        <Icon name="basket" />
        Groceries{listCount ? <span className="badge">{listCount}</span> : null}
      </NavLink>
    </nav>
  );
}

export type IconName = "home" | "pick" | "list" | "settings" | "check" | "bell" | "whatsapp" | "copy" | "calendar" | "rupee" | "table" | "basket" | "kitchen" | "heart";

export function Icon({ name }: { name: IconName }) {
  const p = { width: 22, height: 22, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.9, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
  switch (name) {
    case "basket":
      return <svg {...p}><path d="M4 9.5h16l-1.6 9.5H5.6L4 9.5Z" /><path d="M8.5 9.5 12 4l3.5 5.5" /><path d="M9.5 13v3M14.5 13v3" /></svg>;
    case "home":
      return <svg {...p}><path d="M3 11.5 12 4l9 7.5" /><path d="M5.5 10v9.5h13V10" /></svg>;
    case "pick":
      return <svg {...p}><path d="M4 13h16a8 8 0 0 1-16 0Z" /><path d="M9 9c0-2 1.5-2 1.5-4M13 9c0-2 1.5-2 1.5-4" /></svg>;
    case "list":
      return <svg {...p}><path d="M9 6h11M9 12h11M9 18h11" /><path d="m3.5 6 1 1 2-2M3.5 12l1 1 2-2M3.5 18l1 1 2-2" /></svg>;
    case "settings":
      return <svg {...p}><circle cx="12" cy="12" r="3" /><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" /></svg>;
    case "check":
      return <svg {...p}><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>;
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

export function Sheet({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="sheet-back" onClick={onClose}>
      <div className="sheet" role="dialog" onClick={(e) => e.stopPropagation()}>
        <div className="handle" />
        {children}
      </div>
    </div>
  );
}

/** Ask once before something that can't be taken back. The sheet says what will happen, in words,
 *  and the safe choice is always the bigger, easier one to reach. */
export function ConfirmSheet({
  title,
  body,
  yes,
  no = "Cancel",
  danger,
  busy,
  busyLabel = "One moment…",
  onYes,
  onClose,
}: {
  title: string;
  body?: ReactNode;
  yes: string;
  no?: string;
  danger?: boolean;
  busy?: boolean;
  busyLabel?: string;
  onYes: () => void;
  onClose: () => void;
}) {
  return (
    <Sheet onClose={onClose}>
      <h3>{title}</h3>
      {body && <div className="muted">{body}</div>}
      <button className={`btn${danger ? " danger" : ""}`} disabled={busy} onClick={onYes}>
        {busy ? busyLabel : yes}
      </button>
      <button className="btn secondary" onClick={onClose}>
        {no}
      </button>
    </Sheet>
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

/** A toast that outlives the screen or card it was made on (a card that disappears once done, or a
 *  step that moves to the next screen). FlashToast, which the app keeps on every screen, shows it. */
const FLASH = "sorted-flash";
export function flash(text: string) {
  sessionStorage.setItem(FLASH, text);
  window.dispatchEvent(new Event(FLASH));
}
export function FlashToast() {
  const { show, node } = useToast();
  useEffect(() => {
    const take = () => {
      const text = sessionStorage.getItem(FLASH);
      if (!text) return;
      sessionStorage.removeItem(FLASH);
      show({ text });
    };
    take();
    window.addEventListener(FLASH, take);
    return () => window.removeEventListener(FLASH, take);
  }, [show]);
  return node;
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
