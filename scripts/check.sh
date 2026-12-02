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
  # Note that only a folder this run's name could have written counts, so a
  # migration the developer writes meanwhile is never taken for one.
  unmigrated=$(comm -13 <(echo "$migrations_before") <(ls "$migrations") | grep '_unmigrated_schema$' || true)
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
#
# Note also that both start with job control on, so each runs in a process
# group of its own that a cancel stops whole: without it an asynchronous
# command ignores ^C, and bash runs a trap only once its foreground command
# has ended, so a canceled run left these going on alone.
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
