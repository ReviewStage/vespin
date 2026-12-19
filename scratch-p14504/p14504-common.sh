source ~/vespin-mini-rig/env.sh >/dev/null 2>&1
export COREPACK_ENABLE_DOWNLOAD_PROMPT=0 MAESTRO_DISABLE_UPDATE_CHECK=true MAESTRO_DRIVER_STARTUP_TIMEOUT=240000
J=p14504; R=~/vespin-mini-rig; O=$R/out/p14504; T=$R/tmp.noindex/p14504; S=$R/tools/slot.sh; BID=dev.vespin.ios
G="git -C $R/repo"; WF=$R/wt/p14504-fix; WM=$R/wt/p14504-main
FIXSHA=f20ff83b31f91dae9899a5fb846b22e814e95bd0; MAINSHA=038726fb388e390afa9cfab9e51d25c4ebd9aa00
FIXAPP=$T/Vpr14504-f20ff83b31.app; MAINKEEP=$R/Vmain-038726fb38
SIM27="Rig iPhone 18 Pro p14504"; SIM26="Rig iPhone 17 Pro p14504 26.5"
RT27=com.apple.CoreSimulator.SimRuntime.iOS-27-2; RT26=com.apple.CoreSimulator.SimRuntime.iOS-26-5
TY27=com.apple.CoreSimulator.SimDeviceType.iPhone-18-Pro; TY26=com.apple.CoreSimulator.SimDeviceType.iPhone-17-Pro
sc() { perl -e 'alarm 180; exec @ARGV' xcrun simctl "$@"; }
load1() { sysctl -n vm.loadavg | awk '{print $2}'; }
lt36() { awk "BEGIN{exit !($(load1) < 36)}"; }
otherbuilds() { local n=0 p; for p in $(pgrep -x xcodebuild); do ps -o command= -p $p | grep -q test-without-building || n=$((n+1)); done; echo $n; }
now() { date -u +%FT%TZ; }
quiet() { local h=$(date -u +%H%M); [[ "$h" > "0854" && "$h" < "1200" ]]; }
guard() { while quiet; do echo "QUIET_WAIT $(date -u +%T) before $*"; sleep 120; done; }
if [ -s $O/slot.txt ]; then export RIG_MAESTRO_PORT=$(cut -d' ' -f2 $O/slot.txt); export PATH=$R/tools/slotbin:$PATH; fi
mkdir -p $O $T; export TMPDIR=$T/tmp; mkdir -p $TMPDIR
unset SENTRY_IOS_DSN SENTRY_DSN SENTRY_AUTH_TOKEN
