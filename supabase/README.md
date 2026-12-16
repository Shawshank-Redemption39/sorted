# Database

- `migrations/` creates the 17 tables and their privacy rules, one small file per change, run in order.
  Never change a migration that has already run on the real database; add a new one.
- `seed.sql` is generated from `catalog/*.yaml` by `pnpm catalog:seed`. Do not edit it by hand.
- `functions/` (from step 2) holds the server functions: the app's actions, the WhatsApp webhook,
  the queue worker and the 5-minute scheduler.

## Tables

| Group | Tables |
| --- | --- |
| People | households, members, cooks, links |
| Catalog | items, dishes, recipes, recipe_ingredients |
| Kitchen | current_stock, stock_changes |
| Meals and taste | meal_plans, suggestions_shown, taste_profile |
| Cook conversation | messages |
| Shopping and money | shopping_items, spend |
| Behind the scenes | due_tasks |

One small internal table, `private.join_attempts`, counts wrong house codes for the
"5 wrong tries an hour" limit. It is not reachable from the apps.

## Actions (the writes that need checks)

| Function | Who can call it |
| --- | --- |
| `create_household(name, username, eaters)` | anyone signed in; they become the admin |
| `request_join(code, username)` | anyone signed in; new usernames wait for approval, approved ones sign straight in (PoC) |
| `approve_member`, `remove_member`, `make_admin`, `reset_house_code` | the home's admin |
| `set_cook_link_status(link, active/paused/removed)` | the home's admin |
| `cook_request_join(phone, code, name)` | the WhatsApp bot only (server) |
| `cook_homes()` | a cook, from her web view: her active homes by name only |
| `record_stock_change(...)` | family members, active cooks allowed to edit stock, the server |
| `undo_stock_change(change)` | family members |

## The WhatsApp bot (step 3)

| Piece | What it does |
|---|---|
| `functions/whatsapp-webhook` | Meta calls this for every cook message. It checks Meta's signature, saves the message (a message delivered twice is saved once), answers at once, then understands and replies in the background. |
| `functions/bot-worker` | Called every minute by the database scheduler with `x-worker-secret`. Retries anything that failed: a voice note while speech-to-text was down, a reply WhatsApp did not accept. |
| `functions/_shared/bot.ts` | The plumbing: gathers facts, asks the engines (`conversation`, `voice`, `ledger`), carries out what they decide. Tested end to end in `tests/db/bot.test.ts`. |
| `bot_*` database functions | Everything the bot writes goes through these. Only the server can call them. |
| `cook_claim_login` | The cook's web page calls this with the token from her WhatsApp link. |

Secrets (Supabase → Edge Functions → Secrets, never in the code or the app):
`WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN` (any long random text you choose),
`SARVAM_API_KEY`, `ANTHROPIC_API_KEY` (optional: without it, notes the rules can't read get a "samajh nahi aaya" reply),
`APP_URL` (the web app's address, for the cook's login link), `WORKER_SECRET`.

In Meta's WhatsApp settings, the webhook URL is `https://<project-ref>.supabase.co/functions/v1/whatsapp-webhook`,
the verify token is `WHATSAPP_VERIFY_TOKEN`, and the subscribed field is `messages`.

## Planning meals (step 4)

| Piece | What it does |
|---|---|
| `packages/engines/src/suggest` | The suggestion engine: plain rules, no AI. Tested on made-up kitchens in `suggest.test.ts`. |
| `planning_facts(home, date)` | One read with everything the engine needs. The app and the scheduler both use it. |
| `plan_meal`, `clear_meal` | The family picks a meal (several dishes, who is eating, guests) or marks "no cooking". Missing ingredients go on the shopping list. |
| `send_menu_to_cook(home, date)` | Queues the decided meals to the cook on WhatsApp and marks them sent. |
| `mark_meal_cooked`, `rate_meal` | A meal is closed (stock taken down once), then thumbs up or down. Both rebuild the taste profile. |
| `meal_plan_dishes` | The dishes in each meal. |
| `functions/scheduler` + `functions/_shared/scheduler.ts` | Every 5 minutes: adds the day's cut-offs and morning messages, runs what is due, closes meals whose time has passed. At a cut-off, a family pick goes to the cook; an empty meal gets the cook's 1/2/3 choice from what is at home. No cook messages between 10:30 PM and 6:30 AM. Tested in `tests/db/planning.test.ts`. |

Schedule both workers in the database (SQL editor, once), with your project ref and `WORKER_SECRET`:

```sql
select cron.schedule('bot-worker', '* * * * *', $$select net.http_post('https://<ref>.supabase.co/functions/v1/bot-worker', '{}'::jsonb, headers => '{"x-worker-secret":"<WORKER_SECRET>"}'::jsonb)$$);
select cron.schedule('scheduler', '*/5 * * * *', $$select net.http_post('https://<ref>.supabase.co/functions/v1/scheduler', '{}'::jsonb, headers => '{"x-worker-secret":"<WORKER_SECRET>"}'::jsonb)$$);
```

WhatsApp only lets a business message someone within 24 hours of their last message, unless it uses an approved template.
For the proof of concept the morning menu goes out as plain text; if the cook has not written for a day it may not arrive,
and she can send "menu" at any time to get the day's plan (which also opens the window again).

## Step 5: shopping, budget, alerts and settings

Nothing new to set up. The scheduler job from step 4 now also:

- adds a "use soon" alert at 10:30 every morning when something should be cooked before it spoils,
- adds the weekly kitchen check alert on Sundays at 11:00,
- brings a paused home back the day after the date it was paused until.

Alerts show under the bell on Home. Each home gets at most 4 a day; budget warnings (at 80% and over) and the cook being away always come through.

## The cook asks first

Sorted never messages a cook first. She types a home's name ("Mehta ghar"), or "menu" if she works in one home,
and the bot replies with that home's menu for today and whether everything is at home. Because she wrote first,
WhatsApp allows the reply without a template. If a meal isn't decided yet, the family gets an alert in the app,
and she can pick from 3 dishes that can be made with what's at home. The morning message and cut-off questions
from step 4 are switched off (migration `20261219000100_cook_asks_for_menu.sql`).
