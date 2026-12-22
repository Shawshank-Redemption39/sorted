// Runs every minute from the database scheduler:
//   - retries anything that failed (a voice note while speech-to-text was down, a send WhatsApp refused),
//   - sends the cook the next day's check if the family picked it while she is still in the kitchen,
//   - sends her one message when today's menu changed after she had it,
//   - Zepto: fills the cart at 7 pm for homes that connected it, reminds once before the cook comes
//     if it is still unpaid, and watches orders that wait for payment. It never places an order,
//   - copies new feedback about the app to the team's Notion table.
import { flushOutgoing, processQueue, sweep } from "../_shared/bot.ts";
import { botDeps, feedbackDeps, zeptoDeps } from "../_shared/deps.ts";
import { forwardFeedback } from "../_shared/feedback.ts";
import { zeptoSweep } from "../_shared/zepto.ts";

declare const Deno: { env: { get(k: string): string | undefined }; serve(h: (r: Request) => Response | Promise<Response>): void };

Deno.serve(async (req) => {
  if (req.headers.get("x-worker-secret") !== Deno.env.get("WORKER_SECRET")) return new Response("Forbidden", { status: 403 });
  const deps = botDeps();
  // A new WhatsApp message, handed over by the webhook: only her messages and the replies, fast.
  if (new URL(req.url).searchParams.get("only") === "messages") {
    const incoming = await processQueue(deps);
    const outgoing = await flushOutgoing(deps);
    return Response.json({ incoming, outgoing, region: Deno.env.get("SB_REGION") ?? null });
  }
  const incoming = await processQueue(deps);
  const swept = await sweep(deps);
  const outgoing = await flushOutgoing(deps);
  // Zepto never holds up the cook's messages: it runs last, and a failure here is only logged.
  const zepto = Deno.env.get("ZEPTO_TOKEN_KEY") ? await zeptoSweep(zeptoDeps()).catch((e) => (console.error("zepto sweep", e), null)) : null;
  const toNotion = feedbackDeps();
  const feedback = toNotion ? await forwardFeedback(toNotion).catch((e) => (console.error("feedback to notion", e), null)) : null;
  return Response.json({ incoming, swept, outgoing, zepto, feedback });
});
