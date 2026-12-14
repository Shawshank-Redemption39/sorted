// Runs every 5 minutes from the database scheduler (pg_cron + pg_net) with x-worker-secret.
// Cut-offs, morning messages, closing meals; then sends whatever was queued.
import { flushOutgoing } from "../_shared/bot.ts";
import { tick } from "../_shared/scheduler.ts";
import { botDeps } from "../_shared/deps.ts";

declare const Deno: { env: { get(k: string): string | undefined }; serve(h: (r: Request) => Response | Promise<Response>): void };

Deno.serve(async (req) => {
  if (req.headers.get("x-worker-secret") !== Deno.env.get("WORKER_SECRET")) return new Response("Forbidden", { status: 403 });
  const deps = botDeps();
  const result = await tick(deps);
  const sent = await flushOutgoing(deps);
  return Response.json({ ...result, sent });
});
