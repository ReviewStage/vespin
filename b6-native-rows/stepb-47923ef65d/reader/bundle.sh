#!/bin/bash
# bundle.sh <arm> <base arm> -- JS bundle of arm's exact sha (plus opendrawn-only.patch) over a copy of base arm's native app, after a native-source check
source ~/vespin-mini-rig/out/b6/scripts/common.sh
set -uo pipefail
arm=$1; barm=$2; eval sha=\$SHA_$arm; eval bsha=\$SHA_$barm; W=$(wtof $arm); REPO=$R/repo
log(){ echo "$(date -u +%FT%TZ) $*"; }
export COREPACK_ENABLE_DOWNLOAD_PROMPT=0
[ "${EXPO_PUBLIC_SERVICE_ORIGIN:-}" = https://rig.invalid ] || { log ORIGIN_GUARD_MISSING; exit 1; }
git -C $REPO fetch -q origin agent/ios-one-native-row-probe || { log FETCH_FAILED; exit 1; }
sha=$(git -C $REPO rev-parse --verify -q "$sha^{commit}") || { log "SHA_NOT_FOUND $arm"; exit 1; }
bsha=$(git -C $REPO rev-parse --verify -q "$bsha^{commit}") || { log "SHA_NOT_FOUND $barm"; exit 1; }
git -C $REPO diff --name-only $bsha $sha > $O/$arm.vs-$barm.files
grep -vE '\.(ts|tsx|js|jsx|json|md)$' $O/$arm.vs-$barm.files | grep . && { log "NATIVE_DIFF: non-JS files differ"; exit 1; }
grep -E '(^|/)(package\.json|app\.config\.ts|app\.json)$|^patches/|/ios/|/modules/' $O/$arm.vs-$barm.files | grep . && { log "NATIVE_DIFF: config or module files differ"; exit 1; }
log "native check: $(wc -l < $O/$arm.vs-$barm.files | tr -d ' ') JS-only files differ from $barm: $(tr '\n' ' ' < $O/$arm.vs-$barm.files)"
[ -d $W ] || git -C $REPO worktree add -q --detach $W $sha || { log WT_FAILED; exit 1; }
cd $W; full=$(git rev-parse HEAD); case $full in $sha*) ;; *) log "HEAD $full != $sha"; exit 1;; esac
git status --porcelain | grep -q . && { log DIRTY_TREE; exit 1; }
echo "$full" > $O/$arm.sha; git rev-parse 'HEAD^{tree}' > $O/$arm.tree
git apply $O/rigtools/patches/opendrawn-only.patch || { log PATCH_FAILED; exit 1; }; git diff > $O/$arm.patch.diff
cmp -s $O/$arm.patch.diff $O/$barm.patch.diff && log "rig patch applied, identical diff to $barm" || log "rig patch applied (diff differs from $barm's in context only?): $(git diff --stat | tail -1)"
log "bootstrap $arm $full"; ./scripts/bootstrap.sh > $O/logs/bootstrap-$arm.log 2>&1 || { log BOOTSTRAP_FAILED; tail -20 $O/logs/bootstrap-$arm.log; exit 1; }
B=$(appof $barm); [ -d "$B" ] || { log "NO_BASE $B"; exit 1; }
A=$(appof $arm); mkdir -p "$(dirname "$A")"
s=$(date +%s); log "bundle $arm over $barm start"
( cd apps/mobile && bash scripts/simulator-bundle.sh "$B" "$A" ) > $O/logs/bundle-$arm.log 2>&1 || { log BUNDLE_FAILED; tail -20 $O/logs/bundle-$arm.log; exit 1; }
cmp -s "$B/main.jsbundle" "$A/main.jsbundle" && { log "BUNDLE_SAME_AS_BASE"; exit 1; }
echo "$arm $full bundled over $barm $bsha $(( $(date +%s) - s ))s" >> $O/build-times.txt; log "bundle $arm ok $(( $(date +%s) - s ))s"; ls -d "$A" && log BUNDLE_DONE
