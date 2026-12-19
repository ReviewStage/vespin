#!/usr/bin/env bash
# p14504 6b, reordered: runs a plan file in order. usage: p14504-6b2.sh <plan> <deadline-epoch>
set -uo pipefail; source ~/vespin-mini-rig/p14504-common.sh
U=$(cat $O/sim27.udid); MF=$WF/apps/mobile/maestro; B6=$O/6b; mkdir -p $B6
MAINAPP=$(cat $O/main.app.path); PLAN=$1; DEADLINE=$2
A=~/.maestro/deps/applesimutils; [ -x $A ] || A=$(command -v applesimutils)
cp $R/p14504-mh-nav-thread.yaml $R/p14504-mh-nav-catch.yaml $MF/
exec >>$B6/6b.log 2>&1
mae() { timeout 600 maestro --udid $U test --config $MF/config.yaml --env FLOATING_TABS=false --env DYNAMIC_ISLAND=true --env ROTATES=true --env SIDE_RAIL=false --test-output-dir $1 --debug-output $1/debug --flatten-debug-output $2 > $1.log 2>&1; }
ts() { perl -MTime::HiRes=time -e 'printf "%.3f", time'; }
prep() { local app=$1 D=$B6/prep2-$2; mkdir -p $D
  sc boot $U 2>/dev/null; sc bootstatus $U -b >/dev/null 2>&1 || return 1
  sc ui $U appearance dark; sc uninstall $U $BID 2>/dev/null; sc install $U $app || return 1
  $A --byId $U --bundle $BID --setPermissions notifications=YES >/dev/null 2>&1; sc push $U $BID $MF/notification/ask.apns >/dev/null 2>&1
  sc uninstall $U $BID; sc install $U $app || return 1; $A --byId $U --bundle $BID --setPermissions notifications=unset >/dev/null 2>&1
  mae $D/warm $MF/warm/link-consent.yaml; echo "PREP $2 $(basename $app) warm rc=$? $(now) load=$(load1)"; }
pat() { [ $1 = thread ] && echo '.*is up for your review.*' || echo '.*sends the invite; withdrawing one is next.*'; }
chip() { python3 - "$1" "$2" <<'PY'
import json, re, sys
d = json.load(open(sys.argv[1])); pat = re.compile(sys.argv[2]); best = None
def walk(n):
    global best
    a = n.get('attributes', {})
    lab = (a.get('accessibilityText') or '') + ' ' + (a.get('text') or '')
    m = re.match(r'\[(-?[\d.]+),(-?[\d.]+)\]\[(-?[\d.]+),(-?[\d.]+)\]', a.get('bounds', ''))
    if m and pat.fullmatch(lab.strip()) or (m and pat.match(a.get('text') or '')) or (m and pat.match(a.get('accessibilityText') or '')):
        x1, y1, x2, y2 = map(float, m.groups()); area = (x2 - x1) * (y2 - y1)
        if area > 0 and (best is None or area < best[0]): best = (area, x1, y1, x2, y2)
    for c in n.get('children') or []: walk(c)
walk(d)
if not best: print('NONE'); sys.exit(1)
_, x1, y1, x2, y2 = best
print('%d %d %s' % (round(x1 + 0.03 * (x2 - x1)), round((y1 + y2) / 2), '[%g,%g][%g,%g]' % (x1, y1, x2, y2)))
PY
}
poll() { local P=$1; mkdir -p $P; while [ ! -e $P/.stop ]; do local t=$(ts); xcrun simctl io $U screenshot --type=png $P/f-$t.png >/dev/null 2>&1; done; }
judge() { python3 - "$1" "$2" <<'PY'
import glob, os, subprocess, sys
P, rel = sys.argv[1], float(sys.argv[2]); R = os.path.expanduser('~/vespin-mini-rig')
fr = sorted(glob.glob(P + '/f-*.png'), key=lambda p: float(os.path.basename(p)[2:-4]))
rows = []
for p in fr:
    t = float(os.path.basename(p)[2:-4]) - rel
    if t < -1.0: continue
    o = subprocess.run([R + '/tools/ocr', p], capture_output=True, text=True).stdout
    card = 'Copy link' in o or 'Open link' in o
    pr = 'ada/relay' in o
    rows.append((t, card, pr, os.path.basename(p)))
def near(t0):
    c = [r for r in rows if r[0] >= t0]
    return c[0] if c else (None, False, False, None)
a1, a2 = near(1.0), near(2.0)
anycard = any(r[1] for r in rows); anypr = any(r[2] for r in rows)
for r in rows: print('   %+.2f card=%d pr=%d %s' % r)
v = 'both' if (anycard and anypr) else 'card' if anycard else 'pr-page' if anypr else 'neither'
print('J card@1s=%d pr@2s=%d anycard=%d anypr=%d frames=%d f1=%s f2=%s VERDICT=%s' % (a1[1], a2[2], anycard, anypr, len(rows), a1[3], a2[3], v))
PY
}
restart_companion() { screen -S p14504-idbc -X quit 2>/dev/null; pkill -f "idb_companion --udid $U"; sleep 2; rm -f /tmp/idb/${U}_companion.sock; screen -dmS p14504-idbc /opt/homebrew/bin/idb_companion --udid $U --grpc-domain-sock /tmp/idb/${U}_companion.sock --only simulator; sleep 8; idb ui describe-all --udid $U >/dev/null 2>&1; echo "COMPANION_RESTART $(now) pid=$(pgrep -f "idb_companion --udid $U" | head -1)"; }
XYD=$B6/xycache; mkdir -p $XYD; rm -f $XYD/*
navxy() { local b=$1 pl=$2 D=$3
  mae $D/nav $MF/p14504-mh-nav-$pl.yaml; local nrc=$?
  [ $nrc -ne 0 ] && { echo NAVFAIL; return; }
  if [ -s $XYD/$b-$pl.xy ]; then echo "$(cat $XYD/$b-$pl.xy) cached"; return; fi
  timeout 180 maestro --udid $U hierarchy > $D/h.json 2>$D/h.err
  local xy=$(chip $D/h.json "$(pat $pl)"); [ -z "$xy" ] && xy=NONE
  set -- $xy; if [ "$1" != NONE ]; then [ "$(cat $XYD/$b-$pl.seen 2>/dev/null)" = "$1 $2" ] && echo "$1 $2" > $XYD/$b-$pl.xy; echo "$1 $2" > $XYD/$b-$pl.seen; fi
  echo "$xy"; }
run1() { local b=$1 pl=$2 d=$3 i=$4 D=$5 rec=$6
    rm -rf $D; mkdir -p $D; guard 6b-run; local l0=$(load1)
    local xy=$(navxy $b $pl $D)
    if [ "${xy%% *}" = NAVFAIL ] || [ "${xy%% *}" = NONE ]; then echo "6B $b $pl d=$d r$i INVALID nav xy=$xy"; echo invalid-nav > $D/verdict.txt; return 0; fi
    set -- $xy; local x=$1 y=$2
    poll $D/poll & local pp=$!; local rp=; sleep 0.6
    if [ $rec = rec ]; then xcrun simctl io $U recordVideo --codec=h264 --force $D/rec.mp4 > $D/rec.log 2>&1 & rp=$!; sleep 1.5; fi
    local t0=$(ts); idb ui tap --udid $U --duration $d $x $y > $D/idb.log 2>&1; local irc=$?; local t1=$(ts)
    sleep 3.2; [ -n "$rp" ] && { kill -INT $rp; wait $rp; }; touch $D/poll/.stop; wait $pp
    echo "$t0 $t1" > $D/t.txt
    if [ $irc -ne 0 ] && [ $irc -ne 1 ]; then echo "6B $b $pl d=$d r$i INVALID idb_rc=$irc $(head -c 300 $D/idb.log | tr '\n' ' ')"; echo "invalid-idb$irc" > $D/verdict.txt; return 0; fi
    if [ $irc -ne 0 ]; then echo "6B $b $pl d=$d r$i idb_rc=$irc $(head -c 300 $D/idb.log | tr '\n' ' ')"; mv $D $D.stale-$(date +%s); return 1; fi
    judge $D/poll $t1 > $D/judge.txt; local v=$(tail -1 $D/judge.txt); v=${v##*VERDICT=}
    if [ "$v" = neither ] && [ -s $XYD/$b-$pl.xy ]; then echo "6B $b $pl d=$d r$i neither on cached xy: dropping cache, redo"; rm -f $XYD/$b-$pl.xy $XYD/$b-$pl.seen; mv $D $D.neither-$(date +%s); return 2; fi
    echo "$v" > $D/verdict.txt
    printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n' $b $pl $d $i $x $y $irc "$(perl -e "printf '%.2f', $t1-$t0")" "$v" "$l0" "$rec" >> $B6/results2.tsv
    echo "6B $b $pl d=$d r$i xy=$x,$y idb_rc=$irc call=$(perl -e "printf '%.2f', $t1-$t0")s $(tail -1 $D/judge.txt) load0=$l0 load1=$(load1) $rec"; return 0; }
mswipe() { local b=$1 pl=$2 D=$B6/mswipe/$1-$2; rm -rf $D; mkdir -p $D; guard mswipe
    local xy=$(navxy $b $pl $D); set -- $xy; local x=$1 y=$2
    [ "$x" = NAVFAIL ] || [ "$x" = NONE ] && { echo "MSWIPE $b $pl INVALID nav"; return; }
    printf 'appId: dev.vespin.ios\n---\n- swipe:\n    start: "%s,%s"\n    end: "%s,%s"\n    duration: 500\n' $x $y $x $((y+1)) > $D/swipe.yaml
    poll $D/poll & local pp=$!; sleep 0.6
    local t0=$(ts); mae $D/sw $D/swipe.yaml; local rc=$?; local t1=$(ts)
    sleep 3.2; touch $D/poll/.stop; wait $pp; echo "$t0 $t1" > $D/t.txt
    judge $D/poll $t0 > $D/judge.txt; local v=$(tail -1 $D/judge.txt); echo "${v##*VERDICT=}" > $D/verdict.txt
    echo "MSWIPE $b $pl xy=$x,$y rc=$rc maestro=$(perl -e "printf '%.2f', $t1-$t0")s $v $(grep -iE 'swipe|error|fail' $D/sw.log | head -5 | tr '\n' ' ')"; }
pilot() { local b=$1 pl=$2 var=$3 D=$B6/pilot/$1-$2-$3; rm -rf $D; mkdir -p $D; guard pilot
    local xy=$(navxy $b $pl $D); set -- $xy; local x=$1 y=$2
    [ "$x" = NAVFAIL ] || [ "$x" = NONE ] && { echo "PILOT $b $pl $var INVALID nav"; return; }
    local x2 y2; if [ $var = A ]; then x2=$((x+10)); y2=$((y+10)); else x2=201; y2=$((y-220)); fi
    printf 'appId: dev.vespin.ios\n---\n- swipe:\n    start: "%s,%s"\n    end: "%s,%s"\n    duration: 2500\n' $x $y $x2 $y2 > $D/swipe.yaml
    poll $D/poll & local pp=$!; sleep 0.6
    local t0=$(ts); mae $D/sw $D/swipe.yaml; local rc=$?; local t1=$(ts)
    sleep 2.0; xcrun simctl io $U screenshot --type=png $D/after2s.png >/dev/null 2>&1; sleep 1; touch $D/poll/.stop; wait $pp; echo "$t0 $t1" > $D/t.txt
    judge $D/poll $t0 > $D/judge.txt
    echo "PILOT $b $pl $var ($x,$y)->($x2,$y2) rc=$rc maestro=$(perl -e "printf '%.2f', $t1-$t0")s $(tail -1 $D/judge.txt) after2s=$($R/tools/ocr $D/after2s.png | grep -oE 'ada/relay|Copy link|Open link' | sort -u | tr '\n' ,)"; }
cur=
use() { [ "$cur" = $1 ] && return 0; [ $1 = main ] && app=$MAINAPP || app=$FIXAPP; guard prep; prep $app $1 || { echo "6B prep failed $1"; return 1; }; cur=$1; }
echo "6B2_START $(now) plan=$PLAN deadline=$DEADLINE load=$(load1)"
MSW_MAIN=
while read -r kind b pl d n rec; do
  [ -z "${kind:-}" ] && continue; [ "${kind:0:1}" = '#' ] && continue
  [ $(date +%s) -ge $DEADLINE ] && { echo "6B2 DEADLINE reached before: $kind $b $pl $d $n"; continue; }
  use $b || continue
  case $kind in
    tap) base=$(ls -d $B6/$b/$pl/d$d/r* 2>/dev/null | grep -cE '/r[0-9]+$'); k=0
      for j in $(seq 1 $n); do [ $(date +%s) -ge $DEADLINE ] && { echo "6B2 DEADLINE in $b $pl $d at $j/$n"; break; }
        i=$((base+j)); D=$B6/$b/$pl/d$d/r$i; r=norec; [ "${rec:-}" = rec ] && [ $j = 1 ] && r=rec
        for att in 1 2 3; do run1 $b $pl $d $i $D $r; rc=$?; [ $rc = 0 ] && break; [ $rc = 1 ] && { echo "6B STALE_HID att=$att: restart companion, not counted, redo"; restart_companion; }; done
      done;;
    mswipe) mswipe $b $pl; [ $b = main ] && MSW_MAIN=$(cat $B6/mswipe/main-$pl/verdict.txt 2>/dev/null);;
    mswipe-if) [ "$MSW_MAIN" = both ] && mswipe $b $pl || echo "MSWIPE $b $pl skipped: main gave '$MSW_MAIN'";;
    pilot) pilot $b $pl $d;;
  esac
done < $PLAN
echo "6B2_DONE $(now)"; touch $O/6b2.done
