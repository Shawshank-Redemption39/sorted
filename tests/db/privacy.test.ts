// Mapping and privacy: signs in as home A, home B, a waiting family member,
// cooks, and a removed cook, and tries to read and change things they
// shouldn't. Every one of those attempts must fail.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { anon, as, freshDatabase, newPhone, refused, service, type Who } from "./helpers.ts";

let db: pg.Client;

// People
const anita = newPhone(); // admin, Mehta ghar
const rohan = newPhone(); // family, Mehta ghar
const meera = newPhone(); // waiting for approval, Mehta ghar
const vikram = newPhone(); // admin, Sharma ghar
const rekhaPhone = newPhone(); // cook web view session for Rekha
const sunitaPhone = newPhone(); // cook web view session for Sunita
const stranger = newPhone();

let mehta: { household_id: string; house_code: string; member_id: string };
let sharma: { household_id: string; house_code: string; member_id: string };
let iyer: { household_id: string; house_code: string; member_id: string };
let rekhaId: string;
let sunitaId: string;

const uid = (w: Who) => (w.kind === "user" ? w.uid : "");

async function cookJoins(phone: string, code: string, name: string) {
  const [r] = await as(db, service, "select public.cook_request_join($1, $2, $3) as r", [phone, code, name]);
  return r.r as { status: string; link_id: string; cook_id: string; household_name: string };
}

async function approveCook(admin: Who, linkId: string) {
  await as(db, admin, "select public.set_cook_link_status($1, 'active')", [linkId]);
}

beforeAll(async () => {
  db = await freshDatabase("sorted_test_privacy");

  [{ r: mehta }] = await as(db, anita, "select public.create_household('Mehta ghar', 'Anita', 4) as r");
  [{ r: sharma }] = await as(db, vikram, "select public.create_household('Sharma ghar', 'Vikram', 3) as r");
  const iyerAdmin = newPhone();
  [{ r: iyer }] = await as(db, iyerAdmin, "select public.create_household('Iyer home', 'Lakshmi', 2) as r");

  // Rohan joins Mehta ghar and is approved; Meera asks and waits.
  const [{ r: rohanJoin }] = await as(db, rohan, "select public.request_join($1, 'Rohan') as r", [mehta.house_code]);
  await as(db, anita, "select public.approve_member($1)", [rohanJoin.member_id]);
  await as(db, meera, "select public.request_join($1, 'Meera') as r", [mehta.house_code]);

  // Rekha cooks in Mehta and Sharma; Sunita cooks in Sharma and Iyer. Sharma has two cooks.
  const rekhaMehta = await cookJoins("+919800000210", mehta.house_code, "Rekha");
  const rekhaSharma = await cookJoins("+919800000210", sharma.house_code, "Rekha");
  const sunitaSharma = await cookJoins("+919700000845", sharma.house_code, "Sunita");
  const sunitaIyer = await cookJoins("+919700000845", iyer.house_code, "Sunita");
  rekhaId = rekhaMehta.cook_id;
  sunitaId = sunitaSharma.cook_id;
  await approveCook(anita, rekhaMehta.link_id);
  await approveCook(vikram, rekhaSharma.link_id);
  await approveCook(vikram, sunitaSharma.link_id);
  await approveCook(iyerAdmin, sunitaIyer.link_id);
  await as(db, service, "update public.cooks set auth_user_id = $1 where id = $2", [uid(rekhaPhone), rekhaId]);
  await as(db, service, "update public.cooks set auth_user_id = $1 where id = $2", [uid(sunitaPhone), sunitaId]);

  // Some kitchen and money data in each home.
  await as(db, anita, "select public.record_stock_change($1, 'paneer', 'setup', p_set_gauge => 70)", [mehta.household_id]);
  await as(db, anita, "select public.record_stock_change($1, 'tomato', 'setup', p_set_count => 6)", [mehta.household_id]);
  await as(db, vikram, "select public.record_stock_change($1, 'rajma', 'setup', p_set_gauge => 85)", [sharma.household_id]);
  await as(db, anita, "insert into public.spend (household_id, shop, amount_inr) values ($1, 'Zepto', 640)", [mehta.household_id]);
  await as(db, anita, "insert into public.shopping_items (household_id, item_id, why) values ($1, 'sev', 'for sev tameta')", [mehta.household_id]);
  await as(db, anita, "update public.households set week_budget_inr = 3500 where id = $1", [mehta.household_id]);
  await as(db, vikram, "insert into public.spend (household_id, shop, amount_inr) values ($1, 'Sabziwala', 180)", [sharma.household_id]);
});

afterAll(async () => {
  await db?.end();
});

describe("homes never see each other", () => {
  it("home A cannot read home B's anything", async () => {
    for (const table of ["households", "members", "links", "current_stock", "stock_changes", "meal_plans", "shopping_items", "spend", "messages", "taste_profile", "suggestions_shown"]) {
      const col = table === "households" ? "id" : "household_id";
      const rows = await as(db, anita, `select * from public.${table} where ${col} = $1`, [sharma.household_id]);
      expect(rows, table).toEqual([]);
    }
  });

  it("home A cannot change home B's stock, shopping or settings", async () => {
    await refused(db, anita, "select public.record_stock_change($1, 'rajma', 'family_edit', p_set_gauge => 0)", [sharma.household_id]);
    await refused(db, anita, "insert into public.shopping_items (household_id, item_id) values ($1, 'milk')", [sharma.household_id]);
    const updated = await as(db, anita, "update public.households set name = 'hacked' where id = $1 returning id", [sharma.household_id]);
    expect(updated).toEqual([]);
    const [h] = await as(db, vikram, "select name from public.households where id = $1", [sharma.household_id]);
    expect(h.name).toBe("Sharma ghar");
  });

  it("home A cannot approve or remove people in home B", async () => {
    await refused(db, anita, "select public.remove_member($1)", [sharma.member_id]);
    await refused(db, anita, "select public.reset_house_code($1)", [sharma.household_id]);
  });

  it("a family never sees its cook's other homes", async () => {
    const links = await as(db, anita, "select household_id from public.links");
    expect(links.map((l) => l.household_id)).toEqual([mehta.household_id]);
  });
});

describe("family members", () => {
  it("see their own home and each other", async () => {
    const [h] = await as(db, rohan, "select name, week_budget_inr from public.households");
    expect(h).toEqual({ name: "Mehta ghar", week_budget_inr: 3500 });
    const names = (await as(db, rohan, "select username from public.members order by username")).map((m) => m.username);
    expect(names).toEqual(["Anita", "Meera", "Rohan"]);
  });

  it("a person waiting for approval sees nothing of the home", async () => {
    expect(await as(db, meera, "select * from public.households")).toEqual([]);
    expect(await as(db, meera, "select * from public.current_stock")).toEqual([]);
    expect(await as(db, meera, "select * from public.spend")).toEqual([]);
    const mine = await as(db, meera, "select username, status from public.members");
    expect(mine).toEqual([{ username: "Meera", status: "waiting" }]);
    await refused(db, meera, "select public.record_stock_change($1, 'tomato', 'family_edit', p_set_count => 0)", [mehta.household_id]);
  });

  it("only an admin can approve people, change the budget or reset the code", async () => {
    const [meeraRow] = await as(db, anita, "select id from public.members where username = 'Meera'");
    await refused(db, rohan, "select public.approve_member($1)", [meeraRow.id]);
    await refused(db, rohan, "update public.households set week_budget_inr = 99999 where id = $1", [mehta.household_id]);
    await refused(db, rohan, "select public.reset_house_code($1)", [mehta.household_id]);
    await refused(db, anita, "update public.households set house_code = 'AAAAAAAA' where id = $1", [mehta.household_id]);
    // but any member can change everyday settings
    await as(db, rohan, "update public.households set default_eaters = 5 where id = $1", [mehta.household_id]);
  });

  it("signing in again with an approved username needs no approval (PoC rule)", async () => {
    const rohanNewPhone = newPhone();
    const [{ r }] = await as(db, rohanNewPhone, "select public.request_join($1, ' rohan ') as r", [mehta.house_code]);
    expect(r.status).toBe("signed_in");
    const [h] = await as(db, rohanNewPhone, "select name from public.households");
    expect(h.name).toBe("Mehta ghar");
  });

  it("a wrong code gives nothing away, and 5 wrong tries an hour are the limit", async () => {
    for (let i = 0; i < 5; i++) {
      const [{ r }] = await as(db, stranger, "select public.request_join('ZZZZZZZZ', 'Guess') as r");
      expect(r).toEqual({ status: "wrong_code" });
    }
    const [{ r }] = await as(db, stranger, "select public.request_join($1, 'Guess') as r", [mehta.house_code]);
    expect(r.status).toBe("too_many_tries");
  });

  it("a removed person is signed out everywhere and sees nothing", async () => {
    const temp = newPhone();
    const [{ r }] = await as(db, temp, "select public.request_join($1, 'Guest') as r", [mehta.house_code]);
    await as(db, anita, "select public.approve_member($1)", [r.member_id]);
    expect((await as(db, temp, "select id from public.households")).length).toBe(1);
    await as(db, anita, "select public.remove_member($1)", [r.member_id]);
    expect(await as(db, temp, "select id from public.households")).toEqual([]);
  });

  it("the last admin cannot be removed", async () => {
    await refused(db, anita, "select public.remove_member($1)", [mehta.member_id]);
  });

  it("resetting the code stops new joins but signs nobody out", async () => {
    const [{ new_code }] = await as(db, vikram, "select public.reset_house_code($1) as new_code", [sharma.household_id]);
    expect(new_code).not.toBe(sharma.house_code);
    const late = newPhone();
    const [{ r }] = await as(db, late, "select public.request_join($1, 'Late') as r", [sharma.house_code]);
    expect(r.status).toBe("wrong_code");
    expect((await as(db, vikram, "select id from public.households")).length).toBe(1);
    sharma.house_code = new_code;
  });
});

describe("cooks", () => {
  it("a cook in two homes sees both kitchens, and only those", async () => {
    const homes = await as(db, rekhaPhone, "select name from public.cook_homes()");
    expect(homes.map((h) => h.name).sort()).toEqual(["Mehta ghar", "Sharma ghar"]);
    const stock = await as(db, rekhaPhone, "select distinct household_id from public.current_stock");
    expect(stock.map((s) => s.household_id).sort()).toEqual([mehta.household_id, sharma.household_id].sort());
    const iyerStock = await as(db, rekhaPhone, "select * from public.current_stock where household_id = $1", [iyer.household_id]);
    expect(iyerStock).toEqual([]);
  });

  it("two cooks in one home each see it", async () => {
    const homes = await as(db, sunitaPhone, "select name from public.cook_homes() order by name");
    expect(homes.map((h) => h.name)).toEqual(["Iyer home", "Sharma ghar"]);
  });

  it("never see budget, spend, shopping or the house code", async () => {
    expect(await as(db, rekhaPhone, "select * from public.households")).toEqual([]);
    expect(await as(db, rekhaPhone, "select * from public.spend")).toEqual([]);
    expect(await as(db, rekhaPhone, "select * from public.shopping_items")).toEqual([]);
    const cols = (await as(db, rekhaPhone, "select * from public.cook_homes()"))[0];
    expect(Object.keys(cols)).not.toContain("week_budget_inr");
    expect(Object.keys(cols)).not.toContain("house_code");
  });

  it("change stock only where active, recorded against her link", async () => {
    const [{ id }] = await as(db, rekhaPhone, "select public.record_stock_change($1, 'tomato', 'cook_said', p_set_count => 0, p_note => 'tamatar khatam') as id", [mehta.household_id]);
    const [change] = await as(db, anita, "select by_name, link_id, reason from public.stock_changes where id = $1", [id]);
    expect(change.by_name).toBe("Rekha");
    expect(change.link_id).not.toBeNull();
    await refused(db, rekhaPhone, "select public.record_stock_change($1, 'rice', 'cook_said', p_set_gauge => 0)", [iyer.household_id]);
  });

  it("a paused or removed cook loses access straight away", async () => {
    const [link] = await as(db, vikram, "select id from public.links where cook_id = $1", [rekhaId]);
    await as(db, vikram, "select public.set_cook_link_status($1, 'removed')", [link.id]);
    expect(await as(db, rekhaPhone, "select * from public.current_stock where household_id = $1", [sharma.household_id])).toEqual([]);
    await refused(db, rekhaPhone, "select public.record_stock_change($1, 'rajma', 'cook_said', p_set_gauge => 0)", [sharma.household_id]);
    // still fine in Mehta ghar
    expect((await as(db, rekhaPhone, "select name from public.cook_homes()")).map((h) => h.name)).toEqual(["Mehta ghar"]);
  });

  it("a removed cook asking again waits for a fresh approval", async () => {
    const again = await cookJoins("+919800000210", sharma.house_code, "Rekha");
    expect(again.status).toBe("waiting");
    expect((await as(db, rekhaPhone, "select name from public.cook_homes()")).map((h) => h.name)).toEqual(["Mehta ghar"]);
  });

  it("a cook cannot approve herself or call the bot's join function", async () => {
    const [link] = await as(db, vikram, "select id from public.links where cook_id = $1", [rekhaId]);
    await refused(db, rekhaPhone, "select public.set_cook_link_status($1, 'active')", [link.id]);
    await refused(db, rekhaPhone, "select public.cook_request_join('+919800000210', $1, 'Rekha')", [iyer.house_code]);
  });

  it("links cannot skip approval", async () => {
    const [link] = await as(db, vikram, "select id from public.links where cook_id = $1", [rekhaId]);
    await refused(db, service, "update public.links set status = 'paused' where id = $1", [link.id]);
  });
});

describe("signed-out visitors", () => {
  it("see nothing at all", async () => {
    for (const table of ["households", "members", "items", "dishes", "recipes", "current_stock", "spend"]) {
      await refused(db, anon, `select * from public.${table}`);
    }
    await refused(db, anon, "select public.request_join($1, 'x')", [mehta.house_code]);
  });
});

describe("the scheduler's list", () => {
  it("is server only", async () => {
    await as(db, service, "insert into public.due_tasks (household_id, task, due_at) values ($1, 'weekly_check', now())", [mehta.household_id]);
    expect(await as(db, anita, "select * from public.due_tasks")).toEqual([]);
    await refused(db, anita, "insert into public.due_tasks (household_id, task, due_at) values ($1, 'weekly_check', now())", [mehta.household_id]);
  });
});
