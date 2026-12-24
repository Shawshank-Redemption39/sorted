// Speech to text with Sarvam's REST API (accepts WhatsApp's OGG/Opus voice notes as they are).
// Behind this one file, so a cheaper model can replace it later. Key: SARVAM_API_KEY.

export interface Transcript {
  text: string;
  language: string | null;
}

export async function transcribe(
  apiKey: string,
  audio: Uint8Array,
  mime: string,
  hints: string[] = [],
  opts: { model?: string; language?: string; fetch?: typeof fetch } = {},
): Promise<Transcript> {
  const form = new FormData();
  const ext = mime.includes("ogg") ? "ogg" : mime.includes("mpeg") ? "mp3" : mime.includes("mp4") ? "m4a" : mime.includes("wav") ? "wav" : "ogg";
  form.append("file", new Blob([new Uint8Array(audio)], { type: mime }), `voice.${ext}`);
  form.append("model", opts.model ?? "saaras:v4");
  form.append("mode", "codemix"); // cooks mix Hindi and English words
  form.append("language_code", opts.language ?? "hi-IN");
  // The home's item names help it hear "dhaniya" and "tamatar" right (max 50, 64 chars each).
  const keyterms = [...new Set(hints.filter((h) => h && h.length <= 64))].slice(0, 50);
  if (keyterms.length) form.append("keyterms", JSON.stringify(keyterms));
  const res = await (opts.fetch ?? fetch)("https://api.sarvam.ai/speech-to-text", {
    method: "POST",
    headers: { "api-subscription-key": apiKey },
    body: form,
  });
  const json = (await res.json().catch(() => ({}))) as { transcript?: string; language_code?: string | null; error?: { message?: string } };
  if (!res.ok || typeof json.transcript !== "string") throw new Error(`speech to text failed: ${json.error?.message ?? `HTTP ${res.status}`}`);
  return { text: json.transcript, language: json.language_code ?? null };
}
