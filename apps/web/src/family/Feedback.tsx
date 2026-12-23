// Feedback about the app: hold a blank part of any screen for three seconds and a pop-up asks
// what's on your mind. A hint appears while holding so it never opens by surprise, and Settings
// has a "Send feedback" link for anyone who doesn't know the gesture.
import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { ErrorNote, Sheet, useToast } from "../components/ui";
import { rpc } from "../lib/data";
import { friendlyError } from "../lib/supabase";
import "./start.css";

const HOLD_MS = 3000;
const HINT_MS = 700;
const MOVE_PX = 12;
/** Things that have their own job when pressed: holding these never opens feedback. */
const BUSY = "a, button, input, textarea, select, label, summary, [role=button], [role=dialog], .sheet-back, .nav, .bottom-bar, .dock, .toast";
const OPEN_EVENT = "sorted-feedback";

/** Opens the feedback pop-up from anywhere, like the link in Settings. */
export const openFeedback = () => window.dispatchEvent(new Event(OPEN_EVENT));

export function HoldForFeedback({ householdId }: { householdId: string }) {
  const { pathname } = useLocation();
  const [holding, setHolding] = useState(false);
  const [open, setOpen] = useState(false);
  const openRef = useRef(false);
  openRef.current = open;

  useEffect(() => {
    let hint: ReturnType<typeof setTimeout> | undefined;
    let fire: ReturnType<typeof setTimeout> | undefined;
    let at: { x: number; y: number } | null = null;
    const stop = () => {
      clearTimeout(hint);
      clearTimeout(fire);
      at = null;
      setHolding(false);
      document.body.classList.remove("holding");
    };
    const down = (e: PointerEvent) => {
      stop();
      if (openRef.current || !e.isPrimary || (e.pointerType === "mouse" && e.button !== 0)) return;
      if (!(e.target instanceof Element) || e.target.closest(BUSY)) return;
      at = { x: e.clientX, y: e.clientY };
      // No text selection or copy menu while a finger rests on the screen.
      document.body.classList.add("holding");
      hint = setTimeout(() => setHolding(true), HINT_MS);
      fire = setTimeout(() => {
        stop();
        window.getSelection()?.removeAllRanges();
        navigator.vibrate?.(30);
        setOpen(true);
      }, HOLD_MS);
    };
    const move = (e: PointerEvent) => {
      if (at && Math.hypot(e.clientX - at.x, e.clientY - at.y) > MOVE_PX) stop();
    };
    const menu = (e: Event) => {
      if (at) e.preventDefault();
    };
    const show = () => setOpen(true);
    document.addEventListener("pointerdown", down);
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", stop);
    document.addEventListener("pointercancel", stop);
    document.addEventListener("contextmenu", menu);
    window.addEventListener("scroll", stop, true);
    window.addEventListener("blur", stop);
    window.addEventListener(OPEN_EVENT, show);
    return () => {
      stop();
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", stop);
      document.removeEventListener("pointercancel", stop);
      document.removeEventListener("contextmenu", menu);
      window.removeEventListener("scroll", stop, true);
      window.removeEventListener("blur", stop);
      window.removeEventListener(OPEN_EVENT, show);
    };
  }, []);

  return (
    <>
      {holding && (
        <div className="hold-hint" role="status">
          <span>Keep holding to send feedback</span>
          <i />
        </div>
      )}
      <FeedbackSheet open={open} onClose={() => setOpen(false)} householdId={householdId} screen={pathname} />
    </>
  );
}

function FeedbackSheet({ open, onClose, householdId, screen }: { open: boolean; onClose: () => void; householdId: string; screen: string }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  async function send() {
    setBusy(true);
    setError(null);
    try {
      await rpc("send_app_feedback", { p_household: householdId, p_screen: screen, p_message: text });
      setText("");
      onClose();
      toast.show({ text: "Thanks. Your feedback was sent." });
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {open && (
        <Sheet onClose={onClose}>
          <h3 className="fb-h">Tell us what you think</h3>
          <label className="hl-sub fb-sub" htmlFor="fb">
            About this screen or anything else. It goes to the Sorted team, not to your family or your cook.
          </label>
          <textarea id="fb" className="input fb-text" rows={5} maxLength={2000} autoFocus placeholder="What's working, what's confusing, what's missing…" value={text} onChange={(e) => setText(e.target.value)} />
          <ErrorNote error={error} />
          <div className="fb-foot">
            <button className="btn" disabled={busy || !text.trim()} onClick={send}>
              {busy ? "Sending…" : "Send feedback"}
            </button>
            <button className="btn ghost" onClick={onClose}>
              Cancel
            </button>
          </div>
        </Sheet>
      )}
      {toast.node}
    </>
  );
}
