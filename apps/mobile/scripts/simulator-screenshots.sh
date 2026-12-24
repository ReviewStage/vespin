#!/usr/bin/env bash
set -euo pipefail

APP_DIRECTORY=$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
USAGE="usage: $0 [--flows <name>,... | --tags <tag>,...] <path to Vespin.app> <output directory> <simulator name>..."

flows_tagged() {
    local tag file tagged
    while IFS= read -r tag; do
        [[ -n "$tag" ]] || continue
        tagged=$(grep -lE "^tags: \\[(.*, )?$tag(,.*)?\\]\$" \
            "$APP_DIRECTORY"/maestro/*.yaml "$APP_DIRECTORY"/maestro/notification/*.yaml) || {
            echo "error: no flow under maestro/ is tagged \"$tag\"" >&2
            return 1
        }
        while IFS= read -r file; do
            if [[ "$file" == */notification/* ]]; then
                echo notification
            else
                basename "$file" .yaml
            fi
        done <<<"$tagged"
    done < <(printf '%s\n' "$1" | tr ',' '\n' | sed 's/^ *//; s/ *$//') | sort -u
}

all_flows=1
flows=()
notification=1
if [[ "${1:-}" == "--flows" || "${1:-}" == "--tags" ]]; then
    (($# >= 2)) || {
        echo "$USAGE" >&2
        exit 2
    }
    names=$2
    if [[ "$1" == "--tags" ]]; then
        names=$(flows_tagged "$2") || exit 2
    fi
    all_flows=0
    notification=0
    while IFS= read -r name; do
        if [[ -z "$name" ]]; then
            continue
        elif [[ "$name" == "notification" ]]; then
            notification=1
        elif [[ -f "$APP_DIRECTORY/maestro/$name.yaml" ]]; then
            flows+=("$name.yaml")
        else
            echo "error: no flow named \"$name\" under maestro/" >&2
            exit 2
        fi
    done < <(printf '%s\n' "$names" | tr ',' '\n' | sed 's/^ *//; s/ *$//')
    if ((${#flows[@]} == 0 && notification == 0)); then
        echo "error: $1 named no flow" >&2
        exit 2
    fi
    echo "==> flows: ${names//$'\n'/,}" >&2
    shift 2
fi
if (($# < 3)); then
    echo "$USAGE" >&2
    exit 2
fi
app=$1
output=$2
shift 2

if ! java -version >/dev/null 2>&1 && command -v brew >/dev/null 2>&1; then
    JAVA_HOME=$(brew --prefix openjdk)
    export JAVA_HOME
    export PATH="$JAVA_HOME/bin:$PATH"
fi
command -v maestro >/dev/null 2>&1 || {
    echo "error: maestro is not installed; see apps/mobile/AGENTS.md" >&2
    exit 1
}

bundle_id=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Info.plist")
executable=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$app/Info.plist")

WAIT_SECONDS=600

bounded() {
    local seconds=$1 pid watchdog sleeper status=0
    shift
    "$@" &
    pid=$!
    {
        sleep "$seconds" </dev/null >/dev/null 2>&1
        echo "error: \`$*\` ran past its ${seconds}s at $(date -u +%H:%M:%S); stopping it" >&2
        for sleeper in $(descendants "$pid"); do
            kill -KILL "$sleeper" 2>/dev/null || true
        done
        kill -KILL "$pid" 2>/dev/null || true
    } &
    watchdog=$!
    wait "$pid" || status=$?
    sleeper=$(pgrep -P "$watchdog" || true)
    kill "$watchdog" 2>/dev/null || true
    [[ -z "$sleeper" ]] || kill "$sleeper" 2>/dev/null || true
    wait "$watchdog" 2>/dev/null || true
    return "$status"
}

simctl() {
    bounded "$WAIT_SECONDS" xcrun simctl "$@"
}

simulator_udid() {
    local name=${1%@*} version="" runtime="" udid
    if [[ "$1" == *@* ]]; then
        version=${1##*@}
        [[ -n "$version" ]] || {
            echo "error: \"$1\" names no iOS version after its @" >&2
            return 1
        }
    fi
    if [[ -n "$version" ]]; then
        runtime=$(simctl list runtimes available --json |
            node -e '
              const [version, name] = process.argv.slice(1);
              const { runtimes } = JSON.parse(require("fs").readFileSync(0, "utf8"));
              const runs = (runtime) =>
                runtime.platform === "iOS"
                && (runtime.supportedDeviceTypes ?? []).some((type) => type.name === name);
              const found = runtimes.find((runtime) => runtime.version === version && runs(runtime))
                ?? runtimes.find((runtime) => runtime.version.startsWith(`${version}.`) && runs(runtime));
              process.stdout.write(found ? found.identifier : "");
            ' "$version" "$name")
        [[ -n "$runtime" ]] || {
            echo "error: no installed iOS $version runtime runs the \"$name\"; \`xcrun simctl list runtimes\` lists those that are" >&2
            return 1
        }
    fi
    udid=""
    [[ "${GITHUB_ACTIONS:-}" == true ]] || udid=$(simctl list devices available --json |
        node -e '
          const [name, runtime] = process.argv.slice(1);
          const { devices } = JSON.parse(require("fs").readFileSync(0, "utf8"));
          const found = Object.entries(devices)
            .filter(([key]) => runtime === "" || key === runtime)
            .flatMap(([, list]) => list)
            .find((device) => device.name === name);
          process.stdout.write(found ? found.udid : "");
        ' "$name" "$runtime")
    if [[ -z "$udid" ]]; then
        echo "creating a \"$1\" simulator" >&2
        udid=$(simctl create "$name" "$name" ${runtime:+"$runtime"}) || udid=""
        [[ -z "$udid" ]] || printf '%s\n' "$udid" >>"$created_simulators"
    fi
    if [[ -z "$udid" ]]; then
        echo "error: no \"$1\" simulator exists and none could be created; an installed iOS runtime must support that device type" >&2
        return 1
    fi
    printf '%s' "$udid"
}

simulator_is_ipad() {
    simctl list devices --json |
        node -e '
          const udid = process.argv[1];
          const { devices } = JSON.parse(require("fs").readFileSync(0, "utf8"));
          const found = Object.values(devices).flat().find((device) => device.udid === udid);
          process.stdout.write(String(/\.iPad/.test(found?.deviceTypeIdentifier ?? "")));
        ' "$1"
}

simulator_has_island() {
    simctl list devices --json |
        node -e '
          const udid = process.argv[1];
          const { devices } = JSON.parse(require("fs").readFileSync(0, "utf8"));
          const found = Object.values(devices).flat().find((device) => device.udid === udid);
          const type = found?.deviceTypeIdentifier ?? "";
          process.stdout.write(String(!/\.iPad|\.iPhone-SE|\.iPhone-\d+e$|Duo/.test(type)));
        ' "$1"
}

simulator_rotates() {
    simctl list devices --json |
        node -e '
          const udid = process.argv[1];
          const { devices } = JSON.parse(require("fs").readFileSync(0, "utf8"));
          const found = Object.values(devices).flat().find((device) => device.udid === udid);
          const type = found?.deviceTypeIdentifier ?? "";
          process.stdout.write(String(!/Duo/.test(type)));
        ' "$1"
}

shutdown_simulator() {
    local state
    state=$(simctl list devices --json |
        node -e '
          const udid = process.argv[1];
          const { devices } = JSON.parse(require("fs").readFileSync(0, "utf8"));
          const found = Object.values(devices).flat().find((device) => device.udid === udid);
          process.stdout.write(found?.state ?? "");
        ' "$1") || return 1
    [[ "$state" == Shutdown ]] && return 0
    simctl shutdown "$1"
}

simulator_side_rail() {
    simctl list devices --json |
        node -e '
          const udid = process.argv[1];
          const { devices } = JSON.parse(require("fs").readFileSync(0, "utf8"));
          const found = Object.values(devices).flat().find((device) => device.udid === udid);
          const type = found?.deviceTypeIdentifier ?? "";
          process.stdout.write(String(/Duo/.test(type)));
        ' "$1"
}

simulator_migrates() {
    simctl list devices --json |
        node -e '
          const udid = process.argv[1];
          const { devices } = JSON.parse(require("fs").readFileSync(0, "utf8"));
          const found = Object.values(devices).flat().find((device) => device.udid === udid);
          const type = found?.deviceTypeIdentifier ?? "";
          process.stdout.write(String(!/Duo/.test(type)));
        ' "$1"
}

udid=""
created_simulators=$(mktemp)
trap '[[ -n "$udid" ]] && simctl shutdown "$udid" >/dev/null 2>&1 || true; rm -f "$created_simulators"' EXIT

APPEARANCES=(light dark)

export MAESTRO_DRIVER_STARTUP_TIMEOUT=360000

MAESTRO_SILENT_SECONDS=300
MAESTRO_FLOW_SECONDS=2700

boot_simulator() {
    local said
    said=$(simctl bootstatus "$1" -b 2>&1) || { printf '%s\n' "$said" >&2; return 1; }
    printf '%s\n' "$said" >&2
    grep -q 'Data Migration Failed' <<<"$said" || return 0
    if [[ "$(simulator_migrates "$1")" == false ]]; then
        echo "==> the data migration failed on $1, as it does on every iPhone Duo; going on" >&2
        return 0
    fi
    if [[ "${GITHUB_ACTIONS:-}" != true ]] || ! grep -qxF "$1" "$created_simulators"; then
        echo "warning: the first boot's data migration failed on $1; it is left as it is, since only a simulator this run created on GitHub Actions is erased; erase it yourself where its first-run state misbehaves" >&2
        return 0
    fi
    echo "==> the first boot's data migration failed on $1; erasing it and booting it again" >&2
    if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
        printf '%s: the first boot'"'"'s data migration failed on %s; erased and booted again\n\n' \
            "${name:-simulator}" "$1" >>"$GITHUB_STEP_SUMMARY"
    fi
    simctl shutdown "$1" || return 1
    simctl erase "$1" || return 1
    said=$(simctl bootstatus "$1" -b 2>&1) || { printf '%s\n' "$said" >&2; return 1; }
    printf '%s\n' "$said" >&2
    if grep -q 'Data Migration Failed' <<<"$said"; then
        echo "warning: the data migration failed again on $1 after an erase; going on" >&2
    fi
}

prepare_simulator() {
    boot_simulator "$1"
    simctl install "$1" "$app"
    warm_notifications "$1"
    answer_link_consent "$1" || return 1
}

run_link_consent() {
    local warm_output status=0
    warm_output=$(mktemp -d)
    run_watched "$1" "$warm_output" "$APP_DIRECTORY/maestro/warm/link-consent.yaml" || status=$?
    if ((status != 0)); then
        rm -rf "$device_output/link-consent"
        mv "$warm_output" "$device_output/link-consent" || true
    fi
    rm -rf "$warm_output"
    return "$status"
}

simulator_booted() {
    simctl list devices | grep -F "$1" | grep -qF '(Booted)'
}

restore_simulator() {
    echo "==> $1 went down during the link warm-up; booting it again" >&2
    boot_simulator "$1" || return 1
    if ! simctl get_app_container "$1" "$bundle_id" >/dev/null 2>&1; then
        simctl install "$1" "$app" || return 1
    fi
    warm_notifications "$1"
}

answer_link_consent() {
    echo "==> answering the link question at $(date -u +%H:%M:%S)" >&2
    if ! run_link_consent "$1"; then
        echo "warning: the link question was not answered; the first flow to open a link answers it" >&2
    fi
    simulator_booted "$1" && return 0
    restore_simulator "$1" || return 1
    if ! run_link_consent "$1"; then
        echo "warning: the link question was not answered after the boot either; the first flow to open a link answers it" >&2
    fi
    simulator_booted "$1" && return 0
    restore_simulator "$1"
}

set_appearance() {
    simctl ui "$1" appearance "$2"
}

set_notifications() {
    local applesimutils="$HOME/.maestro/deps/applesimutils"
    [[ -x "$applesimutils" ]] || bounded "$WAIT_SECONDS" maestro --version >/dev/null
    [[ -x "$applesimutils" ]] || applesimutils=$(command -v applesimutils) || {
        echo "error: no applesimutils to set the app's notifications; Maestro's install keeps one under ~/.maestro/deps" >&2
        return 1
    }
    bounded "$WAIT_SECONDS" "$applesimutils" --byId "$1" --bundle "$bundle_id" --setPermissions "notifications=$2"
}

allow_notifications() {
    set_notifications "$1" YES
}

warm_notifications() {
    echo "==> warming the notification stack at $(date -u +%H:%M:%S)" >&2
    if ! { allow_notifications "$1" &&
        simctl push "$1" "$bundle_id" "$APP_DIRECTORY/maestro/notification/ask.apns"; }; then
        echo "warning: no push reached the app; its notification stack is not warmed" >&2
    fi
    simctl uninstall "$1" "$bundle_id" || true
    simctl install "$1" "$app" || return 1
    set_notifications "$1" unset
}

fresh_log() {
    mkdir -p "$1/debug"
    [[ ! -s "$1/debug/maestro.log" ]] || mv "$1/debug/maestro.log" "$1/debug/maestro.$(date +%s).log"
    : >"$1/debug/maestro.log"
}

run_maestro() {
    maestro --udid "$1" test \
        --config "$APP_DIRECTORY/maestro/config.yaml" \
        --env "FLOATING_TABS=$floating_tabs" \
        --env "DYNAMIC_ISLAND=$dynamic_island" \
        --env "ROTATES=$rotates" \
        --env "SIDE_RAIL=$side_rail" \
        --test-output-dir "$2" \
        --debug-output "$2/debug" \
        --flatten-debug-output \
        "$3"
}

run_watched() {
    local maestro watcher status=0
    fresh_log "$2"
    run_maestro "$1" "$2" "$3" >&2 &
    maestro=$!
    watch_suite "$maestro" "$2" "$1" "$(basename "$3" .yaml)" &
    watcher=$!
    wait "$maestro" || status=$?
    kill "$watcher" 2>/dev/null || true
    wait "$watcher" 2>/dev/null || true
    return "$status"
}

warm_app() {
    echo "==> warming the app's first launch at $(date -u +%H:%M:%S)" >&2
    local warm_output status=0
    warm_output=$(mktemp -d)
    run_watched "$1" "$warm_output" "$APP_DIRECTORY/maestro/warm/app-launch.yaml" || status=$?
    if ((status != 0)); then
        echo "warning: the app's first launch was not warmed; the suite's first flow launches it cold" >&2
        if ! simctl get_app_container "$1" "$bundle_id" >/dev/null 2>&1; then
            simctl install "$1" "$app" ||
                echo "warning: the app could not be installed again after the warm-up" >&2
        fi
    fi
    rm -rf "$warm_output"
}

run_suite() {
    local named=("${@:3}") config=()
    if ((${#named[@]} == 0 && !all_flows)); then
        ((${#flows[@]} > 0)) || return 0
        named=("${flows[@]}")
    fi
    if ((${#named[@]} > 0)); then
        mkdir -p "$2"
        cp "$APP_DIRECTORY/maestro/config.yaml" "$2/flows.yaml"
        printf 'flows:\n' >>"$2/flows.yaml"
        printf '  - %s\n' "${named[@]}" >>"$2/flows.yaml"
        config=(--config "$2/flows.yaml")
    fi
    mkdir -p "$2"
    warm_app "$1"
    fresh_log "$2"
    {
        maestro --udid "$1" test \
            ${config[@]+"${config[@]}"} \
            --env "FLOATING_TABS=$floating_tabs" \
            --env "DYNAMIC_ISLAND=$dynamic_island" \
            --env "ROTATES=$rotates" \
            --env "SIDE_RAIL=$side_rail" \
            --test-output-dir "$2" \
            --debug-output "$2/debug" \
            --flatten-debug-output \
            --format junit --output "$2/report.xml" \
            "$APP_DIRECTORY/maestro" 2>&1 | tee "$2/console.log"
    } &
    local suite=$! watcher sampler status=0
    watch_suite "$suite" "$2" "$1" &
    watcher=$!
    sample_busy_app "$1" "$2" &
    sampler=$!
    wait "$suite" || status=$?
    kill "$watcher" 2>/dev/null || true
    wait "$watcher" 2>/dev/null || true
    stop_sampler "$sampler"
    return "$status"
}

descendants() {
    local child
    for child in $(pgrep -P "$1" || true); do
        descendants "$child"
        echo "$child"
    done
}

outlived() {
    for _ in {1..6}; do
        kill -0 "$1" 2>/dev/null || return 1
        sleep 5
    done
    kill -0 "$1" 2>/dev/null
}

stop_suite() {
    pkill -f "maestro.*--udid $2" || true
    pkill -f "xcodebuild.*$2" || true
    outlived "$1" || return 0
    echo "==> Maestro outlived the stop on $2; killing it" >&2
    local pid console
    console=$(pgrep -x -P "$1" tee || true)
    for pid in $(descendants "$1"); do
        [[ "$pid" == "$console" ]] || kill -KILL "$pid" 2>/dev/null || true
    done
    pkill -KILL -f "xcodebuild.*$2" || true
    outlived "$1" || return 0
    echo "==> the console of the suite on $2 never drained; killing it" >&2
    : >"$3/console-lost"
    for pid in $(descendants "$1"); do
        kill -KILL "$pid" 2>/dev/null || true
    done
}

watch_suite() {
    local log="$2/debug/maestro.log" flow="" current started=$SECONDS quiet hung
    while kill -0 "$1" 2>/dev/null; do
        sleep 10
        [[ -f "$log" ]] || continue
        current=$(grep -o 'Running flow .*' "$log" | tail -n 1 || true)
        if [[ "$current" != "$flow" ]]; then
            flow=$current
            started=$SECONDS
        fi
        quiet=$(($(date +%s) - $(stat -f %m "$log")))
        if grep -q 'Device became unreachable' "$log" ||
            ((quiet > MAESTRO_SILENT_SECONDS || SECONDS - started > MAESTRO_FLOW_SECONDS)); then
            hung=${flow#Running flow }
            hung=${hung:-${4:-its first flow}}
            printf '%s\n' "$hung" >"$2/hung"
            echo "==> Maestro hung in $hung on $3 at $(date -u +%H:%M:%S), its log quiet ${quiet}s; stopping it" >&2
            stop_suite "$1" "$3" "$2"
            return 0
        fi
    done
}

sample_busy_app() {
    local log="$2/debug/maestro.log" pattern='\[([0-9]+)[]:]' line pid flow dir file sampled=" "
    xcrun simctl spawn "$1" log stream --style syslog \
        --predicate "process == \"$executable\" AND eventMessage CONTAINS \"MT did not respond in time\"" 2>/dev/null |
        while IFS= read -r line; do
            [[ "$line" =~ $pattern ]] || continue
            pid=${BASH_REMATCH[1]}
            flow=${3:-}
            if [[ -z "$flow" ]]; then
                flow=$(grep -o 'Running flow .*' "$log" 2>/dev/null | tail -n 1 || true)
                flow=${flow#Running flow }
            fi
            [[ -n "$flow" ]] || continue
            dir=$(ls -td "$2/debug/$flow" "$2/debug/$flow"-[0-9]* 2>/dev/null | head -n 1 || true)
            dir=${dir:-"$2/debug/$flow"}
            [[ "$sampled" != *" $dir "* ]] || continue
            sampled+="$dir "
            file="$dir/logs/main-thread-busy-sample.txt"
            mkdir -p "$(dirname "$file")"
            echo "==> the app's main thread stood busy in $flow on $1 at $(date -u +%H:%M:%S); sampling its threads" >&2
            if sample "$pid" 5 -mayDie -file "$file" >/dev/null 2>&1 ||
                sudo -n sample "$pid" 5 -mayDie -file "$file" >/dev/null 2>&1; then
                if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
                    printf '%s: the app'"'"'s main thread stood busy in %s; its threads were sampled into %s\n\n' \
                        "${name:-simulator}" "$flow" "${file#"$output"/}" >>"$GITHUB_STEP_SUMMARY"
                fi
            else
                echo "warning: the app's threads in $flow could not be sampled" >&2
            fi
        done
}

stop_sampler() {
    local pid
    for pid in $(descendants "$1"); do
        case "$(ps -o comm= -p "$pid" 2>/dev/null || true)" in
            *bash | *sample | *sudo) ;;
            *) kill "$pid" 2>/dev/null || true ;;
        esac
    done
    for _ in {1..30}; do
        kill -0 "$1" 2>/dev/null || break
        sleep 1
    done
    for pid in $(descendants "$1"); do
        kill "$pid" 2>/dev/null || true
    done
    kill "$1" 2>/dev/null || true
    wait "$1" 2>/dev/null || true
}

failed_flows() {
    if [[ ! -f "$1/report.xml" ]]; then
        echo "no report.xml"
        return 0
    fi
    grep -o '<testcase [^>]*>' "$1/report.xml" |
        grep -v 'status="SUCCESS"' |
        sed -E 's|.* file="([^"]*/)?([^"/]+)".*|\2|' |
        sort || true
}

switcher_hidden_flows() {
    local hierarchy
    for hierarchy in "$1"/debug/*/screen-hierarchy/*.json; do
        [[ -f "$hierarchy" ]] || continue
        if grep -q 'SBSwitcherWindow' "$hierarchy"; then
            printf '%s.yaml\n' "$(basename "$(dirname "$(dirname "$hierarchy")")")"
        fi
    done | sort -u
}

reboot_for_rerun() {
    shutdown_simulator "$1" || return 1
    boot_simulator "$1" || return 1
    simctl install "$1" "$app" || return 1
    warm_notifications "$1" || return 1
    answer_link_consent "$1" || return 1
    set_appearance "$1" "$2"
}

rerun_switcher_hidden() {
    local hidden failed count flow named=()
    failed=$(failed_flows "$2")
    hidden=$(comm -12 <(printf '%s\n' "$failed") <(switcher_hidden_flows "$2"))
    [[ -n "$hidden" ]] || return 1
    count=$(printf '%s\n' "$hidden" | grep -c .)
    echo "==> the app switcher hid $count flows; rebooting and running them again: $(printf '%s' "$hidden" | tr '\n' ' ')" >&2
    if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
        printf '%s, %s: the app switcher hid %s flows, run again after a reboot: %s\n\n' \
            "$name" "$3" "$count" "$(printf '%s' "$hidden" | tr '\n' ' ')" >>"$GITHUB_STEP_SUMMARY"
    fi
    reboot_for_rerun "$1" "$3" || return 1
    while IFS= read -r flow; do
        named+=("$flow")
    done <<<"$hidden"
    run_suite "$1" "$2/rerun" "${named[@]}" || return 1
    [[ "$failed" == "$hidden" ]]
}

suite_flows() {
    if ((!all_flows)); then
        printf '%s\n' "${flows[@]}"
        return 0
    fi
    local flow
    for flow in "$APP_DIRECTORY"/maestro/*.yaml; do
        [[ "$(basename "$flow")" == "config.yaml" ]] || basename "$flow"
    done
}

finished_flows() {
    grep -oE "\[($2)\] [A-Za-z0-9_-]+" "$1/console.log" 2>/dev/null |
        sed -E 's/^\[[A-Za-z]+\] //; s/$/.yaml/' |
        sort -u || true
}

rerun_hung() {
    [[ -f "$2/hung" ]] || return 1
    local hung finished failed flow left=()
    hung=$(cat "$2/hung")
    if [[ -f "$2/console-lost" ]]; then
        echo "==> Maestro hung in $hung and its console was lost, so which flows ran is unknown; failing" >&2
        return 1
    fi
    finished=$(finished_flows "$2" 'Passed|Failed')
    failed=$(finished_flows "$2" 'Failed')
    while IFS= read -r flow; do
        grep -qxF "$flow" <<<"$finished" || left+=("$flow")
    done < <(suite_flows)
    echo "==> Maestro hung in $hung; rebooting and running it and the ${#left[@]} flows left again" >&2
    if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
        printf '%s, %s: Maestro hung in %s, run again after a reboot with the %s flows left\n\n' \
            "$name" "$3" "$hung" "${#left[@]}" >>"$GITHUB_STEP_SUMMARY"
    fi
    reboot_for_rerun "$1" "$3" || return 1
    ((${#left[@]} > 0)) || return 1
    if ! run_suite "$1" "$2/after-hang" "${left[@]}"; then
        if [[ -f "$2/after-hang/hung" && -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
            printf '%s, %s: Maestro hung again, in %s; failed\n\n' \
                "$name" "$3" "$(cat "$2/after-hang/hung")" >>"$GITHUB_STEP_SUMMARY"
        fi
        return 1
    fi
    [[ -z "$failed" ]]
}

run_notification_round() {
    local directory="$APP_DIRECTORY/maestro/notification"
    simctl uninstall "$1" "$bundle_id" || true
    simctl install "$1" "$app" || return 1
    allow_notifications "$1" || return 1
    run_sampled_maestro "$1" "$2" "$directory/background.yaml" || return 1
    simctl push "$1" "$bundle_id" "$directory/$3" || return 1
    run_sampled_maestro "$1" "$2" "$directory/$4"
}

run_sampled_maestro() {
    local sampler status=0
    sample_busy_app "$1" "$2" "$(basename "$3" .yaml)" &
    sampler=$!
    run_watched "$1" "$2" "$3" || status=$?
    stop_sampler "$sampler"
    return "$status"
}

debug_flows() {
    [[ -d "$1/debug" ]] || return 0
    find "$1/debug" -mindepth 1 -maxdepth 1 -type d | sort
}

failed_flow_switcher_hidden() {
    local flow
    while IFS= read -r flow; do
        grep -q '"FAILED"' "$flow/commands.json" 2>/dev/null || continue
        grep -qs 'SBSwitcherWindow' "$flow"/screen-hierarchy/*.json
        return
    done < <(comm -13 <(printf '%s\n' "$2") <(debug_flows "$1"))
    return 1
}

run_notification_round_or_rerun() {
    local before
    before=$(debug_flows "$2")
    run_notification_round "$1" "$2" "$4" "$5" && return 0
    failed_flow_switcher_hidden "$2" "$before" || return 1
    echo "==> the app switcher hid the $5 notification round; rebooting and running it again" >&2
    if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
        printf '%s, %s: the app switcher hid the %s notification round, run again after a reboot\n\n' \
            "$name" "$3" "$5" >>"$GITHUB_STEP_SUMMARY"
    fi
    reboot_for_rerun "$1" "$3" || return 1
    run_notification_round "$1" "$2/rerun" "$4" "$5"
}

run_notification_flow() {
    local failed=0
    run_notification_round_or_rerun "$1" "$2" "$3" ask.apns open.yaml || failed=1
    run_notification_round_or_rerun "$1" "$2" "$3" manager.apns open-manager.yaml || failed=1
    return "$failed"
}

prune_device_logs() {
    local commands
    while IFS= read -r -d '' commands; do
        if ! grep -q '"FAILED"' "$commands"; then
            rm -f "$(dirname "$commands")/logs/device-simulator.log" \
                "$(dirname "$commands")/logs/device-xctest.log"
        fi
    done < <(find "$1" -name commands.json -print0)
}

run_flows() {
    rm -rf "$2"
    simctl terminate "$1" "$bundle_id" 2>/dev/null || true
    local failed=0
    if ((granted)); then
        set_notifications "$1" unset || failed=1
    fi
    if ! run_suite "$1" "$2"; then
        if [[ -f "$2/hung" ]]; then
            rerun_hung "$1" "$2" "$3" || failed=1
        else
            rerun_switcher_hidden "$1" "$2" "$3" || failed=1
        fi
    fi
    if ((notification)); then
        run_notification_flow "$1" "$2/notification" "$3" || failed=1
        granted=1
    fi
    prune_device_logs "$2"
    return "$failed"
}

failed=0
for name in "$@"; do
    granted=0
    slug=$(printf '%s' "$name" | sed 's/@/ iOS /' | tr '[:upper:] ' '[:lower:]-')
    udid=$(simulator_udid "$name")
    floating_tabs=$(simulator_is_ipad "$udid")
    dynamic_island=$(simulator_has_island "$udid")
    rotates=$(simulator_rotates "$udid")
    side_rail=$(simulator_side_rail "$udid")
    device_output="$output/$slug"
    mkdir -p "$device_output"
    echo "==> $name ($udid)"
    prepare_simulator "$udid"
    for appearance in "${APPEARANCES[@]}"; do
        set_appearance "$udid" "$appearance"
        appearance_output="$device_output/$appearance"
        if ! run_flows "$udid" "$appearance_output" "$appearance"; then
            echo "error: the flows failed on $name in $appearance; its output is under $appearance_output" >&2
            failed=1
        fi
    done
    if ((granted)); then
        set_notifications "$udid" unset || failed=1
    fi
    simctl shutdown "$udid"
    udid=""
done
exit "$failed"
