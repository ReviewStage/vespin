#!/usr/bin/env bash
# budget-lane.sh -- the iOS rig's nightly budget lane: two cold launches of the installed app as the busy account, at 1× and 3×, each driven through maestro/rig/input-lag.yaml's taps, keys and long press, read into one budgets table and compared with the night before.
#
# Usage: scripts/budget-lane.sh [--trace] <simulator udid> <output directory> [<previous budgets.json>]
#
# Each scale runs `busy-account.sh --flow maestro/rig/input-lag.yaml` into
# its own directory under the output (`1x`, `3x`), and
# `tools/busy-account/budgets.ts` reads what they wrote into
# `budgets.json` and `budgets.md` there, flagging each budget that moved more
# than 20% from the previous night's `budgets.json`, where one is named. The
# main thread's longest task comes from the rig's own reading of each
# scale's trace, laid beside it as `main-holds.json`, and with --trace each
# scale records one. The app must already be installed, built from this
# tree's commit, as busy-account.sh asks.
set -euo pipefail

APP_DIRECTORY=$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
REPOSITORY=$(CDPATH= cd -- "$APP_DIRECTORY/../.." && pwd)
USAGE="usage: $0 [--trace] <simulator udid> <output directory> [<previous budgets.json>]"

trace=()
if [[ "${1:-}" == "--trace" ]]; then
    trace=(--trace)
    shift
fi
if (($# < 2 || $# > 3)); then
    echo "$USAGE" >&2
    exit 2
fi
udid=$1
output=$(mkdir -p "$2" && CDPATH= cd -- "$2" && pwd)
previous=${3:-}

failed=0
for scale in 1 3; do
    echo "budget lane at ${scale}x"
    "$APP_DIRECTORY/scripts/busy-account.sh" --scale "$scale" ${trace[@]+"${trace[@]}"} \
        --flow "$APP_DIRECTORY/maestro/rig/input-lag.yaml" "$udid" "$output/${scale}x" || failed=1
done

pnpm --dir "$REPOSITORY" --filter @repo/busy-account budgets "$output" ${previous:+"$(CDPATH= cd -- "$(dirname -- "$previous")" && pwd)/$(basename -- "$previous")"}
exit "$failed"
