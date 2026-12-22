// Copies feedback about the app from the database to the team's private Notion table.
// A note is marked as sent only after Notion has taken it, so a failure is tried again later.
import type { FeedbackNote } from "../../../packages/connectors/src/notion/feedback.ts";

export interface FeedbackDeps {
  rpc<T = unknown>(fn: string, args: Record<string, unknown>): Promise<T>;
  add(note: FeedbackNote): Promise<void>;
  log(...a: unknown[]): void;
}

export async function forwardFeedback(deps: FeedbackDeps): Promise<{ sent: number; failed: number }> {
  const notes = await deps.rpc<FeedbackNote[]>("feedback_srv_take", { p_limit: 10 });
  let sent = 0;
  let failed = 0;
  for (const note of notes) {
    try {
      await deps.add(note);
      await deps.rpc("feedback_srv_sent", { p_id: note.id });
      sent++;
    } catch (e) {
      failed++;
      deps.log("feedback to notion", note.id, e);
    }
  }
  return { sent, failed };
}
