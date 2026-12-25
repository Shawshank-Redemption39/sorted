// Pretend to be the cook on WhatsApp against the local stack (pnpm dev:stack), and print the bot's replies.
//   npx tsx tests/e2e/cook-says.ts "+919800000001" "Sharma"
//   npx tsx tests/e2e/cook-says.ts "+919800000001" "🎤 paneer khatam hai, tamatar bhi chahiye"   (a voice note: the
//        words after 🎤 stand in for what speech-to-text hears, then the bot reads it exactly as on the server)
//   npx tsx tests/e2e/cook-says.ts sweep        (the bot's every-minute run)
// COOK_SAYS_JSON=1 prints each reply as one JSON line instead, for tests/e2e/journey.e2e.mjs.
import pg from "pg";
import { flushOutgoing, processQueue, saveWebhook, sweep, type BotDeps } from "../../supabase/functions/_shared/bot.ts";
import { rpcAdapter } from "../db/helpers.ts";

const json = process.env.COOK_SAYS_JSON === "1";
const db = new pg.Client({ host: "localhost", port: Number(process.env.SORTED_PG_PORT ?? 54329), user: "postgres", database: process.env.SORTED_DB ?? "sorted_dev" });
await db.connect();
const items = (await db.query("select id, name, names from public.items")).rows;
const heard = new Map<string, string>(); // voice note id -> what speech-to-text "hears"
const deps: BotDeps = {
  rpc: rpcAdapter(db),
  items: async () => items,
  appUrl: process.env.APP_URL ?? "http://localhost:5173/",
  send: async (phone, body, buttons, list) => {
    if (json) console.log(JSON.stringify({ to: phone, body, buttons: buttons ?? null, list: list ?? null }));
    else console.log(`\n→ ${phone}\n${body}${buttons?.length ? `\n[ ${buttons.join(" ] [ ")} ]` : ""}${list ? ("button" in list ? `\n[${list.button} ▾]` : `\n[video ${list.video}]`) : ""}`);
    return { ok: true, wa_id: `wamid.out.${Date.now()}.${Math.random()}` };
  },
  downloadAudio: async (id) => ({ bytes: new Uint8Array([0]), mime: "audio/ogg", id }),
  transcribe: async () => [...heard.values()].at(-1) ?? "",
};
const [a, b] = process.argv.slice(2);
if (a === "sweep") {
  await sweep(deps);
} else {
  if (!json) console.log(`← ${a}: ${b}`);
  const id = `wamid.in.${Date.now()}`;
  const from = a!.replace("+", "");
  let message: Record<string, unknown>;
  if (b!.startsWith("🎤")) {
    const media = `media-${Date.now()}`;
    heard.set(media, b!.replace(/^🎤\s*/u, ""));
    message = { from, id, timestamp: "1", type: "audio", audio: { id: media, mime_type: "audio/ogg; codecs=opus", voice: true } };
  } else if (b!.startsWith("sorted:")) {
    // A tap on a row of a list Sorted sent ("sorted:miss:paneer").
    message = { from, id, timestamp: "1", type: "interactive", interactive: { type: "list_reply", list_reply: { id: b, title: b } } };
  } else {
    message = { from, id, timestamp: "1", type: "text", text: { body: b } };
  }
  await saveWebhook(deps, { entry: [{ changes: [{ value: { messages: [message] } }] }] });
  await processQueue(deps);
}
await flushOutgoing(deps);
await db.end();
