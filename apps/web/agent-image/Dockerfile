# syntax=docker/dockerfile:1
#
# Dockerfile -- the image every cloud agent's sandbox boots from, as a Vercel Sandbox custom image
# (https://vercel.com/docs/sandbox/concepts/images).
#
# CI's `agent-image` job stages this folder with the runner's unit, the recording pointer, and the
# runner's agy install script beside it (`apps/web/scripts/agent-image.ts`), tags the image with a
# digest of what it staged, and pushes it to the project's registry, waiting until Vercel has it
# ready, before any deploy names that tag. The cloud's base, the default `AGENT_IMAGE_BASE`, is
# Vercel's own Node image: Ubuntu with Node, pnpm, git, and sudo, and the `ubuntu` user the sandbox's
# API runs commands as. The `host` base makes the same from plain Ubuntu, at the release and in the
# way Vercel's own image does (https://github.com/vercel/sandbox/tree/main/images), so a micro VM on
# a member's machine boots what a cloud sandbox boots, on arm64 as on amd64; every line below the
# bases is the same for both, and each that differs by architecture is chosen by `TARGETARCH`. The
# `agent` user each harness runs as is the SDK's, made as a sandbox opens
# (`packages/service/src/agents/machine/sandbox-machine.ts`).
#
# The versions and paths are `@repo/agent-runner/pins`'s, whose versions
# `tools/oxlint/vespin/guards/agent-pins.ts` holds these `ARG`s to.

ARG AGENT_IMAGE_BASE=cloud
ARG GH_STACK_VERSION=v0.2.1

FROM vcr.vercel.com/vercel/sandbox/node:24 AS base-cloud

FROM scratch AS node-amd64
ADD --checksum=sha256:eb6728e77c576a35162c122c45ccadf224d89ff00abc8dae46cc2897c6002d7c \
    https://nodejs.org/dist/v24.22.1/node-v24.22.1-linux-x64.tar.gz /node.tar.gz

FROM scratch AS node-arm64
ADD --checksum=sha256:33c37be234ba8bee041961047b19160f4d7d0f164e8e246f78bdd10feff148b3 \
    https://nodejs.org/dist/v24.22.1/node-v24.22.1-linux-arm64.tar.gz /node.tar.gz

FROM node-${TARGETARCH} AS node

FROM ubuntu:resolute-20261123@sha256:a8417def3fc37c2d8cf513fe69ef871d415a45a27847779fae461c5047710edd AS base-host
ENV LANG=C.UTF-8
ARG DEBIAN_FRONTEND=noninteractive
ARG PNPM_VERSION=11.29.0
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates sudo curl git libatomic1 \
 && rm -rf /var/lib/apt/lists/*
RUN printf '%s\n' \
      'Defaults always_set_home' \
      'Defaults !env_reset' \
      'Defaults !fqdn' \
      'ubuntu ALL=(ALL) NOPASSWD:ALL' \
      > /etc/sudoers.d/sandbox \
 && chmod 0440 /etc/sudoers.d/sandbox \
 && visudo -cf /etc/sudoers.d/sandbox \
 && install -d -o ubuntu -g ubuntu /vercel \
 && usermod --home /vercel ubuntu
RUN --mount=type=bind,from=node,source=/node.tar.gz,target=/tmp/node.tar.gz \
    tar -xzf /tmp/node.tar.gz --strip-components=1 -C /usr/local \
 && rm -f /usr/local/CHANGELOG.md /usr/local/LICENSE /usr/local/README.md \
 && npm install --global "pnpm@${PNPM_VERSION}" \
 && npm cache clean --force
ENV HOME=/vercel
ENV SHELL=/bin/bash
USER ubuntu
WORKDIR /vercel
RUN mkdir -p ~/.global/npm ~/.global/pnpm \
 && npm config set prefix ~/.global/npm \
 && pnpm config set global-dir ~/.global/pnpm \
 && pnpm config set global-bin-dir ~/.global/pnpm/bin
ENV PATH="/vercel/.global/pnpm/bin:/vercel/.global/npm/bin:${PATH}"
RUN node --version && pnpm --version && git --version && sudo -n true

FROM scratch AS gh-stack-amd64
ARG GH_STACK_VERSION
ADD --chmod=0755 --checksum=sha256:ffe9d48b6342faffc3b0cb420202ff1df32e24faf32693debd7423274bbdf859 \
    https://github.com/github/gh-stack/releases/download/${GH_STACK_VERSION}/linux-amd64 /gh-stack

FROM scratch AS gh-stack-arm64
ARG GH_STACK_VERSION
ADD --chmod=0755 --checksum=sha256:25ec261a391261a1462d38f85c230b0e0b14ae3547926130996541f62f25f78b \
    https://github.com/github/gh-stack/releases/download/${GH_STACK_VERSION}/linux-arm64 /gh-stack

FROM gh-stack-${TARGETARCH} AS gh-stack

FROM base-${AGENT_IMAGE_BASE}

ARG TARGETARCH
ARG PLAYWRIGHT_VERSION=1.64.1
ARG CLAUDE_AGENT_SDK_VERSION=0.3.337
ARG CLAUDE_CODE_VERSION=2.1.337
ARG CODEX_VERSION=0.174.0
ARG CURSOR_SDK_VERSION=1.5.5

USER root
ENV HOME=/root
ARG DEBIAN_FRONTEND=noninteractive

# Python and pip; tmux, which holds each Terminal tab's shell so it outlives any connection to it;
# GitHub's CLI; the everyday tools the agents' earlier image carried; and an ffmpeg that writes
# H.264, which Playwright's own does not, so the service keeps an MP4 of each recording an agent
# makes for a phone that plays no WebM (`packages/service/src/agents/machine/phone-video.ts`);
# and poppler's `pdftotext` and `pdftoppm`, which Claude Code's Read of a PDF page range and
# Codex's shell read a PDF with, and libheif's `heif-dec` with its HEVC decoder, which turns an
# iPhone's HEIC photo into a JPEG an agent can look at.
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      python3 python3-pip python-is-python3 tmux gh \
      curl jq ripgrep unzip zstd procps bind9-dnsutils ffmpeg \
      poppler-utils libheif-examples libheif-plugin-libde265 \
 && rm -rf /var/lib/apt/lists/*
COPY tmux.conf /etc/tmux.conf

# Docker's engine, its Compose and Buildx plugins, so a repository whose dev server or tests run in
# containers runs them here as on a laptop. Its daemon is started by the `docker` below on first use
# rather than at every launch, since no process outlives a sandbox's stop and most repositories never
# ask for it. The default user, every Terminal shell's, joins the `docker` group here; the `agent`
# user, made as a sandbox opens, joins it at each launch (`sandbox-machine.ts`'s `readyScript`).
# Its data root, images, build cache, containers, and volumes alike (the containerd its daemon runs
# keeps its store beneath it), is on the agent's own drive under its state folder, which outlives
# the sandbox: a stopped agent's sandbox is made again from this image with only that drive kept, so
# a root on the sandbox's own disk would be pulled, built, and seeded again on every wake.
RUN apt-get update \
 && apt-get install -y --no-install-recommends docker.io docker-compose-v2 docker-buildx \
 && usermod -aG docker ubuntu \
 && rm -rf /var/lib/apt/lists/*
COPY --chmod=0644 <<'EOF' /etc/docker/daemon.json
{
  "data-root": "/workspace/.agent/docker"
}
EOF

# Playwright and its full Chromium beside the headless shell, so a coding agent screenshots what it
# built, and the agent's own browser runs headful under Xvfb, where a sign-in sees an ordinary Chrome.
# The browsers live inside the package, where every user reads them; the last line fails the image
# where npm put them elsewhere. GTK 3 follows, the one library `--with-deps` leaves an Electron app
# missing.
RUN npm install --global --prefix /usr/local --no-audit --no-fund playwright@${PLAYWRIGHT_VERSION} \
 && PLAYWRIGHT_BROWSERS_PATH=0 playwright install --with-deps chromium \
 && apt-get install -y --no-install-recommends libgtk-3-0t64 \
 && chmod -R a+rX /usr/local/lib/node_modules/playwright/node_modules/playwright-core/.local-browsers \
 && ls -d /usr/local/lib/node_modules/playwright/node_modules/playwright-core/.local-browsers/chromium-* \
 && rm -rf /var/lib/apt/lists/* \
 && npm cache clean --force

# The Claude Agent SDK and the `claude` binary it carries for this architecture, linked as `claude`,
# and Codex, linked as `codex`, each under a prefix only root writes.
RUN case "${TARGETARCH}" in amd64) arch=x64 ;; arm64) arch=arm64 ;; *) exit 1 ;; esac \
 && npm install --prefix /opt/agent/claude-agent-sdk --no-audit --no-fund --save-exact \
      @anthropic-ai/claude-agent-sdk@${CLAUDE_AGENT_SDK_VERSION} \
 && ln -sfn "/opt/agent/claude-agent-sdk/node_modules/@anthropic-ai/claude-agent-sdk-linux-${arch}/claude" /usr/local/bin/claude \
 && claude --version | grep -q "^${CLAUDE_CODE_VERSION} " \
 && npm install --global --prefix /opt/agent/codex --no-audit --no-fund @openai/codex@${CODEX_VERSION} \
 && ln -sfn /opt/agent/codex/bin/codex /usr/local/bin/codex \
 && codex --version | grep -Fxq "codex-cli ${CODEX_VERSION}" \
 && npm cache clean --force

# Cursor's TypeScript SDK and the Linux platform package npm installs beside it for this
# architecture, its tree-sitter bindings and the `rg` its search tools run, under a prefix only root
# writes. The runner imports the SDK from here rather than bundling it, so the SDK finds that package
# beside itself; the last check fails the image where npm left the platform package out or at
# another release.
RUN case "${TARGETARCH}" in amd64) arch=x64 ;; arm64) arch=arm64 ;; *) exit 1 ;; esac \
 && npm install --prefix /opt/agent/cursor-sdk --no-audit --no-fund --save-exact \
      @cursor/sdk@${CURSOR_SDK_VERSION} \
 && node -p "require('/opt/agent/cursor-sdk/node_modules/@cursor/sdk-linux-${arch}/package.json').version" \
      | grep -Fxq "${CURSOR_SDK_VERSION}" \
 && npm cache clean --force

# agy, Antigravity's CLI the Gemini runner drives, at `AGY_PIN`'s build where the runner looks for
# it, so a sandbox resumed from this image never downloads it again. The script is the runner's
# own (`agy-install.ts`), staged beside this file (`apps/web/scripts/agent-image.ts`), so the image
# holds no pin of its own: it checks the tarball's pinned size and SHA-512 as Google's install.sh
# checks the manifest's (https://antigravity.google/cli/install.sh). Its self-updater stays off, as
# Google's troubleshooting page says (https://antigravity.google/docs/cli/troubleshooting.md).
ENV AGY_CLI_DISABLE_AUTO_UPDATE=true
COPY --chmod=0444 agy-install.sh /tmp/agy-install.sh
RUN sh /tmp/agy-install.sh \
 && rm /tmp/agy-install.sh \
 && test -x "$(readlink -f /usr/local/bin/agy)"

# `gh` with a token of no worth, so it asks GitHub at all: the sandbox's firewall sets the
# repository's own credential on GitHub's hosts in its place (`sandbox-firewall.ts`). Its `stack`
# runs GitHub's own `gh stack` extension below for every user, the `agent` user the SDK makes at
# launch among them, where an extension `gh` installs is one user's alone. Note that the
# placeholder is written in two parts, because the repository check refuses a literal shaped as a
# GitHub token.
COPY --chmod=0755 <<'EOF' /usr/local/bin/gh
#!/usr/bin/env bash
export GH_TOKEN="${GH_TOKEN:-"ghp_"000000000000000000000000000000000000}"
if [ "${1:-}" = stack ]; then shift; exec /usr/local/lib/gh-stack/gh-stack "$@"; fi
exec /usr/bin/gh "$@"
EOF

# `docker` with its daemon started first where none runs, detached as root in a session of its own so
# it outlives the command that asked, and waited on until it answers on every call, since a call
# beside the one that started it may find it running before it answers; the CLI's plugins,
# `compose` among them, all run through it. The drive's state folder is made first where a launch
# has not yet made it, owned as a launch makes it, because the daemon would otherwise make its data
# root's missing parents itself, root's alone, and lock the agent out of the folder. Note that a
# call naming another daemon than the local socket, by `DOCKER_HOST` or `DOCKER_CONTEXT`, is left
# alone, and the CLI runs even where the daemon never answers, because a command that asks no
# daemon, `--version` or `context use` among them, must still work.
COPY --chmod=0755 <<'EOF' /usr/local/bin/docker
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

# The `agent` user each harness runs as may run anything as root, as the default user every
# Terminal shell runs as already may, so an agent installs what a repository's setup needs that
# the image lacks, a system package or a service, as its README says to. Nothing it guards is kept
# from root: the tokens an agent uses stand at the sandbox's firewall, outside it
# (`sandbox-firewall.ts`). The rule names a user the image does not yet hold, which sudo matches
# once the sandbox makes it; the last line fails the image where sudo would refuse the file.
COPY --chmod=0440 <<'EOF' /etc/sudoers.d/agent
agent ALL=(ALL:ALL) NOPASSWD: ALL
EOF
RUN visudo -cf /etc/sudoers.d/agent

# GitHub's own `gh stack` extension, its release's Linux binary for this architecture checked
# against the digest GitHub publishes (the `gh-stack` stage above), which the wrapper above runs; the
# last line fails the image where an unprivileged user cannot run it.
COPY --from=gh-stack /gh-stack /usr/local/lib/gh-stack/gh-stack
RUN runuser -u nobody -- env HOME=/tmp GH_STACK_NO_UPDATE_NOTIFIER=1 gh stack --help > /dev/null

# The runner's unit each launch starts, its bundle and every file it loads from beside itself, as
# the context's `agent-runner/` folder holds it for this architecture
# (`@repo/agent-runner/pins`'s `RUNNER_UNIT`), which
# each launch installs the deploy's over; and the agent's pointer as a recorded video draws it,
# which an agent's own Playwright script adds to the pages it records. Note that their folders are
# made first, because a `COPY --chmod` gives the folders it makes the file's own mode, which no
# user could pass through; the last line fails the image where one still cannot read them.
RUN install -d -m 0755 /opt/agent/agent-runner /usr/local/share/agent-recording
COPY --chmod=0444 agent-runner/${TARGETARCH}/ /opt/agent/agent-runner/
COPY --chmod=0644 cursor.js /usr/local/share/agent-recording/cursor.js
RUN runuser -u nobody -- cat /opt/agent/agent-runner/* /usr/local/share/agent-recording/cursor.js > /dev/null

# Where an agent's checkout is cloned, the default user's, who clones it.
RUN install -d -o ubuntu -g ubuntu /workspace

USER ubuntu
ENV HOME=/vercel
WORKDIR /vercel
