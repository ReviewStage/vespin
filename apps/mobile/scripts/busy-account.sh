#!/usr/bin/env bash
set -euo pipefail

APP_DIRECTORY=$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
REPOSITORY=$(CDPATH= cd -- "$APP_DIRECTORY/../.." && pwd)
USAGE="usage: $0 [--scale <n>] [--seconds <s>] [--trace] [--empty] [--stub-in-app] [--hermes-profile] [--flow <maestro flow>] <simulator udid> <output directory>"
BUNDLE_ID=dev.vespin.ios
ACCOUNT=stub-account

scale=1
seconds=190
trace=0
empty=0
in_app=0
hermes_profile=0
flow=
while (($# > 0)); do
    case "$1" in
    --scale) scale=$2; shift 2 ;;
    --seconds) seconds=$2; shift 2 ;;
    --trace) trace=1; shift ;;
    --empty) empty=1; shift ;;
    --stub-in-app) in_app=1; shift ;;
    --hermes-profile) hermes_profile=1; shift ;;
    --flow)
        flow=$2
        [[ -f "$flow" ]] || { echo "error: no such flow: $flow" >&2; exit 2; }
        shift 2
        ;;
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
rm -f "$output/launch-load.json" "$output/app-ready.json" "$output/xctrace.log" "$output/stub-cpu-ms" "$output/hermes-profile.json" "$output/launch-stages.json" "$output/marks.json" "$output/flow.log" "$output/main-holds.json"
rm -rf "$output/launch.trace"
seed=$(mktemp -d)
server=
stop_server() {
    if [[ -n "$server" ]]; then
        kill "$server" 2>/dev/null || true
        wait "$server" 2>/dev/null || true
        [[ -f "$seed/ready.cpu" ]] && cp "$seed/ready.cpu" "$output/stub-cpu-ms"
        server=
    fi
}
driver=
stop_driver() {
    if [[ -n "$driver" ]]; then
        kill "$driver" 2>/dev/null || true
        wait "$driver" 2>/dev/null || true
        driver=
    fi
}
trap 'stop_driver; stop_server; rm -rf "$seed"' EXIT
trap 'exit 130' INT TERM

floating_tabs=$(xcrun simctl list devices --json |
    node -e '
      const udid = process.argv[1];
      const { devices } = JSON.parse(require("fs").readFileSync(0, "utf8"));
      const found = Object.values(devices).flat().find((device) => device.udid === udid);
      process.stdout.write(String(/\.iPad/.test(found?.deviceTypeIdentifier ?? "")));
    ' "$udid")

echo "seeding a busy account at ${scale}x"
(cd "$REPOSITORY" && pnpm --filter @repo/busy-account seed --out "$seed" --scale "$scale")

echo "signing the stub's account in"
maestro --udid "$udid" test --env "FLOATING_TABS=$floating_tabs" "$APP_DIRECTORY/maestro/rig/busy-account-sign-in.yaml" >"$output/sign-in.log" 2>&1 || {
    echo "error: the sign-in flow failed; see $output/sign-in.log" >&2
    exit 1
}
xcrun simctl terminate "$udid" "$BUNDLE_ID" 2>/dev/null || true

host="$(xcrun simctl get_app_container "$udid" "$BUNDLE_ID" data)/Documents/host"
database="$host/accounts/$ACCOUNT/local.sqlite"
[[ -f "$database" ]] || {
    echo "error: the signed-in launch kept no $database to lay the seed over" >&2
    exit 1
}
rm -f "$database-wal" "$database-shm"
if ((empty)); then
    rm -f "$database" "$host/accounts/$ACCOUNT/collections.sqlite"* "$host/accounts/$ACCOUNT/words.sqlite"*
else
    cp "$seed/accounts/$ACCOUNT/local.sqlite" "$database"
    collections="$host/accounts/$ACCOUNT/collections.sqlite"
    rm -f "$collections" "$collections-wal" "$collections-shm"
    cp "$seed/accounts/$ACCOUNT/collections.sqlite" "$collections"
    chmod 600 "$collections"
    words="$host/accounts/$ACCOUNT/words.sqlite"
    rm -f "$words" "$words-wal" "$words-shm"
    cp "$seed/accounts/$ACCOUNT/words.sqlite" "$words"
    chmod 600 "$words"
fi
rm -rf "$host/busy-account"
cp -R "$seed/busy-account" "$host/busy-account"

origin=()
if ((!in_app)); then
    (cd "$REPOSITORY" && exec node --import tsx tools/busy-account/serve.ts \
        --answers "$seed/busy-account" --ready "$seed/ready") >"$output/stub.log" 2>&1 &
    server=$!
    for _ in $(seq 100); do
        [[ -s "$seed/ready" ]] && break
        kill -0 "$server" 2>/dev/null || break
        sleep 0.1
    done
    [[ -s "$seed/ready" ]] || {
        echo "error: the busy account's process never listened; see $output/stub.log" >&2
        exit 1
    }
    origin=(-busyAccountOrigin "http://127.0.0.1:$(cat "$seed/ready")")
    echo "answering as the busy account from ${origin[1]}"
fi

echo "launching cold as the busy account for ${seconds}s"
profile_args=()
if ((hermes_profile)); then
    profile_args=(-hermesProfileSeconds "$seconds")
fi
if [[ -n "${REPLAY_ARM:-}" ]]; then
    profile_args+=(-replayArm "$REPLAY_ARM")
    echo "replay arm $REPLAY_ARM"
fi
launched=$(xcrun simctl launch "$udid" "$BUNDLE_ID" -authServer stub -busyAccount true ${origin[@]+"${origin[@]}"} ${profile_args[@]+"${profile_args[@]}"})
pid=${launched##*: }
date +%s >"$output/launched-at"
recorder=
if ((trace)); then
    xcrun xctrace record --template 'Time Profiler' --device "$udid" --attach "$pid" \
        --time-limit "${seconds}s" --output "$output/launch.trace" >"$output/xctrace.log" 2>&1 &
    recorder=$!
fi
if [[ -n "$flow" ]]; then
    maestro --udid "$udid" test --env "FLOATING_TABS=$floating_tabs" "$flow" >"$output/flow.log" 2>&1 &
    driver=$!
fi
sleep "$seconds" &
wait $!
traced=0
if [[ -n "$recorder" ]] && ! wait "$recorder"; then
    echo "error: the Time Profiler recording failed; see $output/xctrace.log" >&2
    traced=1
fi
if [[ -n "$driver" ]]; then
    if kill -0 "$driver" 2>/dev/null; then
        stop_driver
        echo "error: the flow outlasted the ${seconds}s window; see $output/flow.log" >&2
        traced=1
    elif ! wait "$driver"; then
        echo "error: the flow failed; see $output/flow.log" >&2
        traced=1
    fi
    driver=
fi

stop_server
if [[ -f "$output/stub-cpu-ms" ]]; then
    echo "stub cpu $(cat "$output/stub-cpu-ms") ms"
fi
if [[ -f "$host/busy-account/app-ready.json" ]]; then
    cp "$host/busy-account/app-ready.json" "$output/app-ready.json"
    echo "app:ready $(cat "$output/app-ready.json")"
fi
if ((hermes_profile)); then
    profiled=0
    for _ in $(seq 20); do
        if [[ -f "$host/busy-account/hermes-profile.json" ]]; then
            cp "$host/busy-account/hermes-profile.json" "$output/hermes-profile.json"
            if node -e 'JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))' "$output/hermes-profile.json" 2>/dev/null; then
                profiled=1
                break
            fi
        fi
        sleep 3
    done
    if ((!profiled)); then
        rm -f "$output/hermes-profile.json"
        echo "warning: the launch wrote no whole Hermes profile in 60 s; was the build made with modules/rig-hermes-profile?" >&2
    fi
fi
if [[ -f "$host/busy-account/launch-stages.json" ]]; then
    cp "$host/busy-account/launch-stages.json" "$output/launch-stages.json"
    echo "launch stages $(cat "$output/launch-stages.json")"
fi
if [[ -f "$host/busy-account/launch-load.json" ]]; then
    cp "$host/busy-account/launch-load.json" "$output/launch-load.json"
    echo "launch:load $(cat "$output/launch-load.json")"
else
    echo "warning: the launch wrote no launch:load; was it sent to the background, or begun there?" >&2
fi
if [[ -f "$host/busy-account/marks.json" ]]; then
    cp "$host/busy-account/marks.json" "$output/marks.json"
elif [[ -n "$flow" ]]; then
    echo "warning: the flow's launch wrote no marks.json; was the build made from a commit with src/input-lag.ts?" >&2
fi
exit "$traced"
