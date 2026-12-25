# run as root: plant /dev/shm/marker in every credential path of both homes and in our own /tmp names
set -eu
m=$(cat /dev/shm/marker); dh="$1"
for h in "$dh" /home/agent; do o=$(stat -Lc %U:%G "$h"); for f in .config/vespin/git-credential-token .config/vespin/gh-login .config/vespin/github-token .config/vespin/github.gitconfig .config/gh/hosts.yml; do
mkdir -p "$(dirname "$h/$f")"; if [ "$f" = .config/gh/hosts.yml ]; then printf 'github.com:\n    oauth_token: %s\n    user: t\n' "$m" > "$h/$f"; else echo "$m" > "$h/$f"; fi; done; chown -R "$o" "$h/.config"; done
for f in .vespin-boot-live vespin-home-live vespin-setup vespin-copies vespin-copies-staged agent-installed-skills computesdk-egress; do mkdir -p /tmp/$f; echo "$m" > /tmp/$f/live; done
echo "$m" > /tmp/.vespin-files-live
grep -rlF -- "$m" "$dh" /home/agent /tmp | sort -u | wc -l
