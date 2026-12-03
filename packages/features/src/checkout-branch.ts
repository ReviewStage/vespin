/**
 * checkout-branch.ts -- the branch an agent's checkout is made at, as origin holds it or unborn where origin holds none, by the shell functions every machine runs.
 *
 * A cloud agent's checkout is a clone of its own, which sits on the branch
 * by name and tracks origin's (`on_branch`). A Mac's agents' checkouts are
 * worktrees of the Mac's one clone, whose branches they share, and git
 * checks a branch out in one worktree at a time, so a Mac reads the commit
 * the branch is at (`branch_fetched`) and makes its worktree there,
 * detached. An empty repository, whose origin holds no branch at all, is
 * checked out on the branch unborn, its first commit made on it, on either.
 */

/** How `branch_fetched` ends where it fetched nothing because origin holds no branch at all. */
export const CHECKOUT_BRANCH_EXIT = {
  EMPTY: 3,
} as const;

const ALL_BRANCHES = "+refs/heads/*:refs/remotes/origin/*";

/**
 * Two shell functions, run in a repository whose `origin` is the agent's.
 * `branch_fetched BRANCH` fetches origin's BRANCH into
 * `refs/remotes/origin/BRANCH` and answers 0; answers `EMPTY` where origin
 * holds no branch at all, whatever the repository holds of its own; and 1
 * where the branch is gone or origin was not reached. `on_branch BRANCH`
 * puts HEAD on BRANCH as origin holds it, tracking it, or on BRANCH unborn
 * where `branch_fetched` answers `EMPTY` and the repository holds no commit,
 * and answers 1 otherwise.
 */
export const CHECKOUT_BRANCH_FUNCTIONS = [
  "branch_fetched() {",
  '  if git fetch --quiet origin "+refs/heads/$1:refs/remotes/origin/$1"; then return 0; fi',
  '  heads="$(git ls-remote --heads origin)" || return 1',
  `  if [ -z "$heads" ]; then return ${CHECKOUT_BRANCH_EXIT.EMPTY}; fi`,
  "  return 1",
  "}",
  "on_branch() {",
  "  fetched=0",
  '  branch_fetched "$1" || fetched=$?',
  `  if [ "$fetched" -eq ${CHECKOUT_BRANCH_EXIT.EMPTY} ]; then`,
  "    if git rev-parse --quiet --verify HEAD >/dev/null; then return 1; fi",
  '    git symbolic-ref HEAD "refs/heads/$1"',
  "    return",
  "  fi",
  '  if [ "$fetched" -ne 0 ]; then return 1; fi',
  `  if ! git config --get-all remote.origin.fetch | grep -qxF -e "+refs/heads/$1:refs/remotes/origin/$1" -e "${ALL_BRANCHES}"; then git remote set-branches --add origin "$1"; fi`,
  '  git checkout --quiet -B "$1" --track "origin/$1"',
  "}",
].join("\n");
