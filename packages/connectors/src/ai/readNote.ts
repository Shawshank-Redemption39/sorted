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
  const parsed = JSON.parse(text.text) as { changes: AiChange[] };
  const known = new Set(items.map((i) => i.id));
  return parsed.changes.filter((c) => known.has(c.item_id) && c.confidence !== "low");
}
