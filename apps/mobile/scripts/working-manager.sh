#!/usr/bin/env bash
set -euo pipefail

APP_DIRECTORY=$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
USAGE="usage: $0 [--stream-ms <ms>] [--type] [--trace] <simulator udid> <output directory>"
BUNDLE_ID=dev.vespin.ios
MEASURE_WAIT_SECONDS=150

stream_ms=150
typed=false
trace=0
while (($# > 0)); do
    case "$1" in
    --stream-ms) stream_ms=$2; shift 2 ;;
    --type) typed=true; shift ;;
    --trace) trace=1; shift ;;
    --) shift; break ;;
    -*) echo "$USAGE" >&2; exit 2 ;;
    *) break ;;
    esac
done
if (($# != 2)); then
    echo "$USAGE" >&2
    exit 2
fi
udid=$1
output=$2
mkdir -p "$output"
rm -f "$output/agent-load.json" "$output/xctrace.log"
rm -rf "$output/working.trace"

echo "opening the working Manager, a change every ${stream_ms} ms, typing: ${typed}"
maestro --udid "$udid" test -e STREAM_MS="$stream_ms" -e TYPE="$typed" \
    "$APP_DIRECTORY/maestro/rig/working-manager.yaml" >"$output/flow.log" 2>&1 || {
    echo "error: the flow failed; see $output/flow.log" >&2
    exit 1
}

measure="$(xcrun simctl get_app_container "$udid" "$BUNDLE_ID" data)/Documents/host/rig/agent-load.json"
recorder=
if ((trace)); then
    pid=$(xcrun simctl spawn "$udid" launchctl list | awk -v id="$BUNDLE_ID" '$3 ~ id { print $1; exit }')
    xcrun xctrace record --template 'Time Profiler' --device "$udid" --attach "$pid" \
        --time-limit "${MEASURE_WAIT_SECONDS}s" --output "$output/working.trace" >"$output/xctrace.log" 2>&1 &
    recorder=$!
fi

waited=0
until [[ -f "$measure" ]]; do
    if ((waited >= MEASURE_WAIT_SECONDS)); then
        echo "error: the page wrote no measure in ${MEASURE_WAIT_SECONDS}s; was it left, or the app sent to the background?" >&2
        exit 1
    fi
    sleep 1
    waited=$((waited + 1))
done
if [[ -n "$recorder" ]]; then
    kill -INT "$recorder" 2>/dev/null || true
fi
if [[ -n "$recorder" ]] && ! wait "$recorder"; then
    echo "warning: the Time Profiler recording failed; see $output/xctrace.log" >&2
fi
cp "$measure" "$output/agent-load.json"
echo "agent-load $(cat "$output/agent-load.json")"
