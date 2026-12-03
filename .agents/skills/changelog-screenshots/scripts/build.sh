#!/usr/bin/env bash
set -euo pipefail

commit=${1:?usage: build.sh <commit> <staging.patch>}
patch=${2:?usage: build.sh <commit> <staging.patch>}
repo=${APP_REPO:-$HOME/Developer/vespin}
worktree=${SHOTS_WORKTREE:-$HOME/Developer/changelog-shots}
here=$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)

if [[ ! -d $worktree ]]; then
    git -C "$repo" fetch --quiet origin
    git -C "$repo" worktree add --detach "$worktree" "$commit"
fi
if [[ $(git -C "$worktree" rev-parse --path-format=absolute --git-common-dir 2>/dev/null) != "$(git -C "$repo" rev-parse --path-format=absolute --git-common-dir)" ||
    $(git -C "$worktree" rev-parse --show-toplevel) == "$(git -C "$repo" rev-parse --show-toplevel)" ]]; then
    printf 'error: %s is not a throwaway worktree of %s\n' "$worktree" "$repo" >&2
    exit 1
fi
cd "$worktree"
git fetch --quiet origin
git checkout --quiet --force --detach "$commit"
git clean -fdqx -e .build
git apply "$patch"
find . -name node_modules -type d -prune -exec rm -rf {} +
pnpm install --frozen-lockfile >/tmp/release-shots-install.log 2>&1 || { tail -20 /tmp/release-shots-install.log; exit 1; }
cd apps/desktop
(APP_UPDATE_BUNDLE_BUDGET=1 pnpm build:native && APP_UPDATE_BUNDLE_BUDGET=1 pnpm build) >/tmp/release-shots-build.log 2>&1 ||
    { tail -30 /tmp/release-shots-build.log; exit 1; }
if [[ ${APP_SHOT_PATCH_DIST:-1} == 1 ]]; then
    bash "$here/patch-dist.sh"
fi
git log -1 --oneline
