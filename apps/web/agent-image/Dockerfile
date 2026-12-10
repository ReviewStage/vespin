# syntax=docker/dockerfile:1

FROM vcr.vercel.com/vercel/sandbox/node:24

USER root
COPY . /tmp/agent-image/
RUN bash /tmp/agent-image/provision.sh --agent-user-at-launch \
 && rm -rf /tmp/agent-image

ENV AGY_CLI_DISABLE_AUTO_UPDATE=true
USER ubuntu
ENV HOME=/vercel
WORKDIR /vercel
