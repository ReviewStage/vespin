#!/usr/bin/env bash

readonly PLAYWRIGHT_VERSION=1.64.1

provision_docker_wrapper() {
  install -m 0755 "$SOURCE/docker-wrapper.sh" /usr/local/bin/docker
}

provision_agent_sudo() {
  printf '%s ALL=(ALL:ALL) NOPASSWD: ALL\n' "$AGENT_USER" > /etc/sudoers.d/agent
  chmod 0440 /etc/sudoers.d/agent
  visudo -cf /etc/sudoers.d/agent
}
