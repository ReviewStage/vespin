#!/usr/bin/env bash
set -Eeuo pipefail
umask 022

readonly PLAYWRIGHT_VERSION=1.64.1
readonly CLAUDE_AGENT_SDK_VERSION=0.3.341
readonly CLAUDE_CODE_VERSION=2.1.341
readonly CODEX_VERSION=0.175.0
readonly CURSOR_SDK_VERSION=1.5.6
readonly GH_STACK_VERSION=v0.2.1
readonly GH_STACK_SHA256=ffe9d48b6342faffc3b0cb420202ff1df32e24faf32693debd7423274bbdf859
readonly NODE_VERSION=v24.23.0
readonly PNPM_VERSION=11.29.0

readonly DEFAULT_USER=ubuntu
readonly DEFAULT_HOME=/vercel
readonly AGENT_USER=agent
readonly AGENT_HOME_FOLDERS=(.codex)

SOURCE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly SOURCE
readonly PLAYWRIGHT_BROWSERS=/usr/local/lib/node_modules/playwright/node_modules/playwright-core/.local-browsers
readonly CLAUDE_BINARY=/opt/agent/claude-agent-sdk/node_modules/@anthropic-ai/claude-agent-sdk-linux-x64/claude
readonly CURSOR_PLATFORM_MANIFEST=/opt/agent/cursor-sdk/node_modules/@cursor/sdk-linux-x64/package.json
readonly SERVICE_START_POLICY=/usr/sbin/policy-rc.d

export DEBIAN_FRONTEND=noninteractive
export HOME=/root
export AGY_CLI_DISABLE_AUTO_UPDATE=true
cd /

agent_user=made
for argument in "$@"; do
  case "$argument" in
    --agent-user-at-launch) agent_user=at-launch ;;
    *) echo "provision.sh: unknown argument $argument" >&2; exit 2 ;;
  esac
done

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
  if [ -e "$SERVICE_START_POLICY" ]; then return; fi
  printf '#!/bin/sh\nexit 101\n' > "$SERVICE_START_POLICY"
  chmod 0755 "$SERVICE_START_POLICY"
  trap 'rm -f "$SERVICE_START_POLICY"' EXIT
}

apt_install() {
  apt-get update
  apt-get install -y --no-install-recommends "$@"
  rm -rf /var/lib/apt/lists/*
}

node_meets_pin() {
  command -v node > /dev/null && command -v npm > /dev/null || return 1
  local have want
  have="$(node --version)"
  have="${have#v}"
  want="${NODE_VERSION#v}"
  [ "${have%%.*}" -ge "${want%%.*}" ]
}

provision_node() {
  if node_meets_pin; then return; fi
  local work
  work="$(mktemp -d)"
  local archive="node-${NODE_VERSION}-linux-x64.tar.xz"
  curl --fail --silent --show-error --location --output "$work/$archive" "https://nodejs.org/dist/${NODE_VERSION}/${archive}"
  curl --fail --silent --show-error --location --output "$work/SHASUMS256.txt" "https://nodejs.org/dist/${NODE_VERSION}/SHASUMS256.txt"
  (cd "$work" && grep " ${archive}\$" SHASUMS256.txt | sha256sum --check --status)
  tar -xJf "$work/$archive" -C /usr/local --strip-components=1 --exclude=CHANGELOG.md --exclude=LICENSE --exclude=README.md
  rm -rf "$work"
  hash -r
  node_meets_pin
}

provision_default_user() {
  if ! id -u "$DEFAULT_USER" > /dev/null 2>&1; then
    useradd --create-home --home-dir "$DEFAULT_HOME" --shell /bin/bash "$DEFAULT_USER"
  fi
  if [ "$(getent passwd "$DEFAULT_USER" | cut -d: -f6)" != "$DEFAULT_HOME" ]; then
    install -d -o "$DEFAULT_USER" -g "$(id -gn "$DEFAULT_USER")" "$DEFAULT_HOME"
    usermod --home "$DEFAULT_HOME" "$DEFAULT_USER"
  fi
  if ! runuser -u "$DEFAULT_USER" -- sudo -n true > /dev/null 2>&1; then
    printf '%s ALL=(ALL) NOPASSWD:ALL\n' "$DEFAULT_USER" > /etc/sudoers.d/default-user
    chmod 0440 /etc/sudoers.d/default-user
    visudo -cf /etc/sudoers.d/default-user
  fi
}

provision_base() {
  apt_install ca-certificates curl git sudo xz-utils
  provision_node
  if ! command -v pnpm > /dev/null; then
    npm install --global --prefix /usr/local --no-audit --no-fund "pnpm@${PNPM_VERSION}"
    npm cache clean --force
  fi
  provision_default_user
}

provision_packages() {
  apt_install \
    python3 python3-pip python-is-python3 tmux gh \
    curl jq ripgrep unzip zstd procps bind9-dnsutils ffmpeg \
    poppler-utils libheif-examples libheif-plugin-libde265
  install -m 0644 "$SOURCE/tmux.conf" /etc/tmux.conf
  provision_docker
}

package_installed() {
  dpkg-query -W -f='${Status}' "$1" 2> /dev/null | grep -qx 'install ok installed'
}

provision_docker_ce_plugins() {
  local missing=()
  for plugin in docker-buildx-plugin docker-compose-plugin; do
    if ! package_installed "$plugin"; then missing+=("$plugin"); fi
  done
  if [ "${#missing[@]}" -gt 0 ]; then apt_install "${missing[@]}"; fi
}

provision_distribution_docker() {
  local compose=docker-compose-v2
  apt-get update
  if ! apt-cache show "$compose" > /dev/null 2>&1; then compose=docker-compose; fi
  apt_install docker.io "$compose" docker-buildx
  if [ ! -x /usr/bin/docker ]; then apt_install docker-cli; fi
}

provision_docker() {
  if package_installed docker-ce || package_installed containerd.io; then
    provision_docker_ce_plugins
  else
    provision_distribution_docker
  fi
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
  apt_install libgtk-3-0t64 xdotool openbox x11-utils wmctrl xclip dbus-daemon dbus-x11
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
  cat > /usr/local/bin/gh << 'EOF'
#!/usr/bin/env bash
token_file="${HOME:-}/.config/vespin/github-token"
if [ -z "${GH_TOKEN:-}" ] && [ -r "$token_file" ]; then
  GH_TOKEN="$(cat "$token_file")"
  export GH_TOKEN
fi
if [ "${1:-}" = stack ]; then shift; exec /usr/local/lib/gh-stack/gh-stack "$@"; fi
exec /usr/bin/gh "$@"
EOF
  chmod 0755 /usr/local/bin/gh
  local work
  work="$(mktemp -d)"
  curl --fail --silent --show-error --location --output "$work/gh-stack" \
    "https://github.com/github/gh-stack/releases/download/${GH_STACK_VERSION}/linux-amd64"
  echo "${GH_STACK_SHA256}  $work/gh-stack" | sha256sum --check --status
  install -D -m 0755 "$work/gh-stack" /usr/local/lib/gh-stack/gh-stack
  rm -rf "$work"
  runuser -u nobody -- env HOME=/tmp GH_STACK_NO_UPDATE_NOTIFIER=1 gh stack --help > /dev/null
}

provision_git_credential() {
  git config --system include.path '~/.config/vespin/github.gitconfig'
  chmod 0644 /etc/gitconfig
}

provision_docker_wrapper() {
  cat > /usr/local/bin/docker << 'EOF'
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
EOF
  chmod 0755 /usr/local/bin/docker
}

provision_agent_sudo() {
  printf '%s ALL=(ALL:ALL) NOPASSWD: ALL\n' "$AGENT_USER" > /etc/sudoers.d/agent
  chmod 0440 /etc/sudoers.d/agent
  visudo -cf /etc/sudoers.d/agent
}

provision_runner() {
  install -d -m 0755 /opt/agent/agent-runner /usr/local/share/agent-recording
  install -m 0444 "$SOURCE"/agent-runner/* /opt/agent/agent-runner/
  install -m 0644 "$SOURCE/cursor.js" /usr/local/share/agent-recording/cursor.js
  runuser -u nobody -- cat /opt/agent/agent-runner/* /usr/local/share/agent-recording/cursor.js > /dev/null
}

provision_agent_user() {
  if ! id -u "$AGENT_USER" > /dev/null 2>&1; then
    useradd --create-home --shell /bin/bash "$AGENT_USER"
  fi
  local group
  group="$(id -gn "$DEFAULT_USER")"
  usermod -aG "$group" "$AGENT_USER"
  usermod -aG docker "$AGENT_USER"
  local home="/home/$AGENT_USER"
  for folder in "${AGENT_HOME_FOLDERS[@]}"; do
    install -d -o "$AGENT_USER" -g "$group" -m 0770 "$home/$folder"
  done
  chown "$AGENT_USER:$group" "$home"
  chmod 0700 "$home"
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
if [ "$agent_user" = made ]; then step provision_agent_user; fi
step provision_workspace
