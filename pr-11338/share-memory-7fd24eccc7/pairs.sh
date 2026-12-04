#!/bin/bash
# pairs.sh -- alternate RN (7fd24eccc7) and SwiftUI (5ec945574a) shares on one simulator, each after a fresh install, fixture launch and throwaway.
source ~/vespin-mini-rig/env.sh
D=~/vespin-mini-rig/logs/pr11338-final; U=$(cat $D/udid.txt)
export MAESTRO_DRIVER_STARTUP_TIMEOUT=240000
quiet() { while true; do n=$(xcrun simctl list devices booted | grep -c Booted); l=$(sysctl -n vm.loadavg | awk '{print $2}'); b=$(pgrep -f 'xcodebuild -workspace' | wc -l); [ "$n" -le 1 ] && [ "${l%.*}" -lt 20 ] && [ "$b" -eq 0 ] && break; echo "wait sims=$n load=$l builds=$b $(date +%T)"; sleep 30; done; }
for spec in "r1 rn light" "r1 sw light" "r1 rn dark" "r1 sw dark" "r2 rn light" "r2 sw light" "r2 rn dark" "r2 sw dark"; do
  set -- $spec; L=$1-$2-$3
  xcrun simctl terminate $U dev.vespin.ios 2>/dev/null; xcrun simctl terminate $U com.apple.mobileslideshow 2>/dev/null
  xcrun simctl install $U ~/vespin-mini-rig/V11338-$2.app
  maestro --udid $U test --test-output-dir $D/$L-prep $D/prep.yaml > $D/$L-prep.log 2>&1; echo "$L prep rc=$?"
  $D/run-share.sh $L-throw $3 >/dev/null 2>&1
  quiet; echo "$L start load=$(sysctl -n vm.loadavg) sims=$(xcrun simctl list devices booted | grep -c Booted) $(date +%T)"
  $D/run-share.sh $L $3 >/dev/null 2>&1
  echo "$L end load=$(sysctl -n vm.loadavg) $(date +%T) :: $(grep -E 'cold start|peak' $D/$L/share.log | sed 's/^.*gate\] //' | tr '\n' ' ')"
done
echo PAIRS_DONE
