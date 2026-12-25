# Database and server

## Tables

| Group | Tables |
| --- | --- |
| People | `households`, `members`, `cooks` (her number, her app language, read-aloud, her UPI id), `links` (which cook, what this home calls her, her Haan for this home, when she comes, her day off and leave days, her monthly pay here) |
| Pay | `cook_payments` (one row per home, cook and month: paid by UPI or cash, and whether she confirmed) |
| Catalog | `items`, `dishes`, `recipes`, `recipe_ingredients` (loaded from `catalog/*.yaml` by `pnpm catalog:seed`) |
| Meals | `home_dishes` (the family's own dishes), `meals`, `meal_dishes` (with how much she made: less, same, more) |
| Shopping | `shopping_items` (the list: what, for which day and meal, needed by when, bought) |
| Telling the family | `home_events` (the updates on Home) |
| Zepto | `zepto_cart_lines` (what Sorted put in the home's Zepto cart), `zepto_orders` (Zepto's bill, the UPI link, paid or not). Each home's sign-in is in `private.zepto_connections`, encrypted, where no app can read it |
| WhatsApp | `messages` (every message in and out; outgoing ones are the outbox) |

A meal's state (not picked, waiting for her check, check it yourself, needs buying, ready, with the
cook, cooking, cooked, no cooking) is worked out from its times by `packages/engines/src/meals`, never stored.

## Functions

The app reads everything about a home with one call, `home_facts(home)`, and writes only through:
`create_household`, `request_join`, `approve_member`, `remove_member`, `make_admin`, `reset_house_code`,
`set_home_details`, `set_cook` (admin), `remove_cook`, `set_cook_leave`, `add_home_dish`, `plan_meal`,
`set_no_cooking`, `family_check`, `add_to_list`, `mark_bought`, `unmark_bought`, `remove_from_list`,
`mark_tour_seen`, `mark_events_seen`, and for pay `set_cook_pay` (admin), `mark_cook_paid`, `unmark_cook_paid`.
`home_facts` also carries `pay` (the last months, and her UPI id once she has said Haan).

**The cook's side.** She signs in with `cook_login(token)` and reads everything with one call,
`cook_facts()`: her homes (only those she said Haan for), their menus, recipes and what is in the
kitchen for each meal, her pay, and the homes still waiting for her Haan (name only). It never
carries the shopping list, the budget, the house code or dislikes. She writes directly only through
`cook_save_settings`, `cook_pay_received` and `cook_sign_out`. Everything else she taps goes to
the `cook-app` function below.

**Her login link.** `bot_login_link` makes a random token and keeps only its hash, in
`private.cook_logins`, which no app can read. The link works once, for 15 minutes; asking for a new
one cancels the old one; five wrong tries in an hour locks that phone out for a while. The token
rides after the `#` in the link, so it never reaches a server log or a link preview.

The bot uses the `bot_*` functions, which only the server can call.

| Server code | What it does |
| --- | --- |
| `functions/whatsapp-webhook` | Meta calls this for every message. It checks Meta's signature, saves the message (twice delivered is saved once), answers at once, then understands and replies in the background. |
| `functions/bot-worker` | Every minute: retries failures; if the family picks the next day while the cook is still there (she wrote in the last 45 minutes), sends her the check; if today's menu changed after she had it, sends her one message after 2 quiet minutes. |
| `functions/cook-app` | The cook's taps in the app: Haan, Shuru, Ban gaya, the check, kuch khatam, chhutti. It checks who she is and that the home is hers, then runs the very same steps as WhatsApp (`_shared/cookApp.ts`), so the family sees the same updates either way. Viewing a menu in the app never counts as "she has it", so the bot never writes to her because of the app. Tested in `tests/db/cook-app.test.ts`. |
| `functions/zepto` | Ordering from Zepto: connect, pick the address, build the cart from the list, Zepto's list for a thing, swap, remove, Zepto's bill, pay. It checks the session and that the person belongs to the home. The logic is in `_shared/zepto.ts`, tested against a stand-in Zepto in `tests/db/zepto.test.ts`. |
| `functions/_shared/bot.ts` | The plumbing between the database, the engines and WhatsApp. Each cook's messages are handled one at a time, in order, and replies go out in order. Tested end to end in `tests/db/pilot.test.ts`. |

**Ordering from Zepto.** Sorted talks to Zepto's official connection (github.com/zeptonow/mcp). The rules are in `packages/engines/src/zepto`
(which product is the right one, in what pack; when to fill; how long a bill holds) and the connection in `packages/connectors/src/zepto`.

- A home signs in on Zepto's own page (phone and OTP). The sign-in is encrypted with `ZEPTO_TOKEN_KEY`, a server secret, before it is saved, one row per home. Disconnect deletes it.
- At 7 pm India time the worker adds what tomorrow's food is short of to the home's Zepto cart and tells the home once. Anyone can also build the cart, add, remove or change a brand. Sorted changes only the lines it added.
- Zepto has no booked slots: it delivers in minutes once paid. So the home pays when someone is in, that night or the next morning. If the cart is still unpaid an hour before the cook comes, Sorted reminds once.
- An order is created in one place only: when a member taps Pay on a bill Zepto quoted in the last 10 minutes for exactly that cart. Payment is by Zepto's UPI link; money never touches Sorted.
- Until Zepto allows Sorted's return address (`https://<project>.supabase.co/functions/v1/zepto/return`), `ZEPTO_REDIRECT_URI` stays unset and people paste the address back after sign-in. Once allowed, set the Actions variable `ZEPTO_REDIRECT_URI` to that address and run the deploy.
- Zepto does not publish the exact shape of its answers, so the client reads fields by name wherever they sit. The `inspect` action (admins) shows what Zepto offers now, with no one's details.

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
   What the words mean is worked out by Sorted's own engine (`packages/engines/src/voice/understand.ts`): no AI service, no cost.
3. **Deploy the bot from GitHub**: add the repo secret `SUPABASE_ACCESS_TOKEN` (make one at
   supabase.com/dashboard/account/tokens), then Actions > "Deploy WhatsApp bot to Supabase" > Run workflow.
   It applies any new files in `migrations/` (it remembers which have run), deploys `whatsapp-webhook`, `bot-worker` and `cook-app`, turns on `pg_cron` and `pg_net`, sets a steady
   `WORKER_SECRET` and schedules the bot to wake every minute. It runs again by itself when the bot's code changes.
   The cook's login link points at the published app: `https://<owner>.github.io/<repo>/` unless you set the Actions variable `APP_URL`.
   (By hand instead: `supabase functions deploy whatsapp-webhook --no-verify-jwt`, the same for `bot-worker` and `cook-app`,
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
