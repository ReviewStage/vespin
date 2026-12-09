#!/bin/bash
# vq: timing
# run4.sh -- B6 ship A/B timing: first Tasks tap, busy account, 1x, clean ABBA (sa sb sb sa sa sb) + one traced round per arm
source ~/vespin-mini-rig/out/b6/scripts/common.sh
set -uo pipefail
S=$O/scripts; L=$O/logs/run.log; J=ship-4c36afe441
log(){ echo "$(date -u +%FT%TZ) $*" | tee -a $L; }
late(){ h=$(date -u +%H%M); [ "$h" -ge 0815 ] && [ "$h" -lt 1030 ]; }
stopnow(){ [ -f $O/yield ] && { log "ship timing: YIELDED at round boundary"; xcrun simctl shutdown $(udid) 2>/dev/null; exit 9; }; [ -f $O/stop-origin ] && { log "STOP: origin alert"; xcrun simctl shutdown $(udid) 2>/dev/null; exit 3; }; late && { log "STOP: hard stop 08:15"; xcrun simctl shutdown $(udid) 2>/dev/null; exit 4; }; return 0; }
r2(){ stopnow; d=$O/rounds/$2/$3; if [ -s $d/summary.json ] && [ "$(cat $d/script.rc 2>/dev/null)" = 0 ]; then log "round $3 already done, skipped"; return 0; fi; bash $S/lane2.sh "$@"; rc=$?; [ $rc = 9 ] && stopnow; [ $rc = 0 ] || log "round $3 rc=$rc"; }
log "SHIP TIMING start"
r2 sa $J/timing c1x-a-1 1 - 0
r2 sb $J/timing c1x-b-1 1 - 0
r2 sb $J/timing c1x-b-2 1 - 0
r2 sa $J/timing c1x-a-2 1 - 0
r2 sa $J/timing c1x-a-3 1 - 0
r2 sb $J/timing c1x-b-3 1 - 0
r2 sa $J/timing t1x-a 1 - 1
r2 sb $J/timing t1x-b 1 - 1
xcrun simctl shutdown $(udid) 2>/dev/null
mkdir -p $O/rounds/$J/reader; cp $S/{run4.sh,lane2.sh,common.sh,tasksrec.py,anchor.py,summ.py,poller.sh} $O/flows/ftasks60.yaml $O/rounds/$J/reader/
cp $O/logs/rounds.log $O/rounds/$J/timing/b6-rounds-log.txt 2>/dev/null
bash $S/push.sh $O/rounds/$J b6-native-rows/$J "chore: B6 ship A/B timing, first Tasks tap (2ecb278972 vs 4c36afe441)" >> $L 2>&1
log "SHIP TIMING DONE"
