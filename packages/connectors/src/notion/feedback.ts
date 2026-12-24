// Adds one feedback note to the private "Sorted: app feedback" table in Notion. Key: NOTION_TOKEN,
// from a Notion connection that has been given access to that table only.

export interface FeedbackNote {
  id: string;
  home: string;
  person: string | null;
  screen: string;
  message: string;
  voice_seconds?: number | null; // set for a voice note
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

type Options = { table?: string; fetch?: typeof fetch };

async function ask(token: string, path: string, body: object | FormData, opts: Options): Promise<{ id?: string }> {
  const form = body instanceof FormData;
  const res = await (opts.fetch ?? fetch)(`https://api.notion.com/v1/${path}`, {
    method: "POST",
    // A form sets its own Content-Type.
    headers: { Authorization: `Bearer ${token}`, "Notion-Version": "2026-12-01", ...(form ? {} : { "Content-Type": "application/json" }) },
    body: form ? body : JSON.stringify(body),
    signal: AbortSignal.timeout(form ? 20_000 : 10_000),
  });
  const json = (await res.json().catch(() => ({}))) as { id?: string; code?: string; message?: string };
  if (!res.ok) throw new Error(`Notion refused the note: HTTP ${res.status} ${json.code ?? ""} ${json.message ?? ""}`.trim());
  return json;
}

/** Hands Notion the recording and returns its id there. A minute is about 2 MB; Notion takes 5. */
async function uploadVoice(token: string, wav: Uint8Array, opts: Options): Promise<string> {
  const { id } = await ask(token, "file_uploads", { filename: "voice-note.wav", content_type: "audio/wav" }, opts);
  if (!id) throw new Error("Notion gave no place for the recording");
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(wav)], { type: "audio/wav" }), "voice-note.wav");
  await ask(token, `file_uploads/${id}/send`, form, opts);
  return id;
}

/** `wav`: the recording of a voice note. It becomes a player inside the note's page. */
export async function addFeedbackToNotion(token: string, note: FeedbackNote, opts: Options = {}, wav?: Uint8Array): Promise<void> {
  const voice = wav && (await uploadVoice(token, wav, opts));
  await ask(
    token,
    "pages",
    {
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
      ...(voice ? { children: [{ type: "audio", audio: { type: "file_upload", file_upload: { id: voice } } }] } : {}),
    },
    opts,
  );
}
