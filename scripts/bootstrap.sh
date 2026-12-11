#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIRECTORY=$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=scripts/lib/workspace.sh
source "$SCRIPT_DIRECTORY/lib/workspace.sh"

app_require_node
if [[ $(uname -s) == Darwin ]]; then
    app_require_command xcrun
fi

mkdir -p "$APP_BUILD_ROOT" "$APP_ARTIFACT_ROOT/evidence"
cd "$APP_REPO_ROOT"

if [[ $(uname -s) == Darwin ]]; then
    pnpm install --frozen-lockfile
    if [[ $(uname -m) == arm64 ]]; then
        pnpm --filter @repo/host-daemon smolvm
    fi
else
    ELECTRON_SKIP_BINARY_DOWNLOAD=1 pnpm install --frozen-lockfile
    if [[ -z ${CI:-} ]] && [[ $(uname -m) == x86_64 || $(uname -m) == aarch64 ]]; then
        pnpm --filter @repo/host-daemon smolvm
    fi
fi

if [[ -z ${CI:-} ]]; then
    pnpm --filter @repo/web exec playwright install --only-shell chromium ||
        printf 'warning: Chromium for the web browser tests did not install; run `pnpm --filter @repo/web exec playwright install --only-shell chromium` later\n' >&2
fi

printf 'Vespin workspace bootstrapped at %s\n' "$APP_REPO_ROOT"
