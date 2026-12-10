#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIRECTORY=$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=scripts/lib/workspace.sh
source "$SCRIPT_DIRECTORY/lib/workspace.sh"

app_require_node
cd "$APP_REPO_ROOT"

held=$(mktemp)
groups=()
stop_groups() {
  for group in ${groups[@]+"${groups[@]}"}; do kill -TERM -- "-$group" 2>/dev/null || true; done
  rm -f "$held"
}
trap stop_groups EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
set -m
"$SCRIPT_DIRECTORY/repository-and-migration-checks.sh" >"$held" 2>&1 &
beside=$!
pnpm check "$@" &
turbo_checks=$!
set +m
groups=("$beside" "$turbo_checks")

status=0
wait "$turbo_checks" || status=$?
beside_status=0
wait "$beside" || beside_status=$?
groups=()

printf '\n=== repository and migration checks (%s) ===\n' \
  "$([[ $beside_status -eq 0 ]] && echo passed || echo "exit $beside_status")"
cat "$held"
if [[ $beside_status -ne 0 ]]; then
  echo "error: repository and migration checks failed" >&2
  status=1
fi
exit "$status"
