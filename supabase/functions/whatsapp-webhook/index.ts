// Receives WhatsApp messages from Meta. Saves them and answers 200 at once,
// then understands and replies in the background, so Meta never retries for a slow reply.
import { verifySignature } from "../../../packages/connectors/src/whatsapp/cloudApi.ts";
import { processQueue, saveWebhook } from "../_shared/bot.ts";
import { botDeps, whatsappConfig } from "../_shared/deps.ts";

declare const Deno: { env: { get(k: string): string | undefined }; serve(h: (r: Request) => Response | Promise<Response>): void };
declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined;

Deno.serve(async (req) => {
  const url = new URL(req.url);
  // Meta checks the webhook once when it is set up.
  if (req.method === "GET") {
    const ok = url.searchParams.get("hub.mode") === "subscribe" && url.searchParams.get("hub.verify_token") === Deno.env.get("WHATSAPP_VERIFY_TOKEN");
    return ok ? new Response(url.searchParams.get("hub.challenge") ?? "") : new Response("Forbidden", { status: 403 });
  }
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });

  const raw = await req.text();
  if (!(await verifySignature(whatsappConfig().appSecret, raw, req.headers.get("x-hub-signature-256")))) {
    return new Response("Bad signature", { status: 401 });
  }
  const deps = botDeps();
  await saveWebhook(deps, JSON.parse(raw));
  const work = processQueue(deps).catch((e) => console.error("worker", e));
  if (typeof EdgeRuntime !== "undefined") EdgeRuntime.waitUntil(work);
  else await work;
  return new Response("ok");
});
