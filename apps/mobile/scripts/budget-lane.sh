#!/usr/bin/env bash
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
