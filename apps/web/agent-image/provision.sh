#!/usr/bin/env bash
set -Eeuo pipefail
umask 022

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

source "$SOURCE/provision-common.sh"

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

provision_gh() {
  install -m 0755 "$SOURCE/gh-wrapper.sh" /usr/local/bin/gh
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

provision_runner() {
  install -d -m 0755 /opt/agent/agent-runner /usr/local/share/agent-recording
  install -m 0444 "$SOURCE/agent-runner/$DEBIAN_ARCH"/* /opt/agent/agent-runner/
  install -m 0644 "$SOURCE/cursor.js" /usr/local/share/agent-recording/cursor.js
  runuser -u nobody -- cat /opt/agent/agent-runner/* /usr/local/share/agent-recording/cursor.js > /dev/null
}

provision_workspace() {
  install -d -o "$DEFAULT_USER" -g "$(id -gn "$DEFAULT_USER")" -m 0755 /workspace
}

case "${1:-}" in
  system)
    hold_service_starts
    step provision_base
    step provision_packages
    step provision_playwright
    step provision_git_credential
    step provision_agent_sudo
    step provision_workspace
    ;;
  agents)
    source "$SOURCE/provision-harnesses.sh"
    step provision_harnesses
    step provision_gh
    step provision_docker_wrapper
    step provision_runner
    ;;
  *) echo "usage: provision.sh system|agents" >&2; exit 2 ;;
esac
