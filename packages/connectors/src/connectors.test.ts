import { describe, expect, it } from "vitest";
import { createHmac } from "node:crypto";
import { parseWebhook, sendButtons, sendText, verifySignature } from "./whatsapp/cloudApi.ts";

describe("WhatsApp connector", () => {
  it("accepts only bodies signed with the app secret", async () => {
    const body = '{"entry":[]}';
    const sig = "sha256=" + createHmac("sha256", "s3cret").update(body).digest("hex");
    expect(await verifySignature("s3cret", body, sig)).toBe(true);
    expect(await verifySignature("other", body, sig)).toBe(false);
    expect(await verifySignature("s3cret", body + " ", sig)).toBe(false);
    expect(await verifySignature("s3cret", body, null)).toBe(false);
  });

  it("reads text, voice notes and delivery updates", () => {
    const { messages, statuses } = parseWebhook({
      entry: [
        {
          changes: [
            {
              value: {
                contacts: [{ wa_id: "919800000001", profile: { name: "Sunita" } }],
                messages: [
                  { from: "919800000001", id: "a", timestamp: "1", type: "text", text: { body: "tamatar khatam" } },
                  { from: "919800000001", id: "b", timestamp: "2", type: "audio", audio: { id: "m1" } },
                ],
                statuses: [{ id: "x", status: "read" }],
              },
            },
          ],
        },
      ],
    });
    expect(messages[0]).toMatchObject({ phone: "+919800000001", profile_name: "Sunita", type: "text", text: "tamatar khatam" });
    expect(messages[1]).toMatchObject({ type: "voice", audio_media_id: "m1" });
    expect(statuses).toEqual([{ wa_id: "x", status: "read" }]);
  });

  it("knows when the 24-hour window has closed", async () => {
    const fake = (async () => new Response(JSON.stringify({ error: { code: 131047, message: "Re-engagement message" } }), { status: 400 })) as typeof fetch;
    const r = await sendText({ token: "t", phoneNumberId: "1", appSecret: "s", fetch: fake }, "+919800000001", "hi");
    expect(r).toMatchObject({ ok: false, outside_window: true });
  });

  it("sends reply buttons, short enough for WhatsApp", async () => {
    let sent: any = null;
    const fake = (async (_u: string, init: RequestInit) => {
      sent = JSON.parse(String(init.body));
      return new Response(JSON.stringify({ messages: [{ id: "wamid.1" }] }));
    }) as unknown as typeof fetch;
    const r = await sendButtons({ token: "t", phoneNumberId: "1", appSecret: "s", fetch: fake }, "+919800000001", "Sharma ghar, aaj", ["Shuru", "Ho gaya", "Kuch khatam", "extra"]);
    expect(r).toEqual({ ok: true, wa_id: "wamid.1" });
    expect(sent.to).toBe("919800000001");
    expect(sent.interactive.action.buttons.map((b: any) => b.reply.title)).toEqual(["Shuru", "Ho gaya", "Kuch khatam"]);
  });
});
