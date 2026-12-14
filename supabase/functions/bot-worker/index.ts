// Runs every minute from the database scheduler: retries anything that failed
// (a voice note while speech-to-text was down, a message WhatsApp did not accept).
import { flushOutgoing, processQueue } from "../_shared/bot.ts";
import { botDeps } from "../_shared/deps.ts";

declare const Deno: { env: { get(k: string): string | undefined }; serve(h: (r: Request) => Response | Promise<Response>): void };

Deno.serve(async (req) => {
  if (req.headers.get("x-worker-secret") !== Deno.env.get("WORKER_SECRET")) return new Response("Forbidden", { status: 403 });
  const deps = botDeps();
  const incoming = await processQueue(deps);
  const outgoing = await flushOutgoing(deps);
  return Response.json({ incoming, outgoing });
});
