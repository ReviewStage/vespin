#!/bin/bash
# vq: timing
# run.sh [from-step] -- B6 driver: builds, then jb6c and the ship A/B, interleaved, load-gated; stops on yield/origin/time.
source ~/vespin-mini-rig/out/b6/scripts/common.sh
set -uo pipefail
S=$O/scripts; L=$O/logs/run.log; FROM=${1:-build}
log(){ echo "$(date -u +%FT%TZ) $*" | tee -a $L; }
late(){ h=$(date -u +%H%M); [ "$h" -ge 0815 ] && [ "$h" -lt 1030 ]; }
stopnow(){ [ -f $O/yield ] && { log "YIELDED at step boundary"; xcrun simctl shutdown $(udid) 2>/dev/null; exit 9; }; [ -f $O/stop-origin ] && { log "STOP: origin alert"; xcrun simctl shutdown $(udid) 2>/dev/null; exit 3; }; late && { log "STOP: nightly window near"; xcrun simctl shutdown $(udid) 2>/dev/null; exit 4; }; return 0; }
r2(){ stopnow; bash $S/lane2.sh "$@"; rc=$?; [ $rc = 9 ] && stopnow; [ $rc = 0 ] || log "round $3 rc=$rc"; }
r1(){ stopnow; bash $S/lane1.sh "$@"; rc=$?; [ $rc = 9 ] && stopnow; [ $rc = 0 ] || log "round $2 rc=$rc"; }
push(){ bash $S/push.sh $O/rounds/$1 b6-native-rows/$1 "chore: B6 $2" >> $L 2>&1; cp $O/logs/rounds.log $O/rounds/$1/b6-rounds-log.txt 2>/dev/null; bash $S/push.sh $O/rounds/$1 b6-native-rows/$1 "chore: B6 $2 log" >> $L 2>&1; }
steps="build jb6c1x jb6ctr ab2 ab1 jb6c3x ab1c"; go=0
for st in $steps; do [ $st = $FROM ] && go=1; [ $go = 1 ] || continue; stopnow; log "STEP $st"
 case $st in
  build) for a in jb6c a b; do [ -d "$(appof $a)" ] && { log "build $a kept"; continue; }; bash $S/build.sh $a >> $L 2>&1 || { log "BUILD FAILED $a"; [ $a = jb6c ] && touch $O/jb6c.failed; [ $a != jb6c ] && touch $O/ab.failed; }; done ;;
  jb6c1x) [ -f $O/jb6c.failed ] && continue; J=stepb-ca470fca7b
    r2 jb6c $J c1x-off-1 1 off 0; r2 jb6c $J c1x-on-1 1 on 0; r2 jb6c $J c1x-on-2 1 on 0; r2 jb6c $J c1x-off-2 1 off 0; r2 jb6c $J c1x-off-3 1 off 0; r2 jb6c $J c1x-on-3 1 on 0; push $J "jb6c clean 1x off/on x3 (ca470fca7b)" ;;
  jb6ctr) [ -f $O/jb6c.failed ] && continue; J=stepb-ca470fca7b; r2 jb6c $J/traced t1x-off 1 off 1; r2 jb6c $J/traced t1x-on 1 on 1; push $J "jb6c traced 1x (ca470fca7b)" ;;
  ab2) [ -f $O/ab.failed ] && continue; P=ship-ab-d3422f2154
    r2 a $P a-l2-r1 1 - 0; r2 b $P b-l2-r1 1 - 0; r2 b $P b-l2-r2 1 - 0; r2 a $P a-l2-r2 1 - 0; r2 a $P a-l2-r3 1 - 0; r2 b $P b-l2-r3 1 - 0
    r2 a $P a-l2-t1 1 - 1; r2 b $P b-l2-t1 1 - 1; push $P "ship A/B lane 2 (d3422f2154 vs 19f857ed57)" ;;
  ab1) [ -f $O/ab.failed ] && continue; P=ship-ab-d3422f2154
    r1 a a-l1-r1 inbox-manager-long 0; r1 b b-l1-r1 inbox-manager-long 0; r1 b b-l1-r2 inbox-manager-long 0; r1 a a-l1-r2 inbox-manager-long 0; r1 a a-l1-r3 inbox-manager-long 0; r1 b b-l1-r3 inbox-manager-long 0
    r1 a a-l1-t1 inbox-manager-long 1; r1 b b-l1-t1 inbox-manager-long 1
    for t in a-l1-t1 b-l1-t1; do D=$O/rounds/$P/$t; [ -f $D/time-profile.xml.gz ] && python3 -I $S/tpjs.py $D/time-profile.xml.gz $D/js-samples.json.gz >> $L 2>&1 && python3 -I $S/jsopen.py $D >> $L 2>&1; done
    push $P "ship A/B lane 1 (d3422f2154 vs 19f857ed57)" ;;
  jb6c3x) [ -f $O/jb6c.failed ] && continue; J=stepb-ca470fca7b
    r2 jb6c $J c3x-off-1 3 off 0; r2 jb6c $J c3x-on-1 3 on 0; r2 jb6c $J c3x-on-2 3 on 0; r2 jb6c $J c3x-off-2 3 off 0; push $J "jb6c clean 3x off/on x2 (ca470fca7b)" ;;
  ab1c) [ -f $O/ab.failed ] && continue; P=ship-ab-d3422f2154
    r1 a a-l1c-r1 inbox 0; r1 b b-l1c-r1 inbox 0; r1 b b-l1c-r2 inbox 0; r1 a a-l1c-r2 inbox 0; push $P "ship A/B lane 1 control (inbox)" ;;
 esac; log "STEP $st done"; done
xcrun simctl shutdown $(udid) 2>/dev/null; log RUN_DONE
