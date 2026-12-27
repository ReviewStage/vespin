#!/usr/bin/env bash
set -euo pipefail

APP_DIRECTORY=$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
REPOSITORY=$(CDPATH= cd -- "$APP_DIRECTORY/../.." && pwd)
USAGE="usage: $0 [--rounds <n, 2 or more>] <iPhone simulator udid, the app installed> <output directory>"
BUNDLE_ID=dev.vespin.ios

rounds=5
if [[ "${1:-}" == "--rounds" ]]; then
    rounds=${2:?"--rounds needs a value"}
    shift 2
fi
if (($# != 2)) || [[ ! "$rounds" =~ ^[0-9]+$ ]] || ((10#$rounds < 2)); then
    echo "$USAGE" >&2
    exit 2
fi
udid=$1
output=$(mkdir -p "$2" && CDPATH= cd -- "$2" && pwd)
rm -f "$output/opens.json" "$output/navigation.json" "$output/navigation.md"

echo "opening each surface $rounds times"
maestro --udid "$udid" test --env "ROUNDS=$rounds" "$APP_DIRECTORY/maestro/rig/navigation.yaml" >"$output/navigation.log" 2>&1 || {
    echo "error: the navigation flow failed; see $output/navigation.log" >&2
    exit 1
}
sleep 3
opens="$(xcrun simctl get_app_container "$udid" "$BUNDLE_ID" data)/Documents/host/busy-account/opens.json"
[[ -f "$opens" ]] || {
    echo "error: the app wrote no opens.json; was the build made from a commit with src/rig-opens.ts?" >&2
    exit 1
}
cp "$opens" "$output/opens.json"
xcrun simctl terminate "$udid" "$BUNDLE_ID" 2>/dev/null || true

pnpm --dir "$REPOSITORY" --filter @repo/busy-account opens "$output" "$rounds"
