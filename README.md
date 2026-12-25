# Sorted

A kitchen app for Indian homes with a cook. This repository is the **home pilot**: it replaces the
last-minute daily phone call between the family and the cook.

**The daily loop**

1. **The family picks** the next cooking day's food in the web app, before the cook's visit.
2. **The cook checks.** When she arrives she sends the home's name ("Sharma") to Sorted on WhatsApp.
   She gets today's menu, then the next cooking day's main ingredients to check. She answers
   "Sab hai", or says what is missing by text or voice ("paneer nahi hai, rajma thoda hai").
   Sorted reads it back ("Sahi hai?") and saves nothing until she says Haan.
3. **The family buys.** What she said is missing shows up in the app and on the list the same minute,
   with a needed-by time (her arrival on the cooking day). One tap: Bought.
4. **She cooks.** Shuru locks the meal; Ho gaya closes it.

Picked after her visit? The family checks the ingredients themselves from a checklist in the app.
The cook can say "kal chhutti" and the family is told. Sorted writes first in two cases only, once
each: "have you reached?" 15 minutes after the usual time, and one reminder when a read-back got no answer.

**The cook's side of the app.** The same app has two sides, chosen at sign-in. The cook sends
"Login" to Sorted on WhatsApp and gets a link that works once, for 15 minutes, and opens the app
signed in as her. She sees four tabs: **Aaj** (today's cooking, home by home, with the recipes),
**Kal** (tomorrow's menu and the "kya hai, kya nahi" check), **Mere ghar** (her homes, her days,
chhutti) and **Hisaab** (her pay, home by home). Her taps (Haan, Shuru, Ban gaya, what is missing,
chhutti) do exactly what the same words do on WhatsApp. She only ever sees homes she said Haan
for, and only their menus and recipes: never the shopping list, the budget, the house code, or
what anyone dislikes. She can read the app in Hinglish, Hindi, Kannada, Telugu, Nepali, Bhojpuri
or English, and have it read aloud. WhatsApp stays Hinglish.

**The family's side.** *Today* shows only the next thing to do: pick a meal, then place the order for
what is missing, then say how it was. The round button at the top opens the rest. *This week* has every
day, who's eating, guests, and being away. *Groceries* starts with what the cook asked for and "What else
is finished?", then the list, what is at home, and Zepto's aisles and cart. *House* has the cook (days
worked, days off, salary), what was spent and who paid, the food budget and the people. *You* is your own
page. Each home sees only its own line. The cook
only ever sees kind feedback, as counts: thank-yous and how many loved a dish.

**What is at home fills itself.** Things bought, cooked, reported by the cook or marked finished are
kept in a kitchen diary (`private.kitchen_events`), and Sorted works out from it what may be running low.

## Where things are

| Folder | What it is |
| --- | --- |
| `apps/web/` | The web app (installable). `src/family/` is the family's side: setup, then Today (pick, order, pay), and More: This week, Groceries, the list, At home, House and You, plus the dish screen, Check and Zepto. `src/cook/` is the cook's side: Aaj, Kal, Mere ghar, Hisaab |
| `packages/engines/` | The rules, as plain functions: `days` (cooking days, deadlines), `meals` (meal states), `conversation` (everything the bot says, and the steps her app taps share with it), `words` (the cook app's words in seven languages), `voice` (reading her notes), `mapping` (house codes, which home) |
| `packages/connectors/` | WhatsApp Cloud API, Sarvam speech-to-text, the optional AI note reader |
| `supabase/migrations/` | The database tables, privacy rules and functions |
| `supabase/functions/` | The WhatsApp webhook, the every-minute worker, and `cook-app` (the cook's taps) |
| `catalog/` | The draft dish and item list (`items.yaml`, `dishes.yaml`) |
| `tests/` | Database, bot and privacy tests; `tests/e2e` clicks through the app |

## Running the checks

Needs Node 22, pnpm and PostgreSQL 16.

```sh
pnpm install
pnpm db:local        # a throwaway local database on port 54329
pnpm test            # rules, bot conversation, database and privacy tests
pnpm typecheck
```

## Trying it on your laptop, with a pretend cook

```sh
pnpm db:local
POSTGREST_BIN=/path/to/postgrest pnpm dev:stack     # prints two VITE_ lines: put them in apps/web/.env.local
pnpm --filter @sorted/web dev                       # open http://localhost:5173
npx tsx tests/e2e/cook-says.ts +919800000001 "Sharma"   # be the cook (use the number you gave in setup)
npx tsx tests/e2e/cook-says.ts sweep                    # the bot's every-minute run
npx tsx tests/e2e/cook-says.ts +919800000001 "Login"    # prints her one-time link: open it to see her side
```

To see the cook's side with two homes already set up: `npx tsx tests/e2e/cook-seed.ts`, then send
"Login" from `+919800000011`.

Going live for the pilot (Supabase, Meta's test number, the web app): see `supabase/README.md`.

## Rules for the code

- Engines are plain TypeScript with no runtime-specific code; they run in Node, Deno and the browser.
- The database enforces privacy. Every table has row level security; a home never reads another home's rows.
  The apps cannot write tables directly: every write is a function that checks who is asking.
- Keys for WhatsApp, speech and AI live only in server settings, never in the app or the repository.
- Cook-facing words are Roman-script Hinglish, short, and every message names the home.
- Every word on the cook's side lives in `packages/engines/src/words/cookApp.ts`, in all seven languages. A new phrase without all seven does not compile.
- The cook's side reads one call, `cook_facts()`, and nothing else. Anything she must not see is simply not in it.

## Pilot-only shortcuts

- Family sign-in is a username plus the house code, approved once by the home's admin. A known name on a new phone waits until anyone at home lets it in, except in a home of one person, which it opens at once. Phone sign-in comes before launch.
- WhatsApp runs on Meta's free test number, which can message up to 5 numbers. The cook's number must be added there once.
- One cook per home.
- The cook's translations (Hindi, Kannada, Telugu, Nepali, Bhojpuri) are a first pass and need a native speaker's check.
- Pay is a record only: the family marks a month paid (UPI or cash) and the cook can confirm she got it. No money passes through Sorted.
