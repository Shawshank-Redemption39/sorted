#!/usr/bin/env bash
# Starts a throwaway local Postgres for the database tests (port 54329).
# Usage: bash scripts/local-db.sh [start|stop]
set -euo pipefail
DIR="$(cd "$(dirname "$0")/.." && pwd)/.pg-local"
PGBIN="${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}"
PORT="${SORTED_PG_PORT:-54329}"
RUN=""
if [ "$(id -u)" = "0" ]; then RUN="runuser -u postgres --"; fi

case "${1:-start}" in
  start)
    if [ ! -d "$DIR/data" ]; then
      mkdir -p "$DIR"
      [ -n "$RUN" ] && chown postgres "$DIR"
      $RUN "$PGBIN/initdb" -D "$DIR/data" -U postgres --auth=trust -E UTF8 >/dev/null
    fi
    if ! $RUN "$PGBIN/pg_ctl" -D "$DIR/data" status >/dev/null 2>&1; then
      $RUN "$PGBIN/pg_ctl" -D "$DIR/data" -l "$DIR/log.txt" -o "-p $PORT -k /tmp -c listen_addresses=localhost" start >/dev/null
    fi
    echo "Local Postgres running on port $PORT"
    ;;
  stop)
    $RUN "$PGBIN/pg_ctl" -D "$DIR/data" stop >/dev/null && echo "Stopped"
    ;;
esac
