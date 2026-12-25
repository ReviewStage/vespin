# run as root. prints a hash per root and git states
set -u
H=/home/agent
list(){ cd "$1" && { { find . -path './.git' -prune -o -printf '%P|%y|%m|%U:%G|%T@|%l|%n\0'; find . -path './.git*' ! -name index -printf '%P|%y|%m|%U:%G|%l\0'; } | sort -z; find . -type f -not -path '*.git*/index' -print0 | sort -z | xargs -0 sha256sum -z; } | sha256sum | cut -c1-16; }
g(){ sudo -u agent -H git -C "$1" "${@:2}"; }
for d in $H/live/repo $H/live/origin.git $H/outside /tmp/live-wt /tmp/live-misc; do echo "tree $d $(list "$d") $(find "$d" | wc -l)"; done
for d in $H/live/repo /tmp/live-wt; do
echo "git $d head=$(g $d rev-parse HEAD) status=$(g $d status --porcelain=v2 --ignored | sha256sum | cut -c1-16)/$(g $d status --porcelain | wc -l) staged=$(g $d diff --cached | sha256sum | cut -c1-16) unstaged=$(g $d diff | sha256sum | cut -c1-16) stash=$(g $d stash show -p stash@{0} | sha256sum | cut -c1-16) unpushed=$(g $d log origin/main.. --format=%H | sha256sum | cut -c1-12)/$(g $d log origin/main.. --format=%H | wc -l) fsck=$(g $d fsck --full 2>&1 | grep -vc '^dangling')"
done
echo "worktrees $(g $H/live/repo worktree list --porcelain | sha256sum | cut -c1-16)"
echo "shared $(readlink /tmp/shared)"; echo "tmpdir $(stat -c '%a %u:%g' /tmp)"
echo "sparse blocks $(stat -c %b /tmp/live-misc/sparse.bin)"
