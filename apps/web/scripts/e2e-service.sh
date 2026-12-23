#!/usr/bin/env bash
set -euo pipefail

port="$1"
url_file="$2"
web="$(cd "$(dirname "$0")/.." && pwd)"

rm -f "$url_file"
node "$web/../../tools/demo-postgres/demo-postgres.ts" --url-file "$url_file" &
postgres=$!
trap 'kill "${server:-}" "$postgres" 2>/dev/null || true; wait' EXIT INT TERM

until [ -s "$url_file" ]; do
  kill -0 "$postgres"
  sleep 0.2
done

DATABASE_URL="$(cat "$url_file")"
export DATABASE_URL DATABASE_URL_UNPOOLED="$DATABASE_URL"

cd "$web"
pnpm demo:seed
pnpm exec tsx scripts/local-server.ts --port "$port" &
server=$!
wait "$server"
