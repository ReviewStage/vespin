#!/usr/bin/env bash

readonly PLAYWRIGHT_VERSION=1.64.1
readonly CLAUDE_AGENT_SDK_VERSION=0.3.357
readonly CLAUDE_CODE_VERSION=2.1.357
readonly CODEX_VERSION=0.179.0
readonly CURSOR_SDK_VERSION=1.7.0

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

provision_docker_wrapper() {
  install -m 0755 "$SOURCE/docker-wrapper.sh" /usr/local/bin/docker
}

provision_agent_sudo() {
  printf '%s ALL=(ALL:ALL) NOPASSWD: ALL\n' "$AGENT_USER" > /etc/sudoers.d/agent
  chmod 0440 /etc/sudoers.d/agent
  visudo -cf /etc/sudoers.d/agent
}
