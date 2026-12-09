#!/bin/bash
# vq: not-timing
# stillsship.sh [arms...] -- B6 ship A/B stills for 987e974b (no timing): iPhone 18 Pro, light/dark, inbox fixture + busy account, AX5+Bold; then iPad sidebar
source ~/vespin-mini-rig/out/b6/scripts/common.sh
set -uo pipefail
L=$O/logs/run.log; U=$(udid); J=ship-4c36afe441; ARMS=${*:-sa sb}
log(){ echo "$(date -u +%FT%TZ) $*" | tee -a $L; }
stopchk(){ [ -f $O/yield ] && { log "stills: YIELDED"; xcrun simctl shutdown $U 2>/dev/null; [ -s $O/ipad-udid.txt ] && xcrun simctl shutdown $(cat $O/ipad-udid.txt) 2>/dev/null; exit 9; }; h=$(date -u +%H%M); [ "$h" -ge 0815 ] && [ "$h" -lt 1030 ] && { log "stills: STOP 08:15"; xcrun simctl shutdown $U 2>/dev/null; exit 4; }; return 0; }
bold(){ xcrun simctl spawn $1 defaults write com.apple.Accessibility EnhancedTextLegibilityEnabled -bool $2; }
look(){ xcrun simctl ui $1 appearance $2; xcrun simctl ui $1 content_size $3; bold $1 $4; }
grab(){ local D=$1; shift; for d in "$@"; do find "$d" -maxdepth 6 -name 'ship-*.png' -newer $D/.t0 2>/dev/null; done | while read -r g; do cp "$g" $D/; done; }
done1(){ ls $1/ship-*.png >/dev/null 2>&1 && grep -qE "(flow|busy) rc 0" $1/round.txt 2>/dev/null; }
fx(){ local dev=$1 tag=$2 flow=$3 D=$B/$2; stopchk; done1 $D && { log "ship stills $arm $tag already done"; return 0; }; rm -rf $D; mkdir -p $D; touch $D/.t0
  echo "arm=$arm sha=$(cat $O/$arm.sha) flow=$flow $(xcrun simctl ui $dev appearance) size=$(xcrun simctl ui $dev content_size)" > $D/round.txt
  maestro --udid $dev test $O/flows/$flow --test-output-dir $D/flow --debug-output $D/flow > $D/flow.log 2>&1; rc=$?; echo "flow rc $rc" >> $D/round.txt
  grab $D $D/flow; log "ship stills $arm $tag rc $rc: $(cd $D && ls ship-*.png 2>/dev/null | tr '\n' ' ')"; }
busy(){ local tag=$1 flow=$2 D=$B/$1; stopchk; done1 $D && { log "ship stills $arm $tag already done"; return 0; }; rm -rf $D; mkdir -p $D/busy; touch $D/.t0
  xcrun simctl terminate $U $BID 2>/dev/null; xcrun simctl uninstall $U $BID 2>/dev/null; xcrun simctl install $U $A
  echo "arm=$arm sha=$(cat $O/$arm.sha) busy-account flow=$flow $(xcrun simctl ui $U appearance) size=$(xcrun simctl ui $U content_size)" > $D/round.txt
  ( cd $D && bash $W/apps/mobile/scripts/busy-account.sh --scale 1 --seconds 150 --flow $O/flows/$flow $U $D/busy > $D/busy.out 2>&1; echo "busy rc $?" >> $D/round.txt )
  grab $D $D $D/busy $W/apps/mobile $O/flows; origincheck $U $D ship 2>/dev/null
  log "ship stills $arm $tag $(tail -1 $D/round.txt): $(cd $D && ls ship-*.png 2>/dev/null | tr '\n' ' ') origin $(head -1 $D/origin.txt 2>/dev/null)"; }
for arm in $ARMS; do A=$(appof $arm); W=$(wtof $arm); B=$O/rounds/$J/stills/$arm
  [ -d "$A" ] || { log "ship stills: no app for $arm"; continue; }
  bootdev $U
  for lk in light dark; do
    look $U $lk large false; xcrun simctl terminate $U $BID 2>/dev/null; xcrun simctl install $U $A
    fx $U fx-$lk fship-fx.yaml
    [ $lk = light ] && fx $U search-light fship-search.yaml
    busy busy-$lk fship-busy.yaml
    look $U $lk accessibility-extra-extra-extra-large true; xcrun simctl terminate $U $BID 2>/dev/null
    fx $U fxax5bold-$lk fship-fxax.yaml
    busy busyax5bold-$lk fship-busyax.yaml
    look $U light large false
  done
done
xcrun simctl shutdown $U 2>/dev/null
P=$(cat $O/ipad-udid.txt 2>/dev/null)
if [ -z "$P" ]; then P=$(xcrun simctl create "B6 iPad ship" com.apple.CoreSimulator.SimDeviceType.iPad-Pro-11-inch-M5-12GB com.apple.CoreSimulator.SimRuntime.iOS-27-2) && echo $P > $O/ipad-udid.txt; log "created B6 iPad ship $P"; fi
for arm in $ARMS; do A=$(appof $arm); B=$O/rounds/$J/stills/$arm; [ -d "$A" ] || continue
  stopchk; bootdev $P
  for lk in light dark; do look $P $lk large false; xcrun simctl terminate $P $BID 2>/dev/null; xcrun simctl install $P $A; fx $P ipad-$lk fship-ipad.yaml; done
done
xcrun simctl shutdown $P 2>/dev/null
mkdir -p $O/rounds/$J/reader; cp $S/stillsship.sh $S/build2.sh $O/flows/fship-*.yaml $O/rounds/$J/reader/ 2>/dev/null
bash $S/push.sh $O/rounds/$J b6-native-rows/$J "chore: B6 ship A/B stills (2ecb278972 vs 4c36afe441)" >> $L 2>&1
log "SHIP STILLS DONE"
