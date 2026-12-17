// Reads a cook's note when the rule reader could not, with a fixed-format answer.
// Only the home's item list and the note are sent: no names, phones or homes.
import Anthropic from "@anthropic-ai/sdk";

export type AiAction = "out" | "running_out" | "some" | "plenty" | "bought" | "used_extra" | "spoiled";

export interface AiChange {
  item_id: string;
  action: AiAction;
  amount: number | null;
  confidence: "high" | "medium" | "low";
}

const SCHEMA = {
  type: "object",
  properties: {
    changes: {
      type: "array",
      items: {
        type: "object",
        properties: {
          item_id: { type: "string" },
          action: { type: "string", enum: ["out", "running_out", "some", "plenty", "bought", "used_extra", "spoiled"] },
          amount: { type: ["number", "null"] },
          confidence: { type: "string", enum: ["high", "medium", "low"] },
        },
        required: ["item_id", "action", "amount", "confidence"],
        additionalProperties: false,
      },
    },
  },
  required: ["changes"],
  additionalProperties: false,
} as const;

const SYSTEM = `You read short WhatsApp notes from a cook in an Indian home, written in Hindi, Hinglish, English or a mix, in Roman or Devanagari script. Find every kitchen item she mentions and what she says about it.

Actions:
- out: finished, none left (khatam, nahi hai)
- running_out: low, a little left (kam, thoda bacha)
- some: about half or some left
- plenty: a lot left, full
- bought: new stock arrived (aa gaya, le aayi); amount is the number of pieces, packets or kilos if she said one, else null
- used_extra: more than usual was used
- spoiled: went bad and was thrown away

Use only item_id values from the item list. Leave out anything that is not about a kitchen item's stock, such as a question, a complaint, or what she cooked. If nothing in the note is about stock, return an empty list. Use confidence "low" when you are guessing.`;

export async function readNoteWithAi(
  client: Anthropic,
  note: string,
  items: { id: string; names: string[] }[],
  model = "claude-opus-5-5",
): Promise<AiChange[]> {
  const list = items.map((i) => `${i.id}: ${i.names.slice(0, 6).join(", ")}`).join("\n");
  const response = await client.beta.messages.create({
    model,
    max_tokens: 2000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA as unknown as Record<string, unknown> } },
    system: [{ type: "text", text: `${SYSTEM}\n\nItem list (id: names):\n${list}`, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: note }],
  });
  if (response.stop_reason === "refusal") return [];
  const text = response.content.find((b) => b.type === "text");
  if (!text || text.type !== "text") return [];
  return keepSure(JSON.parse(text.text), items);
}

const ACTIONS = new Set<string>(["out", "running_out", "some", "plenty", "bought", "used_extra", "spoiled"]);

/** Keeps only well-formed changes for known items that the model was sure about. */
function keepSure(parsed: unknown, items: { id: string }[]): AiChange[] {
  const changes = (parsed as { changes?: unknown })?.changes;
  if (!Array.isArray(changes)) return [];
  const known = new Set(items.map((i) => i.id));
  return changes
    .filter((c): c is AiChange =>
      !!c && typeof c === "object" &&
      known.has((c as AiChange).item_id) &&
      ACTIONS.has((c as AiChange).action) &&
      ((c as AiChange).confidence === "high" || (c as AiChange).confidence === "medium"))
    .map((c) => ({ item_id: c.item_id, action: c.action, amount: typeof c.amount === "number" ? c.amount : null, confidence: c.confidence }));
}

/** Pulls the JSON object out of a chat reply that may wrap it in thinking or a code fence. */
export function extractJson(reply: string): unknown {
  const cleaned = reply.replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/```(?:json)?/gi, "");
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
}

/** Reads a note with any OpenAI-style chat API (Sarvam, Groq). A reply it can't read gives no
 *  changes; a failed call throws, just like the Claude reader, so the message is retried. */
async function readNoteWithChatApi(
  api: { url: string; headers: Record<string, string>; model: string; jsonMode: boolean; name: string; fetch?: typeof fetch },
  note: string,
  items: { id: string; names: string[] }[],
): Promise<AiChange[]> {
  const list = items.map((i) => `${i.id}: ${i.names.slice(0, 6).join(", ")}`).join("\n");
  const format =
    'Reply with only a JSON object, no other words: {"changes":[{"item_id":"...","action":"out|running_out|some|plenty|bought|used_extra|spoiled","amount":null,"confidence":"high|medium|low"}]}';
  const res = await (api.fetch ?? fetch)(api.url, {
    method: "POST",
    headers: { ...api.headers, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: api.model,
      temperature: 0,
      max_tokens: 2000,
      ...(api.jsonMode ? { response_format: { type: "json_object" } } : {}),
      messages: [
        { role: "system", content: `${SYSTEM}\n\n${format}\n\nItem list (id: names):\n${list}` },
        { role: "user", content: note },
      ],
    }),
  });
  const json = (await res.json().catch(() => ({}))) as { choices?: { message?: { content?: string | null } }[]; error?: { message?: string } };
  if (!res.ok) throw new Error(`${api.name} note reading failed: ${json.error?.message ?? `HTTP ${res.status}`}`);
  return keepSure(extractJson(json.choices?.[0]?.message?.content ?? ""), items);
}

/** Sarvam's chat model, on the same SARVAM_API_KEY as voice notes. */
export function readNoteWithSarvam(
  apiKey: string,
  note: string,
  items: { id: string; names: string[] }[],
  opts: { model?: string; fetch?: typeof fetch } = {},
): Promise<AiChange[]> {
  return readNoteWithChatApi(
    { name: "Sarvam", url: "https://api.sarvam.ai/v1/chat/completions", headers: { "api-subscription-key": apiKey }, model: opts.model ?? "sarvam-105b", jsonMode: false, fetch: opts.fetch },
    note,
    items,
  );
}

/** Groq's free chat model, on the same GROQ_API_KEY as voice notes. */
export function readNoteWithGroq(
  apiKey: string,
  note: string,
  items: { id: string; names: string[] }[],
  opts: { model?: string; fetch?: typeof fetch } = {},
): Promise<AiChange[]> {
  return readNoteWithChatApi(
    { name: "Groq", url: "https://api.groq.com/openai/v1/chat/completions", headers: { Authorization: `Bearer ${apiKey}` }, model: opts.model ?? "openai/gpt-oss-120b", jsonMode: true, fetch: opts.fetch },
    note,
    items,
  );
}
