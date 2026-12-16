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

answer="$(mktemp)"
trap 'rm -f "$answer"' EXIT
cursor=""

while :; do
    status="$(
        printf 'Authorization: Bearer %s\n' "$CRON_SECRET" |
            curl --silent --show-error --request POST --header @- ${asked[@]+"${asked[@]}"} \
                --data-binary "$cursor" --output "$answer" --write-out '%{http_code}' \
                "$origin/api/maintenance/transcript-secret-scrub"
    )"
    case "$status" in
        200)
            cat "$answer"
            printf '\n'
            exit 0
            ;;
        202)
            cursor="$(sed -n 's/.*"cursor": *"\([A-Za-z0-9_-]*\)".*/\1/p' "$answer")"
            left="$(sed -n 's/.*"workspacesLeft": *\([0-9]*\).*/\1/p' "$answer")"
            printf 'working, %s workspaces left\n' "${left:-?}" >&2
            if [[ -z "$cursor" ]]; then
                printf 'error: the answer named no cursor\n' >&2
                exit 1
            fi
            ;;
        *)
            printf 'error: HTTP %s ' "$status" >&2
            cat "$answer" >&2
            printf '\n' >&2
            exit 1
            ;;
    esac
done
