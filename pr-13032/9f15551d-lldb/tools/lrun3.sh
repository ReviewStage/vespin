#!/bin/bash
set -uo pipefail
source ~/vespin-mini-rig/env.sh >/dev/null 2>&1
LOOK=$1; TAG=$2; FLOW=${3:-rig-main-feed.yaml}
T=$HOME/vespin-mini-rig/s13032x.noindex/tf120
U=2BB23041-953C-4700-8616-2975F60CFF3D
BID=dev.vespin.ios
D=$T/runs/$TAG; rm -rf $D; mkdir -p $D
MD=$T/m/apps/mobile/maestro
ep() { python3 -c 'import time;print("%.3f"%time.time())'; }
echo "start $(date -u +%FT%TZ) look=$LOOK flow=$FLOW" > $D/run.log
uptime >> $D/run.log
xcrun simctl ui $U appearance $LOOK
xcrun simctl terminate $U $BID 2>/dev/null
xcrun simctl spawn $U log stream --style ndjson --level info --predicate 'eventMessage CONTAINS "holdsPlace" OR eventMessage CONTAINS "keepsFieldInView"' > $D/holds.ndjson 2>$D/holds.err &
echo $! > $D/logstream.pid
ep > $D/rec-start-before
xcrun simctl io $U recordVideo --codec h264 --force $D/rec.mp4 > $D/rec.log 2>&1 &
echo $! > $D/rec.pid
sleep 2; ep > $D/rec-start
( cd $D && maestro --udid $U test -e FLOATING_TABS=false --debug-output $D/maestro "$MD/$FLOW" > $D/maestro.log 2>&1; echo "maestro exit $?" >> $D/maestro.log; touch $D/maestro.done ) &
echo $! > $D/maestro.pid
seen=""
n=0
while [ ! -f $D/maestro.done ]; do
  for p in $(pgrep -f "$U/data/Containers/Bundle/Application/.*/Vespin( |$)"); do
    case " $seen " in *" $p "*) continue;; esac
    seen="$seen $p"; n=$((n+1))
    st=$(python3 $HOME/vespin-mini-rig/out/s11322/tools/pstart.py $p)
    t0=$(python3 -c "print('%.3f'%($st/1000.0))")
    echo "pid $p start_epoch $t0 seen_epoch $(ep) attach#$n" >> $D/run.log
    cat > $D/lldb-$n.cmds <<C
command script import $T/jumps3.py
process attach -p $p
target symbols add $T/Vespin.app.dSYM
breakpoint set -n "-[UIScrollView setContentOffset:]"
breakpoint command add -F jumps3.on_offset
breakpoint set -n "-[UIScrollView setContentOffset:animated:]"
breakpoint command add -F jumps3.on_offset_anim
breakpoint set -n "-[UIScrollView setBounds:]"
breakpoint command add -F jumps3.on_bounds
breakpoint set -n "-[UIScrollView setContentSize:]"
breakpoint command add -F jumps3.on_size
breakpoint set -r "_?scrollRectToVisible"
breakpoint command add -F jumps3.on_srtv
breakpoint set -r "HoldsPlaceView\.hold\(\)"
breakpoint command add -F jumps3.on_hold
breakpoint list -b
process continue
C
    JLOG=$D/jumps-$n.log JTRACE=$D/offsets-$n.trace JT0=$t0 lldb -b -s $D/lldb-$n.cmds > $D/lldb-$n.out 2>&1 &
    echo $! > $D/lldb-$n.pid
    echo "lldb#$n pid $! attached_cmd_epoch $(ep)" >> $D/run.log
  done
  sleep 0.2
done
sleep 2
uptime >> $D/run.log
xcrun simctl terminate $U $BID 2>/dev/null
kill -INT $(cat $D/rec.pid) 2>/dev/null; sleep 4
kill $(cat $D/logstream.pid) 2>/dev/null
for f in $D/lldb-*.pid; do [ -f "$f" ] || continue; p=$(cat $f); for i in $(seq 1 30); do kill -0 $p 2>/dev/null || break; sleep 1; done; kill -0 $p 2>/dev/null && echo "lldb $p still alive after app exit" >> $D/run.log; done
[ -f $D/rec.mp4 ] && ffmpeg -nostdin -loglevel error -y -i $D/rec.mp4 -vf fps=60 -fps_mode cfr -c:v libx264 -crf 18 -preset veryfast -an $D/cfr60.mp4
echo "end $(date -u +%FT%TZ)" >> $D/run.log
touch $D/DONE
