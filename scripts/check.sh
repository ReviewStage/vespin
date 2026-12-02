#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIRECTORY=$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=scripts/lib/workspace.sh
source "$SCRIPT_DIRECTORY/lib/workspace.sh"

app_require_node
cd "$APP_REPO_ROOT"

# The repository's contract checks and the migrations' two checks, none of
# which turbo runs or reads the output of.
repository_and_migration_checks() {
  "$SCRIPT_DIRECTORY/repository-checks.sh"
  # Two branches' migrations that do not commute pass every other check and
  # fail on the deploy that applies the second, so drizzle-kit reads the
  # folders' snapshot graph.
  pnpm --filter @repo/database check:migrations
  # A schema module changed without its migration is caught by asking
  # drizzle-kit for one: `generate` merges every leaf snapshot itself, so a
  # branch beside main's newer migration passes when the two commute.
  local migrations="$APP_REPO_ROOT/packages/database/migrations"
  local migrations_before unmigrated
  migrations_before=$(ls "$migrations")
  pnpm --filter @repo/database db:generate --name=unmigrated_schema </dev/null
  unmigrated=$(comm -13 <(echo "$migrations_before") <(ls "$migrations"))
  if [[ -n "$unmigrated" ]]; then
    for folder in $unmigrated; do rm -r "${migrations:?}/$folder"; done
    echo "A schema module changed without its migration: run \`pnpm db:generate --name=<what it does>\` and commit the folder it writes." >&2
    return 1
  fi
}

# Note that these run beside the turbo checks rather than before them,
# because they took a minute and a half alone at the head of CI's slowest
# job. Their output is held and printed whole once both are done, as
# `check.mjs` holds each turbo run's, so no two interleave.
held=$(mktemp)
trap 'rm -f "$held"' EXIT
repository_and_migration_checks >"$held" 2>&1 &
beside=$!

status=0
pnpm check "$@" || status=$?
beside_status=0
wait "$beside" || beside_status=$?

printf '\n=== repository and migration checks (%s) ===\n' \
  "$([[ $beside_status -eq 0 ]] && echo passed || echo "exit $beside_status")"
cat "$held"
if [[ $beside_status -ne 0 ]]; then
  echo "error: repository and migration checks failed" >&2
  status=1
fi
exit "$status"
