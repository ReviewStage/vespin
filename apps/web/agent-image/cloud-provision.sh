#!/usr/bin/env bash
set -Eeuo pipefail
umask 022

readonly PLAYWRIGHT_VERSION=1.64.1
readonly CLAUDE_AGENT_SDK_VERSION=0.3.355
readonly CLAUDE_CODE_VERSION=2.1.355
readonly CODEX_VERSION=0.179.0
readonly CURSOR_SDK_VERSION=1.6.1
readonly GH_STACK_VERSION=v0.2.1
readonly GH_STACK_SHA256=ffe9d48b6342faffc3b0cb420202ff1df32e24faf32693debd7423274bbdf859
readonly NODE_VERSION=v24.23.0
readonly PNPM_VERSION=11.29.0
readonly DOCKER_APT_KEY_SHA256=1500c1f56fa9e26b9b8f42452a553675796ade0807cdce11975eb98170b3a570

readonly REQUIRED_PACKAGES=(
  python3 python3-pip python-is-python3 tmux gh
  curl jq ripgrep unzip zstd procps bind9-dnsutils ffmpeg
  poppler-utils libheif-examples
  xdotool openbox x11-utils wmctrl xclip dbus-daemon dbus-x11
  tint2 x11-xserver-utils xterm
)
readonly OPTIONAL_PACKAGES=(libheif-plugin-libde265)
readonly GTK_PACKAGES=(libgtk-3-0t64 libgtk-3-0)
readonly NODE_BUNDLED_PACKAGES=(npm corepack)
readonly DOCKER_CE_PACKAGES=(docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin)
readonly -A DOCKER_CE_PLUGINS=([docker-buildx-plugin]=docker-buildx [docker-compose-plugin]=docker-compose)
readonly DOCKER_PLUGIN_FOLDERS=(/usr/libexec/docker/cli-plugins /usr/lib/docker/cli-plugins)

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
readonly GH_STACK_FOLDER=/usr/local/lib/gh-stack
readonly SHARED_FILES=/tmp/shared
readonly STATE_FOLDER=/workspace/.agent
readonly AGY_HOME_FOLDER=.gemini/antigravity-cli
readonly AGY_SESSIONS=(conversations brain)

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

provision_host_name_resolution() {
  grep -Eq '^hosts:[^#]*[[:space:]]myhostname([[:space:]]|$)' /etc/nsswitch.conf
  getent -s hosts:myhostname hosts "$(uname -n)" > /dev/null
}

apt_locatable() {
  local policy
  policy="$(LC_ALL=C apt-cache policy "$1" 2> /dev/null)"
  grep -Eq '^[[:space:]]+Candidate: [^(]' <<< "$policy"
}

apt_candidate_major() {
  LC_ALL=C apt-cache policy "$1" 2> /dev/null | sed -nE 's/^[[:space:]]+Candidate: ([0-9]+:)?([0-9]+).*/\2/p'
}

apt_first_locatable() {
  local package
  for package in "$@"; do
    if apt_locatable "$package"; then
      echo "$package"
      return
    fi
  done
  echo "provision.sh: apt can locate none of: $*" >&2
  return 1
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
  [ "$(printf '%s\n' "$want" "$have" | sort -V | head -n 1)" = "$want" ]
}

npm_runs_under_node() {
  local npm_node empty
  npm_node="$(npm version --json | node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(0, "utf8")).node)')"
  if [ "$npm_node" != "$(node -p process.versions.node)" ]; then
    echo "provision.sh: npm runs under node $npm_node, not $(node --version)" >&2
    return 1
  fi
  empty="$(mktemp -d)"
  install -d "$empty/lib/node_modules"
  npm ls --global --depth=0 --prefix "$empty" > /dev/null
  rm -rf "$empty"
}

provision_pinned_node() {
  local work bundled
  work="$(mktemp -d)"
  local archive="node-${NODE_VERSION}-linux-x64.tar.xz"
  curl --fail --silent --show-error --location --output "$work/$archive" "https://nodejs.org/dist/${NODE_VERSION}/${archive}"
  curl --fail --silent --show-error --location --output "$work/SHASUMS256.txt" "https://nodejs.org/dist/${NODE_VERSION}/SHASUMS256.txt"
  (cd "$work" && grep " ${archive}\$" SHASUMS256.txt | sha256sum --check --status)
  for bundled in "${NODE_BUNDLED_PACKAGES[@]}"; do rm -rf "/usr/local/lib/node_modules/${bundled}"; done
  tar -xJf "$work/$archive" -C /usr/local --strip-components=1 --exclude=CHANGELOG.md --exclude=LICENSE --exclude=README.md
  rm -rf "$work"
  hash -r
  node_meets_pin
}

provision_node() {
  node_meets_pin || provision_pinned_node
  npm_runs_under_node
}

machine_user() {
  if [ -n "${SUDO_USER:-}" ] && [ "$SUDO_USER" != root ] && id -u "$SUDO_USER" > /dev/null 2>&1; then
    printf '%s' "$SUDO_USER"
  else
    printf '%s' "$DEFAULT_USER"
  fi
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
  apt_install ca-certificates curl git sudo xz-utils libnss-myhostname
  provision_host_name_resolution
  provision_node
  if ! command -v pnpm > /dev/null; then
    npm install --global --prefix /usr/local --no-audit --no-fund "pnpm@${PNPM_VERSION}"
    npm cache clean --force
  fi
  provision_default_user
}

provision_packages() {
  apt-get update
  local optional=() package
  for package in "${OPTIONAL_PACKAGES[@]}"; do
    if apt_locatable "$package"; then
      optional+=("$package")
    else
      echo "provision.sh: optional package $package is not in this machine's apt sources, skipped"
    fi
  done
  apt_install "${REQUIRED_PACKAGES[@]}" "${optional[@]}"
  install -m 0644 "$SOURCE/tmux.conf" /etc/tmux.conf
  provision_docker
}

package_installed() {
  [ "$(dpkg-query -W -f='${db:Status-Status}' "$1" 2> /dev/null)" = installed ]
}

docker_plugin_present() {
  local package="$1" folder
  if package_installed "$package"; then return; fi
  for folder in "${DOCKER_PLUGIN_FOLDERS[@]}"; do
    if [ -x "$folder/${DOCKER_CE_PLUGINS[$package]}" ]; then return; fi
  done
  return 1
}

provision_docker_ce_plugins() {
  local missing=() package
  for package in "${!DOCKER_CE_PLUGINS[@]}"; do
    if ! docker_plugin_present "$package"; then missing+=("$package"); fi
  done
  if [ "${#missing[@]}" -eq 0 ]; then return; fi
  apt-get update
  for package in "${missing[@]}"; do
    if ! apt_locatable "$package"; then
      echo "provision.sh: apt has no candidate for $package, adding Docker's apt source"
      add_docker_source
      break
    fi
  done
  apt_install "${missing[@]}"
}

distribution_compose() {
  if apt_locatable docker-compose-v2; then
    echo docker-compose-v2
  elif [ "$(apt_candidate_major docker-compose)" -ge 2 ] 2> /dev/null; then
    echo docker-compose
  fi
}

provision_distribution_docker() {
  local compose
  compose="$(distribution_compose)"
  apt_install docker.io "$compose" docker-buildx
  if [ ! -x /usr/bin/docker ]; then apt_install docker-cli; fi
}

add_docker_source() {
  local id codename
  id="$(. /etc/os-release && echo "$ID")"
  codename="$(. /etc/os-release && echo "$VERSION_CODENAME")"
  install -d -m 0755 /etc/apt/keyrings
  curl --fail --silent --show-error --location --output /etc/apt/keyrings/docker.asc \
    "https://download.docker.com/linux/${id}/gpg"
  echo "${DOCKER_APT_KEY_SHA256}  /etc/apt/keyrings/docker.asc" | sha256sum --check --status
  chmod 0644 /etc/apt/keyrings/docker.asc
  printf 'deb [arch=%s signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/%s %s stable\n' \
    "$(dpkg --print-architecture)" "$id" "$codename" > /etc/apt/sources.list.d/docker.list
}

provision_docker_repository() {
  add_docker_source
  apt_install "${DOCKER_CE_PACKAGES[@]}"
}

provision_docker() {
  if package_installed docker-ce || package_installed containerd.io; then
    provision_docker_ce_plugins
  else
    apt-get update
    if apt_locatable docker-buildx && [ -n "$(distribution_compose)" ]; then
      provision_distribution_docker
    else
      provision_docker_repository
    fi
  fi
  /usr/bin/docker buildx version > /dev/null
  /usr/bin/docker compose version > /dev/null
  usermod -aG docker "$DEFAULT_USER"
  usermod -aG docker "$(machine_user)"
  install -d -m 0755 /etc/docker
  printf '{\n  "data-root": "/workspace/.agent/docker"\n}\n' > /etc/docker/daemon.json
  chmod 0644 /etc/docker/daemon.json
}

provision_playwright() {
  npm install --global --prefix /usr/local --no-audit --no-fund "playwright@${PLAYWRIGHT_VERSION}"
  PLAYWRIGHT_BROWSERS_PATH=0 playwright install --with-deps chromium
  apt-get update
  local gtk
  gtk="$(apt_first_locatable "${GTK_PACKAGES[@]}")"
  apt_install "$gtk"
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

gh_stack_registered() {
  local home="$1" owner="$2"
  local extensions="$home/.local/share/gh/extensions"
  install -d -o "$owner" -g "$(id -gn "$owner")" "$home/.local" "$home/.local/share" "$home/.local/share/gh" "$extensions"
  ln -sfn "$GH_STACK_FOLDER" "$extensions/gh-stack"
  chown -h "$owner:$(id -gn "$owner")" "$extensions/gh-stack"
}

provision_gh() {
  cat > /usr/local/bin/gh << 'EOF'
#!/usr/bin/env bash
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
exec /usr/bin/gh "$@"
EOF
  chmod 0755 /usr/local/bin/gh
  local work
  work="$(mktemp -d)"
  curl --fail --silent --show-error --location --output "$work/gh-stack" \
    "https://github.com/github/gh-stack/releases/download/${GH_STACK_VERSION}/linux-amd64"
  echo "${GH_STACK_SHA256}  $work/gh-stack" | sha256sum --check --status
  install -D -m 0755 "$work/gh-stack" "$GH_STACK_FOLDER/gh-stack"
  rm -rf "$work"
  install -d -m 0755 /etc/skel/.local /etc/skel/.local/share /etc/skel/.local/share/gh /etc/skel/.local/share/gh/extensions
  ln -sfn "$GH_STACK_FOLDER" /etc/skel/.local/share/gh/extensions/gh-stack
  local user
  for user in "$DEFAULT_USER" "$(machine_user)"; do
    gh_stack_registered "$(getent passwd "$user" | cut -d: -f6)" "$user"
  done
  runuser -u "$DEFAULT_USER" -- env HOME="$DEFAULT_HOME" GH_STACK_NO_UPDATE_NOTIFIER=1 gh stack --help > /dev/null
}

provision_docker_wrapper() {
  cat > /usr/local/bin/docker << 'EOF'
#!/usr/bin/env bash
case "${DOCKER_HOST:-}" in "" | unix:///var/run/docker.sock | unix:///run/docker.sock) local_host=1 ;; *) local_host= ;; esac
case "${DOCKER_CONTEXT:-}" in "" | default) local_context=1 ;; *) local_context= ;; esac
if [ -n "$local_host" ] && [ -n "$local_context" ]; then
  if ! pgrep -x dockerd > /dev/null; then
    [ -d /workspace/.agent ] || sudo -n install -d -o "$(stat -L -c %u /workspace)" -g "$(stat -L -c %g /workspace)" -m 0775 /workspace/.agent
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

link_onto_data() {
  local path="$1" target="$2" owner="$3" group="$4" mode="$5"
  install -d -o "$owner" -g "$group" -m "$mode" "$target"
  if [ -L "$path" ]; then
    ln -sfn "$target" "$path"
    return
  fi
  if [ -d "$path" ]; then
    cp -a "$path/." "$target/"
    rm -rf -- "$path"
    install -d -o "$owner" -g "$group" -m "$mode" "$target"
  fi
  ln -s "$target" "$path"
}

provision_agent_user() {
  if ! id -u "$AGENT_USER" > /dev/null 2>&1; then
    useradd --create-home --shell /bin/bash "$AGENT_USER"
  fi
  local group home="/home/$AGENT_USER"
  group="$(id -gn "$DEFAULT_USER")"
  if mountpoint -q /data; then
    link_onto_data "$home" "/data/$AGENT_USER-home" "$AGENT_USER" "$group" 0700
  fi
  gh_stack_registered "$home" "$AGENT_USER"
  usermod -aG "$group" "$AGENT_USER"
  usermod -aG "$(id -gn "$(machine_user)")" "$AGENT_USER"
  usermod -aG docker "$AGENT_USER"
  for folder in "${AGENT_HOME_FOLDERS[@]}"; do
    install -d -o "$AGENT_USER" -g "$group" -m 0770 "$home/$folder"
  done
  chown "$AGENT_USER:$group" "$home/"
  chmod 0700 "$home/"
}

provision_agent_layout() {
  local home="/home/$AGENT_USER" cache folder browser
  rm -rf -- "$SHARED_FILES"
  ln -s "$STATE_FOLDER/shared" "$SHARED_FILES"
  install -d -o "$AGENT_USER" -g "$AGENT_USER" -m 0700 "$home/$(dirname "$AGY_HOME_FOLDER")" "$home/$AGY_HOME_FOLDER"
  for folder in "${AGY_SESSIONS[@]}"; do
    rm -rf -- "${home:?}/$AGY_HOME_FOLDER/$folder"
    ln -s "$STATE_FOLDER/agy/$folder" "$home/$AGY_HOME_FOLDER/$folder"
    chown -h "$AGENT_USER:$AGENT_USER" "$home/$AGY_HOME_FOLDER/$folder"
  done
  cache="$home/.cache/ms-playwright"
  install -d -o "$AGENT_USER" -g "$AGENT_USER" -m 0755 "$home/.cache" "$cache"
  for browser in "$PLAYWRIGHT_BROWSERS"/*; do
    ln -sfn "$browser" "$cache/$(basename "$browser")"
    chown -h "$AGENT_USER:$AGENT_USER" "$cache/$(basename "$browser")"
  done
}

provision_git_system_config() {
  git config --system --get-all safe.directory 2> /dev/null | grep -Fxq '*' || git config --system --add safe.directory '*'
  chmod 0644 /etc/gitconfig
  runuser -u nobody -- env HOME=/tmp git config --system --get-all safe.directory > /dev/null
}

provision_workspace() {
  local owner group
  owner="$(machine_user)"
  group="$(id -gn "$owner")"
  if mountpoint -q /data; then
    link_onto_data /workspace /data/workspace "$owner" "$group" 0755
  else
    install -d -o "$owner" -g "$group" -m 0755 /workspace
  fi
}

hold_service_starts
step provision_base
step provision_packages
step provision_playwright
step provision_harnesses
step provision_gh
step provision_docker_wrapper
step provision_agent_sudo
step provision_runner
step provision_git_system_config
if [ "$agent_user" = made ]; then
  step provision_agent_user
  step provision_agent_layout
fi
step provision_workspace
