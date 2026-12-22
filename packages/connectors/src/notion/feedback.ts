// Adds one feedback note to the private "Sorted: app feedback" table in Notion. Key: NOTION_TOKEN,
// from a Notion connection that has been given access to that table only.

export interface FeedbackNote {
  id: string;
  home: string;
  person: string | null;
  screen: string;
  message: string;
  sent_at: string;
}

/** The "Sorted: app feedback" table. Not a secret: it opens only for people it is shared with. */
export const FEEDBACK_TABLE = "43eca8f6-1255-81ae-930a-000b4ac446af";

/** Notion takes at most 2,000 letters in one piece, and counts an emoji as two. */
function pieces(text: string) {
  const letters = [...text];
  const out: { text: { content: string } }[] = [];
  for (let i = 0; i < letters.length; i += 1000) out.push({ text: { content: letters.slice(i, i + 1000).join("") } });
  return out;
}

export async function addFeedbackToNotion(token: string, note: FeedbackNote, opts: { table?: string; fetch?: typeof fetch } = {}): Promise<void> {
  const res = await (opts.fetch ?? fetch)("https://api.notion.com/v1/pages", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Notion-Version": "2026-12-01", "Content-Type": "application/json" },
    body: JSON.stringify({
      parent: { type: "data_source_id", data_source_id: opts.table ?? FEEDBACK_TABLE },
      properties: {
        Feedback: { title: pieces(note.message) },
        Status: { status: { name: "New" } },
        Home: { rich_text: pieces(note.home) },
        From: { rich_text: pieces(note.person ?? "Someone who has left") },
        Screen: { rich_text: pieces(note.screen) },
        Sent: { date: { start: note.sent_at } },
        "Note ID": { rich_text: pieces(note.id) },
      },
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    const json = (await res.json().catch(() => ({}))) as { code?: string; message?: string };
    throw new Error(`Notion refused the note: HTTP ${res.status} ${json.code ?? ""} ${json.message ?? ""}`.trim());
  }
}
