#!/usr/bin/env bash
cd "$(dirname "$0")/.."
for s in ${LIVE_SCENARIOS:-full midsave nodisk fulltmp}; do
  (LIVE_SCENARIO=$s timeout 2500 pnpm exec vitest run --config live/vitest.config.ts > "/tmp/live-$s.log" 2>&1; echo "LIVE|$s|exit $?" >> "/tmp/live-$s.log") &
done
tail -n +1 -q -F /tmp/live-full.log /tmp/live-midsave.log /tmp/live-nodisk.log /tmp/live-fulltmp.log 2>/dev/null | grep --line-buffered -aE '^LIVE\||WARN|ERROR|Tests |Error:' | cut -c1-900 & t=$!
wait $(jobs -p | grep -v "^$t$"); sleep 2; kill $t; echo "LIVE|all scenarios ended"
