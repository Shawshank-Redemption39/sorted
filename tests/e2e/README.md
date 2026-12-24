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

## Where buttons and back lead

`back.e2e.mjs` checks that the phone's back and the app's ‹ return people to where they came from,
and that what is started in Week ends in Week.

```
node tests/e2e/back.e2e.mjs
```

## Ordering from Zepto

`zepto.e2e.mjs` connects a home to the stand-in Zepto that `dev:stack` runs (no real orders), picks the
address, builds the cart from the list, swaps a brand and marks it "always", sees the bill, holds to pay, and checks Money.

```
node tests/e2e/zepto.e2e.mjs
```

Screenshots are saved in `build/e2e-shots/zepto/`.

## The journey video

`journey.e2e.mjs` films what a home does after setup, with the family's app and the cook's WhatsApp side
by side over two days: plan Tuesday and Wednesday on day 1, the 7 PM Zepto cart, paying, the cook's
voice note on day 2, approving it, the next 7 PM cart, and from then on one day at a time. It moves the
clock, so the database and `dev:stack` run under libfaketime; the steps are at the top of the file.

```
node tests/e2e/journey.e2e.mjs      # -> build/e2e-shots/journey/journey.mp4 and stills
```

## Minimising Week, and adding a dish

`week.e2e.mjs` minimises Week to one day and opens it again, adds a dish straight to the plan, and asks
the approver when someone else approved that meal.

```
node tests/e2e/week.e2e.mjs
```

Screenshots are saved in `build/e2e-shots/week/`.

## Where the app opens

`open-on-home.e2e.mjs` checks that the app opens on Today after setup and after signing back in, wherever
the person was when they signed out, and that a reload never moves them to another page.

```
node tests/e2e/open-on-home.e2e.mjs
```

## Today: the next meal first

`home.e2e.mjs` sets up a dinner-only home and walks Today: tonight as the big card, the bar above the
tabs asking for today first and never for a day after the next cooking day, the calm green bar, the
month's money with who paid (typed in, a Zepto order, the cook's pay), and what the cook asked for.

```
node tests/e2e/home.e2e.mjs
```

Screenshots are saved in `build/e2e-shots/home/`.

## A voice note about the app

`voice-feedback.e2e.mjs` holds a blank part of the screen, records with Chrome's pretend microphone, listens back,
records again and sends; then checks a phone that refuses the microphone, and typing.

```
node tests/e2e/voice-feedback.e2e.mjs
```
