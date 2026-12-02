import {
  CHECKOUT_IDENTITY_SCRIPT,
  type CheckoutIdentity,
  checkoutIdentityEnv,
} from "@repo/features/checkout-identity";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import type { CommandRun, SandboxError } from "@repo/sandbox";
import { Data, Duration, Effect, Option, type Redacted, Tracer } from "effect";
import type { GitHubTokenAccess } from "../github/github-app.js";
import { REPOSITORY_SANDBOX_CONTRACT } from "./repository-sandbox-contract.js";
import type { FirewallSources } from "./sandbox-firewall.js";
import { LINK_SANDBOX_STATE_FOLDER, SANDBOX_STATE_FOLDER } from "./sandbox-state-folder.js";

export const REPOSITORY_REFUSAL = {
  NO_REPOSITORY:
    "this task has no repository yet; the developer picks one in the app. " +
    "Nothing of the code has been read.",
  NOT_REACHABLE:
    "the task's repository is not reachable through the GitHub installation connected to the task's workspace: " +
    "the App may have been removed from it, or the workspace's GitHub disconnected. " +
    "The developer picks a reachable repository in the app. Nothing of the code has been read.",
  GITHUB_UNAVAILABLE:
    "GitHub could not be read to confirm the repository. The call may be made again.",
  SANDBOX_UNAVAILABLE: "the sandbox could not be opened. The call may be made again.",
  NO_FIREWALL:
    "the sandbox cannot carry the repository's credential, so the repository could " +
    "not be checked out.",
  CHECKOUT_FAILED: "the repository could not be checked out. The call may be made again.",
} as const;

const REPOSITORY_SHELL_BOUNDS = {
  CHECKOUT_TIMEOUT: Duration.minutes(5),
  BATCH_TIMEOUT: Duration.minutes(10),
  BATCH_PARALLEL: 8,
  CHECKOUT_ERROR_MAX_CHARS: 500,
} as const;

const { PATH: SANDBOX_PATH, VARIABLE: SANDBOX_VARIABLE } = REPOSITORY_SANDBOX_CONTRACT;

const GITHUB_HOST = "github.com";

const COMMAND_ENVIRONMENT = {
  PAGER: "cat",
  GIT_PAGER: "cat",
  GIT_OPTIONAL_LOCKS: "0",
  GIT_TERMINAL_PROMPT: "0",
  TERM: "dumb",
} as const;

export const GROUP_WRITES = "umask 0002";

const SHARED_CLONE = "-c core.sharedRepository=group";

const CHECKOUT_SCRIPT = [
  "set -e",
  GROUP_WRITES,
  LINK_SANDBOX_STATE_FOLDER,
  `if [ "$(cat ${SANDBOX_PATH.CHECKOUT_RECORD} 2>/dev/null)" != "$${SANDBOX_VARIABLE.REPOSITORY}" ]; then rm -rf repository; fi`,
  'partial="repository.$$"',
  'rm -rf "$partial"',
  `if ! git clone --quiet ${SHARED_CLONE} --single-branch --branch "$${SANDBOX_VARIABLE.BRANCH}" "$${SANDBOX_VARIABLE.URL}" "$partial"; then`,
  `  head="$(git ls-remote "$${SANDBOX_VARIABLE.URL}" HEAD)"`,
  '  test -z "$head"',
  '  rm -rf "$partial"',
  `  git clone --quiet ${SHARED_CLONE} "$${SANDBOX_VARIABLE.URL}" "$partial"`,
  `  git -C "$partial" symbolic-ref HEAD "refs/heads/$${SANDBOX_VARIABLE.BRANCH}"`,
  "fi",
  'if [ -d repository ]; then rm -rf "$partial"; else mv "$partial" repository; fi',
  `mkdir -p ${SANDBOX_STATE_FOLDER}`,
  `printf '%s' "$${SANDBOX_VARIABLE.REPOSITORY}" > ${SANDBOX_PATH.CHECKOUT_RECORD}`,
].join("\n");

const EXTRA_CHECKOUT_SCRIPT = [
  "set -e",
  GROUP_WRITES,
  `folder="$${SANDBOX_VARIABLE.FOLDER}"`,
  'if [ -d "$folder/.git" ]; then exit 0; fi',
  'partial="$folder.$$"',
  'rm -rf "$partial"',
  `if ! git clone --quiet ${SHARED_CLONE} --single-branch --branch "$${SANDBOX_VARIABLE.BRANCH}" "$${SANDBOX_VARIABLE.URL}" "$partial"; then`,
  `  head="$(git ls-remote "$${SANDBOX_VARIABLE.URL}" HEAD)"`,
  '  test -z "$head"',
  '  rm -rf "$partial"',
  `  git clone --quiet ${SHARED_CLONE} "$${SANDBOX_VARIABLE.URL}" "$partial"`,
  `  git -C "$partial" symbolic-ref HEAD "refs/heads/$${SANDBOX_VARIABLE.BRANCH}"`,
  "fi",
  'rm -rf "$folder"',
  'mv "$partial" "$folder"',
].join("\n");

const WORKSPACE_SYNC_SCRIPT = [
  "set -e",
  GROUP_WRITES,
  `folder="$${SANDBOX_VARIABLE.FOLDER}"`,
  'if [ -d "$folder/.git" ]; then',
  '  cd "$folder"',
  `  if git fetch --quiet origin "$${SANDBOX_VARIABLE.BRANCH}"; then`,
  `    git checkout --quiet -B "$${SANDBOX_VARIABLE.BRANCH}" FETCH_HEAD`,
  "    exit 0",
  "  fi",
  "  if git rev-parse --quiet --verify HEAD >/dev/null; then exit 1; fi",
  '  head="$(git ls-remote origin HEAD)"',
  '  test -z "$head"',
  "  exit 0",
  "fi",
  'mkdir -p "$(dirname "$folder")"',
  ...EXTRA_CHECKOUT_SCRIPT.split("\n").slice(4),
].join("\n");

const WORKSPACE_BATCH_SCRIPT = [
  `export ${SANDBOX_VARIABLE.SYNC_ONE}`,
  "synced() {",
  '  read -r folder branch url <<< "$1"',
  `  ${SANDBOX_VARIABLE.FOLDER}="$folder" ${SANDBOX_VARIABLE.BRANCH}="$branch" ${SANDBOX_VARIABLE.URL}="$url" bash -c "$${SANDBOX_VARIABLE.SYNC_ONE}" >/dev/null 2>&1 || echo "failed $folder"`,
  "}",
  "export -f synced",
  `printf '%s\\n' "$${SANDBOX_VARIABLE.SYNC_LIST}" | xargs -r -d '\\n' -n 1 -P ${REPOSITORY_SHELL_BOUNDS.BATCH_PARALLEL} bash -c 'synced "$1"' _`,
].join("\n");

export interface WorkspaceSync {
  readonly fullName: string;
  readonly branch: string;
  readonly folder: string;
  readonly token: Redacted.Redacted;
  readonly access: GitHubTokenAccess;
}

const WORKSPACE_PRUNE_SCRIPT = [
  "set -e",
  `keep="$${SANDBOX_VARIABLE.KEEP}"`,
  "for git in */*/.git */.[!.]*/.git; do",
  '  [ -d "$git" ] || continue',
  '  folder="$(dirname "$git")"',
  '  if ! printf "%s\\n" "$keep" | grep -qxF "$folder"; then rm -rf "$folder"; fi',
  "done",
].join("\n");

const NOT_HELD_EXIT = 3;

const WORKSPACE_CLAIM_SCRIPT = [
  "set -e",
  GROUP_WRITES,
  LINK_SANDBOX_STATE_FOLDER,
  `folder="$${SANDBOX_VARIABLE.FOLDER}"`,
  `if [ -L "$folder" ] || [ ! -d "$folder/.git" ]; then exit ${NOT_HELD_EXIT}; fi`,
  `branch="$${SANDBOX_VARIABLE.BRANCH}"`,
  'refspec="+refs/heads/$branch:refs/remotes/origin/$branch"',
  'if ! git -C "$folder" config --get-all remote.origin.fetch | grep -qxF "$refspec"; then git -C "$folder" remote set-branches --add origin "$branch"; fi',
  'if git -C "$folder" fetch --quiet origin "$refspec"; then',
  '  git -C "$folder" checkout --quiet -B "$branch" --track "origin/$branch"',
  "else",
  '  if git -C "$folder" rev-parse --quiet --verify HEAD >/dev/null; then exit 1; fi',
  '  head="$(git -C "$folder" ls-remote origin HEAD)"',
  '  test -z "$head"',
  '  git -C "$folder" symbolic-ref HEAD "refs/heads/$branch"',
  "fi",
  "rm -rf repository",
  'mv "$folder" repository',
  `ln -s ${SANDBOX_PATH.CHECKOUT} "$folder"`,
  `mkdir -p ${SANDBOX_STATE_FOLDER}`,
  `printf '%s' "$${SANDBOX_VARIABLE.REPOSITORY}" > ${SANDBOX_PATH.CHECKOUT_RECORD}`,
].join("\n");

const WORKSPACE_LINK_SCRIPT = [
  "set -e",
  `folder="$${SANDBOX_VARIABLE.FOLDER}"`,
  'if [ -e "$folder" ] || [ -L "$folder" ]; then exit 0; fi',
  'mkdir -p "$(dirname "$folder")"',
  `ln -s ${SANDBOX_PATH.CHECKOUT} "$folder"`,
].join("\n");

export interface RepositoryFirewall {
  readonly write: (sources: FirewallSources) => Effect.Effect<void, SandboxError>;
  readonly carries?: string;
}

export interface SandboxRunOptions {
  readonly command: string;
  readonly workingDirectory?: string;
  readonly env?: Record<string, string>;
}

export interface RepositorySandbox {
  readonly run: (options: SandboxRunOptions, parent?: Tracer.AnySpan) => PromiseLike<CommandRun>;
  readonly firewall?: RepositoryFirewall;
}

export class RepositoryRefusal extends Data.TaggedError("RepositoryRefusal")<{
  readonly reason: string;
  readonly detail?: string | undefined;
}> {}

export interface CheckoutRepository {
  readonly fullName: string;
  readonly defaultBranch: string;
  readonly recordedAs?: string;
}

interface CloneAccess {
  readonly access?: GitHubTokenAccess;
}

function cloneUrl(repository: string): string {
  return `https://${GITHUB_HOST}/${repository}.git`;
}

function gitRefusal(failed: CommandRun): RepositoryRefusal {
  const detail = failed.stderr.trim().slice(0, REPOSITORY_SHELL_BOUNDS.CHECKOUT_ERROR_MAX_CHARS);

  return new RepositoryRefusal({
    reason:
      detail === ""
        ? REPOSITORY_REFUSAL.CHECKOUT_FAILED
        : `${REPOSITORY_REFUSAL.CHECKOUT_FAILED} git said: ${detail}`,
  });
}

export function runInSandbox(
  sandbox: RepositorySandbox,
  options: SandboxRunOptions,
  refusal: string,
) {
  return Effect.flatMap(Effect.serviceOption(Tracer.ParentSpan), (parent) =>
    Effect.tryPromise({
      try: () => sandbox.run(options, Option.getOrUndefined(parent)),
      catch: (thrown) =>
        new RepositoryRefusal({
          reason: refusal,
          ...(thrown instanceof Error ? { detail: thrown.message } : undefined),
        }),
    }),
  );
}

const underCloneCredential = /* @__PURE__ */ Effect.fn("web/underCloneCredential")(function* (
  sandbox: RepositorySandbox,
  fullName: string,
  token: Redacted.Redacted,
  access: GitHubTokenAccess,
  run: Effect.Effect<CommandRun, RepositoryRefusal>,
  accepted: readonly number[] = [0],
): Effect.fn.Return<number, RepositoryRefusal> {
  const firewall = sandbox.firewall;

  if (firewall === undefined)
    return yield* new RepositoryRefusal({ reason: REPOSITORY_REFUSAL.NO_FIREWALL });
  const refused = () => new RepositoryRefusal({ reason: REPOSITORY_REFUSAL.CHECKOUT_FAILED });

  const timed = run.pipe(
    Effect.timeoutOrElse({
      duration: REPOSITORY_SHELL_BOUNDS.CHECKOUT_TIMEOUT,
      orElse: () => new RepositoryRefusal({ reason: REPOSITORY_REFUSAL.CHECKOUT_FAILED }),
    }),
  );

  const carried = firewall.carries?.toLowerCase() === fullName.toLowerCase();
  const withdrawn = firewall.write({}).pipe(Effect.mapError(refused));

  const ended = yield* (
    carried
      ? timed
      : firewall.write({ clone: { fullName, token, access } }).pipe(
          Effect.mapError(refused),
          Effect.andThen(timed),
          Effect.onInterrupt(() => Effect.ignore(withdrawn)),
        )
  ).pipe(Effect.exit);

  if (!carried) yield* withdrawn;
  const ran = yield* ended;

  if (!accepted.includes(ran.exitCode)) return yield* gitRefusal(ran);

  return ran.exitCode;
});

export const cloneRepository = /* @__PURE__ */ Effect.fn("web/cloneRepository")(function* (
  sandbox: RepositorySandbox,
  confirmed: CheckoutRepository,
  token: Redacted.Redacted,
  { access = { kind: GITHUB_ACCESS.APP } }: CloneAccess = {},
): Effect.fn.Return<void, RepositoryRefusal> {
  const clone = runInSandbox(
    sandbox,
    {
      command: CHECKOUT_SCRIPT,
      workingDirectory: SANDBOX_PATH.WORKSPACE,
      env: {
        ...COMMAND_ENVIRONMENT,
        [SANDBOX_VARIABLE.REPOSITORY]: confirmed.recordedAs ?? confirmed.fullName,
        [SANDBOX_VARIABLE.BRANCH]: confirmed.defaultBranch,
        [SANDBOX_VARIABLE.URL]: cloneUrl(confirmed.fullName),
      },
    },
    REPOSITORY_REFUSAL.CHECKOUT_FAILED,
  );

  yield* underCloneCredential(sandbox, confirmed.fullName, token, access, clone);
});

export const syncedWorkspaceRepositories = /* @__PURE__ */ Effect.fn(
  "web/syncWorkspaceRepositories",
)(function* (
  sandbox: RepositorySandbox,
  batch: readonly WorkspaceSync[],
): Effect.fn.Return<readonly string[], RepositoryRefusal> {
  const firewall = sandbox.firewall;

  if (firewall === undefined) {
    return yield* new RepositoryRefusal({ reason: REPOSITORY_REFUSAL.NO_FIREWALL });
  }

  const refused = () => new RepositoryRefusal({ reason: REPOSITORY_REFUSAL.CHECKOUT_FAILED });
  const withdrawn = firewall.write({}).pipe(Effect.mapError(refused));

  const run = runInSandbox(
    sandbox,
    {
      command: WORKSPACE_BATCH_SCRIPT,
      workingDirectory: SANDBOX_PATH.WORKSPACE,
      env: {
        ...COMMAND_ENVIRONMENT,
        [SANDBOX_VARIABLE.SYNC_ONE]: WORKSPACE_SYNC_SCRIPT,
        [SANDBOX_VARIABLE.SYNC_LIST]: batch
          .map((each) => [each.folder, each.branch, cloneUrl(each.fullName)].join(" "))
          .join("\n"),
      },
    },
    REPOSITORY_REFUSAL.CHECKOUT_FAILED,
  ).pipe(
    Effect.timeoutOrElse({
      duration: REPOSITORY_SHELL_BOUNDS.BATCH_TIMEOUT,
      orElse: () => Effect.fail(refused()),
    }),
  );

  const clones = batch.map(({ fullName, token, access }) => ({ fullName, token, access }));

  const ended = yield* firewall.write({ clones }).pipe(
    Effect.mapError(refused),
    Effect.andThen(run),
    Effect.onInterrupt(() => Effect.ignore(withdrawn)),
    Effect.exit,
  );

  yield* withdrawn;
  const ran = yield* ended;

  if (ran.exitCode !== 0) return yield* gitRefusal(ran);

  return ran.stdout
    .split("\n")
    .filter((line) => line.startsWith("failed "))
    .map((line) => line.slice("failed ".length));
});

export const prunedWorkspaceFolders = /* @__PURE__ */ Effect.fn("web/pruneWorkspaceFolders")(
  function* (
    sandbox: RepositorySandbox,
    keep: readonly string[],
  ): Effect.fn.Return<void, RepositoryRefusal> {
    const pruned = yield* runInSandbox(
      sandbox,
      {
        command: WORKSPACE_PRUNE_SCRIPT,
        workingDirectory: SANDBOX_PATH.WORKSPACE,
        env: { ...COMMAND_ENVIRONMENT, [SANDBOX_VARIABLE.KEEP]: keep.join("\n") },
      },
      REPOSITORY_REFUSAL.CHECKOUT_FAILED,
    );

    if (pruned.exitCode !== 0) return yield* gitRefusal(pruned);
  },
);

export const claimWorkspaceCheckout = /* @__PURE__ */ Effect.fn("web/claimWorkspaceCheckout")(
  function* (
    sandbox: RepositorySandbox,
    confirmed: CheckoutRepository & { readonly folder: string },
    token: Redacted.Redacted,
    access: GitHubTokenAccess,
  ): Effect.fn.Return<boolean, RepositoryRefusal> {
    const claim = runInSandbox(
      sandbox,
      {
        command: WORKSPACE_CLAIM_SCRIPT,
        workingDirectory: SANDBOX_PATH.WORKSPACE,
        env: {
          ...COMMAND_ENVIRONMENT,
          [SANDBOX_VARIABLE.FOLDER]: confirmed.folder,
          [SANDBOX_VARIABLE.REPOSITORY]: confirmed.recordedAs ?? confirmed.fullName,
          [SANDBOX_VARIABLE.BRANCH]: confirmed.defaultBranch,
        },
      },
      REPOSITORY_REFUSAL.CHECKOUT_FAILED,
    );

    const exit = yield* underCloneCredential(sandbox, confirmed.fullName, token, access, claim, [
      0,
      NOT_HELD_EXIT,
    ]);

    return exit === 0;
  },
);

export const linkWorkspaceFolder = /* @__PURE__ */ Effect.fn("web/linkWorkspaceFolder")(function* (
  sandbox: RepositorySandbox,
  folder: string,
): Effect.fn.Return<void, RepositoryRefusal> {
  const linked = yield* runInSandbox(
    sandbox,
    {
      command: WORKSPACE_LINK_SCRIPT,
      workingDirectory: SANDBOX_PATH.WORKSPACE,
      env: { ...COMMAND_ENVIRONMENT, [SANDBOX_VARIABLE.FOLDER]: folder },
    },
    REPOSITORY_REFUSAL.CHECKOUT_FAILED,
  );

  if (linked.exitCode !== 0) return yield* gitRefusal(linked);
});

export const setCheckoutIdentity = /* @__PURE__ */ Effect.fn("web/setCheckoutIdentity")(function* (
  sandbox: RepositorySandbox,
  identity: CheckoutIdentity,
): Effect.fn.Return<void, RepositoryRefusal> {
  const set = yield* runInSandbox(
    sandbox,
    {
      command: CHECKOUT_IDENTITY_SCRIPT,
      workingDirectory: SANDBOX_PATH.CHECKOUT,
      env: { ...COMMAND_ENVIRONMENT, ...checkoutIdentityEnv(identity) },
    },
    REPOSITORY_REFUSAL.CHECKOUT_FAILED,
  );

  if (set.exitCode !== 0) return yield* gitRefusal(set);
});
