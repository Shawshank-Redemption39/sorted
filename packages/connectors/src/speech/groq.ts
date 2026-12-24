// Speech to text with Groq's free Whisper (OpenAI-compatible). Key: GROQ_API_KEY.
// Used when there is no SARVAM_API_KEY. Whisper is not tuned for Hinglish, so a short prompt in
// Roman Hinglish, with the home's item names, nudges it to write the way the cook speaks.
import type { Transcript } from "./sarvam.ts";

export async function transcribeWithGroq(
  apiKey: string,
  audio: Uint8Array,
  mime: string,
  hints: string[] = [],
  opts: { model?: string; fetch?: typeof fetch } = {},
): Promise<Transcript> {
  const ext = mime.includes("ogg") ? "ogg" : mime.includes("mpeg") ? "mp3" : mime.includes("mp4") ? "m4a" : mime.includes("wav") ? "wav" : "ogg";
  const words = [...new Set(hints.filter((h) => h && h.length <= 40))].slice(0, 40).join(", ");
  // Whisper reads at most ~224 tokens of prompt; keep it short.
  const prompt = `Hinglish or English, Roman script. Sab hai. Paneer nahi hai, tamatar thoda hai, egg is less, kal chhutti. ${words}`.slice(0, 600);
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(audio)], { type: mime }), `voice.${ext}`);
  form.append("model", opts.model ?? "whisper-large-v3");
  form.append("prompt", prompt);
  form.append("temperature", "0");
  form.append("response_format", "json");
  const res = await (opts.fetch ?? fetch)("https://api.groq.com/openai/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
  });
  const json = (await res.json().catch(() => ({}))) as { text?: string; error?: { message?: string } };
  if (!res.ok || typeof json.text !== "string") throw new Error(`speech to text failed: ${json.error?.message ?? `HTTP ${res.status}`}`);
  return { text: json.text.trim(), language: null };
}
