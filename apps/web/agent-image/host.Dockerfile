# syntax=docker/dockerfile:1

FROM scratch AS node-amd64
ADD --checksum=sha256:eb6728e77c576a35162c122c45ccadf224d89ff00abc8dae46cc2897c6002d7c \
    https://nodejs.org/dist/v24.22.1/node-v24.22.1-linux-x64.tar.gz /node.tar.gz

FROM scratch AS node-arm64
ADD --checksum=sha256:33c37be234ba8bee041961047b19160f4d7d0f164e8e246f78bdd10feff148b3 \
    https://nodejs.org/dist/v24.22.1/node-v24.22.1-linux-arm64.tar.gz /node.tar.gz

FROM node-${TARGETARCH} AS node

# Only what the system layer reads: a file added here rebuilds that layer whenever it changes.
FROM scratch AS system-files
COPY provision.sh provision-common.sh tmux.conf /

FROM debian:trixie-20261123-slim@sha256:8aa5a7bf5a1955bddbe7d74fcdd0b91ab30e74362a8b73af672b0481b35b44a0

ENV LANG=C.UTF-8
ENV AGY_CLI_DISABLE_AUTO_UPDATE=true

RUN --mount=type=bind,from=node,source=/node.tar.gz,target=/tmp/node.tar.gz \
    tar -xzf /tmp/node.tar.gz --strip-components=1 -C /usr/local \
      --exclude=CHANGELOG.md --exclude=LICENSE --exclude=README.md

RUN --mount=type=bind,from=system-files,target=/tmp/agent-image \
    bash /tmp/agent-image/provision.sh system

RUN --mount=type=bind,target=/tmp/agent-image \
    bash /tmp/agent-image/provision.sh agents

USER ubuntu
ENV HOME=/vercel
ENV SHELL=/bin/bash
WORKDIR /vercel
RUN mkdir -p ~/.global/npm ~/.global/pnpm \
 && npm config set prefix ~/.global/npm \
 && pnpm config set global-dir ~/.global/pnpm \
 && pnpm config set global-bin-dir ~/.global/pnpm/bin
ENV PATH="/vercel/.global/pnpm/bin:/vercel/.global/npm/bin:${PATH}"
RUN node --version && pnpm --version && git --version && sudo -n true
