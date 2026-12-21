// Receives WhatsApp messages from Meta. Saves them and answers 200 at once, then replies in the background.
//
// Speed: Meta calls this from the US, so it runs in a US region, far from the database (Singapore).
// Every database step from here crosses the ocean, so this function only saves the message and shows
// "typing…" in her chat. The reading and replying is handed to bot-worker, asked to run in the
// database's own region, where each step is a few milliseconds instead of a few hundred.
import { parseWebhook, showTyping, verifySignature } from "../../../packages/connectors/src/whatsapp/cloudApi.ts";
import { processQueue, saveWebhook } from "../_shared/bot.ts";
import { botDeps, whatsappConfig } from "../_shared/deps.ts";

declare const Deno: { env: { get(k: string): string | undefined }; serve(h: (r: Request) => Response | Promise<Response>): void };
declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined;

/** The database's region; the worker is asked to run there. */
const DB_REGION = Deno.env.get("BOT_REGION") ?? "ap-southeast-1";

/** Hands the queue to bot-worker in the database's region. False if that could not be done. */
async function handOff(): Promise<boolean> {
  const base = Deno.env.get("SUPABASE_URL");
  const secret = Deno.env.get("WORKER_SECRET");
  if (!base || !secret) return false;
  try {
    const res = await fetch(`${base}/functions/v1/bot-worker?only=messages`, {
      method: "POST",
      headers: { "x-worker-secret": secret, "x-region": DB_REGION, "content-type": "application/json" },
      body: "{}",
    });
    return res.ok;
  } catch {
    return false;
  }
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  // Meta checks the webhook once when it is set up.
  if (req.method === "GET") {
    const ok = url.searchParams.get("hub.mode") === "subscribe" && url.searchParams.get("hub.verify_token") === Deno.env.get("WHATSAPP_VERIFY_TOKEN");
    return ok ? new Response(url.searchParams.get("hub.challenge") ?? "") : new Response("Forbidden", { status: 403 });
  }
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });

  const raw = await req.text();
  const wa = whatsappConfig();
  if (!(await verifySignature(wa.appSecret, raw, req.headers.get("x-hub-signature-256")))) {
    return new Response("Bad signature", { status: 401 });
  }
  const body = JSON.parse(raw);
  // "typing…" shows in her chat while the reply is worked out.
  const typing = Promise.all(parseWebhook(body).messages.map((m) => showTyping(wa, m.wa_id)));
  const deps = botDeps();
  await saveWebhook(deps, body);
  const work = (async () => {
    await typing;
    if (!(await handOff())) await processQueue(deps);
  })().catch((e) => console.error("worker", e));
  if (typeof EdgeRuntime !== "undefined") EdgeRuntime.waitUntil(work);
  else await work;
  return new Response("ok");
});
