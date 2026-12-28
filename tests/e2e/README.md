# Clicking through the app

Each `*.e2e.mjs` file drives a phone-sized Chrome through one part of the app, like a family (or a cook)
would, against a local stand-in backend. It prints one line for each thing it checked and stops at the
first that is wrong. Pictures of every step are saved in `build/e2e-shots/<script>/`.

## Starting it

```
pnpm db:local
POSTGREST_BIN=/path/to/postgrest pnpm dev:stack     # put the two VITE_ lines it prints in apps/web/.env.local,
                                                    # and VITE_SORTED_WHATSAPP=15550100000 (cook.e2e.mjs needs it)
pnpm --filter @sorted/web dev
node tests/e2e/pilot.e2e.mjs                        # run from the top folder of the repository
```

Every run makes its own homes and its own cook's number, so the scripts can run one after the other on the
same `dev:stack`, two at a time. The exceptions:

- `zepto.e2e.mjs` and `zepto-stock-up.e2e.mjs` need a `dev:stack` that was **just started**: the stand-in Zepto has one account and one cart.
- `zepto-delivery.e2e.mjs` needs one just started with `ZEPTO_FREE_FROM=199 pnpm dev:stack`: delivery is then free from ₹199. `zepto-small-cart.e2e.mjs` needs `ZEPTO_FREE_FROM=199 ZEPTO_SMALL_CART=1`, and `zepto-bill-cases.e2e.mjs` those two and `ZEPTO_REFUSE=v-curd`.
- `zepto-connect.e2e.mjs`, `zepto-guide.e2e.mjs` and `first-day.e2e.mjs` need `ZEPTO_PASTE=1 pnpm dev:stack`. Never run it beside another Zepto script.
- `journey.e2e.mjs` moves the clock and needs its own set-up, below.

Or all of them, on a backend of its own, as every release does: `POSTGREST_BIN=… bash tests/e2e/all.sh`
(add `webkit` for Safari's engine). `BROWSER=webkit` does the same for one script.

Every picture a script takes with `shot()` is also looked at on three iPhone sizes by `look.mjs`: nothing
may overlap, be cut off, show through a bar or be out of reach of a tap. `LOOK_SIZES="360x640,430x932,844x390,820x1180,1366x768"`
looks at those sizes instead, and keeps a picture of each.

## What each one checks

| Script | What it walks through |
| --- | --- |
| `pilot` | A new family's first day: the opening story, setup, inviting the cook, then the cook's visit on WhatsApp and what was asked for arriving in Groceries and on the list |
| `home` | Today, step by step: pick a meal, place its order, was it cooked, how was it |
| `week` | This week: the meals of the next seven days or of one date, who's eating, guests, being away, adding a dish |
| `calendar` | The calendar on This week: two weeks and five, adding guests to any day, and what the cook reads about it |
| `day-cards` | Each day's lines, from "to buy" to "bought" |
| `family` | Two people deciding together: suggesting, changing, and who approved |
| `dish-ingredients` | A dish's ingredients: amounts, leaving one out, adding one |
| `first-day` | From setup to the first Zepto sign-in, with the phone reloading halfway |
| `setup-story` | The opening story and every step of setup |
| `zepto-guide` | The film of how connecting Zepto works |
| `approve-food` | Picking a day and approving it, what it needs, approving Sorted's idea as it is, and someone else asking to change an approved meal |
| `food` | Finding dishes, staples, a dish's ingredients and amounts, leaving something out, checking a day, calories and protein, and the week's food budget |
| `new-version` | A new version published while the app is open: it comes by itself, and never while something is open or being typed |
| `house` | House: letting someone in, what was spent and who paid, days off, thank-yous, and the salary from due to confirmed |
| `zepto` | Ordering: a typed list, packs, aisles, search, the cart, the bill, holding to pay, an unpaid order (no real orders) |
| `zepto-delivery` | A cart just short of free delivery: what the bill offers, one tap for free delivery, and when Zepto still charges |
| `zepto-small-cart` | A real small bill (₹67 became ₹130): how much is fees, filling the cart with needed things in one tap, and a home that needs nothing |
| `zepto-bill-cases` | Zepto's bill for every kind of cart: which fees get advice, when it stays quiet, the week's food budget (left, tight, over, none), and a thing sold out as it is added |
| `zepto-stock-up` | Stocking up in the cart: the small line at one, gone at two and back at one, "Stock up on these too", a new home, and a food budget that is used up |
| `zepto-connect` | Signing in to Zepto by copy and paste: the film, the steps, and a phone that reloads halfway |
| `cook` | The cook's own side: signing in, today, a meal, tomorrow's check, days off, homes, pay, language |
| `back` | Where the phone's back and the app's ‹ lead |
| `open-on-home` | The app opens on Today after setup and signing in, a reload stays put, and old links still work |
| `screens` | Every screen at five sizes: nothing under a bar, nothing scrolling sideways, never two bars; feedback by holding the screen; their / his / her |
| `looks` | The family's screens with very short and very long names, and the plate with one dish and with three |
| `voice-feedback` | A voice note about the app, a phone that refuses the microphone, and typing |

## When a line is red

- `LOOKS WRONG: …` names the screen, the size and what is wrong. The rest still runs.
- `Not as expected: …` stops the run. `failed-1.png` beside the pictures shows the phone at that moment.
- `BUG IN THE APP: …` is a known mistake in the app. The rest still runs, and the run ends red until the app
  is fixed; the line then turns to `ok` by itself.

## The other files

- `lib.mjs`: what the scripts share (the phone, setting up a home, opening a page from More).
- `cook-says.ts`: be the cook on WhatsApp: `npx tsx tests/e2e/cook-says.ts +919800000001 "Sharma"`.
- `cook-seed.ts`: two homes that share one cook, for `cook` and `screens`.

To use another copy of the backend, set `APP_URL` (the web app), `API_URL` (`dev:stack`, normally
`http://localhost:54321`), `SORTED_DB` (the database's name) and `SORTED_PG_PORT`.

## The journey video

`journey.e2e.mjs` films what a home does after setup, with the family's app and the cook's WhatsApp side by
side over two days: plan Tuesday and Wednesday on day 1, the 7 PM Zepto cart, paying, the cook's voice note
on day 2, adding what was asked for to the cart, and from then on one day at a time. It ends in
`build/e2e-shots/journey/journey.mp4`, with stills beside it. It takes about five minutes.
Its steps still follow the screens from before Today had one action at a time, so it needs updating before it is filmed again.

It moves the clock, so the database and `dev:stack` run under a clock that can be moved:

```
apt-get install faketime ffmpeg
mkdir -p /tmp/fake && echo +0 > /tmp/fake/time && chmod 666 /tmp/fake/time
export FAKETIME_TIMESTAMP_FILE=/tmp/fake/time FAKETIME_NO_CACHE=1
FAKE=/usr/lib/x86_64-linux-gnu/faketime/libfaketime.so.1
bash scripts/local-db.sh stop
LD_PRELOAD=$FAKE pnpm db:local
LD_PRELOAD=$FAKE SORTED_TOKEN_HOURS=240 POSTGREST_BIN=/path/to/postgrest pnpm dev:stack
pnpm --filter @sorted/web dev          # in another window, without the moved clock
node tests/e2e/journey.e2e.mjs
```

Stop the database and start it again as usual afterwards.
