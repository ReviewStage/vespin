# syntax=docker/dockerfile:1

ARG AGENT_IMAGE_BASE=cloud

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

FROM base-${AGENT_IMAGE_BASE}

USER root
COPY . /tmp/agent-image/
RUN bash /tmp/agent-image/provision.sh --agent-user-at-launch \
 && rm -rf /tmp/agent-image

ENV AGY_CLI_DISABLE_AUTO_UPDATE=true
USER ubuntu
ENV HOME=/vercel
WORKDIR /vercel
