const CHECKOUT_DIFF_VARIABLE = {
  FROM: "APP_DIFF_FROM",
  TO: "APP_DIFF_TO",
} as const;

const CHECKOUT_DIFF_EXIT = {
  MISSING: 3,
} as const;

const CHECKOUT_DIFF_BOUNDS = {
  MAX_BYTES: 4 * 1024 * 1024,
} as const;

const { FROM, TO } = CHECKOUT_DIFF_VARIABLE;

export const CHECKOUT_DIFF_SCRIPT = [
  "set -eu",
  "umask 0002",
  `if ! git cat-file -e "$${FROM}^{commit}" 2>/dev/null; then exit ${CHECKOUT_DIFF_EXIT.MISSING}; fi`,
  "git_dir=$(git rev-parse --git-dir)",
  'run=$(mktemp -d "$git_dir/vespin-diff.XXXXXX")',
  "trap 'rm -rf \"$run\"' EXIT",
  `from="$${FROM}"`,
  `to="$${TO}"`,
  'if [ -n "$to" ]; then',
  `  if ! git cat-file -e "$to^{commit}" 2>/dev/null; then exit ${CHECKOUT_DIFF_EXIT.MISSING}; fi`,
  '  to_head=$(git rev-parse -q --verify "$to^1^{commit}" 2>/dev/null || true)',
  "else",
  '  if [ -f "$git_dir/index" ]; then cp "$git_dir/index" "$run/index"; fi',
  "  to=$(GIT_INDEX_FILE=\"$run/index\" sh -c 'git add -A -- . >/dev/null && git write-tree')",
  "  to_head=$(git rev-parse -q --verify 'HEAD^{commit}' 2>/dev/null || true)",
  "fi",
  'from_head=$(git rev-parse -q --verify "$from^1^{commit}" 2>/dev/null || true)',
  "upstream=$(git rev-parse -q --verify 'refs/remotes/origin/HEAD^{commit}' 2>/dev/null || true)",
  'if [ -n "$from_head" ] && [ -n "$to_head" ] && [ -n "$upstream" ]; then',
  '  was=$(git merge-base "$from_head" "$upstream" 2>/dev/null || true)',
  '  now=$(git merge-base "$to_head" "$upstream" 2>/dev/null || true)',
  '  if [ -n "$was" ] && [ -n "$now" ] && [ "$was" != "$now" ]; then',
  "    me=$(git var GIT_COMMITTER_IDENT 2>/dev/null | sed -n 's/.*<\\(.*\\)>.*/\\1/p' || true)",
  '    git log --format=%ce "$was..$now" > "$run/committers"',
  '    if [ -n "$me" ] && grep -qxF -- "$me" "$run/committers"; then was="$now"; fi',
  "  fi",
  '  if [ -n "$was" ] && [ -n "$now" ] && [ "$was" != "$now" ]; then',
  '    git diff --name-only -z --no-renames "$was" "$now" > "$run/upstream"',
  '    GIT_INDEX_FILE="$run/before" git read-tree "$from"',
  '    if [ -s "$run/upstream" ]; then',
  '      GIT_INDEX_FILE="$run/before" xargs -0 git update-index --force-remove -- < "$run/upstream"',
  '      xargs -0 git --literal-pathspecs ls-tree -r -z --full-tree "$to" -- < "$run/upstream" > "$run/after"',
  '      GIT_INDEX_FILE="$run/before" git update-index -z --index-info < "$run/after"',
  "    fi",
  '    from=$(GIT_INDEX_FILE="$run/before" git write-tree)',
  "  fi",
  "fi",
  'git -c core.quotepath=false diff --no-color --no-ext-diff --no-textconv --find-renames "$from" "$to" > "$run/out"',
  `head -c ${CHECKOUT_DIFF_BOUNDS.MAX_BYTES} "$run/out"`,
].join("\n");

export interface CheckoutDiffRange {
  readonly from: string;
  readonly to: string | null;
}

export function checkoutDiffEnv(range: CheckoutDiffRange) {
  return { [FROM]: range.from, [TO]: range.to ?? "" } satisfies Readonly<Record<string, string>>;
}
