import { CHECKOUT_BRANCH_EXIT, CHECKOUT_BRANCH_FUNCTIONS } from "@repo/features/checkout-branch";
import {
  CHECKOUT_IDENTITY_SCRIPT,
  type CheckoutIdentity,
  checkoutIdentityEnv,
} from "@repo/features/checkout-identity";
import { shellQuoted } from "@repo/features/shell-quote";
import { type CommandRun, scrubbedOutput } from "@repo/sandbox";
import { Data, Duration, Effect, Option, Tracer } from "effect";
import type { SecretEnv } from "./credential-folder.js";
import { cloneCommandEnv, type SandboxCredential } from "./github-credential.js";
import { inWorkspace, REPOSITORY_SANDBOX_CONTRACT } from "./repository-sandbox-contract.js";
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
  SANDBOX_REFUSED: "the sandbox could not be opened:",
  CHECKOUT_FAILED: "the repository could not be checked out. The call may be made again.",
} as const;

export const REPOSITORY_SHELL_BOUNDS = {
  CHECKOUT_TIMEOUT: Duration.minutes(5),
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

const CLONED_AT_BRANCH = [
  `if ! git clone --quiet ${SHARED_CLONE} --single-branch --branch "$${SANDBOX_VARIABLE.BRANCH}" "$${SANDBOX_VARIABLE.URL}" "$partial"; then`,
  '  rm -rf "$partial"',
  '  git init --quiet --shared=group "$partial"',
  `  git -C "$partial" remote add origin "$${SANDBOX_VARIABLE.URL}"`,
  `  (cd "$partial" && on_branch "$${SANDBOX_VARIABLE.BRANCH}") || { status=$?; rm -rf "$partial"; exit "$status"; }`,
  "fi",
];

const OLD_CHECKOUT = inWorkspace(SANDBOX_PATH.CHECKOUT);

const INTO_NAMED = `into="$${SANDBOX_VARIABLE.FOLDER}"`;

const UPSTREAM_NAMED = `git -C "$into" symbolic-ref refs/remotes/origin/HEAD "refs/remotes/origin/$${SANDBOX_VARIABLE.BRANCH}"`;

export const LANDED_INTO_FUNCTION = [
  "landed_into() {",
  '  if [ -e "$2/.git" ]; then return 0; fi',
  '  mkdir -p "$2"',
  '  if git --git-dir="$1/.git" rev-parse --quiet --verify HEAD >/dev/null; then',
  '    git --git-dir="$1/.git" --work-tree="$2" reset --hard --quiet || return 1',
  "  fi",
  '  mv -T "$1/.git" "$2/.git" 2>/dev/null || [ -e "$2/.git" ]',
  "}",
].join("\n");

const CHECKOUT_SCRIPT = [
  "set -e",
  GROUP_WRITES,
  LINK_SANDBOX_STATE_FOLDER,
  CHECKOUT_BRANCH_FUNCTIONS,
  LANDED_INTO_FUNCTION,
  INTO_NAMED,
  `if [ "$into" = ${OLD_CHECKOUT} ] && [ "$(cat ${SANDBOX_PATH.CHECKOUT_RECORD} 2>/dev/null)" != "$${SANDBOX_VARIABLE.REPOSITORY}" ] && [ -e "$into/.git" ]; then rm -rf "$into"; fi`,
  'partial="$into.$$"',
  'mkdir -p "$(dirname "$into")"',
  'rm -rf "$partial"',
  ...CLONED_AT_BRANCH,
  'if [ -e "$into/.git" ]; then',
  '  rm -rf "$partial"',
  'elif [ -d "$into" ]; then',
  '  landed_into "$partial" "$into" || { status=$?; rm -rf "$partial"; exit "$status"; }',
  '  rm -rf "$partial"',
  "else",
  '  mv "$partial" "$into"',
  "fi",
  UPSTREAM_NAMED,
  `mkdir -p ${SANDBOX_STATE_FOLDER}`,
  `printf '%s' "$${SANDBOX_VARIABLE.REPOSITORY}" > ${SANDBOX_PATH.CHECKOUT_RECORD}`,
].join("\n");

const NOT_HELD_EXIT = 3;

const WORKSPACE_CLAIM_SCRIPT = [
  "set -e",
  GROUP_WRITES,
  LINK_SANDBOX_STATE_FOLDER,
  INTO_NAMED,
  `folder="$${SANDBOX_VARIABLE.HELD_AT}"`,
  `if [ -L "$folder" ] || [ ! -d "$folder/.git" ]; then exit ${NOT_HELD_EXIT}; fi`,
  CHECKOUT_BRANCH_FUNCTIONS,
  `(cd "$folder" && on_branch "$${SANDBOX_VARIABLE.BRANCH}" "$${SANDBOX_VARIABLE.DEFAULT_BRANCH}")`,
  'if [ "$folder" != "$into" ]; then',
  '  rm -rf "$into"',
  '  mkdir -p "$(dirname "$into")"',
  '  mv "$folder" "$into"',
  `  ln -s "${SANDBOX_PATH.WORKSPACE}/$into" "$folder"`,
  "fi",
  UPSTREAM_NAMED,
  `mkdir -p ${SANDBOX_STATE_FOLDER}`,
  `printf '%s' "$${SANDBOX_VARIABLE.REPOSITORY}" > ${SANDBOX_PATH.CHECKOUT_RECORD}`,
].join("\n");

const WORKSPACE_LINK_SCRIPT = [
  "set -e",
  INTO_NAMED,
  `folder="$${SANDBOX_VARIABLE.HELD_AT}"`,
  'if [ -e "$folder" ] || [ -L "$folder" ]; then exit 0; fi',
  'mkdir -p "$(dirname "$folder")"',
  `ln -s "${SANDBOX_PATH.WORKSPACE}/$into" "$folder"`,
].join("\n");

export const CHECKOUT_SOURCE = {
  ORIGIN: "origin",
  WORKSPACE: "workspace",
  SNAPSHOT: "snapshot",
} as const;

export type CheckoutSource =
  | { readonly kind: typeof CHECKOUT_SOURCE.ORIGIN }
  | {
      readonly kind: typeof CHECKOUT_SOURCE.WORKSPACE;
      readonly folder: string;
      readonly heldAt: string;
    }
  | { readonly kind: typeof CHECKOUT_SOURCE.SNAPSHOT };

export interface BootCheckout {
  readonly fullName: string;
  readonly recordedAs: string;
  readonly folder: string;
  readonly branch: string;
  readonly defaultBranch: string;
  readonly identity: CheckoutIdentity;
  readonly source: CheckoutSource;
}

export const CHECKOUT_FELL_BACK = "vespin-checkout-fell-back";

function checkedOutFrom(source: CheckoutSource): readonly string[] {
  switch (source.kind) {
    case CHECKOUT_SOURCE.ORIGIN:
      return ["on_start_branch cloned || exit $?"];
    case CHECKOUT_SOURCE.SNAPSHOT:
      return [
        `if [ ! -d "$${SANDBOX_VARIABLE.FOLDER}/.git" ]; then on_start_branch cloned || exit $?; fi`,
      ];
    case CHECKOUT_SOURCE.WORKSPACE:
      return [
        "held=0",
        "on_start_branch claimed || held=$?",
        `if [ "$held" -eq ${NOT_HELD_EXIT} ]; then on_start_branch cloned || exit $?; elif [ "$held" -ne 0 ]; then exit "$held"; fi`,
        `if [ "$held" -ne 0 ] || [ ${shellQuoted(source.heldAt)} != ${shellQuoted(source.folder)} ]; then ${SANDBOX_VARIABLE.HELD_AT}=${shellQuoted(source.folder)} bash -c ${shellQuoted(WORKSPACE_LINK_SCRIPT)} || exit $?; fi`,
      ];
  }
}

export function bootCheckoutScript(checkout: BootCheckout): string {
  const { source } = checkout;

  const variables = {
    ...COMMAND_ENVIRONMENT,
    ...checkoutIdentityEnv(checkout.identity),
    [SANDBOX_VARIABLE.REPOSITORY]: checkout.recordedAs,
    [SANDBOX_VARIABLE.DEFAULT_BRANCH]: checkout.defaultBranch,
    [SANDBOX_VARIABLE.URL]: cloneUrl(checkout.fullName),
    [SANDBOX_VARIABLE.FOLDER]: inWorkspace(checkout.folder),
    ...(source.kind === CHECKOUT_SOURCE.WORKSPACE
      ? { [SANDBOX_VARIABLE.HELD_AT]: source.heldAt }
      : undefined),
  };

  const branch = `"$${SANDBOX_VARIABLE.BRANCH}"`;
  const defaultBranch = `"$${SANDBOX_VARIABLE.DEFAULT_BRANCH}"`;

  return [
    ...Object.entries(variables).map(([name, value]) => `export ${name}=${shellQuoted(value)}`),
    `cloned() { bash -c ${shellQuoted(CHECKOUT_SCRIPT)}; }`,
    `claimed() { bash -c ${shellQuoted(WORKSPACE_CLAIM_SCRIPT)}; }`,
    "on_start_branch() {",
    "  local status=0",
    `  export ${SANDBOX_VARIABLE.BRANCH}=${shellQuoted(checkout.branch)}`,
    '  "$1" || status=$?',
    `  if [ "$status" -eq ${CHECKOUT_BRANCH_EXIT.MISSING} ] && [ ${branch} != ${defaultBranch} ]; then`,
    `    echo ${CHECKOUT_FELL_BACK}`,
    `    export ${SANDBOX_VARIABLE.BRANCH}=${defaultBranch}`,
    "    status=0",
    '    "$1" || status=$?',
    "  fi",
    '  return "$status"',
    "}",
    ...checkedOutFrom(source),
    `cd "$${SANDBOX_VARIABLE.FOLDER}" || exit 1`,
    `bash -c ${shellQuoted(CHECKOUT_IDENTITY_SCRIPT)} || exit $?`,
    "git config core.sharedRepository group",
  ].join("\n");
}

export interface SandboxRunOptions {
  readonly command: string;
  readonly workingDirectory?: string;
  readonly env?: Record<string, string>;
  readonly secrets?: SecretEnv;
  readonly within?: Duration.Duration;
}

export interface RepositorySandbox {
  readonly run: (options: SandboxRunOptions, parent?: Tracer.AnySpan) => PromiseLike<CommandRun>;
}

export class RepositoryRefusal extends Data.TaggedError("RepositoryRefusal")<{
  readonly reason: string;
  readonly detail?: string | undefined;
  readonly branchMissing?: boolean | undefined;
  readonly transient?: boolean | undefined;
}> {}

export interface CheckoutRepository {
  readonly fullName: string;
  readonly defaultBranch: string;
  readonly folder: string;
  readonly recordedAs?: string;
}

function cloneUrl(repository: string): string {
  return `https://${GITHUB_HOST}/${repository}.git`;
}

export function stderrSaid(failed: CommandRun): string {
  return scrubbedOutput(failed.stderr)
    .trim()
    .slice(0, REPOSITORY_SHELL_BOUNDS.CHECKOUT_ERROR_MAX_CHARS);
}

const GIT_REFUSED_FOR_GOOD =
  /(returned error:|HTTP) 4(?!08|29)\d\d|authentication failed|repository .*not found|could not read (username|password)/i;

const GIT_UNREACHED =
  /(returned error:|HTTP) (5\d\d|408|429)|could not resolve host|temporary failure in name resolution|connection (reset|refused|timed out)|operation timed out|failed to connect|early eof|rpc failed|remote end hung up unexpectedly|gnutls|ssl_read|ssl_connect|tls connection|http\/2 stream \d+ was not closed cleanly/i;

function unreachedFor(stderr: string): boolean {
  return !GIT_REFUSED_FOR_GOOD.test(stderr) && GIT_UNREACHED.test(stderr);
}

export function gitRefusal(failed: CommandRun): RepositoryRefusal {
  const detail = stderrSaid(failed);

  return new RepositoryRefusal({
    reason:
      detail === ""
        ? REPOSITORY_REFUSAL.CHECKOUT_FAILED
        : `${REPOSITORY_REFUSAL.CHECKOUT_FAILED} git said: ${detail}`,
    ...(failed.exitCode === CHECKOUT_BRANCH_EXIT.MISSING ? { branchMissing: true } : undefined),
    ...(unreachedFor(scrubbedOutput(failed.stderr)) ? { transient: true } : undefined),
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
  credentials: readonly SandboxCredential[],
  options: SandboxRunOptions,
): Effect.fn.Return<void, RepositoryRefusal> {
  const ran = yield* runInSandbox(
    sandbox,
    {
      ...options,
      secrets: cloneCommandEnv(credentials),
      within: REPOSITORY_SHELL_BOUNDS.CHECKOUT_TIMEOUT,
    },
    REPOSITORY_REFUSAL.CHECKOUT_FAILED,
  ).pipe(
    Effect.timeoutOrElse({
      duration: REPOSITORY_SHELL_BOUNDS.CHECKOUT_TIMEOUT,
      orElse: () => new RepositoryRefusal({ reason: REPOSITORY_REFUSAL.CHECKOUT_FAILED }),
    }),
  );

  if (ran.exitCode !== 0) return yield* gitRefusal(ran);
});

export const cloneRepository = /* @__PURE__ */ Effect.fn("web/cloneRepository")(function* (
  sandbox: RepositorySandbox,
  confirmed: CheckoutRepository,
  credentials: readonly SandboxCredential[],
): Effect.fn.Return<void, RepositoryRefusal> {
  yield* underCloneCredential(sandbox, credentials, {
    command: CHECKOUT_SCRIPT,
    workingDirectory: SANDBOX_PATH.WORKSPACE,
    env: {
      ...COMMAND_ENVIRONMENT,
      [SANDBOX_VARIABLE.REPOSITORY]: confirmed.recordedAs ?? confirmed.fullName,
      [SANDBOX_VARIABLE.BRANCH]: confirmed.defaultBranch,
      [SANDBOX_VARIABLE.URL]: cloneUrl(confirmed.fullName),
      [SANDBOX_VARIABLE.FOLDER]: inWorkspace(confirmed.folder),
    },
  });
});

export const setCheckoutIdentity = /* @__PURE__ */ Effect.fn("web/setCheckoutIdentity")(function* (
  sandbox: RepositorySandbox,
  folder: string,
  identity: CheckoutIdentity,
): Effect.fn.Return<void, RepositoryRefusal> {
  const set = yield* runInSandbox(
    sandbox,
    {
      command: CHECKOUT_IDENTITY_SCRIPT,
      workingDirectory: folder,
      env: { ...COMMAND_ENVIRONMENT, ...checkoutIdentityEnv(identity) },
    },
    REPOSITORY_REFUSAL.CHECKOUT_FAILED,
  );

  if (set.exitCode !== 0) return yield* gitRefusal(set);
});
