# Clicking through the app

These drive a phone-sized Chrome against the local stand-in backend.

```
pnpm db:local
POSTGREST_BIN=/path/to/postgrest pnpm dev:stack       # prints the two VITE_ lines for apps/web/.env.local
pnpm --filter @sorted/web dev
node tests/e2e/family-app.e2e.mjs                    # family: setup, joining, approvals, kitchen, undo
node tests/e2e/cook-view.e2e.mjs "$(bash tests/e2e/seed-cook.sh | tail -1)"   # cook web view
node tests/e2e/planning.e2e.mjs                      # after family-app: Home, Pick meals, Week plan, thumbs up
```

Screenshots are saved in `build/e2e-shots/`.

`shopping.e2e.mjs` (run after the two above): the list filling itself, ticking bought, adding a price,
logging spend, the alert bell, the weekly check and pausing for travel.
