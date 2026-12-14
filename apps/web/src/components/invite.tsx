import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Chip, ErrorNote } from "./ui";
import { rpc, useInvalidate, type CookLinkRow } from "../lib/data";
import { formatHouseCode } from "../lib/engines";
import { friendlyError } from "../lib/supabase";
import { clock } from "../lib/time";

const BOT_NUMBER = (import.meta.env.VITE_WHATSAPP_NUMBER as string | undefined)?.replace(/\D/g, "") ?? "";

export function cookJoinLink(code: string): string | null {
  return BOT_NUMBER ? `https://wa.me/${BOT_NUMBER}?text=${encodeURIComponent(`JOIN ${formatHouseCode(code)}`)}` : null;
}

export function familyJoinLink(code: string): string {
  return `${window.location.origin}/join?code=${formatHouseCode(code)}`;
}

export function shareOnWhatsApp(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

function Qr({ text }: { text: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    QRCode.toDataURL(text, { margin: 1, width: 360, color: { dark: "#1F4D37", light: "#FFFFFF" } }).then(setSrc, () => setSrc(null));
  }, [text]);
  return src ? <img className="qr" src={src} alt="QR code to join on WhatsApp" /> : null;
}

/** What the admin shows or sends to the cook. She joins by messaging the code to Sorted on WhatsApp. */
export function CookInvite({ code, homeName }: { code: string; homeName: string }) {
  const link = cookJoinLink(code);
  const message = link
    ? `Namaste! Please join our kitchen "${homeName}" on Sorted. Tap this link and press send on WhatsApp: ${link}`
    : `Namaste! Please join our kitchen "${homeName}" on Sorted. Send JOIN ${formatHouseCode(code)} to the Sorted WhatsApp number.`;
  return (
    <div className="card">
      <h3>Invite your cook</h3>
      <p className="small muted">She sends this code to Sorted on WhatsApp. Nothing to install. You approve her once she does.</p>
      <div className="code-box">{formatHouseCode(code)}</div>
      {link ? <Qr text={link} /> : <div className="notice">The Sorted WhatsApp number isn't set up yet, so for now share the code. The QR code appears once the number is connected.</div>}
      <a className="btn wa" href={shareOnWhatsApp(message)} target="_blank" rel="noreferrer">
        Send her the invite on WhatsApp
      </a>
    </div>
  );
}

export function FamilyInvite({ code, homeName }: { code: string; homeName: string }) {
  const link = familyJoinLink(code);
  const message = `Join "${homeName}" on Sorted so we can plan meals together: ${link}`;
  const [copied, setCopied] = useState(false);
  return (
    <div className="card">
      <h3>Invite family</h3>
      <p className="small muted">Share this link in your family group. Each person picks their name and you approve them once.</p>
      <div className="row">
        <a className="btn wa small" href={shareOnWhatsApp(message)} target="_blank" rel="noreferrer">
          Share on WhatsApp
        </a>
        <button
          className="btn secondary small"
          onClick={() => navigator.clipboard?.writeText(link).then(() => setCopied(true), () => setCopied(false))}
        >
          {copied ? "Copied" : "Copy link"}
        </button>
      </div>
    </div>
  );
}

const MEALS = [
  ["breakfast", "Breakfast"],
  ["lunch", "Lunch"],
  ["dinner", "Dinner"],
] as const;

const STATUS_LABEL: Record<string, string> = { waiting: "Asked to join", invited: "Invited", active: "Cooking here", paused: "Paused" };

/** One cook linked to this home: approve her, set her meals and time, pause or remove. */
export function CookCard({ link, isAdmin }: { link: CookLinkRow; isAdmin: boolean }) {
  const invalidate = useInvalidate();
  const [meals, setMeals] = useState<string[]>(link.meals);
  const [start, setStart] = useState((link.slot_start ?? "").slice(0, 5));
  const [end, setEnd] = useState((link.slot_end ?? "").slice(0, 5));
  const [canEdit, setCanEdit] = useState(link.can_edit_stock);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(link.status === "waiting");
  const name = link.cook?.name ?? "Cook";

  async function run(f: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await f();
      await invalidate("cook-links");
      setEditing(false);
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }
  const saveDetails = () => rpc("set_cook_link_details", { p_link_id: link.id, p_meals: meals, p_slot_start: start || null, p_slot_end: end || null, p_can_edit_stock: canEdit });
  const setStatus = (s: string) => rpc("set_cook_link_status", { p_link_id: link.id, p_status: s });
  const toggle = (v: string) => setMeals(meals.includes(v) ? meals.filter((x) => x !== v) : [...meals, v]);

  return (
    <div className={`card${link.status === "waiting" ? " warn" : ""}`}>
      <div className="row between">
        <div>
          <h3>{name}</h3>
          <div className="small muted">
            {link.cook?.phone} · {STATUS_LABEL[link.status]}
            {link.status !== "waiting" && link.slot_start ? ` · ${clock(link.slot_start)}–${clock(link.slot_end)}` : ""}
          </div>
        </div>
        {isAdmin && !editing && link.status !== "waiting" && (
          <button className="btn ghost small" onClick={() => setEditing(true)}>
            Edit
          </button>
        )}
      </div>
      {isAdmin && editing && (
        <>
          <div className="stack tight">
            <span className="small" style={{ fontWeight: 700 }}>
              Meals she makes
            </span>
            <div className="wrap">
              {MEALS.map(([v, l]) => (
                <Chip small soft key={v} on={meals.includes(v)} onClick={() => toggle(v)}>
                  {l}
                </Chip>
              ))}
            </div>
          </div>
          <div className="row">
            <div className="field grow">
              <label>Comes at</label>
              <input type="time" className="input" value={start} onChange={(e) => setStart(e.target.value)} />
            </div>
            <div className="field grow">
              <label>Leaves at</label>
              <input type="time" className="input" value={end} onChange={(e) => setEnd(e.target.value)} />
            </div>
          </div>
          <label className="row small" style={{ fontWeight: 600 }}>
            <input type="checkbox" checked={canEdit} onChange={(e) => setCanEdit(e.target.checked)} /> She can update the kitchen stock
          </label>
          <ErrorNote error={error} />
          {link.status === "waiting" ? (
            <div className="row">
              <button className="btn" disabled={busy || meals.length === 0} onClick={() => run(async () => { await saveDetails(); await setStatus("active"); })}>
                Approve {name}
              </button>
              <button className="btn danger small" disabled={busy} onClick={() => run(() => setStatus("removed"))}>
                Decline
              </button>
            </div>
          ) : (
            <div className="stack tight">
              <button className="btn" disabled={busy || meals.length === 0} onClick={() => run(saveDetails)}>
                Save
              </button>
              <div className="row">
                <button className="btn secondary small grow" disabled={busy} onClick={() => run(() => setStatus(link.status === "paused" ? "active" : "paused"))}>
                  {link.status === "paused" ? "Resume" : "Pause"}
                </button>
                <button className="btn danger small grow" disabled={busy} onClick={() => run(() => setStatus("removed"))}>
                  Remove
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
