// Feedback about the app on a real database: a member's note is saved with their home and the
// screen, they can read it back, and no other home, signed-out visitor or cook can read it.
// Then its trip to Notion, with a pretend Notion.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { addFeedbackToNotion } from "../../packages/connectors/src/notion/feedback.ts";
import { forwardFeedback, type FeedbackDeps } from "../../supabase/functions/_shared/feedback.ts";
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
