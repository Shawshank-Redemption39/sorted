import { useEffect, useState, type ReactNode } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import type { Level } from "../lib/engines";
import { Icon } from "./icons";
import { Jar } from "./food";

export function Top({ title, back, right }: { title?: ReactNode; back?: string | true; right?: ReactNode }) {
  const nav = useNavigate();
  return (
    <div className="top">
      {back && (
        <button className="back" aria-label="Back" onClick={() => (back === true ? nav(-1) : nav(back))}>
          <Icon name="back" size={20} />
        </button>
      )}
      {title && <h1>{title}</h1>}
      {right && <div className="right">{right}</div>}
    </div>
  );
}

export function Progress({ step, of }: { step: number; of: number }) {
  return (
    <div className="stack tight">
      <div className="progress">
        {Array.from({ length: of }, (_, i) => (
          <span key={i} className={i < step ? "on" : ""} />
        ))}
      </div>
      <div className="step-label">
        Step {step} of {of}
      </div>
    </div>
  );
}

export function Chip({ on, onClick, children, soft, small }: { on?: boolean; onClick?: () => void; children: ReactNode; soft?: boolean; small?: boolean }) {
  return (
    <button type="button" className={`chip${on ? " on" : ""}${soft ? " soft" : ""}${small ? " sm" : ""}`} onClick={onClick} aria-pressed={on}>
      {children}
    </button>
  );
}

export function Choice({ on, onClick, title, sub }: { on: boolean; onClick: () => void; title: ReactNode; sub?: ReactNode }) {
  return (
    <button type="button" className={`choice${on ? " on" : ""}`} onClick={onClick} aria-pressed={on}>
      <span className="dot" />
      <span>
        <div className="title">{title}</div>
        {sub && <div className="sub">{sub}</div>}
      </span>
    </button>
  );
}

export function Stepper({ value, onChange, min = 0, max = 99, step = 1 }: { value: number; onChange: (n: number) => void; min?: number; max?: number; step?: number }) {
  return (
    <div className="stepper">
      <button type="button" aria-label="Less" disabled={value <= min} onClick={() => onChange(Math.max(min, Math.round((value - step) * 10) / 10))}>
        −
      </button>
      <span className="val">{value}</span>
      <button type="button" aria-label="More" disabled={value >= max} onClick={() => onChange(Math.min(max, Math.round((value + step) * 10) / 10))}>
        +
      </button>
    </div>
  );
}

export const LEVEL_LABEL: Record<Level, string> = { plenty: "Plenty", some: "Some", running_out: "Running out", out: "Out" };
const LEVELS: Level[] = ["plenty", "some", "running_out", "out"];

export function LevelPicker({ value, onChange }: { value: Level | null; onChange: (l: Level) => void }) {
  return (
    <div className="levels">
      {LEVELS.map((l) => (
        <button type="button" key={l} className={`${l}${value === l ? " on" : ""}`} onClick={() => onChange(l)}>
          <Jar level={l} size={34} />
          {LEVEL_LABEL[l]}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} className={`switch${on ? " on" : ""}`} onClick={() => onChange(!on)} />;
}

export function BottomNav() {
  return (
    <nav className="nav">
      <NavLink to="/" end>
        <span className="ic"><Icon name="home" /></span>Home
      </NavLink>
      <NavLink to="/plan">
        <span className="ic"><Icon name="plan" /></span>Plan
      </NavLink>
      <NavLink to="/list">
        <span className="ic"><Icon name="bag" /></span>List
      </NavLink>
      <NavLink to="/kitchen">
        <span className="ic"><Icon name="jar" /></span>Kitchen
      </NavLink>
    </nav>
  );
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
