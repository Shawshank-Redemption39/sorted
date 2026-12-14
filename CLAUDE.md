# Notes for Claude working in this repository

- The person who owns this is not deeply technical. Explain results in plain language, with something they can try.
- The source of truth for behaviour is the build plan and the system and engine plan (Claude Docs). Where they differ from older docs, they win.
- Engines in `packages/engines/` must stay pure: no database, network, Deno or Node APIs. Import with explicit `.ts` extensions.
- Every new table needs row level security and a test in `tests/db/` proving another home cannot read it.
- Never edit an applied migration; add a new file. Never hand-edit `supabase/seed.sql`; run `pnpm catalog:seed`.
- Run `pnpm test` and `pnpm typecheck` before pushing. Database tests need `pnpm db:local`.
- Cook-facing words are Hindi first and short; every message names the home.
