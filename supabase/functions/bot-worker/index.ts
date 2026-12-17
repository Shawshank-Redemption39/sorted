// Runs every minute from the database scheduler:
//   - retries anything that failed (a voice note while speech-to-text was down, a send WhatsApp refused),
//   - sends the cook the next day's check if the family picked it while she is still in the kitchen,
//   - sends her one message when today's menu changed after she had it.
import { flushOutgoing, processQueue, sweep } from "../_shared/bot.ts";
import { botDeps } from "../_shared/deps.ts";

declare const Deno: { env: { get(k: string): string | undefined }; serve(h: (r: Request) => Response | Promise<Response>): void };

Deno.serve(async (req) => {
  if (req.headers.get("x-worker-secret") !== Deno.env.get("WORKER_SECRET")) return new Response("Forbidden", { status: 403 });
  const deps = botDeps();
  const incoming = await processQueue(deps);
  const swept = await sweep(deps);
  const outgoing = await flushOutgoing(deps);
  return Response.json({ incoming, swept, outgoing });
});
