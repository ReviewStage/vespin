#!/usr/bin/env bash
cd "$(dirname "$0")/.."
one() {
  { LIVE_SCENARIO=$1 timeout -k 10 2400 pnpm exec vitest run --config live/vitest.config.ts 2>&1 < /dev/null; echo "LIVE|$1|exit $?"; } | grep --line-buffered -aE '^LIVE\||WARN|ERROR|Tests |Error:' | grep --line-buffered -avE '\|manifest (before|after)[^|]*\|' | stdbuf -oL cut -c1-900
}
export -f one
printf '%s\n' ${LIVE_SCENARIOS:-midsave midstart archived full fulltmp nodisk} | xargs -P 3 -I{} bash -c 'one {}'
echo "LIVE|all scenarios ended"
