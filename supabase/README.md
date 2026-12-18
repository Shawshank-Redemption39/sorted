# Database and server

## Tables

| Group | Tables |
| --- | --- |
| People | `households`, `members`, `cooks` (just her number), `links` (which cook, what this home calls her, her Haan for this home, when she comes, her day off and leave days) |
| Catalog | `items`, `dishes`, `recipes`, `recipe_ingredients` (loaded from `catalog/*.yaml` by `pnpm catalog:seed`) |
| Meals | `home_dishes` (the family's own dishes), `meals`, `meal_dishes` |
| Shopping | `shopping_items` (the list: what, for which day and meal, needed by when, bought) |
| Telling the family | `home_events` (the updates on Home) |
| WhatsApp | `messages` (every message in and out; outgoing ones are the outbox) |

A meal's state (not picked, waiting for her check, check it yourself, needs buying, ready, with the
cook, cooking, cooked, no cooking) is worked out from its times by `packages/engines/src/meals`, never stored.

## Functions

The app reads everything about a home with one call, `home_facts(home)`, and writes only through:
`create_household`, `request_join`, `approve_member`, `remove_member`, `make_admin`, `reset_house_code`,
`set_home_details`, `set_cook` (admin), `remove_cook`, `set_cook_leave`, `add_home_dish`, `plan_meal`,
`set_no_cooking`, `family_check`, `add_to_list`, `mark_bought`, `unmark_bought`, `remove_from_list`,
`mark_tour_seen`, `mark_events_seen`.

The bot uses the `bot_*` functions, which only the server can call.

| Server code | What it does |
| --- | --- |
| `functions/whatsapp-webhook` | Meta calls this for every message. It checks Meta's signature, saves the message (twice delivered is saved once), answers at once, then understands and replies in the background. |
| `functions/bot-worker` | Every minute: retries failures; if the family picks the next day while the cook is still there (she wrote in the last 45 minutes), sends her the check; if today's menu changed after she had it, sends her one message after 2 quiet minutes. |
| `functions/_shared/bot.ts` | The plumbing between the database, the engines and WhatsApp. Each cook's messages are handled one at a time, in order, and replies go out in order. Tested end to end in `tests/db/pilot.test.ts`. |

**Each home's cook is its own.** The name a family types for her is kept on that home's link and only that home sees it.
Her "Haan" is per home too: when a new home adds her number, Sorted tells her nothing about it until she names that home and says Haan for it.

**Bot health.** Every hour, `.github/workflows/bot-health.yml` reads `private.bot_health()`. If cook messages failed, replies were refused,
messages are stuck, or the every-minute run stopped, it opens an issue "The WhatsApp bot needs a look" assigned to the repo owner (GitHub emails them),
and closes it when all is well again.

**Going live waits for the tests.** The bot deploy and the web app publish both run the full test suite first and stop if anything fails.
New database files are applied together as one change: if one fails, none is kept.

## Going live for the pilot

1. **Database.** In the Supabase SQL editor, run the files in `migrations/` in name order, then `seed.sql`.
   (Authentication → Sign In / Providers: turn on **Anonymous sign-ins**.)
2. **Secrets** (Edge Functions → Secrets): `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_APP_SECRET`,
   `WHATSAPP_VERIFY_TOKEN` (any long random text you choose), `WORKER_SECRET` (another one), and one key for voice notes and notes the rules can't read:
   `GROQ_API_KEY` (free, console.groq.com) or `SARVAM_API_KEY` (paid, best at Hinglish; used first if both are set).
   Optionally `ANTHROPIC_API_KEY`: if set, Claude reads the hard notes instead.
3. **Deploy the bot from GitHub**: add the repo secret `SUPABASE_ACCESS_TOKEN` (make one at
   supabase.com/dashboard/account/tokens), then Actions > "Deploy WhatsApp bot to Supabase" > Run workflow.
   It applies any new files in `migrations/` (it remembers which have run), deploys `whatsapp-webhook` and `bot-worker`, turns on `pg_cron` and `pg_net`, sets a steady
   `WORKER_SECRET` and schedules the bot to wake every minute. It runs again by itself when the bot's code changes.
   (By hand instead: `supabase functions deploy whatsapp-webhook --no-verify-jwt`, the same for `bot-worker`,
   and the `cron.schedule` call in the workflow.)
4. **Meta**: in the app's WhatsApp > Configuration, set the callback URL to
   `https://<project-ref>.supabase.co/functions/v1/whatsapp-webhook`, the verify token to `WHATSAPP_VERIFY_TOKEN`,
   and subscribe to `messages`. Add the cook's number as a test recipient.
5. **Web app on GitHub Pages** (`.github/workflows/pages.yml`): in the repo, Settings > Pages >
   Source: "GitHub Actions". Then Settings > Secrets and variables > Actions > Variables, add
   `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (the public anon key, never the service key) and
   `VITE_SORTED_WHATSAPP` (Sorted's WhatsApp number, digits only, for the cook's QR code).
   Every change to `main` republishes the app at `https://<owner>.github.io/sorted/`.
   GitHub Pages needs a public repo, or GitHub Pro for a private one. Vercel also works
   (`apps/web/vercel.json`), with the same three settings.
