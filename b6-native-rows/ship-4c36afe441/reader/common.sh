source ~/vespin-mini-rig/env.sh >/dev/null 2>&1
R=~/vespin-mini-rig; O=$R/out/b6; BID=dev.vespin.ios
SHA_jb6c=ca470fca7b; SHA_jb6d=47923ef65d; SHA_jb6e=64397f7696; SHA_sa=2ecb278972c056b3d5812b1c70bb344dd709fedb; SHA_sb=4c36afe441476545d9f297de3d5dd1d52b8199fb; SHA_a=d3422f2154; SHA_b=19f857ed57
wtof(){ echo $R/wt/b6-$1; }
appof(){ echo $(wtof $1)/dd.noindex/Build/Products/Release-iphonesimulator/Vespin.app; }
udid(){ cat $O/udid.txt; }
load1(){ sysctl -n vm.loadavg | awk '{print $2}'; }
lt(){ awk "BEGIN{exit !($1 < $2)}"; }
others(){ xcrun simctl list devices booted | grep Booted | grep -vc "$1"; }
builds(){ pgrep -fl 'xcodebuild ' | grep -v 'test-without-building' | grep -c . | tr -d ' '; }
nightly(){ h=$(date -u +%H%M); [ "$h" -ge 0900 ] && [ "$h" -lt 1030 ]; }
yielding(){ [ -f $O/yield ]; }
bootdev(){ xcrun simctl boot $1 2>/dev/null; xcrun simctl bootstatus $1 -b >/dev/null 2>&1; xcrun simctl ui $1 appearance light; }
loadinfo(){ echo "$1_utc $(date -u +%FT%TZ)"; echo "$1_load1 $(load1)"; echo "$1_uptime $(uptime)"; echo "$1_top"; ps -Ao pcpu,comm | sort -rn | head -6; echo "$1_othersims $(others $2) builds $(builds)"; }
gate(){ local U=$1 waited=0 l l2
  while :; do
    if nightly; then echo "nightly $(date -u +%T)"; xcrun simctl shutdown $U 2>/dev/null; sleep 300; continue; fi
    if yielding; then echo "yield file $(date -u +%T)"; xcrun simctl shutdown $U 2>/dev/null; return 9; fi
    l=$(load1)
    if [ "$(others $U)" = 0 ] && [ "$(builds)" = 0 ] && lt "$l" 10; then
      sleep 30; l2=$(load1)
      if lt "$l2" 10 && [ "$(others $U)" = 0 ]; then echo "gate ok $(date -u +%T) load=$l then $l2"; return 0; fi
      echo "confirm failed $(date -u +%T) load=$l then $l2"
    fi
    echo "wait $(date -u +%T) load=$l others=$(others $U) builds=$(builds)"; waited=$((waited+1))
    if [ $waited -ge 5 ]; then xcrun simctl shutdown $U 2>/dev/null; echo "sim down $(date -u +%T)"
      while :; do l=$(load1); lt "$l" 8 && [ "$(others $U)" = 0 ] && [ "$(builds)" = 0 ] && ! nightly && ! yielding && break; yielding && return 9; echo "waiting down $(date -u +%T) load=$l"; sleep 60; done
      bootdev $U; sleep 45; waited=0; continue; fi
    sleep 60
  done; }
origincheck(){ local U=$1 D=$2 tag=$3 orig C f n=0
  orig=$(xcrun simctl spawn $U defaults read dev.vespin.ios dev.vespin.live-activity.phone 2>&1)
  if echo "$orig" | grep -qE "does not exist|not found"; then echo absent > $D/origin.txt; else { echo present; echo "$orig" | grep -oE "https?://[A-Za-z0-9.:-]+" | sort -u; } > $D/origin.txt; fi
  C=$(xcrun simctl get_app_container $U $BID data 2>/dev/null)
  for f in "$C"/Library/Preferences/*.plist; do [ -f "$f" ] && n=$((n+$(plutil -convert xml1 -o - "$f" | grep -c 'vespin\.dev'))); done
  echo "prefs_vespin_dev=$n" >> $D/origin.txt
  if echo "$orig" | grep -qi 'vespin\.dev' || [ $n -gt 0 ]; then touch $O/stop-origin; echo "$(date -u +%FT%TZ) ORIGIN_ALERT $tag: $(tr '\n' ' ' < $D/origin.txt)" >> $O/logs/rounds.log; fi; }
