import path from "node:path";
import { CHECKOUT_BRANCH_EXIT, CHECKOUT_BRANCH_FUNCTIONS } from "@repo/features/checkout-branch";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { shellQuoted } from "@repo/features/shell-quote";
import type { MirrorPlatformSeam } from "../effect/seams.js";

export function worktreesRoot(home: string): string {
  return path.join(home, ".vespin");
}

const CLONES_FOLDER = "clones";

function archiveRef(agentId: string): string {
  return `refs/vespin/archive/${agentId}`;
}

const SNAPSHOT_IDENTITY = [
  `export GIT_AUTHOR_NAME=${shellQuoted(PRODUCT_NAME)} GIT_COMMITTER_NAME=${shellQuoted(PRODUCT_NAME)}`,
  "export GIT_AUTHOR_EMAIL=noreply@vespin.dev GIT_COMMITTER_EMAIL=noreply@vespin.dev",
];

const MIRRORS_FOLDER = "mirrors";

const MIRROR_MAKING_SUFFIX = ".making";

function mirrorsFolder(home: string): string {
  return path.join(worktreesRoot(home), MIRRORS_FOLDER);
}

function repositoryFolders(repository: string): readonly [string, string] {
  const [owner = "", name = ""] = repository.toLowerCase().split("/");

  return [owner, name];
}

export function cloneFolder(stateRoot: string, repository: string): string {
  return path.join(stateRoot, CLONES_FOLDER, ...repositoryFolders(repository));
}

const WORKTREE_TIMING = {
  STALL_SECONDS: 60,
  LOW_SPEED_BYTES: 1000,
  CONNECT_SECONDS: 20,
} as const;

const LOGIN_PATH = [
  'PATH="$("${SHELL:-/bin/zsh}" -l -c \'printf %s "$PATH"\' 2>/dev/null || printf %s "$PATH")"',
  "export PATH",
];

function nonInteractiveGit(stallSeconds: number): string[] {
  return [
    "export GIT_TERMINAL_PROMPT=0",
    "export GIT_ASKPASS=/usr/bin/true",
    `git() { command git -c http.lowSpeedLimit=${WORKTREE_TIMING.LOW_SPEED_BYTES} -c http.lowSpeedTime=${stallSeconds} "$@"; }`,
    'ssh_command="${GIT_SSH_COMMAND:-$(git config --get core.sshCommand 2>/dev/null)}"',
    `export GIT_SSH_COMMAND="\${ssh_command:-ssh} -o BatchMode=yes -o ConnectTimeout=${WORKTREE_TIMING.CONNECT_SECONDS} -o ServerAliveInterval=15 -o ServerAliveCountMax=4"`,
  ];
}

const SHARED_CLONE = [
  "opened() {",
  '  mkdir -p "$(dirname "$clone")" || return 1',
  '  lock="$clone.lock"',
  '  until mkdir "$lock" 2>/dev/null; do',
  '    holder="$(cat "$lock/pid" 2>/dev/null)"',
  '    if [ -n "$holder" ] && ! kill -0 "$holder" 2>/dev/null; then',
  '      rm -rf "$lock"',
  "      continue",
  "    fi",
  "    sleep 1",
  "  done",
  '  echo "$$" > "$lock/pid"',
  "  brought_in",
  "  ended=$?",
  '  rm -rf "$lock"',
  '  return "$ended"',
  "}",
  "cloned() {",
  '  [ -e "$clone/.git" ] && return 0',
  '  echo "▸ Cloning ${https%.git}"',
  '  cloning="$clone.cloning"',
  '  rm -rf "$clone" "$cloning" || return 1',
  '  git clone --no-checkout --filter=blob:none "$https" "$cloning" || { rm -rf "$cloning"; return 1; }',
  '  mv "$cloning" "$clone"',
  "}",
];

const UNMADE = ["unmade() {", '  rm -rf "$making"', "  git worktree prune", "}"];

// Note that a worktree is made at a commit, so an empty repository's is made at one of the empty tree, which no ref keeps, and put on its branch unborn;
// where an agent on this Mac already committed on that branch, unpushed, the branch is the clone's, so the worktree starts detached at its commit instead,
// never on it with an index that stands that commit's files as deleted.
const SEEDED = [
  "seeded() {",
  ...SNAPSHOT_IDENTITY,
  '  git commit-tree "$(git hash-object -t tree /dev/null)" -m "An empty repository, before its first commit"',
  "}",
];

export function repositoryReachedScript(input: {
  readonly repository: string;
  readonly remote?: string | undefined;
}): string {
  return [
    ...nonInteractiveGit(WORKTREE_TIMING.STALL_SECONDS),
    `https=${shellQuoted(input.remote ?? `https://github.com/${input.repository}.git`)}`,
    'git ls-remote --quiet "$https" HEAD >/dev/null',
    "",
  ].join("\n");
}

export function agentWorktreeScript(input: {
  readonly repository: string;
  readonly clone: string;
  readonly worktree: string;
  readonly agentId: string;
  readonly branch: string | null;
  readonly remote?: string | undefined;
  readonly stallSeconds?: number | undefined;
}): string {
  const stallSeconds = input.stallSeconds ?? WORKTREE_TIMING.STALL_SECONDS;

  return [
    ...LOGIN_PATH,
    ...nonInteractiveGit(Math.max(1, Math.trunc(stallSeconds))),
    `clone=${shellQuoted(input.clone)}`,
    `worktree=${shellQuoted(input.worktree)}`,
    `branch=${shellQuoted(input.branch ?? "")}`,
    `archive=${shellQuoted(archiveRef(input.agentId))}`,
    `https=${shellQuoted(input.remote ?? `https://github.com/${input.repository}.git`)}`,
    ...SHARED_CLONE,
    CHECKOUT_BRANCH_FUNCTIONS,
    ...SEEDED,
    "brought_in() {",
    "  cloned || return 1",
    '  cd "$clone" || return 1',
    "  restoring=",
    "  unborn=",
    '  if head="$(git rev-parse --verify --quiet "$archive^1^{commit}")"; then',
    "    restoring=1",
    '  elif [ -n "$branch" ]; then',
    "    fetched=0",
    '    branch_fetched "$branch" || fetched=$?',
    `    if [ "$fetched" -eq ${CHECKOUT_BRANCH_EXIT.EMPTY} ]; then`,
    '      if ! head="$(git rev-parse --verify --quiet "refs/heads/$branch^{commit}")"; then',
    "        unborn=1",
    '        head="$(seeded)" || return 1',
    "      fi",
    '    elif [ "$fetched" -ne 0 ]; then',
    "      return 1",
    "    else",
    '      head="$(git rev-parse --verify --quiet "refs/remotes/origin/$branch^{commit}")" || return 1',
    "    fi",
    "  else",
    '    git fetch origin "+HEAD:refs/agent/default-head" || return 1',
    '    head="$(git rev-parse --verify --quiet "refs/agent/default-head^{commit}")" || return 1',
    "  fi",
    '  mkdir -p "$(dirname "$worktree")" || return 1',
    '  making="$worktree.making"',
    '  rm -rf "$making" || return 1',
    '  git worktree add --quiet --force --force --detach "$making" "$head" || { unmade; return 1; }',
    '  if [ -n "$unborn" ]; then',
    '    git -C "$making" symbolic-ref HEAD "refs/heads/$branch" || { unmade; return 1; }',
    // Note that an agent on the branch may have committed since it was read, so a branch that now resolves is started from detached and clean, as one that resolved already is.
    '    if git -C "$making" rev-parse --verify --quiet HEAD >/dev/null; then',
    '      git -C "$making" reset --quiet --hard || { unmade; return 1; }',
    '      git -C "$making" checkout --quiet --detach || { unmade; return 1; }',
    "    fi",
    "  fi",
    '  if [ -n "$restoring" ]; then',
    '    git -C "$making" restore --source="$archive" --worktree -- . || { unmade; return 1; }',
    "  fi",
    '  if [ -e "$worktree" ]; then rmdir "$worktree" || { unmade; return 1; }; fi',
    '  git worktree move "$making" "$worktree" || { unmade; return 1; }',
    '  if [ -n "$restoring" ]; then git update-ref -d "$archive"; fi',
    "}",
    ...UNMADE,
    '[ -e "$worktree/.git" ] && exit 0',
    "( opened )",
    "status=$?",
    'if [ "$status" -ne 0 ]; then',
    '  echo "▸ Could not make the agent\'s worktree of ${branch:-the default branch}." >&2',
    '  exit "$status"',
    "fi",
    "",
  ].join("\n");
}

export function agentSnapshotScript(input: {
  readonly worktree: string;
  readonly agentId: string;
}): string {
  return [
    ...LOGIN_PATH,
    ...SNAPSHOT_IDENTITY,
    `worktree=${shellQuoted(input.worktree)}`,
    `archive=${shellQuoted(archiveRef(input.agentId))}`,
    '[ -e "$worktree/.git" ] || exit 0',
    'cd "$worktree" || exit 1',
    'head="$(git rev-parse --verify --quiet "HEAD^{commit}")" || exit 1',
    'own_index="$(git rev-parse --path-format=absolute --git-path index)" || exit 1',
    'scratch="$(mktemp -d)" || exit 1',
    "trap 'rm -rf \"$scratch\"' EXIT",
    'export GIT_INDEX_FILE="$scratch/index"',
    'if [ -e "$own_index" ]; then cp "$own_index" "$GIT_INDEX_FILE" || exit 1; fi',
    "git add -A || exit 1",
    'tree="$(git write-tree)" || exit 1',
    '[ "$tree" = "$(git rev-parse "$head^{tree}")" ] && exit 0',
    'commit="$(git commit-tree -p "$head" -m "Archived agent work" "$tree")" || exit 1',
    'git update-ref "$archive" "$commit"',
    "",
  ].join("\n");
}

function mirrorPrefetchScript(input: {
  readonly repository: string;
  readonly clone: string;
  readonly worktree: string;
  readonly remote?: string | undefined;
}): string {
  return [
    ...LOGIN_PATH,
    ...nonInteractiveGit(WORKTREE_TIMING.STALL_SECONDS),
    `clone=${shellQuoted(input.clone)}`,
    `worktree=${shellQuoted(input.worktree)}`,
    `making=${shellQuoted(`${input.worktree}${MIRROR_MAKING_SUFFIX}`)}`,
    `https=${shellQuoted(input.remote ?? `https://github.com/${input.repository}.git`)}`,
    ...SHARED_CLONE,
    "brought_in() {",
    "  cloned || return 1",
    '  cd "$clone" || return 1',
    '  git fetch origin "+HEAD:refs/agent/default-head" || return 1',
    '  head="$(git rev-parse --verify --quiet "refs/agent/default-head^{commit}")" || return 1',
    '  mkdir -p "$(dirname "$making")" || return 1',
    '  rm -rf "$making" || return 1',
    '  git worktree add --quiet --force --force --detach "$making" "$head" || { unmade; return 1; }',
    "}",
    ...UNMADE,
    '[ -e "$worktree/.git" ] && exit 0',
    "( opened )",
    "",
  ].join("\n");
}

function mirrorWorktreeScript(input: {
  readonly repository: string;
  readonly clone: string;
  readonly worktree: string;
  readonly base: string;
  readonly prefetched: boolean;
  readonly remote?: string | undefined;
}): string {
  return [
    ...LOGIN_PATH,
    ...nonInteractiveGit(WORKTREE_TIMING.STALL_SECONDS),
    `clone=${shellQuoted(input.clone)}`,
    `worktree=${shellQuoted(input.worktree)}`,
    `making=${shellQuoted(`${input.worktree}${MIRROR_MAKING_SUFFIX}`)}`,
    `base=${shellQuoted(input.base)}`,
    `prefetched=${input.prefetched ? "1" : ""}`,
    `https=${shellQuoted(input.remote ?? `https://github.com/${input.repository}.git`)}`,
    ...SHARED_CLONE,
    "brought_in() {",
    "  cloned || return 1",
    '  cd "$clone" || return 1',
    '  git fetch origin "$base" || return 1',
    '  if [ -z "$prefetched" ] || [ ! -e "$making/.git" ]; then',
    '    mkdir -p "$(dirname "$making")" || return 1',
    '    rm -rf "$making" || return 1',
    '    git worktree add --quiet --force --force --detach "$making" "$base" || { unmade; return 1; }',
    "  fi",
    '  git -C "$making" checkout --quiet --detach "$base" || { unmade; return 1; }',
    '  rm -rf "$worktree" || { unmade; return 1; }',
    '  git worktree move "$making" "$worktree" || { unmade; return 1; }',
    "}",
    ...UNMADE,
    '[ -e "$worktree/.git" ] && exit 0',
    "( opened )",
    "",
  ].join("\n");
}

function mirrorListScript(worktree: string): string {
  return [
    ...LOGIN_PATH,
    `git -C ${shellQuoted(worktree)} ls-files -co --exclude-standard -z`,
    "",
  ].join("\n");
}

function mirrorRemovedScript(worktree: string): string {
  return [
    ...LOGIN_PATH,
    `worktree=${shellQuoted(worktree)}`,
    'common="$(git -C "$worktree" rev-parse --path-format=absolute --git-common-dir)" || exit 1',
    'git -C "$(dirname "$common")" worktree remove --force "$worktree"',
    "",
  ].join("\n");
}

export function mirrorPlatform(home: string): MirrorPlatformSeam {
  return {
    folder: mirrorsFolder(home),
    prefetchScript: (input) =>
      mirrorPrefetchScript({ ...input, clone: cloneFolder(worktreesRoot(home), input.repository) }),
    worktreeScript: (input) =>
      mirrorWorktreeScript({ ...input, clone: cloneFolder(worktreesRoot(home), input.repository) }),
    listScript: mirrorListScript,
    removeScript: mirrorRemovedScript,
  };
}
