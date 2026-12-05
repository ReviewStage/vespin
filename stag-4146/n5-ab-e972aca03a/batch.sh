#!/bin/bash
# vq: timing
source ~/vespin-mini-rig/env.sh
set -uo pipefail
N=~/vespin-mini-rig/n5ab; O=~/vespin-mini-rig/out/n5ab; U=$(cat $N/udid.txt)
until grep -qE "PREP_DONE|FAILED|DIFFERS" $O/prep.log; do sleep 20; done
grep -q PREP_DONE $O/prep.log || { echo "PREP NOT DONE"; exit 1; }
echo "batch start $(date -u +%FT%TZ)"
for arm in A B; do
  (cd ~/vespin-mini-rig/wt/n5ab-$arm/apps/mobile && rm -rf /tmp/n5ab-emb-$arm && mkdir -p /tmp/n5ab-emb-$arm && EXPO_NO_TELEMETRY=1 LC_ALL= pnpm exec expo export:embed --platform ios --dev false --bytecode --bundle-output /tmp/n5ab-emb-$arm/main.jsbundle --assets-dest /tmp/n5ab-emb-$arm --sourcemap-output $O/sourcemap-embed-$arm.map > $O/embedmap-$arm.log 2>&1)
  cmp -s /tmp/n5ab-emb-$arm/main.jsbundle ~/vespin-mini-rig/Vn5ab-$arm.app/main.jsbundle && echo "embed map $arm matches the shipped bundle" || echo "embed map $arm: bundle DIFFERS"
  rm -rf /tmp/n5ab-emb-$arm
done
while [ "$(xcrun simctl list devices booted | grep Booted | grep -vc "$U")" != 0 ] || pgrep -qf 'xcodebuild '; do echo "launch-check blocked $(date -u +%T)"; sleep 120; done
xcrun simctl boot $U 2>/dev/null; xcrun simctl bootstatus $U -b >/dev/null 2>&1
for arm in A B; do
  xcrun simctl terminate $U dev.vespin.ios 2>/dev/null; xcrun simctl uninstall $U dev.vespin.ios 2>/dev/null
  xcrun simctl install $U ~/vespin-mini-rig/Vn5ab-$arm.app
  p=$(xcrun simctl launch $U dev.vespin.ios -fixture inbox | sed 's/.*: //'); sleep 20
  if ps -p $p >/dev/null 2>&1; then echo "cold launch $arm ALIVE at 20 s (pid $p)"; else echo "cold launch $arm DEAD at 20 s"; exit 1; fi
  xcrun simctl io $U screenshot $O/launch-$arm.png >/dev/null 2>&1
  xcrun simctl terminate $U dev.vespin.ios
done
r() { $N/round.sh "$@" > $O/round-$1-$2-$3x-$4.log 2>&1; tail -3 $O/round-$1-$2-$3x-$4.log; }
r store-reset A 1 1 190 --empty --hermes-profile
r store-reset B 1 1 190 --empty --hermes-profile
for n in 2 3; do r store-reset A 1 $n 190 --empty; r store-reset B 1 $n 190 --empty; done
for n in 1 2 3; do r catch-up A 1 $n 190; r catch-up B 1 $n 190; done
r 3x A 3 1 600 --empty --seconds 600
r 3x B 3 1 600 --empty --seconds 600
xcrun simctl shutdown $U
echo "BATCH_DONE $(date -u +%FT%TZ)"
