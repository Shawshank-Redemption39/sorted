# Web app

The installable web app (PWA) for families, and later the cook's web view (step 3).

## Screens built in step 2

- Welcome, set up a home, join a home (username plus house code), waiting for approval
- Setup steps 1 to 5: home and menu time, usual dishes, diet, what's in the kitchen, invite cook and family
- Home: people waiting to join, what's running low
- Kitchen: stock by tab and "Running low", search in any language, item sheet (set level or count, bought more, thrown away), history with undo
- Settings: home details and weekly budget, approve or decline people, make admin, remove, notifications, cooks (approve with meals and time, pause, remove), house code reset, other homes, sign out

## Try it on your computer

```
pnpm db:local                                     # local Postgres
POSTGREST_BIN=/path/to/postgrest pnpm dev:stack   # local stand-in for Supabase; prints two lines
# put the two printed VITE_ lines in apps/web/.env.local, then:
pnpm --filter @sorted/web dev                     # http://localhost:5173
node tests/e2e/family-app.e2e.mjs                 # optional: clicks through everything on two phones
```

Against real Supabase, set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` instead. `VITE_WHATSAPP_NUMBER` turns on the cook's WhatsApp join link and QR code.
