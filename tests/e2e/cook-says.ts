// Pretend to be the cook on WhatsApp against the local stack (pnpm dev:stack), and print the bot's replies.
//   npx tsx tests/e2e/cook-says.ts "+919800000001" "Sharma"
//   npx tsx tests/e2e/cook-says.ts sweep        (the bot's every-minute run)
import pg from "pg";
import { flushOutgoing, processQueue, saveWebhook, sweep, type BotDeps } from "../../supabase/functions/_shared/bot.ts";
import { rpcAdapter } from "../db/helpers.ts";

const db = new pg.Client({ host: "localhost", port: Number(process.env.SORTED_PG_PORT ?? 54329), user: "postgres", database: process.env.SORTED_DB ?? "sorted_dev" });
await db.connect();
const items = (await db.query("select id, name, names from public.items")).rows;
const deps: BotDeps = {
  rpc: rpcAdapter(db),
  items: async () => items,
  appUrl: process.env.APP_URL ?? "http://localhost:5173/",
  send: async (phone, body, buttons) => {
    console.log(`\n→ ${phone}\n${body}${buttons?.length ? `\n[ ${buttons.join(" ] [ ")} ]` : ""}`);
    return { ok: true, wa_id: `wamid.out.${Date.now()}.${Math.random()}` };
  },
};
const [a, b] = process.argv.slice(2);
if (a === "sweep") {
  await sweep(deps);
} else {
  console.log(`← ${a}: ${b}`);
  await saveWebhook(deps, { entry: [{ changes: [{ value: { messages: [{ from: a!.replace("+", ""), id: `wamid.in.${Date.now()}`, timestamp: "1", type: "text", text: { body: b } }] } }] }] });
  await processQueue(deps);
}
await flushOutgoing(deps);
await db.end();
