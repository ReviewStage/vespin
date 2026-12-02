#!/usr/bin/env bash
# busy-account.sh -- one cold launch of the installed app on a simulator as a busy account after a gap, and what its first minutes held: the launch's own `launch:load` rungs, its input marks, and an Instruments trace where asked.
#
# Usage: scripts/busy-account.sh [--scale <n>] [--seconds <s>] [--trace] [--empty] [--stub-in-app] [--hermes-profile] [--flow <maestro flow>] <simulator udid> <output directory>
#
# The app must already be installed on the booted simulator, built from the
# same commit as this tree, since the seed's local copy is written through
# this tree's host and opens only under the schema it wrote
# (`tools/busy-account/seed.ts`). The run:
#   1. seeds the busy account at --scale (1 unless named): the local copy,
#      and the answers the stub serves under `-busyAccount true`;
#   2. signs the stub's account in once from a clean install
#      (maestro/rig/busy-account-sign-in.yaml), and stops the app;
#   3. lays the seed's database over the signed-in account's own under the
#      app's Documents/host/, as a phone that was away keeps it, or with
#      --empty removes the account's database, as a store reset leaves it,
#      so the launch reads the task list and the Inbox whole;
#   4. stands the busy account's answers as a process of its own on the Mac
#      (`tools/busy-account/serve.ts`), on a free port of 127.0.0.1, so
#      answering lands on none of the app's threads, unless --stub-in-app
#      asks for the app to answer them itself, as a build from before the
#      process existed always does;
#   5. launches the app cold with `-authServer stub -busyAccount true` and
#      the process's `-busyAccountOrigin`, and with --trace records
#      Instruments' Time Profiler on every thread for the window, attached
#      to the app's process;
#   6. with --flow, runs that Maestro flow on the launched app as the window
#      opens, such as maestro/rig/input-lag.yaml's taps, keys and long press;
#   7. waits out the window, --seconds (190 unless named), and copies the
#      launch's `launch:load` rungs (`src/launch-load.ts`), its input marks
#      (`src/input-lag.ts`'s marks.json), the flow's log, the trace, and
#      the CPU time the answering process spent (`stub-cpu-ms`) to the
#      output directory, the process stopped on the way out however the
#      run ends.
# Without --flow, input during the window (scrolls, taps) is the caller's to
# drive, with Maestro or by hand, so the same launch can be watched as a
# person meets it.
set -euo pipefail

APP_DIRECTORY=$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
REPOSITORY=$(CDPATH= cd -- "$APP_DIRECTORY/../.." && pwd)
USAGE="usage: $0 [--scale <n>] [--seconds <s>] [--trace] [--empty] [--stub-in-app] [--hermes-profile] [--flow <maestro flow>] <simulator udid> <output directory>"
BUNDLE_ID=dev.vespin.ios
# The stub's account, whose folder the host opens once the stub signs it in (`src/host/stub-auth-server.ts`'s `STUB_ACCOUNT.sub`).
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
# Note that an earlier run's count and trace are let go first, so a run that writes none never leaves an older one standing as its own, and xctrace, which refuses to record over a trace, records afresh.
rm -f "$output/launch-load.json" "$output/app-ready.json" "$output/xctrace.log" "$output/stub-cpu-ms" "$output/hermes-profile.json" "$output/launch-stages.json" "$output/marks.json" "$output/flow.log" "$output/main-holds.json"
rm -rf "$output/launch.trace"
seed=$(mktemp -d)
server=
# Note that the answering process is stopped however the run ends, a timeout's kill among them, so no run leaves it holding a port.
stop_server() {
    if [[ -n "$server" ]]; then
        kill "$server" 2>/dev/null || true
        wait "$server" 2>/dev/null || true
        [[ -f "$seed/ready.cpu" ]] && cp "$seed/ready.cpu" "$output/stub-cpu-ms"
        server=
    fi
}
driver=
# Note that the flow's Maestro is stopped however the run ends too, so a run cut short never leaves it driving the simulator.
stop_driver() {
    if [[ -n "$driver" ]]; then
        kill "$driver" 2>/dev/null || true
        wait "$driver" 2>/dev/null || true
        driver=
    fi
}
trap 'stop_driver; stop_server; rm -rf "$seed"' EXIT
trap 'exit 130' INT TERM

echo "seeding a busy account at ${scale}x"
pnpm --dir "$REPOSITORY" --filter @repo/busy-account seed --out "$seed" --scale "$scale"

echo "signing the stub's account in"
maestro --udid "$udid" test "$APP_DIRECTORY/maestro/rig/busy-account-sign-in.yaml" >"$output/sign-in.log" 2>&1 || {
    echo "error: the sign-in flow failed; see $output/sign-in.log" >&2
    exit 1
}
xcrun simctl terminate "$udid" "$BUNDLE_ID" 2>/dev/null || true

# Note that only the account's database is laid over the one the signed-in launch made, its write-ahead files removed first, so the next launch reads the account's tokens and anything else it kept as it kept them, and the seeded rows in their place.
host="$(xcrun simctl get_app_container "$udid" "$BUNDLE_ID" data)/Documents/host"
database="$host/accounts/$ACCOUNT/local.sqlite"
[[ -f "$database" ]] || {
    echo "error: the signed-in launch kept no $database to lay the seed over" >&2
    exit 1
}
rm -f "$database-wal" "$database-shm"
if ((empty)); then
    # Note that a store reset leaves the stored kinds' database gone too, which the signed-in launch may have made.
    rm -f "$database" "$host/accounts/$ACCOUNT/collections.sqlite"* "$host/accounts/$ACCOUNT/words.sqlite"*
else
    cp "$seed/accounts/$ACCOUNT/local.sqlite" "$database"
    # Note that a build that keeps its Inbox stored reads it from the database of stored kinds beside the local copy, which the seed keeps whole at its sync id, so the launch catches up past it.
    collections="$host/accounts/$ACCOUNT/collections.sqlite"
    rm -f "$collections" "$collections-wal" "$collections-shm"
    cp "$seed/accounts/$ACCOUNT/collections.sqlite" "$collections"
    chmod 600 "$collections"
    # Note that the kept messages' words stand beside them, as a phone that kept the Inbox keeps them, so its launch rebuilds none.
    words="$host/accounts/$ACCOUNT/words.sqlite"
    rm -f "$words" "$words-wal" "$words-shm"
    cp "$seed/accounts/$ACCOUNT/words.sqlite" "$words"
    chmod 600 "$words"
fi
rm -rf "$host/busy-account"
cp -R "$seed/busy-account" "$host/busy-account"

origin=()
if ((!in_app)); then
    # Note that the process writes, as a file and only once it listens, the free port it took, which the launch then names.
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
# Note that a build with the rig's profiler module (`modules/rig-hermes-profile/`, a probe never merged) samples the JS thread for the window and writes the profile beside the answers; any other build ignores the argument.
profile_args=()
if ((hermes_profile)); then
    profile_args=(-hermesProfileSeconds "$seconds")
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
    maestro --udid "$udid" test "$flow" >"$output/flow.log" 2>&1 &
    driver=$!
fi
# Note that the window is waited out in the background, since bash runs a trapped signal only once its foreground command returns, so a kill mid-window stops the answering process at once rather than after the window.
sleep "$seconds" &
wait $!
traced=0
if [[ -n "$recorder" ]] && ! wait "$recorder"; then
    echo "error: the Time Profiler recording failed; see $output/xctrace.log" >&2
    traced=1
fi
# Note that a flow still running past the window is stopped, since its marks after the window would be read from no file, and counts as failed.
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
    # Note that the profile is written once the window passes, on a queue of its own, and streamed into a file that stands before it's whole, so a copy is kept only once it parses as JSON.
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
