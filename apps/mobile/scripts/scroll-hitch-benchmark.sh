#!/usr/bin/env bash
set -euo pipefail

scripts=$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
repo=$(git -C "$scripts" rev-parse --show-toplevel)
usage="usage: $0 [--runs <n>] [--app <Release .app> --commit <app revision>] [<simulator udid>|booted] <new output directory>"
bundle_id=dev.vespin.ios
runs=3
app=
commit=
printf -v command '%q ' "$0" "$@"
command=${command% }
if [[ -n "${DEVELOPER_DIR:-}" ]]; then
    printf -v command 'DEVELOPER_DIR=%q %s' "$DEVELOPER_DIR" "$command"
fi

fail() {
    echo "error: $*" >&2
    exit 1
}

while (($#)); do
    case "$1" in
    -h|--help) echo "$usage"; exit 0 ;;
    --runs|--app|--commit)
        (($# >= 2)) && [[ -n "$2" ]] || fail "$usage"
        case "$1" in
        --runs) runs=$2 ;;
        --app) app=$2 ;;
        --commit) commit=$2 ;;
        esac
        shift 2
        ;;
    --) shift; break ;;
    -*) fail "$usage" ;;
    *) break ;;
    esac
done
[[ "$runs" =~ ^[1-9][0-9]*$ ]] || fail "--runs must be a positive integer"
if [[ -n "$app" && -z "$commit" || -z "$app" && -n "$commit" ]]; then
    fail "--app and --commit must be supplied together"
fi
case "$#" in
1) udid=booted; output=$1 ;;
2) udid=$1; output=$2 ;;
*) fail "$usage" ;;
esac
commit=$(git -C "$repo" rev-parse --verify --end-of-options "${commit:-HEAD}^{commit}")

simulator=$(xcrun simctl list --json | node -e '
    const requested = process.argv[1];
    const { devices, runtimes } = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
    const matches = Object.entries(devices).flatMap(([runtime, devices]) => devices
        .filter((device) => device.isAvailable &&
            (requested === "booted" ? device.state === "Booted" : device.udid === requested.toUpperCase()))
        .map((device) => ({ device, runtime })));
    if (matches.length !== 1) throw Error("Select exactly one simulator by UDID or boot an iPhone simulator");
    const [{ device, runtime }] = matches;
    if (!device.deviceTypeIdentifier.includes(".iPhone")) throw Error("This workload requires an iPhone simulator");
    const { version, buildversion } = runtimes.find(({ identifier }) => identifier === runtime);
    process.stdout.write(JSON.stringify({
        udid: device.udid,
        name: device.name,
        iosVersion: version,
        iosBuild: buildversion,
    }));
' "$udid")
udid=$(node -p 'JSON.parse(process.argv[1]).udid' "$simulator")
mkdir -p "$(dirname -- "$output")"
mkdir -- "$output" || fail "Use a new output directory for each benchmark"
output=$(CDPATH= cd -- "$output" && pwd)
xcode=$(xcodebuild -version)
if [[ -z "$app" ]]; then
    echo "Building Release simulator app from $commit"
    "$scripts/simulator-build.sh" "$output/AppBuild" >"$output/app-build.log" 2>&1 ||
        fail "App build failed; see $output/app-build.log"
    app=$(tail -n 1 "$output/app-build.log")
fi
[[ -d "$app" ]] || fail "No simulator app at $app"
[[ "$(/usr/libexec/PlistBuddy -c 'Print CFBundleIdentifier' "$app/Info.plist")" == "$bundle_id" ]] ||
    fail "Expected an app with bundle ID $bundle_id"
xcrun simctl bootstatus "$udid" -b >"$output/simulator.log" 2>&1 ||
    fail "Simulator failed to boot; see $output/simulator.log"
xcrun simctl install "$udid" "$app"

xcode_args=(
    -project "$scripts/scroll-hitch/ScrollHitch.xcodeproj"
    -scheme ScrollHitch
    -destination "platform=iOS Simulator,id=$udid"
    -destination-timeout 30
    -derivedDataPath "$output/RunnerBuild"
    -parallel-testing-enabled NO
    CODE_SIGNING_ALLOWED=YES CODE_SIGN_IDENTITY=-
)
xcodebuild "${xcode_args[@]}" build-for-testing >"$output/runner-build.log" 2>&1 ||
    fail "XCTest runner build failed; see $output/runner-build.log"

timestamp=$(date -u +%Y-%m-%dT%H:%M:%SZ)
printf 'Scroll benchmark started at %s\nApp commit: %s\nSimulator: %s\nCommand: %s\n' \
    "$timestamp" "$commit" "$simulator" "$command"
test_args=(-test-timeouts-enabled YES -maximum-test-execution-time-allowance 120)
metrics=()
for ((run = 1; run <= runs; run++)); do
    echo "Measuring scroll run $run/$runs"
    result="$output/run-$run.xcresult"
    xcodebuild "${xcode_args[@]}" "${test_args[@]}" -resultBundlePath "$result" test-without-building >"$output/run-$run.log" 2>&1 ||
        fail "Scroll workload failed; see $output/run-$run.log"
    metrics_file="$output/run-$run-metrics.json"
    xcrun xcresulttool get test-results metrics --path "$result" >"$metrics_file"
    metrics+=("$metrics_file")
done

node --no-warnings "$scripts/scroll-hitch-metrics.ts" "$output/summary.json" "$timestamp" "$commit" \
    "$command" "$simulator" "$xcode" "${metrics[@]}"
