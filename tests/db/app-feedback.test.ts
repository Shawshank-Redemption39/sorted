// Feedback about the app on a real database: a member's note is saved with their home and the
// screen, they can read it back, and no other home, signed-out visitor or cook can read it.
// Then its trip to Notion, with a pretend Notion.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { addFeedbackToNotion } from "../../packages/connectors/src/notion/feedback.ts";
import { forwardFeedback, type FeedbackDeps } from "../../supabase/functions/_shared/feedback.ts";
import { toWav, WAV_RATE } from "../../packages/engines/src/voice/wav.ts";
import { anon, as, freshDatabase, newPhone, refused, service } from "./helpers.ts";

let db: pg.Client;
const priya = newPhone(); // admin, Sharma ghar
const rohan = newPhone(); // member, Sharma ghar
const anil = newPhone(); // admin, Mehta ghar
let sharma: string;
let mehta: string;

beforeAll(async () => {
  db = await freshDatabase("sorted_app_feedback");
  sharma = (await as(db, priya, "select public.create_household('Sharma ghar', 'Priya') as r"))[0].r.household_id;
  mehta = (await as(db, anil, "select public.create_household('Mehta ghar', 'Anil') as r"))[0].r.household_id;
  const code = (await as(db, priya, "select house_code from public.households where id = $1", [sharma]))[0].house_code;
  await as(db, rohan, "select public.request_join($1, 'Rohan')", [code]);
  await as(db, priya, "select public.approve_member((select id from public.members where username = 'Rohan'))");
}, 60_000);

afterAll(async () => {
  await db?.end();
});

describe("app feedback", () => {
  it("a member's note is saved with the home, the person and the screen", async () => {
    await as(db, priya, "select public.send_app_feedback($1, '/pick', '  The save button is hard to find  ')", [sharma]);
    const rows = (await db.query("select f.screen, f.message, m.username from public.app_feedback f join public.members m on m.id = f.member_id where f.household_id = $1", [sharma])).rows;
    expect(rows).toEqual([{ screen: "/pick", message: "The save button is hard to find", username: "Priya" }]);
  });

  it("the person who sent it can read it back", async () => {
    const mine = await as(db, priya, "select message from public.app_feedback");
    expect(mine.map((r) => r.message)).toEqual(["The save button is hard to find"]);
  });

  it("another home cannot read it, and neither can someone else at the same home", async () => {
    expect(await as(db, anil, "select * from public.app_feedback")).toEqual([]);
    expect(await as(db, rohan, "select * from public.app_feedback")).toEqual([]);
  });

  it("signed-out visitors get nothing", async () => {
    await refused(db, anon, "select * from public.app_feedback");
    await refused(db, anon, "select public.send_app_feedback($1, '/', 'hello')", [sharma]);
  });

  it("nobody can send feedback as another home, or write the table directly", async () => {
    await refused(db, anil, "select public.send_app_feedback($1, '/', 'hello')", [sharma]);
    await refused(db, priya, "insert into public.app_feedback (household_id, screen, message) values ($1, '/', 'x')", [sharma]);
    expect(mehta).toBeTruthy();
  });

  it("an empty note is refused", async () => {
    await refused(db, priya, "select public.send_app_feedback($1, '/', '   ')", [sharma]);
  });
});

describe("feedback to Notion", () => {
  let status = 200;
  const bodies: any[] = [];
  const notion = (async (_url: string, init: RequestInit) => {
    if (status === 200) bodies.push(JSON.parse(init.body as string));
    return new Response("{}", { status });
  }) as unknown as typeof fetch;
  const deps: FeedbackDeps = {
    rpc: async (fn, args) => {
      const names = Object.keys(args).map((k, i) => `${k} => $${i + 1}`).join(", ");
      return (await as(db, service, `select public.${fn}(${names}) as r`, Object.values(args)))[0].r;
    },
    add: (note) => addFeedbackToNotion("ntn_test", note, { fetch: notion }),
    log: () => {},
  };

  it("a note Notion refuses is kept, and goes across on a later try", async () => {
    status = 503;
    expect(await forwardFeedback(deps)).toEqual({ sent: 0, failed: 1 });
    status = 200;
    // Held for five minutes, so an overlapping run cannot send it twice.
    expect(await forwardFeedback(deps)).toEqual({ sent: 0, failed: 0 });
    await db.query("update public.app_feedback set tried_at = now() - interval '6 minutes'");
    expect(await forwardFeedback(deps)).toEqual({ sent: 1, failed: 0 });
    const p = bodies[0].properties;
    expect(p.Feedback.title[0].text.content).toBe("The save button is hard to find");
    expect([p.Home, p.From, p.Screen].map((x) => x.rich_text[0].text.content)).toEqual(["Sharma ghar", "Priya", "/pick"]);
  });

  it("a note goes across only once", async () => {
    await db.query("update public.app_feedback set tried_at = now() - interval '6 minutes'");
    expect(await forwardFeedback(deps)).toEqual({ sent: 0, failed: 0 });
    expect(bodies).toHaveLength(1);
  });

  it("the longest note, all emoji, arrives whole in pieces Notion accepts", async () => {
    const long = "\u{1F35B}".repeat(2000);
    await as(db, priya, "select public.send_app_feedback($1, '/', $2)", [sharma, long]);
    expect(await forwardFeedback(deps)).toEqual({ sent: 1, failed: 0 });
    const title = bodies[1].properties.Feedback.title.map((t: any) => t.text.content);
    expect(title.join("")).toBe(long);
    expect(Math.max(...title.map((t: string) => t.length))).toBeLessThanOrEqual(2000);
  });

  it("the app cannot call the worker's functions", async () => {
    for (const who of [anon, priya]) {
      await refused(db, who, "select public.feedback_srv_take(10)");
      await refused(db, who, "select public.feedback_srv_sent(gen_random_uuid())");
    }
  });
});

describe("voice notes", () => {
  const tone = (seconds: number) => toWav(new Float32Array(seconds * WAV_RATE).map((_, i) => Math.sin(i / 10) / 2));
  const b64 = (w: Uint8Array) => Buffer.from(w).toString("base64");
  const waiting = async () => (await db.query("select count(*)::int n from private.app_feedback_voice")).rows[0].n;
  const again = () => db.query("update public.app_feedback set tried_at = now() - interval '6 minutes'");
  const calls: { url: string; body: any }[] = [];
  const notion = (async (url: string, init: RequestInit) => {
    calls.push({ url, body: init.body instanceof FormData ? init.body : JSON.parse(init.body as string) });
    return new Response(JSON.stringify({ id: "up-1" }), { status: 200 });
  }) as unknown as typeof fetch;
  let speech: (wav: Uint8Array) => Promise<string> = async () => "";
  const deps: FeedbackDeps = {
    rpc: async (fn, args) => {
      const names = Object.keys(args).map((k, i) => `${k} => $${i + 1}`).join(", ");
      return (await as(db, service, `select public.${fn}(${names}) as r`, Object.values(args)))[0].r;
    },
    add: (note, wav) => addFeedbackToNotion("ntn_test", note, { fetch: notion }, wav),
    transcribe: (wav) => speech(wav),
    log: () => {},
  };

  it("nobody can send one as another home or signed out, or read the recording", async () => {
    await refused(db, anil, "select public.send_voice_feedback($1, '/', $2)", [sharma, b64(tone(1))]);
    await refused(db, anon, "select public.send_voice_feedback($1, '/', $2)", [sharma, b64(tone(1))]);
    for (const who of [anon, priya]) {
      await refused(db, who, "select * from private.app_feedback_voice");
      await refused(db, who, "select public.feedback_srv_voice(gen_random_uuid())");
    }
  });

  it("anything that is not a recording, or is over a minute, is refused", async () => {
    for (const bad of ["", "not base64!", b64(Buffer.from("x".repeat(100)))]) {
      expect(await refused(db, priya, "select public.send_voice_feedback($1, '/', $2)", [sharma, bad])).toMatch(/record it again/);
    }
    expect(await refused(db, priya, "select public.send_voice_feedback($1, '/', $2)", [sharma, b64(tone(62))])).toMatch(/under a minute/);
  });

  it("a full minute reaches Notion as its words and the whole recording, and is then deleted here", async () => {
    const wav = tone(60);
    await as(db, priya, "select public.send_voice_feedback($1, '/week', $2)", [sharma, b64(wav)]);
    expect(await waiting()).toBe(1);
    let n = 0;
    speech = async () => ["The week is", "easy to read", "really"][n++];
    expect(await forwardFeedback(deps)).toEqual({ sent: 1, failed: 0 });
    expect(calls.map((c) => c.url.replace("https://api.notion.com/v1/", ""))).toEqual(["file_uploads", "file_uploads/up-1/send", "pages"]);
    const file = calls[1].body.get("file") as File;
    expect(Buffer.from(await file.arrayBuffer()).equals(Buffer.from(wav))).toBe(true);
    const page = calls[2].body;
    expect(page.properties.Feedback.title[0].text.content).toBe("The week is easy to read really");
    expect(page.children).toEqual([{ type: "audio", audio: { type: "file_upload", file_upload: { id: "up-1" } } }]);
    expect(await waiting()).toBe(0);
  });

  it("if speech to text is down it is tried again, and after half an hour goes across without words", async () => {
    calls.length = 0;
    speech = async () => {
      throw new Error("down");
    };
    await as(db, priya, "select public.send_voice_feedback($1, '/', $2)", [sharma, b64(tone(12))]);
    expect(await forwardFeedback(deps)).toEqual({ sent: 0, failed: 1 });
    expect(await waiting()).toBe(1);
    expect(calls).toHaveLength(0);
    await again();
    expect(await forwardFeedback({ ...deps, now: () => new Date(Date.now() + 31 * 60_000) })).toEqual({ sent: 1, failed: 0 });
    expect(calls[2].body.properties.Feedback.title[0].text.content).toBe("Voice note, 12 seconds (open to listen)");
  });
});
