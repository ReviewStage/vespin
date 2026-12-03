#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIRECTORY=$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=scripts/lib/workspace.sh
source "$SCRIPT_DIRECTORY/lib/workspace.sh"

app_require_node
cd "$APP_REPO_ROOT"

repository_and_migration_checks() {
  "$SCRIPT_DIRECTORY/repository-checks.sh"
  pnpm --filter @repo/database check:migrations
  local migrations="$APP_REPO_ROOT/packages/database/migrations"
  local migrations_before unmigrated
  migrations_before=$(ls "$migrations")
  pnpm --filter @repo/database db:generate --name=unmigrated_schema </dev/null
  unmigrated=$(comm -13 <(echo "$migrations_before") <(ls "$migrations") | grep '_unmigrated_schema$' || true)
  if [[ -n "$unmigrated" ]]; then
    for folder in $unmigrated; do rm -r "${migrations:?}/$folder"; done
    echo "A schema module changed without its migration: run \`pnpm db:generate --name=<what it does>\` and commit the folder it writes." >&2
    return 1
  fi
}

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
repository_and_migration_checks >"$held" 2>&1 &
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
