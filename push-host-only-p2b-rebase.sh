#!/usr/bin/env bash
set -euo pipefail

readonly REMOTE="${1:-origin}"
readonly REPOSITORY_PATTERN='[:/]ReviewStage/vespin(\.git)?/?$'
readonly BRANCH="agent/host-only-p02b-check-tools"
readonly OLD_HEAD="aacb5f54f2d3c49448d083d7b3f4885260c195b8"
readonly P1_HEAD="38c4800390"
readonly P1_SQUASH="1083a8255bb614394292df55b9fbff643f4eaa22"
readonly CI_FILE=".github/workflows/ci.yml"
readonly TOOLS_FILE="apps/web/agent-image/check-tools.sh"
readonly MAIN_PIN="8aeabfbc361189c33dd554b33b33764d682dc6cc"
readonly MAIN_CI_BLOB="1b5359b722c1da9732fd26a23f2b76d7ea4d77dc"
readonly CI_BLOB="e6e82716dc83a9e69a04e90136496cc66a684b63"
readonly TOOLS_BLOB="6463ba6a215231ccb78b5d3077654a6570fa465f"
readonly COMMIT_COUNT=3

die() {
  echo "push-host-only-p2b-rebase: $*" >&2
  exit 1
}

refuse() {
  echo "push-host-only-p2b-rebase: $*; nothing was pushed" >&2
  echo "Fetch first with: git fetch $REMOTE main $BRANCH" >&2
  exit 1
}

quiet_git() {
  git -c core.hooksPath=/dev/null -c advice.detachedHead=false "$@"
}

work=""
cleanup() {
  if [ -n "$work" ]; then
    quiet_git -C "$work" rebase --abort > /dev/null 2>&1 || true
    quiet_git worktree remove --force "$work" > /dev/null 2>&1 || true
  fi
}
trap cleanup EXIT

git rev-parse --show-toplevel > /dev/null 2>&1 || die "run this inside a clone of ReviewStage/vespin"
url=$(git remote get-url "$REMOTE") || die "no remote named $REMOTE"
[[ "$url" =~ $REPOSITORY_PATTERN ]] || die "$REMOTE is $url, not ReviewStage/vespin"

git cat-file -e "$OLD_HEAD^{commit}" 2> /dev/null || refuse "this clone lacks $OLD_HEAD, #13775's head"
git merge-base --is-ancestor "$P1_HEAD" "$OLD_HEAD" || refuse "$P1_HEAD is not under $OLD_HEAD"

base=$(git rev-parse --verify --quiet "refs/remotes/$REMOTE/main") || refuse "no $REMOTE/main here"
git merge-base --is-ancestor "$P1_SQUASH" "$base" || refuse "$REMOTE/main ($base) predates #13774's merge $P1_SQUASH"
main_ci=$(git rev-parse "$base:$CI_FILE")
[ "$main_ci" = "$MAIN_CI_BLOB" ] \
  || refuse "$CI_FILE on $REMOTE/main ($base) is blob $main_ci, not $MAIN_CI_BLOB as on ${MAIN_PIN:0:10}; main's $CI_FILE has moved, so the pins no longer hold and this script needs replacing, not rerunning"
echo "Rebasing #13775's own commits from ${OLD_HEAD:0:10} onto $REMOTE/main ${base:0:10}"

work=$(mktemp -d "${TMPDIR:-/tmp}/push-host-only-p2b-rebase.XXXXXX")
rmdir "$work"
quiet_git worktree add --quiet --detach "$work" "$OLD_HEAD"
quiet_git -C "$work" rebase --quiet --onto "$base" "$P1_HEAD" \
  || refuse "the rebase onto $REMOTE/main stopped on a conflict"
new_head=$(git -C "$work" rev-parse HEAD)

count=$(git rev-list --count "$base..$new_head")
[ "$count" = "$COMMIT_COUNT" ] || refuse "the result has $count commits on $REMOTE/main, not $COMMIT_COUNT"
changed=$(git diff --name-only "$base" "$new_head" | sort | tr '\n' ' ')
[ "$changed" = "$CI_FILE $TOOLS_FILE " ] \
  || refuse "the result changes $changed, not only $CI_FILE and $TOOLS_FILE"
blob=$(git rev-parse "$new_head:$CI_FILE")
[ "$blob" = "$CI_BLOB" ] || refuse "$CI_FILE is blob $blob, not the pinned $CI_BLOB"
blob=$(git rev-parse "$new_head:$TOOLS_FILE")
[ "$blob" = "$TOOLS_BLOB" ] || refuse "$TOOLS_FILE is blob $blob, not the pinned $TOOLS_BLOB"

echo
echo "== $BRANCH: ${OLD_HEAD:0:10} -> ${new_head:0:10}, on $REMOTE/main ${base:0:10}"
git log --format='   %h %s' "$base..$new_head"
echo
git diff --stat "$base" "$new_head"
echo
git --no-pager diff "$base" "$new_head" -- "$CI_FILE"
echo
echo "Against $REMOTE/main the branch changes only $CI_FILE and $TOOLS_FILE, both at their pinned blobs."
printf 'Push %s to %s on %s? [y/N] ' "${new_head:0:10}" "$BRANCH" "$REMOTE"
read -r answer || answer=""
[[ "$answer" =~ ^[Yy]$ ]] || die "nothing pushed"

quiet_git push --atomic --no-verify "--force-with-lease=refs/heads/$BRANCH:$OLD_HEAD" "$REMOTE" "$new_head:refs/heads/$BRANCH" \
  || refuse "the push was refused, most likely because $BRANCH on $REMOTE is no longer ${OLD_HEAD:0:10}"

echo
echo "Pushed: $BRANCH $new_head"
echo "Next: #13775 no longer conflicts with main, so CI runs on it. On \"Agent image (host, amd64)\" and"
echo "\"Agent image (host, arm64)\", the new step prints the runner's kernel.apparmor_restrict_unprivileged_userns"
echo "value and sets it to 0, and the tool check then runs all 35 checks."
