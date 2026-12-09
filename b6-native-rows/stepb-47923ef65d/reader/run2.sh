#!/bin/bash
# vq: timing
# run2.sh [from-step] -- jb6 rerun at 47923ef65d (arm jb6d), JS over jb6c's native app; after run.sh's ship A/B
source ~/vespin-mini-rig/out/b6/scripts/common.sh
set -uo pipefail
S=$O/scripts; L=$O/logs/run.log; FROM=${1:-wait}
log(){ echo "$(date -u +%FT%TZ) $*" | tee -a $L; }
late(){ h=$(date -u +%H%M); [ "$h" -ge 0815 ] && [ "$h" -lt 1030 ]; }
stopnow(){ [ -f $O/yield ] && { log "YIELDED at step boundary"; xcrun simctl shutdown $(udid) 2>/dev/null; exit 9; }; [ -f $O/stop-origin ] && { log "STOP: origin alert"; xcrun simctl shutdown $(udid) 2>/dev/null; exit 3; }; late && { log "STOP: nightly window near"; xcrun simctl shutdown $(udid) 2>/dev/null; exit 4; }; [ -f $O/jb6d.failed ] && { log "STOP: jb6d.failed"; exit 5; }; return 0; }
r2(){ stopnow; d=$O/rounds/$2/$3; if [ -s $d/summary.json ] && [ "$(cat $d/script.rc 2>/dev/null)" = 0 ]; then log "round $3 already done, skipped"; return 0; fi; bash $S/lane2.sh "$@"; rc=$?; [ $rc = 9 ] && stopnow; [ $rc = 0 ] || log "round $3 rc=$rc"; }
push(){ bash $S/push.sh $O/rounds/$1 b6-native-rows/$1 "chore: B6 $2" >> $L 2>&1; cp $O/logs/rounds.log $O/rounds/$1/b6-rounds-log.txt 2>/dev/null; bash $S/push.sh $O/rounds/$1 b6-native-rows/$1 "chore: B6 $2 log" >> $L 2>&1; }
J=stepb-47923ef65d
steps="wait bundle check jb6d1x jb6dtr"; go=0
for st in $steps; do [ $st = $FROM ] && go=1; [ $go = 1 ] || continue; stopnow; log "STEP2 $st"
 case $st in
  wait) while pgrep -f 'out/b6/scripts/run.sh' >/dev/null; do sleep 30; done; tail -1 $L | grep -q RUN_DONE || { log "run.sh ended without RUN_DONE; run2 stops"; exit 6; } ;;
  bundle) while [ "$(builds)" -ge 1 ]; do sleep 30; done; bash $S/bundle.sh jb6d jb6c >> $L 2>&1 || { log "BUNDLE FAILED jb6d"; touch $O/jb6d.failed; exit 5; } ;;
  check) r2 jb6d $J/check n-on 1 on 1; T=$O/rounds/$J/check/n-on/time-profile.xml.gz
    n=$(gzcat $T 2>/dev/null | grep -o 'TaskRowView[A-Za-z0-9_]*' | wc -l | tr -d ' '); m=$(gzcat $T 2>/dev/null | grep -o 'RowFrameParts[A-Za-z0-9_]*' | wc -l | tr -d ' ')
    echo "TaskRowView=$n RowFrameParts=$m" > $O/rounds/$J/check/n-on/native-check.txt; log "native check (flag on): TaskRowView=$n RowFrameParts=$m"
    [ "$n" -gt 0 ] || { log "NATIVE ROW NOT DRAWING under flag on; stopping for 987e974b"; touch $O/jb6d.failed; push $J "jb6d native check FAILED (47923ef65d)"; exit 7; }
    push $J "jb6d native check (47923ef65d)" ;;
  jb6d1x) r2 jb6d $J c1x-off-1 1 off 0; r2 jb6d $J c1x-on-1 1 on 0; r2 jb6d $J c1x-on-2 1 on 0; r2 jb6d $J c1x-off-2 1 off 0; r2 jb6d $J c1x-off-3 1 off 0; r2 jb6d $J c1x-on-3 1 on 0
    mkdir -p $O/rounds/$J/reader; cp $S/{tasksrec.py,tasksrec.orig.py,anchor.py,anchor.v1.py,summ.py,summ.v1.py,lane2.sh,common.sh,run2.sh,bundle.sh} $O/rounds/$J/reader/; cp $O/jb6d.vs-jb6c.files $O/jb6d.patch.diff $O/rounds/$J/reader/ 2>/dev/null
    push $J "jb6c rerun clean 1x off/on x3 (47923ef65d)" ;;
  jb6dtr) r2 jb6d $J/traced t1x-off 1 off 1; r2 jb6d $J/traced t1x-on 1 on 1; push $J "jb6c rerun traced 1x (47923ef65d)" ;;
 esac; log "STEP2 $st done"; done
xcrun simctl shutdown $(udid) 2>/dev/null; log RUN2_DONE
