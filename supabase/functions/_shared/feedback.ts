// Copies feedback about the app from the database to the team's private Notion table.
// A note is marked as sent only after Notion has taken it, so a failure is tried again later.
// A voice note goes across as its words plus the recording itself.
import type { FeedbackNote } from "../../../packages/connectors/src/notion/feedback.ts";
import { splitWav } from "../../../packages/engines/src/voice/wav.ts";

export interface FeedbackDeps {
  rpc<T = unknown>(fn: string, args: Record<string, unknown>): Promise<T>;
  add(note: FeedbackNote, wav?: Uint8Array): Promise<void>;
  /** Speech to text for a piece of up to 30 seconds. Missing when no speech key is set. */
  transcribe?(wav: Uint8Array): Promise<string>;
  now?(): Date;
  log(...a: unknown[]): void;
}

/** Speech to text gets this long to come back; after that the recording goes across without its words. */
const WAIT_FOR_WORDS_MS = 30 * 60_000;

async function words(deps: FeedbackDeps, note: FeedbackNote, wav: Uint8Array): Promise<string> {
  if (!deps.transcribe) return "";
  try {
    return (await Promise.all(splitWav(wav).map(deps.transcribe))).join(" ").trim();
  } catch (e) {
    if ((deps.now?.() ?? new Date()).getTime() - Date.parse(note.sent_at) < WAIT_FOR_WORDS_MS) throw e;
    deps.log("feedback speech to text", note.id, e);
    return "";
  }
}

export async function forwardFeedback(deps: FeedbackDeps): Promise<{ sent: number; failed: number }> {
  const notes = await deps.rpc<FeedbackNote[]>("feedback_srv_take", { p_limit: 10 });
  let sent = 0;
  let failed = 0;
  for (const note of notes) {
    try {
      if (note.voice_seconds) {
        const wav = Uint8Array.from(atob(await deps.rpc<string>("feedback_srv_voice", { p_id: note.id })), (c) => c.charCodeAt(0));
        const said = await words(deps, note, wav);
        await deps.add({ ...note, message: said || `Voice note, ${note.voice_seconds} seconds (open to listen)` }, wav);
      } else await deps.add(note);
      await deps.rpc("feedback_srv_sent", { p_id: note.id });
      sent++;
    } catch (e) {
      failed++;
      deps.log("feedback to notion", note.id, e);
    }
  }
  return { sent, failed };
}
