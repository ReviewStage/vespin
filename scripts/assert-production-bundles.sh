#!/usr/bin/env bash
set -euo pipefail

NODE_ENV_READ='process(\?\.|\.)env(\?\.|\.)NODE_ENV|env\[.NODE_ENV.\]'

if [[ "$#" -eq 0 ]]; then
    printf 'usage: %s <bundle or folder>...\n' "$0" >&2
    exit 1
fi

for bundle in "$@"; do
    if [[ ! -e "$bundle" ]]; then
        printf 'error: expected bundle is missing: %s\n' "$bundle" >&2
        exit 1
    fi
done

status=0
reading=$(grep -rlE --include='*.js' --include='*.mjs' "$NODE_ENV_READ" "$@") || status=$?

if ((status > 1)); then
    printf 'error: could not read the bundles\n' >&2
    exit 1
fi

if ((status == 0)); then
    printf 'error: these bundles read NODE_ENV at run time, so they ship their development branches:\n%s\n' "$reading" >&2
    exit 1
fi
