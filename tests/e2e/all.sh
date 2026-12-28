#!/usr/bin/env bash
# Every click-through that must pass before a release, on its own stand-in backend.
# Usage: POSTGREST_BIN=/path/to/postgrest bash tests/e2e/all.sh [chromium|webkit] [script ...]
# With names after the browser, only those run, one after the other, each on a fresh backend.
# Needs `pnpm db:local`, and nothing else on ports 54321, 54322 and 5173.
set -uo pipefail
cd "$(dirname "$0")/../.."
export BROWSER="${1:-chromium}"
LOGS=build/e2e-logs
mkdir -p "$LOGS"
failed=()
STACK=""
WEB=""

stop() { [ -n "$1" ] && kill -- "-$1" 2>/dev/null; wait "$1" 2>/dev/null; }
trap 'stop "$STACK"; stop "$WEB"' EXIT
answers() { for _ in $(seq 90); do curl -s -o /dev/null "$1" && return 0; sleep 1; done; echo "$1 never answered"; exit 1; }

# A fresh backend, with the given settings: the stand-in Zepto has one account and one cart.
stack() {
  stop "$STACK"
  env "$@" setsid pnpm dev:stack > "$LOGS/stack.log" 2>&1 &
  STACK=$!
  for _ in $(seq 90); do grep -q VITE_SUPABASE_ANON_KEY "$LOGS/stack.log" && break; sleep 1; done
  answers http://localhost:54321/rest/v1/
}

# Two at a time (zepto alone, because its second try needs a fresh backend). One that fails is tried once more, because these depend on timing; both logs are kept.
run() {
  local pids=() names=("$@")
  for t in "${names[@]}"; do one "$t" & pids+=($!); done
  for i in "${!pids[@]}"; do wait "${pids[$i]}" || failed+=("${names[$i]}"); done
}
one() {
  for try in $(seq "${TRIES:-2}"); do
    if timeout 600 node "tests/e2e/$1.e2e.mjs" > "$LOGS/$1-$try.log" 2>&1; then echo "ok   $1$([ $try = 2 ] && echo ' (second try)')"; return 0; fi
    echo "FAIL $1, try $try"; grep -v '^ok' "$LOGS/$1-$try.log" | tail -40
  done
  return 1
}

stack ZEPTO_PASTE=
key=$(grep -o 'VITE_SUPABASE_ANON_KEY=[^ ]*' "$LOGS/stack.log" | head -1 | cut -d= -f2-)
# The app as it is published: built, not the developer's version.
VITE_SUPABASE_URL=http://localhost:54321 VITE_SUPABASE_ANON_KEY="$key" VITE_SORTED_WHATSAPP=15550100000 \
  pnpm --filter @sorted/web exec vite build --outDir "$PWD/build/e2e-app" --emptyOutDir > "$LOGS/web.log" 2>&1 || { cat "$LOGS/web.log"; exit 1; }
setsid pnpm --filter @sorted/web exec vite preview --outDir "$PWD/build/e2e-app" --port 5173 --strictPort --host localhost >> "$LOGS/web.log" 2>&1 &
WEB=$!
answers http://localhost:5173/

if [ $# -gt 1 ]; then
  for t in "${@:2}"; do stack ZEPTO_PASTE=; run "$t"; done
  [ ${#failed[@]} -eq 0 ] && echo "All good in $BROWSER: ${*:2}" && exit 0
  echo "Not good in $BROWSER: ${failed[*]}"
  exit 1
fi

zepto_ok=
for try in 1 2; do
  if TRIES=1 one zepto; then zepto_ok=1; break; fi
  stack ZEPTO_PASTE=
done
[ -n "$zepto_ok" ] || failed+=(zepto)
run looks screens
run calendar
run house new-version
if [ "$BROWSER" = chromium ]; then
  run home week
  run day-cards family
  run dish-ingredients setup-story
  run pilot back
  run food approve-food
  run cook open-on-home
fi
# It copies and pastes as a person would, which only Chrome lets a script do.
if [ "$BROWSER" = chromium ]; then
  for t in zepto-connect zepto-guide first-day; do stack ZEPTO_PASTE=1; run "$t"; done
fi
stack ZEPTO_FREE_FROM=199
run zepto-delivery
stack ZEPTO_PASTE=
run zepto-stock-up
stack ZEPTO_LICIOUS=1
run zepto-products

if [ ${#failed[@]} -gt 0 ]; then echo; echo "Not ready for release in $BROWSER: ${failed[*]}. Pictures: build/e2e-shots/"; exit 1; fi
echo; echo "All good in $BROWSER. Pictures: build/e2e-shots/"
