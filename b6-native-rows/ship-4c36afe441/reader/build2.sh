#!/bin/bash
# usage: build2.sh <arm sa|sb>   (ship A/B: one native Release simulator build, exact sha, no rig patch)
source ~/vespin-mini-rig/out/b6/scripts/common.sh
set -uo pipefail
arm=$1; eval sha=\$SHA_$arm; W=$(wtof $arm); REPO=$R/repo
log(){ echo "$(date -u +%FT%TZ) $*"; }
export COREPACK_ENABLE_DOWNLOAD_PROMPT=0
[ "${EXPO_PUBLIC_SERVICE_ORIGIN:-}" = https://rig.invalid ] || { log ORIGIN_GUARD_MISSING; exit 1; }
git -C $REPO fetch -q origin main agent/perf-ios-native-task-row || { log FETCH_FAILED; exit 1; }
sha=$(git -C $REPO rev-parse --verify -q "$sha^{commit}") || { log "SHA_NOT_FOUND $arm"; exit 1; }
[ -d $W ] || git -C $REPO worktree add -q --detach $W $sha || { log WT_FAILED; exit 1; }
cd $W; full=$(git rev-parse HEAD); case $full in $sha*) ;; *) log "HEAD $full != $sha"; exit 1;; esac
git status --porcelain | grep -q . && { log DIRTY_TREE; git status --porcelain | head; exit 1; }
echo "$full" > $O/$arm.sha; git rev-parse 'HEAD^{tree}' > $O/$arm.tree
log "bootstrap $arm $full"; ./scripts/bootstrap.sh > $O/logs/bootstrap-$arm.log 2>&1 || { log BOOTSTRAP_FAILED; tail -20 $O/logs/bootstrap-$arm.log; exit 1; }
while [ "$(builds)" -ge 1 ]; do log "waiting on another xcodebuild"; sleep 30; done
s=$(date +%s); log "build $arm start"
if bash apps/mobile/scripts/simulator-build.sh $W/dd.noindex > $O/logs/build-$arm.log 2>&1; then
  echo "$arm $full $(( $(date +%s) - s ))s $(xcodebuild -version | tr '\n' ' ')" >> $O/build-times.txt; log "build $arm ok $(( $(date +%s) - s ))s"
else
  echo "$arm $full FAILED" >> $O/build-times.txt; log "BUILD_FAILED $arm"; grep -E 'error:' $O/logs/build-$arm.log | sort -u > $O/logs/build-$arm.errors; cat $O/logs/build-$arm.errors; exit 1
fi
ls -d "$(appof $arm)" && log BUILD_DONE
