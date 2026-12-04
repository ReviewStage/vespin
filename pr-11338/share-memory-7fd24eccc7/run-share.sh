#!/bin/bash
# run-share.sh <label> <light|dark> -- one Photos share to Vespin's extension, logged and measured.
source ~/vespin-mini-rig/env.sh
U=D7103E2D-E8E3-4956-8E43-13A868562535; D=~/vespin-mini-rig/logs/pr11338-final; L=$1
export MAESTRO_DRIVER_STARTUP_TIMEOUT=240000
mkdir -p $D/$L
xcrun simctl ui $U appearance $2
pkill -f 'ShareExtension.appex/ShareExtension' ; sleep 1
xcrun simctl spawn $U log stream --predicate 'subsystem == "dev.vespin.ios.share"' --style compact > $D/$L/share.log 2>&1 &
LS=$!
( for i in $(seq 1 240); do grep -q 'phase settled' $D/$L/share.log && break; sleep 0.25; done
  sleep 0.2
  P=$(pgrep -f 'ShareExtension.appex/ShareExtension' | head -1)
  echo "pid=$P at $(date +%T)" > $D/$L/mem-pid.txt
  vmmap -summary $P > $D/$L/vmmap-summary.txt 2>&1
  footprint -p $P > $D/$L/footprint.txt 2>&1
  heap -s $P > $D/$L/heap.txt 2>&1
  echo done >> $D/$L/mem-pid.txt ) &
MW=$!
sleep 2
maestro --udid $U test --test-output-dir $D/$L/maestro $D/share-photos.yaml > $D/$L/maestro.log 2>&1
echo "MAESTRO_RC=$?" >> $D/$L/maestro.log
wait $MW
# Close the sheet so the extension logs its end peak.
xcrun simctl terminate $U com.apple.mobileslideshow; sleep 4
kill $LS
echo RUN_DONE
