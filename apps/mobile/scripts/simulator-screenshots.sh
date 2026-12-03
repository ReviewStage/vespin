#!/usr/bin/env bash
# simulator-screenshots.sh -- install a simulator build on each named simulator and run the Maestro flows on it, keeping their screenshots.
#
# Usage: scripts/simulator-screenshots.sh [--flows <name>,...] <path to Vespin.app> <output directory> <simulator name>...
#
# Each simulator is booted, handed the app, driven through the flows, and
# shut down again, so the Mac holds no booted simulator once the run ends.
# The flows are every one under maestro/ and the notification flow under
# maestro/notification/, or with --flows only those named, each as its file
# under maestro/ is named without `.yaml` (`inbox`, `tasks`), the
# notification flow as `notification`. Every flow runs once in the light
# appearance and once in the dark, and a device's screenshots land under
# <output>/<device slug>/<appearance>/debug/<flow>/takeScreenshot/.
# The simulator is named as `xcrun simctl list devices` names it, such as
# "iPhone 18 Pro" or "iPhone Duo", and pinned to an iOS version by an `@`
# after it ("iPhone 18 Pro@27.2"); the first available device of that name,
# on that version where one is pinned, is used, and where none exists one is
# created from the device type of that name, as CI's fresh runner needs.
set -euo pipefail

APP_DIRECTORY=$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
USAGE="usage: $0 [--flows <name>,...] <path to Vespin.app> <output directory> <simulator name>..."

# The flows under test, as their files under maestro/ are named, and whether
# the notification flow is among them: every flow where --flows names none.
all_flows=1
flows=()
notification=1
if [[ "${1:-}" == "--flows" ]]; then
    (($# >= 2)) || {
        echo "$USAGE" >&2
        exit 2
    }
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
    done < <(printf '%s\n' "$2" | tr ',' '\n' | sed 's/^ *//; s/ *$//')
    if ((${#flows[@]} == 0 && notification == 0)); then
        echo "error: --flows named no flow" >&2
        exit 2
    fi
    shift 2
fi
if (($# < 3)); then
    echo "$USAGE" >&2
    exit 2
fi
app=$1
output=$2
shift 2

# Maestro runs on a Java the Mac may hold only through Homebrew's keg-only
# openjdk, which is on no PATH of its own; CI's runners carry a Java already.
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
# The app's process name, as the simulator's log names it (`sample_busy_app`).
executable=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$app/Info.plist")

# Prints the udid of the simulator `$1` names: a device's name, as `xcrun
# simctl list devices` names it, with its iOS version after an `@` where it
# is pinned to one ("iPad Pro 11-inch (M5)@26.5"). Where none exists, one of
# that name is created from the device type of that name, on the pinned
# runtime or else the newest that runs it, as CI's fresh runner needs. Note
# that a name alone takes the first device of that name, which on GitHub's
# image ran iOS 27.0, where 27.2 was meant, so CI pins every simulator.
# Note too that on GitHub Actions (`GITHUB_ACTIONS`) a device of that name
# is always created for the job rather than taken from the image, and its
# udid recorded in `created_simulators`, so a device the script may erase
# (`boot_simulator`) is only ever one it made itself; run anywhere else, a
# developer's own device is taken, and never erased.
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
        # Note that a version may have several runtimes, each running only
        # some device types: GitHub's image holds a 27.2 for the iPhone Duo
        # alone beside the 27.2 for every other device, so the runtime taken
        # is the one that runs the named device's type.
        runtime=$(xcrun simctl list runtimes available --json |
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
    [[ "${GITHUB_ACTIONS:-}" == true ]] || udid=$(xcrun simctl list devices available --json |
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
        udid=$(xcrun simctl create "$name" "$name" ${runtime:+"$runtime"}) || udid=""
        [[ -z "$udid" ]] || printf '%s\n' "$udid" >>"$created_simulators"
    fi
    if [[ -z "$udid" ]]; then
        echo "error: no \"$1\" simulator exists and none could be created; an installed iOS runtime must support that device type" >&2
        return 1
    fi
    printf '%s' "$udid"
}

# Prints `true` where the simulator of udid `$1` is an iPad, by its device
# type rather than its name, which a person may have chosen, else `false`.
simulator_is_ipad() {
    xcrun simctl list devices --json |
        node -e '
          const udid = process.argv[1];
          const { devices } = JSON.parse(require("fs").readFileSync(0, "utf8"));
          const found = Object.values(devices).flat().find((device) => device.udid === udid);
          process.stdout.write(String(/\.iPad/.test(found?.deviceTypeIdentifier ?? "")));
        ' "$1"
}

# Prints `false` where the simulator of udid `$1` has no Dynamic Island, by
# its device type as `simulator_is_ipad` reads it: an iPad, an iPhone SE, an
# iPhone of the "e" line, which keep a notch, or the iPhone Duo, whose folded
# window stands its status in a rail at its side with no island, so a long
# press where the island would stand opened the Lock Screen's wallpaper
# instead (live-activity, run 46763338728); else `true`. Note that the
# iPhones before the 14 Pro have none either, but no lane runs one.
simulator_has_island() {
    xcrun simctl list devices --json |
        node -e '
          const udid = process.argv[1];
          const { devices } = JSON.parse(require("fs").readFileSync(0, "utf8"));
          const found = Object.values(devices).flat().find((device) => device.udid === udid);
          const type = found?.deviceTypeIdentifier ?? "";
          process.stdout.write(String(!/\.iPad|\.iPhone-SE|\.iPhone-\d+e$|Duo/.test(type)));
        ' "$1"
}

# Prints whether the simulator `$1` turns the app with the device, read from
# its device type as `simulator_has_island` reads it: `false` for the iPhone
# Duo, whose folded window stood the app upright on its side while XCTest
# read the screen as turned, so a flow found nothing past the upright
# window's 466 pt (new-task-landscape, run 46859525145); else `true`.
simulator_rotates() {
    xcrun simctl list devices --json |
        node -e '
          const udid = process.argv[1];
          const { devices } = JSON.parse(require("fs").readFileSync(0, "utf8"));
          const found = Object.values(devices).flat().find((device) => device.udid === udid);
          const type = found?.deviceTypeIdentifier ?? "";
          process.stdout.write(String(!/Duo/.test(type)));
        ' "$1"
}

# Shuts the simulator `$1` down, a simulator already shut down included. Note
# that `simctl shutdown` fails on one in that state, and a simulator the
# driver lost mid-flow can stand shut down before the rerun's reboot, which
# then failed and ended the lane with its flows unrun (run 47092366571,
# iPhone 5/6: "Unable to shutdown device in current state: Shutdown").
shutdown_simulator() {
    local state
    state=$(xcrun simctl list devices --json |
        node -e '
          const udid = process.argv[1];
          const { devices } = JSON.parse(require("fs").readFileSync(0, "utf8"));
          const found = Object.values(devices).flat().find((device) => device.udid === udid);
          process.stdout.write(found?.state ?? "");
        ' "$1") || return 1
    [[ "$state" == Shutdown ]] && return 0
    xcrun simctl shutdown "$1"
}

# Prints whether the simulator `$1` stands its tabs as a rail at the window's
# side, read from its device type as `simulator_rotates` reads it: `true` for
# the folded iPhone Duo, whose short window draws its tab bar and its bar's
# buttons in a rail beside the page, so a swipe or a title a flow reads
# where a phone's stands can fall on the rail or past the window's edge;
# else `false`.
simulator_side_rail() {
    xcrun simctl list devices --json |
        node -e '
          const udid = process.argv[1];
          const { devices } = JSON.parse(require("fs").readFileSync(0, "utf8"));
          const found = Object.values(devices).flat().find((device) => device.udid === udid);
          const type = found?.deviceTypeIdentifier ?? "";
          process.stdout.write(String(/Duo/.test(type)));
        ' "$1"
}

# Prints whether the simulator `$1`'s first boot finishes its data migration,
# read from its device type as `simulator_rotates` reads it: `false` for the
# iPhone Duo, whose first boot failed its migration in every lane, and again
# after an erase, while its flows ran as on any other boot (7 of 7 lanes after
# #12076, among them job 143650744751 of run 46930470117); else `true`.
simulator_migrates() {
    xcrun simctl list devices --json |
        node -e '
          const udid = process.argv[1];
          const { devices } = JSON.parse(require("fs").readFileSync(0, "utf8"));
          const found = Object.values(devices).flat().find((device) => device.udid === udid);
          const type = found?.deviceTypeIdentifier ?? "";
          process.stdout.write(String(!/Duo/.test(type)));
        ' "$1"
}

# The simulator under test is shut down however the run ends, a failed boot
# or install included, so no simulator is left running on a shared Mac.
udid=""
# The udids of the simulators this run created (`simulator_udid`), which
# alone may be erased (`boot_simulator`).
created_simulators=$(mktemp)
trap '[[ -n "$udid" ]] && xcrun simctl shutdown "$udid" >/dev/null 2>&1 || true; rm -f "$created_simulators"' EXIT

# The appearances every flow is shot in, as `xcrun simctl ui` names them.
APPEARANCES=(light dark)

# Maestro starts its XCUITest driver on the simulator and waits this long, in
# milliseconds, for it to answer; a loaded CI runner's first boot has taken
# longer than Maestro's own default, and a start in the middle of a run longer
# than three minutes, either of which then fails every flow unread. Note
# that each `maestro test` starts the driver afresh, and that the "Failed to
# connect" lines its log holds are its polls of the driver's port every half
# second while `xcodebuild` launches it, not failures; a start takes about a
# minute, so this script runs as few `maestro test`s as it can.
export MAESTRO_DRIVER_STARTUP_TIMEOUT=360000

# A suite is taken as hung once its Maestro log has said nothing for this
# many seconds, once Maestro logs the simulator unreachable, or once one flow
# has run this long. Note that the XCUITest driver can stop answering in the
# middle of a flow, and Maestro then waits on it with no clock of its own: an
# iPad's driver never answered the `isScreenStatic` after a tap, Maestro said
# "Device became unreachable" seven minutes in and waited on, and the lane
# stood 46 minutes until the job was canceled (run 46822594837). A healthy
# log goes no more than a minute or two quiet, its longest wait two minutes
# (inbox.yaml's Quick Look), so five minutes' silence is a hang; and the
# slowest flow that passed ran 20 minutes on a loaded runner (agent.yaml, run
# 46763338728), so the flow's own clock stops at 45.
MAESTRO_SILENT_SECONDS=300
MAESTRO_FLOW_SECONDS=2700

# Boots the simulator `$1` and waits for it, erasing it and booting it again
# where its first boot's data migration failed. Note that `bootstatus` ends
# on a failed migration as on a finished one, saying only "Data Migration
# Failed", and the lane booted so went on with the system's first-run state
# half set, a keyboard's tip sheet and odd layouts among it (run 46871980527);
# an erased device migrates afresh. The iPhone Duo is the exception: its
# migration fails however often it is erased, so its failed migration is its
# normal state and it is never erased (`simulator_migrates`).
# Each such erase is counted in the job's summary, as the reruns are. Note
# that only a device this run created on GitHub Actions is erased (see
# `simulator_udid`), since an erase wipes every app and its data: anywhere
# else, a developer's own simulator among them, the failure is only said.
boot_simulator() {
    local said
    said=$(xcrun simctl bootstatus "$1" -b 2>&1) || { printf '%s\n' "$said" >&2; return 1; }
    printf '%s\n' "$said" >&2
    grep -q 'Data Migration Failed' <<<"$said" || return 0
    # Note that only a lookup that answers `false` skips the erase, so a
    # failed lookup erases as before.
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
    xcrun simctl shutdown "$1" || return 1
    xcrun simctl erase "$1" || return 1
    said=$(xcrun simctl bootstatus "$1" -b 2>&1) || { printf '%s\n' "$said" >&2; return 1; }
    printf '%s\n' "$said" >&2
    if grep -q 'Data Migration Failed' <<<"$said"; then
        echo "warning: the data migration failed again on $1 after an erase; going on" >&2
    fi
}

# Boots the simulator `$1` (`boot_simulator`), hands it the app, warms its
# notification stack (`warm_notifications`), and answers the system's
# question before a link opens the app (`answer_link_consent`).
prepare_simulator() {
    boot_simulator "$1"
    xcrun simctl install "$1" "$app"
    warm_notifications "$1"
    answer_link_consent "$1" || return 1
}

# Runs maestro/warm/link-consent.yaml once on the booted simulator `$1`,
# holding the app, under the suite's watchdog (`watch_suite`), so a driver
# that hangs here is stopped as one that hangs in a flow is, rather than
# holding the lane to its limit, and fails where it failed. A failed run's
# output is kept under the device's own, as `link-consent/`, for the artifact
# to carry; a run that went is not kept.
run_link_consent() {
    local warm_output warm watcher status=0
    warm_output=$(mktemp -d)
    run_maestro "$1" "$warm_output" "$APP_DIRECTORY/maestro/warm/link-consent.yaml" >&2 &
    warm=$!
    watch_suite "$warm" "$warm_output" "$1" &
    watcher=$!
    wait "$warm" || status=$?
    kill "$watcher" 2>/dev/null || true
    wait "$watcher" 2>/dev/null || true
    if ((status != 0)); then
        rm -rf "$device_output/link-consent"
        mv "$warm_output" "$device_output/link-consent" || true
    fi
    rm -rf "$warm_output"
    return "$status"
}

# Whether the simulator `$1` stands booted, as `simctl` lists it.
simulator_booted() {
    xcrun simctl list devices | grep -F "$1" | grep -qF '(Booted)'
}

# Boots again the simulator `$1`, which went down (`boot_simulator`), hands
# it the app where an erase took it, and warms its notification stack again,
# since a cold notification daemon left sign-in.yaml's permission read
# pending (STAG-8992).
restore_simulator() {
    echo "==> $1 went down during the link warm-up; booting it again" >&2
    boot_simulator "$1" || return 1
    if ! xcrun simctl get_app_container "$1" "$bundle_id" >/dev/null 2>&1; then
        xcrun simctl install "$1" "$app" || return 1
    fi
    warm_notifications "$1"
}

# Answers "Open in “Vespin”?" once on the booted simulator `$1`, holding the
# app (`run_link_consent`), whose flow's header says why: as the simulator is
# readied, and again after each reboot and `warm_notifications`' fresh
# install. A failure is only said, since a flow can still answer the question
# itself. Note that where the simulator went down meanwhile, as an iPad's
# stood shut down after a warm-up whose driver never started in six minutes,
# and the suite then failed every flow unread (run 46893965353), it is
# restored (`restore_simulator`) and the question answered once more, since
# an erase takes the answer too; where that leaves it down again, it is
# restored once more and the question left to the first flow, so the lane
# always goes on to its flows on a booted simulator. Note too that a
# simulator still booted is never booted again, so a healthy one never risks
# `boot_simulator`'s erase.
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

# Sets the simulator `$1`'s appearance to `$2`. Note that the simulator's own
# appearance is set, because Maestro's `setDarkMode` leaves an iOS simulator
# light.
set_appearance() {
    xcrun simctl ui "$1" appearance "$2"
}

# Sets the app's notification permission on the simulator `$1` to `$2`
# (`YES`, or `unset` for one never asked). Note that Maestro's
# `permissions: notifications: allow` grants nothing ahead: Maestro 2.12.1
# leaves notifications out of what it hands its pinned applesimutils, and
# only has its iOS driver tap the prompt's Allow once it rises, so `simctl
# push` is refused ("Source is not authorized"), and `simctl privacy` names no
# notifications service. Its applesimutils, or one on the path, is called
# here instead.
#
# Note that Maestro unpacks its applesimutils under ~/.maestro/deps only as
# its command line starts, so a run of the notification flow alone, with no
# other flow before it, starts Maestro once here for it.
set_notifications() {
    local applesimutils="$HOME/.maestro/deps/applesimutils"
    [[ -x "$applesimutils" ]] || maestro --version >/dev/null
    [[ -x "$applesimutils" ]] || applesimutils=$(command -v applesimutils) || {
        echo "error: no applesimutils to set the app's notifications; Maestro's install keeps one under ~/.maestro/deps" >&2
        return 1
    }
    "$applesimutils" --byId "$1" --bundle "$bundle_id" --setPermissions "notifications=$2"
}

# Lets the app notify on the simulator `$1`.
allow_notifications() {
    set_notifications "$1" YES
}

# Warms the notification stack of the simulator `$1`, booted and holding the
# app: the app is let notify and handed one push, then installed afresh with
# its permission unset, as a fresh install stands. Note that on the first
# suite after a boot, usernotificationsd never answered the app's first read
# of its notification settings, so light's sign-in.yaml drew no ask, while
# the same read answered in dark, after the notification rounds had pushed
# to the app (STAG-8992). The push here has the daemon serve the app once
# before any flow reads it. A push that fails is only said, since the suite
# can still pass without it.
warm_notifications() {
    echo "==> warming the notification stack at $(date -u +%H:%M:%S)" >&2
    if ! { allow_notifications "$1" &&
        xcrun simctl push "$1" "$bundle_id" "$APP_DIRECTORY/maestro/notification/ask.apns"; }; then
        echo "warning: no push reached the app; its notification stack is not warmed" >&2
    fi
    xcrun simctl uninstall "$1" "$bundle_id" || true
    xcrun simctl install "$1" "$app" || return 1
    set_notifications "$1" unset
}

# Runs the Maestro flow or flows at `$3` on the simulator `$1`, its output
# under `$2`. Maestro's own debug output, the screenshot it takes when a step
# fails among it, lands beside the flow's screenshots, so a failure can be
# read. It runs under `maestro/config.yaml`, as the suite does.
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

# Launches the app once on the booted simulator `$1` and waits out its first
# draw, through maestro/warm/app-launch.yaml, whose header says why, before
# a suite runs on it. Its output goes to a temporary directory, removed
# after, and a failure is only said, since the suite's own launches wait as
# they would without it. Note that it runs under the suite's watchdog
# (`watch_suite`), so a driver that hangs here is stopped as one in a flow is.
# Note too that a failed warm-up installs the app again where it is gone,
# because its launch clears the app by reinstalling it, and a stop between
# the uninstall and the install would leave the suite no app to launch.
warm_app() {
    echo "==> warming the app's first launch at $(date -u +%H:%M:%S)" >&2
    local warm_output warm watcher status=0
    warm_output=$(mktemp -d)
    run_maestro "$1" "$warm_output" "$APP_DIRECTORY/maestro/warm/app-launch.yaml" >&2 &
    warm=$!
    watch_suite "$warm" "$warm_output" "$1" &
    watcher=$!
    wait "$warm" || status=$?
    kill "$watcher" 2>/dev/null || true
    wait "$watcher" 2>/dev/null || true
    if ((status != 0)); then
        echo "warning: the app's first launch was not warmed; the suite's first flow launches it cold" >&2
        if ! xcrun simctl get_app_container "$1" "$bundle_id" >/dev/null 2>&1; then
            xcrun simctl install "$1" "$app" ||
                echo "warning: the app could not be installed again after the warm-up" >&2
        fi
    fi
    rm -rf "$warm_output"
}

# Runs flows on the booted simulator `$1`, its output under `$2`: those
# named after it, each as its file under maestro/ is named, or else the flows
# under test. Note that a flow that fails is not run again, because a second
# run passed a flow that failed now and then, which hid the cause; the one
# exception is a flow the app switcher hid, below.
#
# Note that named flows run from the whole of maestro/, through a workspace
# config listing them, rather than as files of their own, because Maestro
# looks for a file a flow names, `new-task.yaml`'s picture among them, only
# under the paths it was handed, and refuses the run where it is not there.
# That config starts as a copy of `maestro/config.yaml`, which a run of
# every flow reads on its own, so named flows run under the same settings.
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
    # Note that Maestro runs in the background under `watch_suite`, its
    # console kept beside its output as well as printed, since the console
    # alone says each flow as it finishes, which a rerun after a hang reads.
    # Note too that Maestro and the `tee` that keeps its console run as one
    # background pipeline, which is waited on whole, so the console is
    # written out to its last line before anything reads it.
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

# Prints, one a line, every process under the process `$1`, the deepest
# first.
descendants() {
    local child
    for child in $(pgrep -P "$1" || true); do
        descendants "$child"
        echo "$child"
    done
}

# Waits up to half a minute for the process `$1` to end, and fails where it
# still runs.
outlived() {
    for _ in {1..6}; do
        kill -0 "$1" 2>/dev/null || return 1
        sleep 5
    done
    kill -0 "$1" 2>/dev/null
}

# Stops the suite running as the process `$1` on the simulator `$2`, its
# output under `$3`: Maestro and the `xcodebuild` that runs its driver on
# that simulator are asked to stop, and where the suite still runs half a
# minute later, every process under it but the `tee` keeping its console is
# killed; the reboot after it stops the driver itself. Note that Maestro
# outlived the ask: run 46871980527's iPad asked it at 13:03:54, and its JVM,
# still waiting on the driver that hung, logged on to 13:10:36 and held the
# suite until the job was canceled, so the rerun never began. Note too that
# the `tee` is spared to drain the pipe, since the rerun reads the console
# for the flows that already ran; where it still has not ended, it is killed
# too and `$3/console-lost` written, which fails the lane (`rerun_hung`).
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

# Watches the suite Maestro runs as the process `$1` on the simulator `$3`,
# its output under `$2`, and stops it once it hangs (`MAESTRO_SILENT_SECONDS`
# and `MAESTRO_FLOW_SECONDS`), naming the flow it hung in, as Maestro's log
# names it, in `$2/hung`, and stops it (`stop_suite`).
watch_suite() {
    local log="$2/debug/maestro.log" flow="" current started=$SECONDS quiet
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
            printf '%s\n' "${flow#Running flow }" >"$2/hung"
            echo "==> Maestro hung in ${flow#Running flow } on $3 at $(date -u +%H:%M:%S), its log quiet ${quiet}s; stopping it" >&2
            stop_suite "$1" "$3" "$2"
            return 0
        fi
    done
}

# Samples every thread of the app on the simulator `$1` once a flow finds its
# main thread busy, its output under `$2`: where XCTest says the app's main
# run loop left a query unanswered for its 30 seconds ("MT did not respond
# in time"), the app's process is sampled for five seconds with macOS's
# `sample` into `$2/debug/<flow>/logs/main-thread-busy-sample.txt`, once a
# flow, the flow as `$3` names it, or else as Maestro's log of a suite names
# the one it runs, and the sample is counted in the job's summary. Note that
# Maestro names a flow run again under the same output `<flow>-2` and on, as
# the notification rounds run theirs, so the sample lands in the newest of
# them. Note too that a simulator's processes are the Mac's own, so the
# pid the simulator's log names is the one `sample` reads. Note too that
# every thread is kept, not the main thread's alone, because a main thread
# that never answers again may be waiting on another, whose stack names the
# other half: the iPhone Duo's stood busy from an agent's push until its
# flow was stopped six minutes on, and the device log named no frame of it
# (STAG-9380, run 46871980527), so a change to this script runs that push's
# flows, tasks-search-open and sender, on the Duo (`maestro/affected-flows.json`).
# `sample` is run as the runner's user, and through `sudo` where that is
# refused and `sudo` asks no password, as on CI.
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

# Stops the sampler running as the process `$1` (`sample_busy_app`): its log
# stream first, so no sample starts, then whatever still runs half a minute
# later. Note that a sample already being taken is let finish, since `sample`
# writes its report only as its five seconds end, so a suite ending during
# one, as a hang in its last flow may, kept neither the stack nor its line in
# the job's summary; the sampler's own shells and the sample are spared, and
# the loop, its stream closed, ends once that sample is written.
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

# Prints, one a line, each flow under the output `$1` that failed, by its
# file under maestro/, as the suite's JUnit report names it, and a line
# saying so where no report was written. Note that the report is read rather
# than each flow's steps, because Maestro fails a flow whose driver dropped
# mid-command with no step marked failed (run 46764196050's iPad navigation).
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

# Prints, one a line, each flow under the output `$1` whose failed step read
# SpringBoard's app switcher (`SBSwitcherWindow`) as the screen rather than
# the app. Note that the switcher is a simulator's state, not the app's: a
# rotation SpringBoard follows up as an app launches leaves it in front of
# XCTest's tree though the app stands on screen, and every launch after it,
# a clean one included, reads it again, so one such flow failed every flow
# after it on that simulator (run 46763338728's iPad and iPhone Duo shards,
# 24 and 29 flows).
switcher_hidden_flows() {
    local hierarchy
    for hierarchy in "$1"/debug/*/screen-hierarchy/*.json; do
        [[ -f "$hierarchy" ]] || continue
        if grep -q 'SBSwitcherWindow' "$hierarchy"; then
            printf '%s.yaml\n' "$(basename "$(dirname "$(dirname "$hierarchy")")")"
        fi
    done | sort -u
}

# Runs once more, on the simulator `$1` rebooted in the appearance `$3`, the
# flows under the output `$2` the app switcher hid, their output under
# `$2/rerun`, and succeeds where they pass and every failure was one of
# them. Note that this is the one rerun, because such a flow never reached
# the app, so its failure says nothing of it, and a reboot is what clears the
# switcher; a flow that failed on the app's own screen stands failed.
rerun_switcher_hidden() {
    local hidden failed count flow named=()
    hidden=$(switcher_hidden_flows "$2")
    [[ -n "$hidden" ]] || return 1
    failed=$(failed_flows "$2")
    count=$(printf '%s\n' "$hidden" | grep -c .)
    echo "==> the app switcher hid $count flows; rebooting and running them again: $(printf '%s' "$hidden" | tr '\n' ' ')" >&2
    # Note that each rerun is counted in the job's summary, by device and
    # appearance, so a reader sees whether the switcher strands fewer flows
    # run to run or more.
    if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
        printf '%s, %s: the app switcher hid %s flows, run again after a reboot: %s\n\n' \
            "$name" "$3" "$count" "$(printf '%s' "$hidden" | tr '\n' ' ')" >>"$GITHUB_STEP_SUMMARY"
    fi
    # Note that each step of the reboot is checked, because this runs under
    # `||`, where a failed command does not stop the script, as the rerun
    # after a hang checks its own.
    shutdown_simulator "$1" || return 1
    boot_simulator "$1" || return 1
    # Note that the app is installed before the warm-up, since an erase in
    # the reboot takes it, and the warm-up's push needs it there.
    xcrun simctl install "$1" "$app" || return 1
    warm_notifications "$1" || return 1
    answer_link_consent "$1" || return 1
    set_appearance "$1" "$3"
    while IFS= read -r flow; do
        named+=("$flow")
    done <<<"$hidden"
    run_suite "$1" "$2/rerun" "${named[@]}" || return 1
    [[ "$failed" == "$hidden" ]]
}

# Prints, one a line, each flow the suite runs where no flows are named to
# it, by its file under maestro/: those --flows named, or else every flow at
# maestro/'s top, as `run_suite` and Maestro choose them, so a rerun after a
# hang knows which were left.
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

# Prints, one a line, each flow the suite under `$1` finished, by its file
# under maestro/, its result `$2` (`Passed`, `Failed`, or both as a pattern)
# as its console said it.
finished_flows() {
    grep -oE "\[($2)\] [A-Za-z0-9_-]+" "$1/console.log" 2>/dev/null |
        sed -E 's/^\[[A-Za-z]+\] //; s/$/.yaml/' |
        sort -u || true
}

# Runs once more, on the simulator `$1` rebooted in the appearance `$3`, the
# flow the suite under the output `$2` hung in and every flow it never
# reached, their output under `$2/after-hang`, and succeeds where they pass
# and no flow it finished before the hang failed. Note that this is an
# infrastructure rerun, as the switcher's is, not a test's: a hung driver
# says nothing of the app, and only a reboot clears it, so a flow that hangs
# again on the fresh simulator stands failed.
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
    # Note that each hang is counted in the job's summary, as the switcher's
    # reruns are, so a reader sees whether drivers hang more often.
    if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
        printf '%s, %s: Maestro hung in %s, run again after a reboot with the %s flows left\n\n' \
            "$name" "$3" "$hung" "${#left[@]}" >>"$GITHUB_STEP_SUMMARY"
    fi
    # Note that each step of the reboot is checked, because this runs under
    # `||`, where a failed command does not stop the script, and a shutdown
    # that failed would leave the hung simulator booted for the rerun.
    shutdown_simulator "$1" || return 1
    boot_simulator "$1" || return 1
    # Note that the app is installed before the warm-up, since an erase in
    # the reboot takes it, and the warm-up's push needs it there.
    xcrun simctl install "$1" "$app" || return 1
    warm_notifications "$1" || return 1
    answer_link_consent "$1" || return 1
    set_appearance "$1" "$3" || return 1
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

# Runs one round of the notification flow on the booted simulator `$1`, its
# output under `$2`: the app installed afresh and let notify, launched and
# sent to the background, the payload `$3` pushed to it, and the flow `$4`
# run to tap it, since Maestro cannot send a push. Note that the app is
# installed here rather than cleared by the flow's `launchApp`, because
# Maestro's clear reinstalls the app, which takes back the permission.
run_notification_round() {
    local directory="$APP_DIRECTORY/maestro/notification"
    xcrun simctl uninstall "$1" "$bundle_id" || true
    xcrun simctl install "$1" "$app" || return 1
    allow_notifications "$1" || return 1
    run_sampled_maestro "$1" "$2" "$directory/background.yaml" || return 1
    xcrun simctl push "$1" "$bundle_id" "$directory/$3" || return 1
    run_sampled_maestro "$1" "$2" "$directory/$4"
}

# Runs the Maestro flow at `$3` on the simulator `$1`, its output under `$2`
# (`run_maestro`), with the app's threads sampled where its main thread
# stands busy (`sample_busy_app`), as a suite's are, the flow named by its
# file, since Maestro's log of a lone flow names its file rather than the
# flow.
run_sampled_maestro() {
    local sampler status=0
    sample_busy_app "$1" "$2" "$(basename "$3" .yaml)" &
    sampler=$!
    run_maestro "$1" "$2" "$3" || status=$?
    stop_sampler "$sampler"
    return "$status"
}

# Runs the notification flow on the booted simulator `$1`, its output under
# `$2`: a round for a task's decide, `ask.apns`, and one for a Manager's
# thread on no task, `manager.apns`, each from a fresh install, and fails
# where either failed. Note that each round installs the app anew, because
# a second push to the app the first round left running showed in
# Notification Center only now and then.
run_notification_flow() {
    local failed=0
    run_notification_round "$1" "$2" ask.apns open.yaml || failed=1
    run_notification_round "$1" "$2" manager.apns open-manager.yaml || failed=1
    return "$failed"
}

# Deletes the simulator's own logs under `$1` of every flow that passed,
# keeping a failed flow's. Note that each flow's device log runs to some
# 60 MB, nine tenths of a simulator's artifact, whose upload then ran a job
# past its limit before it could finish; a failure's log is what a reader
# needs, and Maestro's own log and the screenshots stay for every flow.
prune_device_logs() {
    local commands
    while IFS= read -r -d '' commands; do
        if ! grep -q '"FAILED"' "$commands"; then
            rm -f "$(dirname "$commands")/logs/device-simulator.log" \
                "$(dirname "$commands")/logs/device-xctest.log"
        fi
    done < <(find "$1" -name commands.json -print0)
}

# Runs the flows under test on the booted simulator `$1`, from a clean app,
# their output under `$2`, which a run before it is cleared from, in the
# appearance `$3`, then the notification flow where it is under test, and
# fails where either failed.
# Note that the notification flow runs whatever the others did, so its
# screenshots are kept even where another flow fails.
run_flows() {
    rm -rf "$2"
    xcrun simctl terminate "$1" "$bundle_id" 2>/dev/null || true
    local failed=0
    # Note that the app's notification permission is unset before a suite
    # that follows the notification rounds, because the grant they set
    # outlives Maestro's clear, which reinstalls the app, so the next
    # appearance's sign-in.yaml found its prompt already allowed
    # (STAG-5095). The first suite needs none here, since the warm-up after
    # boot unsets the grant it took (`warm_notifications`).
    if ((granted)); then
        set_notifications "$1" unset || failed=1
    fi
    # Note that a hung suite is rerun from its hang, and any other failure
    # is read for the app switcher, below.
    if ! run_suite "$1" "$2"; then
        if [[ -f "$2/hung" ]]; then
            rerun_hung "$1" "$2" "$3" || failed=1
        else
            rerun_switcher_hidden "$1" "$2" "$3" || failed=1
        fi
    fi
    if ((notification)); then
        run_notification_flow "$1" "$2/notification" || failed=1
        granted=1
    fi
    prune_device_logs "$2"
    return "$failed"
}

failed=0
for name in "$@"; do
    # Whether the notification rounds have granted the app's notifications on
    # this simulator, which the next suite takes back first.
    granted=0
    # Note that the workflow names each simulator's artifact by this slug.
    slug=$(printf '%s' "$name" | sed 's/@/ iOS /' | tr '[:upper:] ' '[:lower:]-')
    udid=$(simulator_udid "$name")
    # An iPad's tab bar floats at the window's top and carries no ids, so
    # its flows open a tab by name (`maestro/subflows/tab.yaml`).
    floating_tabs=$(simulator_is_ipad "$udid")
    # A Live Activity's island presentations draw only on an iPhone with a
    # Dynamic Island (`maestro/live-activity.yaml`).
    dynamic_island=$(simulator_has_island "$udid")
    # Whether the app turns with the device, which the folded Duo's does not
    # (`maestro/new-task-landscape.yaml`).
    rotates=$(simulator_rotates "$udid")
    # Whether its tabs stand as a rail at the window's side, as the folded
    # Duo's do (`maestro/tasks.yaml`).
    side_rail=$(simulator_side_rail "$udid")
    device_output="$output/$slug"
    mkdir -p "$device_output"
    echo "==> $name ($udid)"
    prepare_simulator "$udid"
    # Every flow runs once in each appearance, so the brand's light and dark
    # colors are both seen.
    for appearance in "${APPEARANCES[@]}"; do
        set_appearance "$udid" "$appearance"
        appearance_output="$device_output/$appearance"
        if ! run_flows "$udid" "$appearance_output" "$appearance"; then
            echo "error: the flows failed on $name in $appearance; its output is under $appearance_output" >&2
            failed=1
        fi
    done
    # Note that the last rounds' grant is taken back before the simulator is
    # shut down, because a named simulator is booted again by the next run,
    # whose first suite leaves the grant alone.
    if ((granted)); then
        set_notifications "$udid" unset || failed=1
    fi
    xcrun simctl shutdown "$udid"
    udid=""
done
exit "$failed"
