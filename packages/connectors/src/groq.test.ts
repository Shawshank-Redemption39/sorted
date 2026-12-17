import { describe, expect, it } from "vitest";
import { transcribeWithGroq } from "./speech/groq.ts";
import { readNoteWithGroq } from "./ai/readNote.ts";

// A pretend Groq: checks what Sorted sends and hands back a fixed answer. No real call is made.
function fake(body: unknown, status = 200) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof globalThis.fetch;
  return { fetch, calls };
}

const items = [
  { id: "paneer", names: ["Paneer"] },
  { id: "tomato", names: ["Tomato", "tamatar"] },
];

describe("Groq voice notes", () => {
  it("sends the voice note to Whisper with a Hinglish prompt and returns the text", async () => {
    const { fetch, calls } = fake({ text: " paneer nahi hai, tamatar thoda hai " });
    const r = await transcribeWithGroq("gsk_test", new Uint8Array([1, 2, 3]), "audio/ogg; codecs=opus", ["Sharma", "tamatar"], { fetch });
    expect(r.text).toBe("paneer nahi hai, tamatar thoda hai");
    expect(calls[0].url).toBe("https://api.groq.com/openai/v1/audio/transcriptions");
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe("Bearer gsk_test");
    const form = calls[0].init.body as FormData;
    expect(form.get("model")).toBe("whisper-large-v3");
    expect(String(form.get("prompt"))).toContain("Roman script");
    expect(String(form.get("prompt"))).toContain("Sharma");
    expect((form.get("file") as File).name).toBe("voice.ogg");
  });

  it("throws on a refused key, so the message is retried", async () => {
    const { fetch } = fake({ error: { message: "Invalid API Key" } }, 401);
    await expect(transcribeWithGroq("bad", new Uint8Array([1]), "audio/ogg", [], { fetch })).rejects.toThrow(/Invalid API Key/);
  });
});

describe("Groq hard notes", () => {
  it("asks for JSON and keeps only sure changes for known items", async () => {
    const { fetch, calls } = fake({
      choices: [{ message: { content: '{"changes":[{"item_id":"tomato","action":"running_out","amount":null,"confidence":"medium"},{"item_id":"paneer","action":"out","amount":null,"confidence":"low"}]}' } }],
    });
    const r = await readNoteWithGroq("gsk_test", "tamatar kal tak khatam ho jayega, paneer pata nahi", items, { fetch });
    expect(r).toEqual([{ item_id: "tomato", action: "running_out", amount: null, confidence: "medium" }]);
    expect(calls[0].url).toBe("https://api.groq.com/openai/v1/chat/completions");
    const sent = JSON.parse(calls[0].init.body as string);
    expect(sent.model).toBe("openai/gpt-oss-120b");
    expect(sent.response_format).toEqual({ type: "json_object" });
  });
});
