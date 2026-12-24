// Feedback about the app: hold a blank part of any screen for three seconds and a pop-up asks
// what's on your mind: a voice note of up to a minute, or typed words. A hint appears while holding so it never opens by surprise, and Settings
// has a "Send feedback" link for anyone who doesn't know the gesture.
import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { ErrorNote, Sheet, useToast } from "../components/ui";
import { rpc } from "../lib/data";
import { friendlyError } from "../lib/supabase";
import "./start.css";
import { canRecord, isSilent, startRecording, toBase64, type Recorder } from "../lib/voice";
import { wavSeconds } from "../../../../packages/engines/src/voice/wav.ts";

const HOLD_MS = 3000;
const HINT_MS = 700;
const MOVE_PX = 12;
/** The longest voice note. The database allows this and no more. */
const MAX_SECONDS = 60;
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
  // Kept here, so a stray tap outside the pop-up loses nothing. Cancel throws the voice note away.
  const [text, setText] = useState("");
  const [voice, setVoice] = useState<Uint8Array | null>(null);
  const [typing, setTyping] = useState(!canRecord());
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  // Cancel can come while the microphone is still on: the note it then hands back is dropped.
  const cancelled = useRef(false);
  useEffect(() => {
    if (open) cancelled.current = false;
  }, [open]);

  async function send() {
    setBusy(true);
    setError(null);
    try {
      if (typing) {
        await rpc("send_app_feedback", { p_household: householdId, p_screen: screen, p_message: text });
        setText("");
      } else if (voice) {
        await rpc("send_voice_feedback", { p_household: householdId, p_screen: screen, p_wav: await toBase64(voice) });
        setVoice(null);
      }
      onClose();
      toast.show({ text: "Thanks. Your feedback was sent." });
    } catch (e) {
      const why = friendlyError(e);
      // Nothing is sent later by itself, so don't say it will be.
      setError(why.startsWith("No internet") ? `No internet right now. Your ${typing ? "note" : "voice note"} is still here: tap send again when you're back online.` : why);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {open && (
        <Sheet onClose={onClose}>
          <h3 className="fb-h">Tell us what you think</h3>
          <p className="hl-sub fb-sub" id="fb-about">
            About this screen or anything else. It goes to the Sorted team, not to your family or your cook.
          </p>
          {typing ? (
            <textarea id="fb" className="input fb-text" rows={5} maxLength={2000} autoFocus aria-label="Your feedback" aria-describedby="fb-about" placeholder="What's working, what's confusing, what's missing…" value={text} onChange={(e) => setText(e.target.value)} />
          ) : (
            <VoiceNote voice={voice} onVoice={(wav) => !cancelled.current && setVoice(wav)} onRecording={setRecording} onError={setError} disabled={busy} />
          )}
          <ErrorNote error={error} />
          <div className="fb-foot">
            {(typing || voice) && (
              <button className="btn" disabled={busy || (typing && !text.trim())} onClick={send}>
                {busy ? "Sending…" : typing ? "Send feedback" : "Send voice note"}
              </button>
            )}
            {!recording && canRecord() && (
              <button
                className="btn secondary"
                disabled={busy}
                onClick={() => {
                  setError(null);
                  setTyping(!typing);
                }}
              >
                {typing ? "Record a voice note instead" : "Type instead"}
              </button>
            )}
            <button
              className="btn ghost"
              disabled={busy}
              onClick={() => {
                cancelled.current = true;
                setVoice(null);
                setError(null);
                onClose();
              }}
            >
              Cancel
            </button>
          </div>
        </Sheet>
      )}
      {toast.node}
    </>
  );
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const BARS = 28;
const TOO_SHORT = "That was too short. Tap, speak, then tap to stop.";

/** Tap to speak, tap to stop, then listen back or record again. */
function VoiceNote({ voice, onVoice, onRecording, onError, disabled }: { voice: Uint8Array | null; onVoice: (wav: Uint8Array | null) => void; onRecording: (on: boolean) => void; onError: (e: string | null) => void; disabled: boolean }) {
  const [state, setState] = useState<"idle" | "asking" | "recording" | "saving">("idle");
  const [seconds, setSeconds] = useState(0);
  const [levels, setLevels] = useState<number[]>([]);
  const rec = useRef<Recorder | null>(null);
  const here = useRef(true);

  useEffect(() => {
    here.current = true;
    return () => {
      // The pop-up closed or switched to typing: never leave the microphone on.
      here.current = false;
      rec.current?.stop();
      onRecording(false);
    };
  }, []);

  useEffect(() => {
    if (state !== "recording") return;
    const from = Date.now();
    const t = setInterval(() => {
      setSeconds(Math.min(MAX_SECONDS, (Date.now() - from) / 1000));
      setLevels((l) => [...l, rec.current?.level() ?? 0].slice(-BARS));
    }, 100);
    return () => clearInterval(t);
  }, [state]);

  async function start() {
    onError(null);
    onVoice(null);
    setSeconds(0);
    setLevels([]);
    setState("asking");
    let r: Recorder;
    try {
      r = await startRecording(MAX_SECONDS);
    } catch (e) {
      setState("idle");
      const name = (e as { name?: string }).name;
      if (here.current)
        onError(
          name === "NotAllowedError"
            ? "Sorted can't use the microphone. Allow it for this page in your phone's browser settings, or type instead."
            : name === "NotFoundError"
              ? "No microphone found. You can type instead."
              : "The microphone didn't start. Try again, or type instead.",
        );
      return;
    }
    rec.current = r;
    const from = Date.now();
    if (here.current) {
      setState("recording");
      onRecording(true);
    } else r.stop();
    try {
      const wav = await r.done;
      if (wavSeconds(wav) < 0.5) {
        if (here.current) onError(TOO_SHORT);
      } else if (isSilent(wav)) {
        if (here.current) onError("We couldn't hear anything. Try again, closer to the phone.");
      } else onVoice(wav);
    } catch {
      // A tap and a tap again leaves the phone nothing it can open.
      if (here.current) onError(Date.now() - from < 1000 ? TOO_SHORT : "That recording did not work. Try again, or type instead.");
    } finally {
      rec.current = null;
      setState("idle");
      onRecording(false);
    }
  }

  if (voice)
    return (
      <div className="voice">
        <Player wav={voice} />
        <button className="link" disabled={disabled} onClick={start}>
          Record again
        </button>
      </div>
    );
  const on = state === "recording";
  return (
    <div className="voice">
      <button className={`mic${on ? " on" : ""}`} aria-label={on ? "Stop recording" : "Record a voice note"} disabled={state === "asking" || state === "saving"} onClick={on ? () => (setState("saving"), rec.current?.stop()) : start}>
        {on ? <i /> : <MicIcon />}
      </button>
      {on ? (
        <>
          <div className="wave" aria-hidden>
            {Array.from({ length: BARS }, (_, i) => (
              <i key={i} style={{ height: `${4 + 28 * (levels[levels.length - BARS + i] ?? 0)}px` }} />
            ))}
          </div>
          <b role="timer">
            {clock(seconds)} <span className="muted">of {clock(MAX_SECONDS)}</span>
          </b>
          <span className="small muted">Tap to stop</span>
        </>
      ) : (
        <>
          <b>{state === "saving" ? "One moment…" : state === "asking" ? "Allow the microphone to start" : "Tap to speak"}</b>
          <span className="small muted">In any language, up to a minute</span>
        </>
      )}
    </div>
  );
}

function MicIcon() {
  return (
    <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" />
    </svg>
  );
}

function Player({ wav }: { wav: Uint8Array }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [src, setSrc] = useState<string>();
  const [playing, setPlaying] = useState(false);
  const [at, setAt] = useState(0);
  const total = wavSeconds(wav);
  useEffect(() => {
    const url = URL.createObjectURL(new Blob([wav as BlobPart], { type: "audio/wav" }));
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [wav]);
  return (
    <div className="player">
      <button aria-label={playing ? "Pause" : "Listen to it"} onClick={() => (playing ? audio.current?.pause() : void audio.current?.play().catch(() => setPlaying(false)))}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
          {playing ? <path d="M6 5h4v14H6zM14 5h4v14h-4z" /> : <path d="M7 4.5v15l13-7.5z" />}
        </svg>
      </button>
      <div className="track">
        <i style={{ width: `${Math.min(100, (at / total) * 100)}%` }} />
      </div>
      <span>{clock(at || Math.max(1, Math.round(total)))}</span>
      <audio
        ref={audio}
        src={src}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onTimeUpdate={(e) => setAt(e.currentTarget.currentTime)}
        onEnded={() => {
          setPlaying(false);
          setAt(0);
        }}
      />
    </div>
  );
}
