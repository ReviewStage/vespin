#!/bin/bash
# vq: timing
# lane2.sh <arm jb6c|a|b> <outdir-rel> <tag> <scale> <flag off|on|-> <traced 0|1>  -- first Tasks tap on the busy account, finger-anchored
source ~/vespin-mini-rig/out/b6/scripts/common.sh
set -uo pipefail
arm=$1; rel=$2; tag=$3; S=$4; FL=$5; TRC=$6
W=$(wtof $arm); A=$(appof $arm); U=$(udid); D=$O/rounds/$rel/$tag; mkdir -p $D; rm -f $D/poller.stop
ms(){ perl -MTime::HiRes=time -e 'printf "%d", time*1000'; }
log(){ echo "$(date -u +%FT%TZ) $*" | tee -a $O/logs/rounds.log; }
[ -d "$A" ] || { log "$tag: no app $A"; exit 1; }
fa=(); [ "$FL" = on ] && fa=(--launch-arg nativeRows true); tr=(); [ "$TRC" = 1 ] && tr=(--trace)
echo "arm=$arm sha=$(cat $O/$arm.sha) flag=$FL args=${fa[*]:-none} traced=$TRC scale=$S" > $D/round.txt
bootdev $U; xcrun simctl ui $U appearance light; xcrun simctl ui $U content_size large
gate $U > $D/gate.log 2>&1; rc=$?; [ $rc = 9 ] && { log "$tag: YIELD before start"; exit 9; }
xcrun simctl terminate $U $BID 2>/dev/null; xcrun simctl uninstall $U $BID 2>/dev/null; xcrun simctl install $U $A || { log "$tag INSTALL_FAILED"; exit 1; }
loadinfo start $U > $D/load.txt
l0=$(load1); lt "$l0" 10.5 || echo "start_over_10 $l0" >> $D/load.txt
( cd $W/apps/mobile && bash scripts/busy-account.sh --scale $S --seconds 240 ${fa[@]+"${fa[@]}"} ${tr[@]+"${tr[@]}"} $U $D > $D/script.out 2>&1; echo $? > $D/script.rc ) & bp=$!
w=0; while [ ! -s $D/launched-at ] && kill -0 $bp 2>/dev/null && [ $w -lt 6000 ]; do sleep 0.05; w=$((w+1)); done
lms=$(ms); echo "launch_seen_ms=$lms" > $D/times.txt; echo "launch_load1 $(load1)" >> $D/load.txt
[ -s $D/launched-at ] || { wait $bp; log "$tag: busy-account.sh never launched (rc $(cat $D/script.rc 2>/dev/null)): $(grep -v '^$' $D/script.out | tail -2 | tr '\n' ' ' | cut -c1-300)"; exit 1; }
while [ $(( $(ms) - lms )) -lt 55000 ]; do sleep 0.2; done
xcrun simctl io $U recordVideo --codec h264 --force $D/screen.mp4 > $D/rec.log 2>&1 & rv=$!
i=0; until grep -q 'Recording started' $D/rec.log 2>/dev/null || [ $i -gt 100 ]; do sleep 0.05; i=$((i+1)); done; echo "rec_start_ms=$(ms)" >> $D/times.txt
while [ $(( $(ms) - lms )) -lt 57000 ]; do sleep 0.1; done
bash $O/scripts/poller.sh $U $D & pp=$!
while [ $(( $(ms) - lms )) -lt 60000 ]; do sleep 0.05; done
echo "tap_load1 $(load1)" >> $D/load.txt
maestro --udid $U test $O/flows/ftasks60.yaml --test-output-dir $D/flow --debug-output $D/flow 2>&1 | perl -MTime::HiRes=time -ne '$|=1; printf "%d %s", time*1000, $_' > $D/tasks60.out
sleep 3; touch $D/poller.stop; wait $pp 2>/dev/null; sleep 1; kill -INT $rv 2>/dev/null; wait $rv 2>/dev/null
wait $bp; echo "busy rc $(cat $D/script.rc)" >> $D/round.txt
loadinfo end $U >> $D/load.txt

origincheck $U $D $tag
python3 -I $O/scripts/tasksrec.py $D > $D/tasksrec.txt 2>&1
python3 -I $O/scripts/anchor.py $D > $D/anchor.txt 2>&1
OFF=$(python3 -I -c "import json;print(json.load(open('$D/anchor.json')).get('offset_ms') or '')" 2>/dev/null)
[ -n "$OFF" ] && ANCHOR_OFFSET_MS=$OFF TASKSREC_OUT=tasksrec-anchored.json python3 -I $O/scripts/tasksrec.py $D > $D/tasksrec-anchored.txt 2>&1
python3 -I $O/scripts/summ.py $D > $D/summary.txt 2>&1
python3 -I - $D/poller >> $D/anchor.txt <<'PY'
import sys,os,re,statistics
s=sorted(int(m.group(1)) for f in os.listdir(sys.argv[1]) for m in [re.match(r'(\d+)-\d+\.png',f)] if m)
g=[b-a for a,b in zip(s,s[1:])]
print('poller: shots=%d interval_median_ms=%s max_ms=%s'%(len(s),statistics.median(g) if g else None,max(g) if g else None))
PY
if [ "$TRC" = 1 ] && [ -d $D/launch.trace ]; then
  ( cd $D && xcrun xctrace export --input launch.trace --xpath '/trace-toc/run/data/table[@schema="time-profile"]' 2>/dev/null | gzip > time-profile.xml.gz; xcrun xctrace export --input launch.trace --toc > toc.xml 2>/dev/null ); rm -rf $D/launch.trace
fi
VD=$R/vids/jb6c; case $arm in jb6*) ;; *) VD=$R/vids/b6ab;; esac; mkdir -p $VD; [ -s $D/screen.mp4 ] && mv -f $D/screen.mp4 $VD/${rel//\//-}-$tag.mp4
log "$tag ($arm ${S}x flag=$FL traced=$TRC) $(cat $D/summary.txt | cut -c1-700) | $(tail -1 $D/anchor.txt) | load $(awk '/^start_load1|^tap_load1|^end_load1/{printf "%s ",$2}' $D/load.txt)"
