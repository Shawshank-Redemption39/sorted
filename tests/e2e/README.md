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

## The cook's side

`cook.e2e.mjs` signs in as a cook with a one-time link and taps through Aaj, a meal and its recipe,
Kuch khatam, Ban gaya, Kal and the check, chhutti, Mere ghar, Hisaab, a second language and settings.

```
node tests/e2e/cook.e2e.mjs         # sets up two homes sharing one cook itself (cook-seed.ts)
```

Screenshots are saved in `build/e2e-shots/cook/`.

## Ordering from Zepto

`zepto.e2e.mjs` connects a home to the stand-in Zepto that `dev:stack` runs (no real orders), picks the
address, builds the cart from the list, changes a brand, sees the bill, pays, and checks Money.

```
node tests/e2e/zepto.e2e.mjs        # add VITE_ZEPTO=1 to apps/web/.env.local first
```

Screenshots are saved in `build/e2e-shots/zepto/`.
