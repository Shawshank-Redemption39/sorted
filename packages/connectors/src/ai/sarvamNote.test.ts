import { describe, expect, it } from "vitest";
import { extractJson, readNoteWithSarvam } from "./readNote.ts";

const items = [
  { id: "paneer", names: ["Paneer"] },
  { id: "rajma", names: ["Rajma"] },
];

function fakeReply(content: string, status = 200) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(status === 200 ? { choices: [{ message: { content } }] } : { error: { message: "bad key" } }), { status });
  }) as unknown as typeof globalThis.fetch;
  return { fetch, calls };
}

describe("Sarvam note reader", () => {
  it("reads changes and keeps only sure ones for known items", async () => {
    const { fetch, calls } = fakeReply(
      '<think>she says paneer is finished</think>```json\n{"changes":[{"item_id":"paneer","action":"out","amount":null,"confidence":"high"},{"item_id":"rajma","action":"running_out","amount":null,"confidence":"low"},{"item_id":"gold","action":"out","amount":null,"confidence":"high"},{"item_id":"rajma","action":"eaten","amount":null,"confidence":"high"}]}\n```',
    );
    const r = await readNoteWithSarvam("sk_test", "paneer khatam, rajma shayad kam", items, { fetch });
    expect(r).toEqual([{ item_id: "paneer", action: "out", amount: null, confidence: "high" }]);
    expect(calls[0].url).toBe("https://api.sarvam.ai/v1/chat/completions");
    expect((calls[0].init.headers as Record<string, string>)["api-subscription-key"]).toBe("sk_test");
    expect(JSON.parse(calls[0].init.body as string).model).toBe("sarvam-105b");
  });

  it("gives no changes when the reply is not JSON", async () => {
    const { fetch } = fakeReply("Sorry, I could not understand.");
    expect(await readNoteWithSarvam("sk_test", "???", items, { fetch })).toEqual([]);
  });

  it("throws when Sarvam refuses the call, so the message is retried", async () => {
    const { fetch } = fakeReply("", 403);
    await expect(readNoteWithSarvam("sk_test", "paneer khatam", items, { fetch })).rejects.toThrow(/bad key/);
  });

  it("finds the JSON object inside other words", () => {
    expect(extractJson('Here you go: {"changes":[]} done')).toEqual({ changes: [] });
    expect(extractJson("no json")).toBeNull();
  });
});
