#!/usr/bin/env bash
# p14504 step 6b: idb short-hold sweep. usage: p14504-6b.sh "<builds>" "<places>" "<durations>" <runs>
set -uo pipefail; source ~/vespin-mini-rig/p14504-common.sh
U=$(cat $O/sim27.udid); MF=$WF/apps/mobile/maestro; B6=$O/6b; mkdir -p $B6
MAINAPP=$(cat $O/main.app.path)
A=~/.maestro/deps/applesimutils; [ -x $A ] || A=$(command -v applesimutils)
cp $R/p14504-mh-nav-thread.yaml $R/p14504-mh-nav-catch.yaml $MF/
exec >>$B6/6b.log 2>&1
mae() { timeout 600 maestro --udid $U test --config $MF/config.yaml --env FLOATING_TABS=false --env DYNAMIC_ISLAND=true --env ROTATES=true --env SIDE_RAIL=false --test-output-dir $1 --debug-output $1/debug --flatten-debug-output $2 > $1.log 2>&1; }
ts() { perl -MTime::HiRes=time -e 'printf "%.3f", time'; }
prep() { local app=$1 D=$B6/prep-$2; mkdir -p $D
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
run1() { local b=$1 pl=$2 d=$3 i=$4 D=$5
    rm -rf $D; mkdir -p $D; guard 6b-run
    mae $D/nav $MF/p14504-mh-nav-$pl.yaml; nrc=$?
    timeout 180 maestro --udid $U hierarchy > $D/h.json 2>$D/h.err
    xy=$(chip $D/h.json "$(pat $pl)")
    if [ $nrc -ne 0 ] || [ "${xy%% *}" = NONE ] || [ -z "$xy" ]; then echo "6B $b $pl $d r$i INVALID nav=$nrc xy=$xy"; echo "invalid-nav" > $D/verdict.txt; return 0; fi
    set -- $xy; local x=$1 y=$2
    idb ui describe-all --udid $U > $D/describe.json 2>$D/describe.err; drc=$?
    poll $D/poll & local pp=$!; sleep 0.6
    local t0=$(ts); idb ui tap --udid $U --duration $d $x $y > $D/idb.log 2>&1; local irc=$?; local t1=$(ts)
    sleep 3.2; touch $D/poll/.stop; wait $pp
    if [ $irc -ne 0 ] && [ $irc -ne 1 ]; then echo "6B $b $pl d=$d r$i INVALID idb_rc=$irc $(head -c 300 $D/idb.log | tr '\n' ' ')"; echo "invalid-idb$irc" > $D/verdict.txt; return 0; fi
    if [ $irc -ne 0 ]; then echo "6B $b $pl d=$d r$i idb_rc=$irc describe_rc=$drc $(head -c 300 $D/idb.log | tr '\n' ' ')"; mv $D $D.stale-$(date +%s); return 1; fi
    judge $D/poll $t1 > $D/judge.txt; local v=$(tail -1 $D/judge.txt)
    echo "${v##*VERDICT=}" > $D/verdict.txt
    printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n' $b $pl $d $i $x $y $irc "$(perl -e "printf '%.2f', $t1-$t0")" "${v##*VERDICT=}" >> $B6/results.tsv
    echo "6B $b $pl d=$d r$i xy=$x,$y idb_rc=$irc call=$(perl -e "printf '%.2f', $t1-$t0")s $v load=$(load1)"; return 0; }
BUILDS=$1; PLACES=$2; DURS=$3; RUNS=$4
echo "6B_START $(now) builds=[$BUILDS] places=[$PLACES] durs=[$DURS] runs=$RUNS load=$(load1)"
for b in $BUILDS; do
  [ $b = main ] && app=$MAINAPP || app=$FIXAPP
  guard 6b-$b; prep $app $b || { echo "6B prep failed $b"; continue; }
  for pl in $PLACES; do for d in $DURS; do for i in $(seq 1 $RUNS); do
    D=$B6/$b/$pl/d$d/r$i; [ -e $D/verdict.txt ] && continue
    for att in 1 2 3; do run1 $b $pl $d $i $D && break; echo "6B $b $pl d=$d r$i STALE_HID att=$att: restarting companion, run not counted, redoing"; restart_companion; done
  done; done; done
done
echo "6B_DONE $(now)"
