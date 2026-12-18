# Notes for Claude working in this repository

- The person who owns this is not deeply technical. Explain results in plain language, with something they can try.
- The source of truth for behaviour is the build spec ("Sorted: pre-build audit and build package", Claude Doc), section "POC: build this first". The current code is the home pilot only.
- Engines in `packages/engines/` must stay pure: no database, network, Deno or Node APIs. Import with explicit `.ts` extensions.
- Every new table needs row level security and a test in `tests/db/` proving another home cannot read it.
- Supabase grants the app nothing on a new table. Every new table in `public` also needs an explicit `grant select ... to authenticated` (only if the app reads it) and a grant to `service_role`, in the same migration. Never grant to `anon`. `tests/db/pilot.test.ts` checks this for every table.
- Never edit an applied migration; add a new file. Never hand-edit `supabase/seed.sql`; run `pnpm catalog:seed`.
- Run `pnpm test` and `pnpm typecheck` before pushing. Database tests need `pnpm db:local`.
- The cook's side (`apps/web/src/cook/`) reads only `cook_facts()`. Never add the shopping list, budget, house code or dislikes to it. Her words live in `packages/engines/src/words/cookApp.ts`, all seven languages. Her taps go through `supabase/functions/_shared/cookApp.ts`, which reuses the bot's steps.
- Cook-facing words are Roman-script Hinglish and short; every message names the home. Sorted never messages the cook first.
- Zepto: an order is created only in the `pay` action of `supabase/functions/_shared/zepto.ts`, after a member's tap. Never place an order from the worker. A home's Zepto sign-in is only ever saved encrypted in `private.zepto_connections` and never sent to the app. Sorted changes only cart lines it added.
