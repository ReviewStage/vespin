export const CHECKOUT_BRANCH_EXIT = {
  EMPTY: 3,
  MISSING: 4,
} as const;

const ALL_BRANCHES = "+refs/heads/*:refs/remotes/origin/*";

export const CHECKOUT_BRANCH_FUNCTIONS = [
  "branch_fetched() {",
  '  if [ -n "${2:-}" ] && [ "$2" != "$1" ] && git fetch --quiet origin "+refs/heads/$1:refs/remotes/origin/$1" "+refs/heads/$2:refs/remotes/origin/$2"; then return 0; fi',
  '  if git fetch --quiet origin "+refs/heads/$1:refs/remotes/origin/$1"; then return 0; fi',
  '  heads="$(git ls-remote --heads origin)" || return 1',
  `  if [ -z "$heads" ]; then return ${CHECKOUT_BRANCH_EXIT.EMPTY}; fi`,
  `  if ! printf '%s\\n' "$heads" | cut -f2 | grep -qxF -- "refs/heads/$1"; then return ${CHECKOUT_BRANCH_EXIT.MISSING}; fi`,
  "  return 1",
  "}",
  "on_branch() {",
  "  fetched=0",
  '  branch_fetched "$1" "${2:-}" || fetched=$?',
  `  if [ "$fetched" -eq ${CHECKOUT_BRANCH_EXIT.EMPTY} ]; then`,
  "    if git rev-parse --quiet --verify HEAD >/dev/null; then return 1; fi",
  '    git symbolic-ref HEAD "refs/heads/$1"',
  "    return",
  "  fi",
  `  if [ "$fetched" -eq ${CHECKOUT_BRANCH_EXIT.MISSING} ]; then return ${CHECKOUT_BRANCH_EXIT.MISSING}; fi`,
  '  if [ "$fetched" -ne 0 ]; then return 1; fi',
  `  if ! git config --get-all remote.origin.fetch | grep -qxF -e "+refs/heads/$1:refs/remotes/origin/$1" -e "${ALL_BRANCHES}"; then git remote set-branches --add origin "$1"; fi`,
  '  git checkout --quiet -B "$1" --track "origin/$1" || return 1',
  '  if [ -n "${2:-}" ] && [ "$2" != "$1" ] && git show-ref --quiet --verify "refs/heads/$2" && git show-ref --quiet --verify "refs/remotes/origin/$2"; then',
  '    git branch --quiet --force "$2" "origin/$2"',
  "  fi",
  "}",
].join("\n");
