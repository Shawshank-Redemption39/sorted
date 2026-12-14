# Sorted

A kitchen app for Indian homes with a cook. The family plans meals and keeps
track of the kitchen in a web app; the cook gets the day's menu and reports
stock on WhatsApp, by voice or text, in Hindi or English. No more morning
phone call about what to make.

This repository holds the proof of concept: an installable web app for
families and cooks, the WhatsApp bot, and the backend behind both.

## Where things are

| Folder | What it is |
| --- | --- |
| `apps/web/` | The web app: family screens and the cook's view (from step 2) |
| `packages/engines/` | The rules: house codes and joining, stock levels, item names, suggestions. Plain functions, no database inside |
| `packages/shared/` | Data shapes shared by the app, backend and rules |
| `supabase/migrations/` | The 17 database tables and their privacy rules |
| `supabase/functions/` | Server code: app actions, WhatsApp webhook, worker, scheduler (from step 2) |
| `catalog/` | The starter catalog: `items.yaml` and `dishes.yaml`, reviewed by a person |
| `tests/` | Database privacy and stock tests, and checks on the catalog |

The design behind this is in three documents: the build plan, the system and
engine plan, and the database tables with examples.

## Build steps

1. **Foundations** (this step): code layout, database tables and privacy rules, starter items, dishes and prices
2. Household setup and kitchen: web app, joining with the house code, setup screens, kitchen stock with history and undo
3. The cook's side: WhatsApp bot with voice notes and read-back, cook web view
4. Planning meals: suggestions, Home, Pick meals, Week plan, thumbs up or down
5. Shopping, budget and alerts

## Running the checks

Needs Node 22, pnpm and PostgreSQL 16 installed locally.

```sh
pnpm install
pnpm db:local        # starts a throwaway local database on port 54329
pnpm test            # rules, catalog, privacy and stock tests
pnpm typecheck
```

After editing `catalog/items.yaml` or `catalog/dishes.yaml`:

```sh
pnpm catalog:check   # lists any problems
pnpm catalog:seed    # regenerates supabase/seed.sql
```

## Rules for the code

- Engines are plain TypeScript with no runtime-specific code; they run in Node, Deno and the browser.
- The database enforces privacy. Every table has row level security; a home can never read another home's rows.
- Stock history is add-only. Undo is a new change.
- Keys for WhatsApp, speech and AI live only in server settings, never in the app or the repository.
- No feature ships without the family and cook wording being reviewed.

## PoC-only shortcuts (stricter at launch)

- Family sign-in is a username plus the house code, approved once by the home's admin. An approved
  person signs in again with the same username and code, with no approval. Phone login replaces this at launch.
- WhatsApp runs on Meta's free test number, which can message up to 5 numbers.
