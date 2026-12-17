#!/usr/bin/env bash
set -euo pipefail

APP_DIRECTORY=$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
REPOSITORY=$(CDPATH= cd -- "$APP_DIRECTORY/../.." && pwd)
USAGE="usage: $0 [--trace] [--seconds <s>] <simulator udid> <output directory> [<earlier night directory or its budgets.json>...]"

trace=()
seconds=240
while (($# > 0)); do
    case "$1" in
    --trace) trace=(--trace); shift ;;
    --seconds) seconds=${2:?"--seconds needs a value"}; shift 2 ;;
    *) break ;;
    esac
done
if (($# < 2)); then
    echo "$USAGE" >&2
    exit 2
fi
udid=$1
output=$(mkdir -p "$2" && CDPATH= cd -- "$2" && pwd)
shift 2
earlier=()
for night in "$@"; do
    earlier+=("$(CDPATH= cd -- "$(dirname -- "$night")" && pwd)/$(basename -- "$night")")
done

failed=0
for scale in 1 3; do
    echo "budget lane at ${scale}x"
    "$APP_DIRECTORY/scripts/busy-account.sh" --scale "$scale" --seconds "$seconds" ${trace[@]+"${trace[@]}"} \
        --flow "$APP_DIRECTORY/maestro/rig/input-lag.yaml" "$udid" "$output/${scale}x" || failed=1
done

for scale in 1 3; do
    echo "agent over Home budget lane at ${scale}x"
    agent="$output/agent/${scale}x"
    mkdir -p "$agent"
    rm -f "$agent/run-failed.txt"
    "$APP_DIRECTORY/scripts/busy-account.sh" --scale "$scale" --seconds "$seconds" ${trace[@]+"${trace[@]}"} \
        --flow "$APP_DIRECTORY/maestro/rig/input-lag-agent.yaml" "$udid" "$agent" || {
        echo "warning: the agent over Home run failed at ${scale}x; its rows are left out" >&2
        date -u +%FT%TZ >"$agent/run-failed.txt"
    }
done

pnpm --dir "$REPOSITORY" --filter @repo/busy-account budgets "$output" ${earlier[@]+"${earlier[@]}"}
exit "$failed"
