#!/usr/bin/env bash
set -Eeuo pipefail
umask 022

readonly PLAYWRIGHT_VERSION=1.64.1
readonly CLAUDE_AGENT_SDK_VERSION=0.3.354
readonly CLAUDE_CODE_VERSION=2.1.354
readonly CODEX_VERSION=0.178.0
readonly CURSOR_SDK_VERSION=1.6.1
readonly GH_STACK_VERSION=v0.2.1
readonly -A GH_STACK_SHA256=(
  [amd64]=ffe9d48b6342faffc3b0cb420202ff1df32e24faf32693debd7423274bbdf859
  [arm64]=25ec261a391261a1462d38f85c230b0e0b14ae3547926130996541f62f25f78b
)
readonly PNPM_VERSION=11.29.0

readonly REQUIRED_PACKAGES=(
  python3 python3-pip python-is-python3 tmux gh
  curl jq ripgrep unzip zstd procps bind9-dnsutils ffmpeg
  poppler-utils libheif-examples libheif-plugin-libde265
  docker.io docker-cli docker-compose docker-buildx libgtk-3-0t64
  xdotool openbox x11-utils wmctrl xclip dbus-daemon dbus-x11
  tint2 x11-xserver-utils xterm
)

readonly DEFAULT_USER=ubuntu
readonly DEFAULT_HOME=/vercel
readonly AGENT_USER=agent

case "$(uname -m)" in
  x86_64) readonly NODE_ARCH=x64 DEBIAN_ARCH=amd64 ;;
  aarch64) readonly NODE_ARCH=arm64 DEBIAN_ARCH=arm64 ;;
  *) echo "provision.sh: no pins for $(uname -m)" >&2; exit 2 ;;
esac

SOURCE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly SOURCE
readonly PLAYWRIGHT_BROWSERS=/usr/local/lib/node_modules/playwright/node_modules/playwright-core/.local-browsers
readonly CLAUDE_BINARY=/opt/agent/claude-agent-sdk/node_modules/@anthropic-ai/claude-agent-sdk-linux-${NODE_ARCH}/claude
readonly CURSOR_PLATFORM_MANIFEST=/opt/agent/cursor-sdk/node_modules/@cursor/sdk-linux-${NODE_ARCH}/package.json
readonly SERVICE_START_POLICY=/usr/sbin/policy-rc.d

export DEBIAN_FRONTEND=noninteractive
export HOME=/root
export AGY_CLI_DISABLE_AUTO_UPDATE=true
cd /

step() {
  echo "== step: $1"
  "$1"
}

failure_said() {
  local code=$?
  echo "provision.sh: line ${BASH_LINENO[0]}: '${BASH_COMMAND}' exited ${code}" >&2
  df -h / /tmp >&2 || true
}

trap failure_said ERR

hold_service_starts() {
  printf '#!/bin/sh\nexit 101\n' > "$SERVICE_START_POLICY"
  chmod 0755 "$SERVICE_START_POLICY"
  trap 'rm -f "$SERVICE_START_POLICY"' EXIT
}

apt_install() {
  apt-get update
  apt-get install -y --no-install-recommends "$@"
  rm -rf /var/lib/apt/lists/*
}

npm_runs_under_node() {
  local npm_node
  npm_node="$(npm version --json | node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(0, "utf8")).node)')"
  if [ "$npm_node" != "$(node -p process.versions.node)" ]; then
    echo "provision.sh: npm runs under node $npm_node, not $(node --version)" >&2
    return 1
  fi
}

provision_default_user() {
  useradd --create-home --home-dir "$DEFAULT_HOME" --shell /bin/bash "$DEFAULT_USER"
  printf '%s ALL=(ALL) NOPASSWD:ALL\n' "$DEFAULT_USER" > /etc/sudoers.d/default-user
  chmod 0440 /etc/sudoers.d/default-user
  visudo -cf /etc/sudoers.d/default-user
}

provision_base() {
  apt_install ca-certificates curl git sudo
  npm_runs_under_node
  npm install --global --prefix /usr/local --no-audit --no-fund "pnpm@${PNPM_VERSION}"
  npm cache clean --force
  provision_default_user
}

provision_packages() {
  apt_install "${REQUIRED_PACKAGES[@]}"
  install -m 0644 "$SOURCE/tmux.conf" /etc/tmux.conf
  /usr/bin/docker buildx version > /dev/null
  /usr/bin/docker compose version > /dev/null
  usermod -aG docker "$DEFAULT_USER"
  install -d -m 0755 /etc/docker
  printf '{\n  "data-root": "/workspace/.agent/docker"\n}\n' > /etc/docker/daemon.json
  chmod 0644 /etc/docker/daemon.json
}

provision_playwright() {
  npm install --global --prefix /usr/local --no-audit --no-fund "playwright@${PLAYWRIGHT_VERSION}"
  PLAYWRIGHT_BROWSERS_PATH=0 playwright install --with-deps chromium
  rm -rf /var/lib/apt/lists/*
  chmod -R a+rX "$PLAYWRIGHT_BROWSERS"
  ls -d "$PLAYWRIGHT_BROWSERS"/chromium-*
  npm cache clean --force
}

provision_harnesses() {
  install -d -m 0755 /opt /opt/agent
  npm install --prefix /opt/agent/claude-agent-sdk --no-audit --no-fund --save-exact \
    "@anthropic-ai/claude-agent-sdk@${CLAUDE_AGENT_SDK_VERSION}"
  ln -sfn "$CLAUDE_BINARY" /usr/local/bin/claude
  claude --version | grep -q "^${CLAUDE_CODE_VERSION} "
  npm install --global --prefix /opt/agent/codex --no-audit --no-fund "@openai/codex@${CODEX_VERSION}"
  ln -sfn /opt/agent/codex/bin/codex /usr/local/bin/codex
  codex --version | grep -Fxq "codex-cli ${CODEX_VERSION}"
  npm install --prefix /opt/agent/cursor-sdk --no-audit --no-fund --save-exact \
    "@cursor/sdk@${CURSOR_SDK_VERSION}"
  node -p "require('$CURSOR_PLATFORM_MANIFEST').version" | grep -Fxq "$CURSOR_SDK_VERSION"
  sh "$SOURCE/agy-install.sh"
  test -x "$(readlink -f /usr/local/bin/agy)"
  npm cache clean --force
}

provision_gh() {
  cat > /usr/local/bin/gh << 'WRAPPER'
#!/usr/bin/env bash
token_file="${HOME:-}/.config/vespin/github-token"
if [ -z "${GH_TOKEN:-}" ] && [ -z "${GITHUB_TOKEN:-}" ] && [ -n "${VESPIN_GIT_CREDENTIAL_URL:-}" ] && [ -n "${VESPIN_GIT_CREDENTIAL_TOKEN:-}" ]; then
  ask=$'protocol=https\nhost=github.com\n'
  if remote="$(git config --get remote.origin.url 2>/dev/null)"; then
    case "$remote" in
      https://github.com/*)
        repo_path="${remote#https://github.com/}"
        repo_path="${repo_path%/}"
        repo_path="${repo_path%.git}.git"
        ask="${ask}path=${repo_path}"$'\n'
        ;;
    esac
  fi
  token="${VESPIN_GIT_CREDENTIAL_TOKEN//\\/\\\\}"
  token="${token//\"/\\\"}"
  token="${token//$'\n'/}"
  token="${token//$'\r'/}"
  if answer="$(printf 'header = "Authorization: Bearer %s"\n' "$token" | curl -q --fail --silent --max-time 10 -X POST --data-raw "$ask" -K - "$VESPIN_GIT_CREDENTIAL_URL")"; then
    while IFS= read -r line || [ -n "$line" ]; do
      case "$line" in
        password=*)
          pw="${line#password=}"
          if [ -n "$pw" ]; then
            GH_TOKEN="$pw"
            export GH_TOKEN
          fi
          break
          ;;
      esac
    done <<< "$answer"
  fi
elif [ -z "${GH_TOKEN:-}" ] && [ -r "$token_file" ]; then
  GH_TOKEN="$(cat "$token_file")"
  export GH_TOKEN
fi
if [ -n "${GH_TOKEN:-}${GITHUB_TOKEN:-}" ] && [ "${GIT_CONFIG_COUNT:-0}" -gt 0 ] 2>/dev/null; then
  shopt -s nocasematch
  kept=0
  dropped=""
  for ((at = 0; at < GIT_CONFIG_COUNT; at++)); do
    key_name="GIT_CONFIG_KEY_$at"
    value_name="GIT_CONFIG_VALUE_$at"
    key="${!key_name-}"
    value="${!value_name-}"
    unset "$key_name" "$value_name"
    if [[ "$key" == url.*.insteadof ]] && [[ "$value" == https://github.com || "$value" == https://github.com/ ]]; then
      dropped=1
      continue
    fi
    export "GIT_CONFIG_KEY_$kept=$key" "GIT_CONFIG_VALUE_$kept=$value"
    kept=$((kept + 1))
  done
  shopt -u nocasematch
  if [ -n "${dropped:-}" ] && [ -n "${repo_path:-}" ]; then
    for scope in "https://github.com/${repo_path}" "https://github.com/${repo_path%.git}"; do
      export "GIT_CONFIG_KEY_$kept=credential.$scope.helper" "GIT_CONFIG_VALUE_$kept="
      kept=$((kept + 1))
      export "GIT_CONFIG_KEY_$kept=credential.$scope.helper" "GIT_CONFIG_VALUE_$kept=!gh auth git-credential"
      kept=$((kept + 1))
    done
  fi
  export GIT_CONFIG_COUNT="$kept"
fi
if [ "${1:-}" = stack ]; then shift; exec /usr/local/lib/gh-stack/gh-stack "$@"; fi
exec /usr/bin/gh "$@"
WRAPPER
  chmod 0755 /usr/local/bin/gh
  local work
  work="$(mktemp -d)"
  curl --fail --silent --show-error --location --output "$work/gh-stack" \
    "https://github.com/github/gh-stack/releases/download/${GH_STACK_VERSION}/linux-${DEBIAN_ARCH}"
  echo "${GH_STACK_SHA256[$DEBIAN_ARCH]}  $work/gh-stack" | sha256sum --check --status
  install -D -m 0755 "$work/gh-stack" /usr/local/lib/gh-stack/gh-stack
  rm -rf "$work"
  runuser -u nobody -- env HOME=/tmp GH_STACK_NO_UPDATE_NOTIFIER=1 gh stack --help > /dev/null
}

provision_git_credential() {
  git config --system include.path '~/.config/vespin/github.gitconfig'
  chmod 0644 /etc/gitconfig
}

provision_docker_wrapper() {
  cat > /usr/local/bin/docker << 'WRAPPER'
#!/usr/bin/env bash
case "${DOCKER_HOST:-}" in "" | unix:///var/run/docker.sock | unix:///run/docker.sock) local_host=1 ;; *) local_host= ;; esac
case "${DOCKER_CONTEXT:-}" in "" | default) local_context=1 ;; *) local_context= ;; esac
if [ -n "$local_host" ] && [ -n "$local_context" ]; then
  if ! pgrep -x dockerd > /dev/null; then
    [ -d /workspace/.agent ] || sudo -n install -d -o "$(stat -c %u /workspace)" -g "$(stat -c %g /workspace)" -m 0775 /workspace/.agent
    sudo -n sh -c 'setsid -f dockerd >> /var/log/dockerd.log 2>&1 < /dev/null'
  fi
  if ! timeout 30 sh -c 'until /usr/bin/docker info > /dev/null 2>&1; do sleep 0.2; done'; then
    echo "docker: the daemon did not answer; its log is /var/log/dockerd.log" >&2
  fi
fi
exec /usr/bin/docker "$@"
WRAPPER
  chmod 0755 /usr/local/bin/docker
}

provision_agent_sudo() {
  printf '%s ALL=(ALL:ALL) NOPASSWD: ALL\n' "$AGENT_USER" > /etc/sudoers.d/agent
  chmod 0440 /etc/sudoers.d/agent
  visudo -cf /etc/sudoers.d/agent
}

provision_runner() {
  install -d -m 0755 /opt/agent/agent-runner /usr/local/share/agent-recording
  install -m 0444 "$SOURCE/agent-runner/$DEBIAN_ARCH"/* /opt/agent/agent-runner/
  install -m 0644 "$SOURCE/cursor.js" /usr/local/share/agent-recording/cursor.js
  runuser -u nobody -- cat /opt/agent/agent-runner/* /usr/local/share/agent-recording/cursor.js > /dev/null
}

provision_workspace() {
  install -d -o "$DEFAULT_USER" -g "$(id -gn "$DEFAULT_USER")" -m 0755 /workspace
}

hold_service_starts
step provision_base
step provision_packages
step provision_playwright
step provision_harnesses
step provision_gh
step provision_git_credential
step provision_docker_wrapper
step provision_agent_sudo
step provision_runner
step provision_workspace
