// WhatsApp Cloud API (Meta), called directly. Runs on Deno and Node: only fetch and Web Crypto.
// Keys live only on the server: WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_APP_SECRET.

export interface WhatsAppConfig {
  token: string;
  phoneNumberId: string;
  appSecret: string;
  graphVersion?: string; // default v24.0
  fetch?: typeof fetch;
}

const graph = (c: WhatsAppConfig) => `https://graph.facebook.com/${c.graphVersion ?? "v24.0"}`;

/** Meta signs every webhook with the app secret; anything unsigned is ignored. */
export async function verifySignature(appSecret: string, rawBody: string, header: string | null): Promise<boolean> {
  if (!header?.startsWith("sha256=")) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(appSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody)));
  const hex = [...mac].map((b) => b.toString(16).padStart(2, "0")).join("");
  const given = header.slice("sha256=".length);
  if (given.length !== hex.length) return false;
  let diff = 0;
  for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}

export interface IncomingMessage {
  wa_id: string; // WhatsApp's message id
  phone: string; // E.164 with +
  profile_name: string | null;
  type: "text" | "voice" | "button" | "other";
  text: string | null;
  audio_media_id: string | null;
  timestamp: number;
}

export interface StatusUpdate {
  wa_id: string;
  status: string; // sent | delivered | read | failed
}

/** Pull the messages and delivery updates out of a webhook body. */
export function parseWebhook(body: unknown): { messages: IncomingMessage[]; statuses: StatusUpdate[] } {
  const messages: IncomingMessage[] = [];
  const statuses: StatusUpdate[] = [];
  const entries = (body as { entry?: unknown[] })?.entry ?? [];
  for (const entry of entries as { changes?: { value?: Record<string, unknown> }[] }[]) {
    for (const change of entry.changes ?? []) {
      const v = change.value ?? {};
      const contacts = (v.contacts as { wa_id: string; profile?: { name?: string } }[] | undefined) ?? [];
      for (const m of (v.messages as Record<string, any>[] | undefined) ?? []) {
        const contact = contacts.find((c) => c.wa_id === m.from);
        let type: IncomingMessage["type"] = "other";
        let text: string | null = null;
        let audio: string | null = null;
        if (m.type === "text") {
          type = "text";
          text = m.text?.body ?? "";
        } else if (m.type === "audio") {
          type = "voice";
          audio = m.audio?.id ?? null;
        } else if (m.type === "button") {
          type = "button";
          text = m.button?.text ?? m.button?.payload ?? "";
        } else if (m.type === "interactive") {
          type = "button";
          // A row Sorted put in a list carries its own id ("sorted:miss:paneer"), so the tap is read exactly.
          const row = m.interactive?.list_reply;
          text = m.interactive?.button_reply?.title ?? (typeof row?.id === "string" && row.id.startsWith("sorted:") ? row.id : row?.title) ?? "";
        }
        messages.push({
          wa_id: m.id,
          phone: `+${m.from}`,
          profile_name: contact?.profile?.name ?? null,
          type,
          text,
          audio_media_id: audio,
          timestamp: Number(m.timestamp ?? 0),
        });
      }
      for (const s of (v.statuses as { id: string; status: string }[] | undefined) ?? []) statuses.push({ wa_id: s.id, status: s.status });
    }
  }
  return { messages, statuses };
}

/**
 * Marks her message read and shows "typing…" in her chat at once, until the reply goes out (or 25
 * seconds pass). Best effort: a failure here never stops the reply.
 */
export async function showTyping(c: WhatsAppConfig, waMessageId: string): Promise<boolean> {
  const f = c.fetch ?? fetch;
  try {
    const res = await f(`${graph(c)}/${c.phoneNumberId}/messages`, {
      method: "POST",
      headers: { authorization: `Bearer ${c.token}`, "content-type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", status: "read", message_id: waMessageId, typing_indicator: { type: "text" } }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function sendText(c: WhatsAppConfig, toPhone: string, body: string): Promise<{ ok: true; wa_id: string } | { ok: false; error: string; outside_window: boolean }> {
  const f = c.fetch ?? fetch;
  const res = await f(`${graph(c)}/${c.phoneNumberId}/messages`, {
    method: "POST",
    headers: { authorization: `Bearer ${c.token}`, "content-type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", to: toPhone.replace(/^\+/, ""), type: "text", text: { body, preview_url: true } }),
  });
  const json = (await res.json().catch(() => ({}))) as { messages?: { id: string }[]; error?: { message?: string; code?: number } };
  if (res.ok && json.messages?.[0]?.id) return { ok: true, wa_id: json.messages[0].id };
  // 131047: more than 24 hours since she last wrote; only a template can reach her now.
  return { ok: false, error: json.error?.message ?? `HTTP ${res.status}`, outside_window: json.error?.code === 131047 };
}

/** A video that plays inside the chat and stays there. WhatsApp fetches it from `link`. If it can't be sent, its words still go. */
export async function sendVideo(c: WhatsAppConfig, toPhone: string, caption: string, link: string): Promise<{ ok: true; wa_id: string } | { ok: false; error: string; outside_window: boolean }> {
  const f = c.fetch ?? fetch;
  const res = await f(`${graph(c)}/${c.phoneNumberId}/messages`, {
    method: "POST",
    headers: { authorization: `Bearer ${c.token}`, "content-type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", to: toPhone.replace(/^\+/, ""), type: "video", video: { link, caption: caption.slice(0, 1024) } }),
  });
  const json = (await res.json().catch(() => ({}))) as { messages?: { id: string }[] };
  if (res.ok && json.messages?.[0]?.id) return { ok: true, wa_id: json.messages[0].id };
  return sendText(c, toPhone, caption);
}

/**
 * A message with up to 3 reply buttons ("Shuru", "Ho gaya", "Kuch khatam"). Allowed without a template
 * inside the 24 hours after she last wrote. Falls back to plain text when it can't carry buttons.
 */
export async function sendButtons(c: WhatsAppConfig, toPhone: string, body: string, buttons: string[]): Promise<{ ok: true; wa_id: string } | { ok: false; error: string; outside_window: boolean }> {
  const titles = buttons.slice(0, 3).map((b) => b.slice(0, 20));
  if (!titles.length || body.length > 1024) return sendText(c, toPhone, body);
  const f = c.fetch ?? fetch;
  const res = await f(`${graph(c)}/${c.phoneNumberId}/messages`, {
    method: "POST",
    headers: { authorization: `Bearer ${c.token}`, "content-type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: toPhone.replace(/^\+/, ""),
      type: "interactive",
      interactive: { type: "button", body: { text: body }, action: { buttons: titles.map((title, i) => ({ type: "reply", reply: { id: `b${i}`, title } })) } },
    }),
  });
  const json = (await res.json().catch(() => ({}))) as { messages?: { id: string }[]; error?: { message?: string; code?: number } };
  if (res.ok && json.messages?.[0]?.id) return { ok: true, wa_id: json.messages[0].id };
  return { ok: false, error: json.error?.message ?? `HTTP ${res.status}`, outside_window: json.error?.code === 131047 };
}

/** A list: a button that opens sections of rows; she taps one row. Up to 10 rows in all. */
export interface WhatsAppList {
  button: string; // up to 20 characters: "Saamaan chuniye"
  sections: { title: string; rows: { id: string; title: string; description?: string }[] }[];
}

/**
 * A message whose button opens a list ("Kuch kam hai" → each dish's ingredients). Allowed without a
 * template inside the 24 hours after she last wrote. Falls back to plain text when it can't carry it.
 */
export async function sendList(c: WhatsAppConfig, toPhone: string, body: string, list: WhatsAppList): Promise<{ ok: true; wa_id: string } | { ok: false; error: string; outside_window: boolean }> {
  // WhatsApp's limits: 10 rows in all, 10 sections, a section title 24 characters, a row title 24, a row id 200.
  let left = 10;
  const sections = list.sections
    .slice(0, 10)
    .map((sec) => {
      const rows = sec.rows.slice(0, Math.max(0, left)).map((r) => ({ id: r.id.slice(0, 200), title: r.title.slice(0, 24), ...(r.description ? { description: r.description.slice(0, 72) } : {}) }));
      left -= rows.length;
      return { title: sec.title.slice(0, 24), rows };
    })
    .filter((sec) => sec.rows.length);
  if (!sections.length || body.length > 1024) return sendText(c, toPhone, body);
  const f = c.fetch ?? fetch;
  const res = await f(`${graph(c)}/${c.phoneNumberId}/messages`, {
    method: "POST",
    headers: { authorization: `Bearer ${c.token}`, "content-type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: toPhone.replace(/^\+/, ""),
      type: "interactive",
      interactive: { type: "list", body: { text: body }, action: { button: list.button.slice(0, 20), sections } },
    }),
  });
  const json = (await res.json().catch(() => ({}))) as { messages?: { id: string }[]; error?: { message?: string; code?: number } };
  if (res.ok && json.messages?.[0]?.id) return { ok: true, wa_id: json.messages[0].id };
  return { ok: false, error: json.error?.message ?? `HTTP ${res.status}`, outside_window: json.error?.code === 131047 };
}

export async function sendTemplate(c: WhatsAppConfig, toPhone: string, name: string, language: string, params: string[]) {
  const f = c.fetch ?? fetch;
  const res = await f(`${graph(c)}/${c.phoneNumberId}/messages`, {
    method: "POST",
    headers: { authorization: `Bearer ${c.token}`, "content-type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to: toPhone.replace(/^\+/, ""),
      type: "template",
      template: { name, language: { code: language }, components: params.length ? [{ type: "body", parameters: params.map((text) => ({ type: "text", text })) }] : [] },
    }),
  });
  return res.ok;
}

/** Voice notes arrive as a media id; fetch its URL, then the bytes (OGG/Opus). */
export async function downloadMedia(c: WhatsAppConfig, mediaId: string): Promise<{ bytes: Uint8Array; mime: string }> {
  const f = c.fetch ?? fetch;
  const meta = await f(`${graph(c)}/${mediaId}`, { headers: { authorization: `Bearer ${c.token}` } });
  if (!meta.ok) throw new Error(`media lookup failed: HTTP ${meta.status}`);
  const { url, mime_type } = (await meta.json()) as { url: string; mime_type: string };
  const file = await f(url, { headers: { authorization: `Bearer ${c.token}` } });
  if (!file.ok) throw new Error(`media download failed: HTTP ${file.status}`);
  return { bytes: new Uint8Array(await file.arrayBuffer()), mime: mime_type ?? "audio/ogg" };
}
