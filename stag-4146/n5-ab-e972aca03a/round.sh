#!/bin/bash
# vq: timing
# usage: round.sh <scenario> <arm A|B> <scale> <round> <window s> [busy-account flags...]
source ~/vespin-mini-rig/env.sh
set -uo pipefail
sc=$1; arm=$2; scale=$3; rn=$4; win=$5; shift 5
N=~/vespin-mini-rig/n5ab; U=$(cat $N/udid.txt); W=~/vespin-mini-rig/wt/n5ab-$arm; APP=~/vespin-mini-rig/Vn5ab-$arm.app
name=$sc-$arm-${scale}x-$rn; O=~/vespin-mini-rig/out/n5ab/$name
rm -rf $O; mkdir -p $O
load1() { sysctl -n vm.loadavg | awk '{print $2}'; }
others() { xcrun simctl list devices booted | grep Booted | grep -vc "$U"; }
builds() { pgrep -f 'xcodebuild ' | wc -l | tr -d ' '; }
nightly() { h=$(date -u +%H%M); [ "$h" -ge 0900 ] && [ "$h" -lt 1030 ]; }
booted() { xcrun simctl list devices booted | grep -q "$U"; }
echo "round $name queued $(date -u +%FT%TZ)"
while :; do
  if nightly || [ "$(others)" != 0 ] || [ "$(builds)" != 0 ]; then
    booted && xcrun simctl shutdown $U
    echo "blocked $(date -u +%T) nightly=$(nightly && echo y || echo n) others=$(others) builds=$(builds) load=$(load1)"; sleep 120; continue
  fi
  if ! booted; then xcrun simctl boot $U 2>/dev/null; xcrun simctl bootstatus $U -b >/dev/null 2>&1; sleep 30; fi
  l=$(load1)
  if awk "BEGIN{exit !($l < 10)}"; then break; fi
  echo "waiting $(date -u +%T) load=$l"; sleep 60
done
xcrun simctl terminate $U dev.vespin.ios 2>/dev/null; xcrun simctl uninstall $U dev.vespin.ios 2>/dev/null
xcrun simctl install $U $APP || { echo INSTALL_FAILED; exit 1; }
l=$(load1); flag=""; awk "BEGIN{exit !($l >= 10)}" && flag=" ABOVE10"
{ echo "start_utc $(date -u +%FT%TZ)$flag"; echo "start_uptime $(uptime)"; echo "start_top"; ps -Ao pcpu,comm | sort -rn | head -5; } > $O/load.txt
cd $W && bash apps/mobile/scripts/busy-account.sh --scale $scale ${@+"$@"} --trace $U $O > $O/script.out 2>&1; echo "busy exit $?" >> $O/script.out
{ echo "end_utc $(date -u +%FT%TZ)"; echo "end_uptime $(uptime)"; echo "end_top"; ps -Ao pcpu,comm | sort -rn | head -5; echo "othersims_end $(others) builds_end $(builds)"; } >> $O/load.txt
H="$(xcrun simctl get_app_container $U dev.vespin.ios data)/Documents/host/busy-account"
[ -f "$H/first-answers.json" ] && cp "$H/first-answers.json" $O/
ls "$H" > $O/container-busy-account.txt 2>&1
xcrun simctl terminate $U dev.vespin.ios 2>/dev/null
cd $O && xcrun xctrace export --input launch.trace --xpath '/trace-toc/run/data/table[@schema="time-profile"]' | gzip > time-profile.xml.gz && [ -s time-profile.xml.gz ] && rm -rf launch.trace
python3 -I ~/vespin-mini-rig/out9159/holds/tools/tpjs.py $O/time-profile.xml.gz $O/js-samples.json.gz
python3 -I $N/holds.py $O $win
cat $O/load.txt | grep -E "utc|uptime"; tail -4 $O/script.out
echo "round $name done $(date -u +%FT%TZ)"
