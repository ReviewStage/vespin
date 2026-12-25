#!/usr/bin/env bash
cd "$(dirname "$0")/.."
for s in ${LIVE_SCENARIOS:-full midsave midstart nodisk fulltmp archived}; do
  { LIVE_SCENARIO=$s timeout -k 10 2400 pnpm exec vitest run --config live/vitest.config.ts 2>&1 < /dev/null; echo "LIVE|$s|exit $?"; } | grep --line-buffered -aE '^LIVE\||WARN|ERROR|Tests |Error:' | stdbuf -oL cut -c1-900 &
done
wait
echo "LIVE|all scenarios ended"
