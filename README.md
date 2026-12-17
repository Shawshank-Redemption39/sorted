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
She can say "kal chhutti" and the family is told. Sorted never messages her first, so no WhatsApp
template is needed.

Left out of the pilot on purpose (see the build spec): amounts, cost, nutrition, catalogue review,
push notifications, screenshots, ratings, kitchen stock.

## Where things are

| Folder | What it is |
| --- | --- |
| `apps/web/` | The family's web app (installable): setup, Home, Pick, Check, List, Settings |
| `packages/engines/` | The rules, as plain functions: `days` (cooking days, deadlines), `meals` (meal states), `conversation` (everything the bot says), `voice` (reading her notes), `mapping` (house codes, which home) |
| `packages/connectors/` | WhatsApp Cloud API, Sarvam speech-to-text, the optional AI note reader |
| `supabase/migrations/` | The database tables, privacy rules and functions |
| `supabase/functions/` | The WhatsApp webhook and the every-minute worker |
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
```

Going live for the pilot (Supabase, Meta's test number, the web app): see `supabase/README.md`.

## Rules for the code

- Engines are plain TypeScript with no runtime-specific code; they run in Node, Deno and the browser.
- The database enforces privacy. Every table has row level security; a home never reads another home's rows.
  The apps cannot write tables directly: every write is a function that checks who is asking.
- Keys for WhatsApp, speech and AI live only in server settings, never in the app or the repository.
- Cook-facing words are Roman-script Hinglish, short, and every message names the home.

## Pilot-only shortcuts

- Family sign-in is a username plus the house code, approved once by the home's admin. Phone sign-in comes before launch.
- WhatsApp runs on Meta's free test number, which can message up to 5 numbers. The cook's number must be added there once.
- One cook per home.
