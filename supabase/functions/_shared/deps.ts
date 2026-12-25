// Builds the bot's connections from the server's secrets (Supabase → Edge Functions → Secrets).
// Deno only. Nothing here is ever sent to the app.
import { createClient } from "@supabase/supabase-js";
import { downloadMedia, sendButtons, sendList, sendText, sendVideo, type WhatsAppConfig } from "../../../packages/connectors/src/whatsapp/cloudApi.ts";
import { transcribe } from "../../../packages/connectors/src/speech/sarvam.ts";
import { transcribeWithGroq } from "../../../packages/connectors/src/speech/groq.ts";
import { addFeedbackToNotion } from "../../../packages/connectors/src/notion/feedback.ts";
import type { BotDeps, CatalogItem } from "./bot.ts";
import type { FeedbackDeps } from "./feedback.ts";
import { PASTE_REDIRECT, type ZeptoDeps } from "./zepto.ts";

declare const Deno: { env: { get(k: string): string | undefined } };
const env = (k: string) => Deno.env.get(k);

export function whatsappConfig(): WhatsAppConfig {
  return {
    token: env("WHATSAPP_TOKEN") ?? "",
    phoneNumberId: env("WHATSAPP_PHONE_NUMBER_ID") ?? "",
    appSecret: env("WHATSAPP_APP_SECRET") ?? "",
    graphVersion: env("WHATSAPP_GRAPH_VERSION") ?? "v24.0",
  };
}

let itemsCache: CatalogItem[] | null = null;

/** The server's own connection to the database. Never handed to the app. */
export function serverClient() {
  return createClient(env("SUPABASE_URL")!, env("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
}

export function botDeps(): BotDeps {
  const db = serverClient();
  const wa = whatsappConfig();
  const sarvamKey = env("SARVAM_API_KEY");
  const groqKey = env("GROQ_API_KEY");
  return {
    async rpc(fn, args) {
      const { data, error } = await db.rpc(fn, args);
      if (error) throw new Error(`${fn}: ${error.message}`);
      return data;
    },
    async items() {
      if (!itemsCache) {
        const { data, error } = await db.from("items").select("id, name, names");
        if (error) throw error;
        itemsCache = data as CatalogItem[];
      }
      return itemsCache;
    },
    send: (phone, body, buttons, list) => (list && "video" in list ? sendVideo(wa, phone, body, list.video) : list ? sendList(wa, phone, body, list) : buttons?.length ? sendButtons(wa, phone, body, buttons) : sendText(wa, phone, body)),
    downloadAudio: (id) => downloadMedia(wa, id),
    // Voice notes: Sarvam if SARVAM_API_KEY is set (best at Hinglish), otherwise Groq's free Whisper.
    transcribe: sarvamKey
      ? async (bytes, mime, hints) => (await transcribe(sarvamKey, bytes, mime, hints)).text
      : groqKey
        ? async (bytes, mime, hints) => (await transcribeWithGroq(groqKey, bytes, mime, hints, { model: env("GROQ_SPEECH_MODEL") ?? "whisper-large-v3" })).text
        : undefined,
    // Where the app is published, for the cook's one-time login link.
    appUrl: env("APP_URL"),
    log: (...a) => console.error(...a),
  };
}

/**
 * Zepto ordering. ZEPTO_TOKEN_KEY locks every home's sign-in. ZEPTO_REDIRECT_URI is where Zepto
 * sends people back after sign-in: this project's /functions/v1/zepto/return once Zepto has
 * allowed it; until then it is left unset and people paste the address back (Zepto allows localhost).
 */
export function zeptoDeps(): ZeptoDeps {
  const db = serverClient();
  return {
    async rpc(fn, args) {
      const { data, error } = await db.rpc(fn, args);
      if (error) throw new Error(`${fn}: ${error.message}`);
      return data;
    },
    fetch,
    tokenKey: env("ZEPTO_TOKEN_KEY") ?? "",
    redirectUri: env("ZEPTO_REDIRECT_URI") || PASTE_REDIRECT,
    mcpUrl: env("ZEPTO_MCP_URL") || undefined,
    log: (...a) => console.error(...a),
  };
}

/** Feedback about the app, on its way to the team's Notion table. Null until NOTION_TOKEN is set: notes then wait. */
export function feedbackDeps(): FeedbackDeps | null {
  const token = env("NOTION_TOKEN");
  if (!token) return null;
  const db = serverClient();
  const sarvamKey = env("SARVAM_API_KEY");
  const groqKey = env("GROQ_API_KEY");
  return {
    async rpc(fn, args) {
      const { data, error } = await db.rpc(fn, args);
      if (error) throw new Error(`${fn}: ${error.message}`);
      return data;
    },
    add: (note, wav) => addFeedbackToNotion(token, note, {}, wav),
    // Same services as the cook's voice notes, but a family may speak any language, so Sarvam works it out.
    transcribe: sarvamKey
      ? async (wav) => (await transcribe(sarvamKey, wav, "audio/wav", [], { language: "unknown" })).text
      : groqKey
        ? async (wav) => (await transcribeWithGroq(groqKey, wav, "audio/wav", [], { model: env("GROQ_SPEECH_MODEL") ?? "whisper-large-v3" })).text
        : undefined,
    log: (...a) => console.error(...a),
  };
}
