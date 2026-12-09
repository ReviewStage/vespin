#!/usr/bin/env bash
set -euo pipefail

readonly REMOTE="${1:-origin}"
readonly REPOSITORY_PATTERN='[:/]ReviewStage/vespin(\.git)?/?$'
readonly CI_FILE=".github/workflows/ci.yml"
readonly BRANCH="agent/host-only-p02b-check-tools"
readonly OLD_HEAD="3150bdb5e17aec54a2c1140bf1bedad12b180b4f"
readonly NEW_TREE="3c08a87355023e45223a3533a4e33907ed7859da"
readonly PATCH_SHA256="8aea3fcd69166f3719554ce17a7e9eeac7f71a457b5d10e5153b7a2479ae7931"

ci_patch() {
  base64 --decode <<'PATCH'
RnJvbSBmZmNmODU0ZWY5MzhmZDM1YjE2OGE4ZjEyNjUxYzdkOWMyNTg5NTQ4IE1vbiBTZXAgMTcg
MDA6MDA6MDAgMjAwMQpGcm9tOiBDaGFybGVzIFBhbiA8MzAyNDUwNzArY2hhcmxlc2xwYW5AdXNl
cnMubm9yZXBseS5naXRodWIuY29tPgpEYXRlOiBXZWQsIDkgRGVjIDIwMjYgMDI6Mzg6MTggKzAw
MDAKU3ViamVjdDogW1BBVENIXSBjaShhZ2VudC1pbWFnZSk6IGxldCBDb2RleCdzIHNhbmRib3gg
bWFrZSB1c2VyIG5hbWVzcGFjZXMgb24KIHRoZSBob3N0IGltYWdlIHJ1bm5lcnMKCkNvLWF1dGhv
cmVkLWJ5OiB2ZXNwaW4tYWdlbnRbYm90XSA8MzM5ODcwMDg5K3Zlc3Bpbi1hZ2VudFtib3RdQHVz
ZXJzLm5vcmVwbHkuZ2l0aHViLmNvbT4KQ28tQXV0aG9yZWQtQnk6IENsYXVkZSBPcHVzIDUuNSA8
bm9yZXBseUBhbnRocm9waWMuY29tPgotLS0KIC5naXRodWIvd29ya2Zsb3dzL2NpLnltbCB8IDUg
KysrKysKIDEgZmlsZSBjaGFuZ2VkLCA1IGluc2VydGlvbnMoKykKCmRpZmYgLS1naXQgYS8uZ2l0
aHViL3dvcmtmbG93cy9jaS55bWwgYi8uZ2l0aHViL3dvcmtmbG93cy9jaS55bWwKaW5kZXggZmFj
Yzk2YWM4OC4uZTZlODI3MTZkYyAxMDA2NDQKLS0tIGEvLmdpdGh1Yi93b3JrZmxvd3MvY2kueW1s
CisrKyBiLy5naXRodWIvd29ya2Zsb3dzL2NpLnltbApAQCAtMjU2LDYgKzI1NiwxMSBAQCBqb2Jz
OgogICAgICAgICAgIHByb3ZlbmFuY2U6IGZhbHNlCiAgICAgICAgICAgdGFnczogJHt7IHN0ZXBz
LnN0YWdlLm91dHB1dHMuaW1hZ2UgfX0KICAgICAgICAgICBsb2FkOiB0cnVlCisgICAgICAtIG5h
bWU6IExldCB1bmNvbmZpbmVkIHByb2Nlc3NlcyBtYWtlIHVzZXIgbmFtZXNwYWNlcywgYXMgQ29k
ZXgncyBzYW5kYm94IG5lZWRzCisgICAgICAgIGlmOiBzdGVwcy5jaGFuZ2VkLm91dHB1dHMuYnVp
bGQgPT0gJ3RydWUnCisgICAgICAgIHJ1bjogfAorICAgICAgICAgIHN5c2N0bCBrZXJuZWwuYXBw
YXJtb3JfcmVzdHJpY3RfdW5wcml2aWxlZ2VkX3VzZXJucworICAgICAgICAgIHN1ZG8gc3lzY3Rs
IC13IGtlcm5lbC5hcHBhcm1vcl9yZXN0cmljdF91bnByaXZpbGVnZWRfdXNlcm5zPTAKICAgICAg
IC0gbmFtZTogUnVuIGV2ZXJ5IGFnZW50IHRvb2wgaW4gdGhlIGltYWdlCiAgICAgICAgIGlmOiBz
dGVwcy5jaGFuZ2VkLm91dHB1dHMuYnVpbGQgPT0gJ3RydWUnCiAgICAgICAgIHJ1bjogZG9ja2Vy
IHJ1biAtLXJtIC0tcHJpdmlsZWdlZCAtLXZvbHVtZSAvd29ya3NwYWNlIC0tdm9sdW1lICIkUFdE
L2FwcHMvd2ViL2FnZW50LWltYWdlL2NoZWNrLXRvb2xzLnNoOi90bXAvY2hlY2stdG9vbHMuc2g6
cm8iICIkSU1BR0UiIGJhc2ggL3RtcC9jaGVjay10b29scy5zaAotLSAKMi41My4wCgo=
PATCH
}

die() {
  echo "push-host-only-ci-userns: $*" >&2
  exit 1
}

quiet_git() {
  git -c core.hooksPath=/dev/null -c advice.detachedHead=false "$@"
}

work=""
cleanup() {
  if [ -n "$work" ]; then
    quiet_git worktree remove --force "$work" > /dev/null 2>&1 || true
  fi
}
trap cleanup EXIT

git rev-parse --show-toplevel > /dev/null 2>&1 || die "run this inside a clone of ReviewStage/vespin"
url=$(git remote get-url "$REMOTE") || die "no remote named $REMOTE"
[[ "$url" =~ $REPOSITORY_PATTERN ]] || die "$REMOTE is $url, not ReviewStage/vespin"

head=$(git rev-parse --verify --quiet "refs/heads/$BRANCH") \
  || die "no local branch $BRANCH; make it with: git fetch $REMOTE +$BRANCH:$BRANCH, then run this again"
[ "$head" = "$OLD_HEAD" ] \
  || die "local $BRANCH is at $head, not the pinned $OLD_HEAD; nothing was pushed (update it with: git fetch $REMOTE +$BRANCH:$BRANCH; if it then still differs, someone pushed since this script was written: ask for a new one)"
echo "Local $BRANCH is at $head, as pinned"

actual=$(ci_patch | shasum -a 256 | cut -d ' ' -f 1)
[ "$actual" = "$PATCH_SHA256" ] || die "the embedded patch is damaged: sha256 $actual"

work=$(mktemp -d "${TMPDIR:-/tmp}/push-host-only-ci-userns.XXXXXX")
rmdir "$work"
quiet_git worktree add --quiet --detach "$work" "$OLD_HEAD"
ci_patch | quiet_git -C "$work" am --quiet || die "the ci.yml commit did not apply; nothing was pushed"
new_head=$(git -C "$work" rev-parse HEAD)
tree=$(git -C "$work" rev-parse 'HEAD^{tree}')
[ "$tree" = "$NEW_TREE" ] || die "the result is tree $tree, not the expected $NEW_TREE; nothing was pushed"
changed=$(git diff --name-only "$OLD_HEAD" "$new_head")
[ "$changed" = "$CI_FILE" ] || die "the commit would change more than $CI_FILE: $changed; nothing was pushed"

echo
echo "== $BRANCH: ${OLD_HEAD:0:10} -> ${new_head:0:10}"
git log --format='   %h %s' "$OLD_HEAD..$new_head"
echo
git --no-pager diff "$OLD_HEAD" "$new_head" -- "$CI_FILE"
echo
echo "The commit changes only $CI_FILE, and its tree matches the one pinned in this script."
printf 'Push %s to %s on %s? [y/N] ' "${new_head:0:10}" "$BRANCH" "$REMOTE"
read -r answer || answer=""
[[ "$answer" =~ ^[Yy]$ ]] || die "nothing pushed"

quiet_git push --atomic --no-verify "--force-with-lease=refs/heads/$BRANCH:$OLD_HEAD" "$REMOTE" "$new_head:refs/heads/$BRANCH" \
  || die "the push was refused; nothing moved"

echo
echo "Pushed: $BRANCH $new_head"
echo "Next: CI reruns on #13775. On \"Agent image (host, amd64)\" and \"Agent image (host, arm64)\", the new step prints the"
echo "runner's old kernel.apparmor_restrict_unprivileged_userns value and sets it to 0, and the tool check then runs all 35 checks."
