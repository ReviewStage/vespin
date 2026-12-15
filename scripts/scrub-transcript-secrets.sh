#!/usr/bin/env bash
set -euo pipefail

if [[ $# -lt 1 || $# -gt 2 || ( $# -eq 2 && "$2" != "--write" ) ]]; then
    printf 'usage: CRON_SECRET=… %s <deployment origin> [--write]\n' "$0" >&2
    exit 2
fi
if [[ -z "${CRON_SECRET:-}" ]]; then
    printf 'error: CRON_SECRET must name the deployment'"'"'s own secret\n' >&2
    exit 2
fi

origin="${1%/}"
case "$origin" in
    https://* | http://localhost:* | http://127.0.0.1:*) ;;
    *)
        printf 'error: the origin must be https, or http on localhost\n' >&2
        exit 2
        ;;
esac
asked=()
if [[ "${2:-}" == "--write" ]]; then
    asked=(--url-query write=true)
fi
printf 'Authorization: Bearer %s\n' "$CRON_SECRET" |
    curl --fail-with-body --silent --show-error --request POST --header @- ${asked[@]+"${asked[@]}"} \
        "$origin/api/maintenance/transcript-secret-scrub"
printf '\n'
