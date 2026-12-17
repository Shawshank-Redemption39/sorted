# Clicking through the app

`pilot.e2e.mjs` drives a phone-sized Chrome against the local stand-in backend and plays the cook with
`cook-says.ts`: setup, the tour, picking, the cook's visit and check on WhatsApp, the list and Bought.

```
pnpm db:local
POSTGREST_BIN=/path/to/postgrest pnpm dev:stack     # put the two VITE_ lines in apps/web/.env.local
pnpm --filter @sorted/web dev
node tests/e2e/pilot.e2e.mjs
```

Screenshots are saved in `build/e2e-shots/`. Start from a fresh `dev:stack` each run.
