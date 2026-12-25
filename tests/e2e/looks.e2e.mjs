// The family's screens with the shortest and the longest things that can be on them: one-word and
// very long names of the home, the people, the cook and the dishes. Each is looked at on small and big
// iPhones for things that overlap, are cut off or can't be tapped (look.mjs).
// Needs: pnpm dev:stack and the web app (see README.md). Pictures: build/e2e-shots/looks/.
import { APP, clockAt, homeName, homeOf, laterToAll, setUpHome, sheet, walk } from "./lib.mjs";

const w = await walk("looks");
const { db, shot } = w;

for (const [kind, name, cook, more] of [
  ["short", "Al", "Om", []],
  ["long", "Venkatanarasimha", "Annapoorneshwari", ["Lakshmi Priyadarshini", "Jo", "Balasubramaniam", "Rukmini Devi"]],
]) {
  const page = await w.phone();
  // Tonight's dinner is what it looks at, and once dinner time has passed Meals moves on to tomorrow.
  await clockAt(page, "20:00");
  const HOME = kind === "short" ? homeName("Om") : homeName("Venkataraman Iyer and family");
  await setUpHome(page, { home: HOME, name, cook });
  await laterToAll(page);
  const home = await homeOf(w, HOME);
  for (const m of more) await db.query("insert into public.members (household_id, username, role, status) select household_id, $2, 'member', status from public.members where id = $1", [home.me, m]);
  await db.query("update public.links set consent_at = now(), created_at = now() - interval '45 days', monthly_pay_inr = $2 where household_id = $1", [home.id, kind === "long" ? 125000 : 500]);
  const today = await home.day(0);
  const next = await home.day(1);
  // The names on the catalog decide: its longest and shortest dishes.
  const dishes = (await db.query(`select id from public.dishes order by length(name) ${kind === "long" ? "desc" : "asc"} limit 4`)).rows.map((d) => d.id);
  for (const day of [today, next]) for (const meal of ["lunch", "dinner"]) await home.plan(day.d, meal, kind === "long" ? dishes : dishes.slice(0, 1));
  await home.as("select public.add_to_list($1, $2)", [home.id, JSON.stringify(kind === "long" ? [{ item_id: "onion", name: "Onion" }, { name: "Unsweetened almond milk, the blue one from the shop" }, { name: "Extraordinarilylongunbrokenname" }] : [{ item_id: "onion", name: "Onion" }])]);

  const meals = async () => {
    await page.goto(APP);
    await page.locator(".next-meal").waitFor();
    await page.waitForTimeout(700);
  };
  await meals();
  await shot(page, `${kind}-meals`);
  await page.locator(".nm-open").click();
  await sheet(page).waitFor();
  await shot(page, `${kind}-a-meal`);
  await sheet(page).getByRole("button", { name: "Who's eating" }).click();
  await shot(page, `${kind}-whos-eating`);
  // One dish alone is where the plate is emptiest, and three with bread where it is fullest.
  if (kind === "short")
    for (const plate of [["aloo_paratha"], ["masala_dosa"], ["dal_tadka", "aloo_gobi", "roti"]]) {
      await home.plan(today.d, "dinner", plate);
      await page.waitForTimeout(10_500); // what is on the phone counts as fresh for 10 seconds
      await meals();
      await shot(page, `plate-${plate[0]}`);
      // On the stove: the longest line beside the plate, and other buttons under it.
      await db.query("update public.meals set started_at = now() where household_id = $1 and date = $2 and meal = 'dinner'", [home.id, today.d]);
      await page.waitForTimeout(10_500);
      await meals();
      await shot(page, `cooking-${plate[0]}`);
      await db.query("update public.meals set started_at = null where household_id = $1 and date = $2 and meal = 'dinner'", [home.id, today.d]);
      // The same for someone who said they're out: there is nothing to press.
      if (plate[0] === "aloo_paratha") {
        await home.as("select public.set_meal_note($1, $2, 'dinner', 'out', 1)", [home.id, today.d]);
        await db.query("update public.meals set started_at = now() where household_id = $1 and date = $2 and meal = 'dinner'", [home.id, today.d]);
        await page.waitForTimeout(10_500);
        await meals();
        if (await page.locator(".nm-acts button").count()) throw new Error("Not as expected: there is a button for someone who is out");
        await shot(page, "cooking-nothing-to-press");
        await db.query("update public.meals set started_at = null where household_id = $1 and date = $2 and meal = 'dinner'", [home.id, today.d]);
        await home.as("select public.set_meal_note($1, $2, 'dinner', 'out', 0)", [home.id, today.d]);
      }
    }
  const dish = await w.one("select id from public.meals where household_id = $1 and date = $2 and meal = 'lunch'", [home.id, next.d]);
  for (const [path, what] of [["/groceries", "groceries"], ["/list", "list"], ["/at-home", "at-home"], ["/house", "house"], ["/money", "salary"], ["/settings", "you"], [`/pick/${next.d}/lunch`, "pick"], [`/tomorrow/${next.d}`, "approve"], [`/check/${today.d}`, "check"], [`/dish/${dish.id}/0`, "dish"]]) {
    await page.goto(APP + path);
    await page.waitForTimeout(700);
    await shot(page, `${kind}-${what}`, true);
  }
  await page.goto(`${APP}/house`);
  for (const [button, what] of [["All payments", "payments"], ["Mark a day off", "days-off"], ["Invite", "invite"]]) {
    await page.getByRole("button", { name: button }).first().click();
    await sheet(page).waitFor();
    await shot(page, `${kind}-${what}`);
    await page.keyboard.press("Escape");
    await sheet(page).waitFor({ state: "detached" });
  }
}
await w.done();
