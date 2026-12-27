import { createHash } from "node:crypto";
import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { type Agent, hasRepository, readAgentByKey } from "@repo/database/models/agent-store";
import { standingSessionsOf } from "@repo/database/models/recorded-session";
import type { ConversationTarget } from "@repo/database/models/writer";
import { redactCredentials } from "@repo/features/credential-redaction";
import { type SandboxRegistry, scrubbedOutput, UP_STATUSES } from "@repo/sandbox";
import { sameRepository } from "@repo/wire";
import { Duration, Effect, Option } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import { HostedEnvironment } from "../../environment.js";
import { FAN_OUT } from "../../fan-out.js";
import type { GitHubApp } from "../../github/github-app.js";
import { repositoryMember } from "../../github/workspace-repository.js";
import {
  agentSandboxOf,
  isRecordedSandbox,
  recordedSandboxRunning,
} from "../agent-sandbox-open.js";
import { agentUserCommand } from "../agent-user-command.js";
import { boxGitEnv } from "../box-git-env.js";
import { ranWithCredentialFolder, type SecretEnv } from "../credential-folder.js";
import { githubCommandEnv, sandboxCredentialOf } from "../github-credential.js";
import { ownFolderOf, repositoryFolderOf } from "../repository-folder.js";
import { REPOSITORY_SANDBOX_CONTRACT } from "../repository-sandbox-contract.js";
import type { BoxClaims } from "../sandbox-git-credential-token.js";
import { sessionPlacedSandbox } from "../sandbox-placement.js";
import { workedRepositories } from "../worked-repositories.js";
import { CODER } from "./bounds.js";
import { agentRepositoryToken, type CheckoutRefused, repositoryCredentialOf } from "./checkout.js";

export const SNAPSHOT = {
  TIMEOUT: Duration.seconds(30),
  STDERR_TAIL: 600,
} as const;

export const SNAPSHOT_MISS = {
  ON_DEVICE: "on-device",
  FAILED: "failed",
  NO_OWN_REPOSITORY: "no-own-repository",
} as const;

type SnapshotMiss = (typeof SNAPSHOT_MISS)[keyof typeof SNAPSHOT_MISS];

export type SnapshotOutcome =
  | {
      readonly copied: true;
      readonly branch: string;
      readonly commit: string;
      readonly uncommitted: boolean;
    }
  | { readonly copied: false; readonly miss: SnapshotMiss };

export interface RepositoryCopy {
  readonly repository: string;
  readonly copy: SnapshotOutcome;
}

export interface SourceCopies {
  readonly copy: SnapshotOutcome;
  readonly beside: readonly RepositoryCopy[];
}

export interface SnapshotAsk<R> {
  readonly sessionId: string;
  readonly folder: string;
  readonly branch: string;
  readonly message: string;
  readonly env: (
    claims: BoxClaims,
  ) => Effect.Effect<SecretEnv | undefined, CheckoutRefused | StoreFailure, R>;
}

const UNCOPIED_PATHS: readonly string[] = [
  "**/.env",
  "**/.env.local",
  "**/.env.*.local",
  "**/*.pem",
  "**/*.key",
  "**/*.p12",
  "**/id_rsa",
  "**/id_ed25519",
];

const COPIED_PATHSPEC = `. ${UNCOPIED_PATHS.map((path) => `':(exclude,glob)${path}'`).join(" ")}`;

const SNAPSHOT_SCRIPT = [
  "set -eu",
  "index_dir=$(mktemp -d)",
  "trap 'rm -rf \"$index_dir\"' EXIT",
  'GIT_INDEX_FILE="$index_dir/index"',
  "export GIT_INDEX_FILE",
  "head=$(git rev-parse --verify HEAD)",
  'git read-tree "$head"',
  `git add -A -- ${COPIED_PATHSPEC}`,
  "tree=$(git write-tree)",
  'if [ "$tree" = "$(git rev-parse "$head^{tree}")" ]; then commit=$head; else commit=$(git commit-tree "$tree" -p "$head" -m "$2"); fi',
  'git push --quiet --no-verify --force origin "$commit:refs/heads/$1"',
  'printf \'%s %s\\n\' "$commit" "$head"',
].join("\n");

const WORK_SCRIPT = [
  "holds_work() {",
  '  cd "$1" || return 0',
  `  changed=$(git status --porcelain -- ${COPIED_PATHSPEC}) || return 0`,
  '  if [ -n "$changed" ]; then return 0; fi',
  "  if ! git rev-parse --quiet --verify HEAD >/dev/null; then return 1; fi",
  "  base=refs/remotes/origin/HEAD",
  '  if ! git rev-parse --quiet --verify "$base" >/dev/null; then base=--remotes; fi',
  '  ahead=$(git rev-list -n 1 HEAD --not "$base") || return 0',
  '  [ -n "$ahead" ]',
  "}",
  'for folder in "$@"; do',
  `  if [ -e "$folder/.git" ]; then (if holds_work "$folder"; then printf '%s\\n' "$folder"; fi) & fi`,
  "done",
  "wait",
].join("\n");

function printedCommits(
  stdout: string,
): { readonly commit: string; readonly head: string } | undefined {
  const last = stdout.trim().split("\n").at(-1) ?? "";
  const [commit, head] = last.split(" ");
  const sha = /^[0-9a-f]{40,64}$/u;

  return commit !== undefined && head !== undefined && sha.test(commit) && sha.test(head)
    ? { commit, head }
    : undefined;
}

function stderrTail(stderr: string): string {
  const line = redactCredentials(scrubbedOutput(stderr))
    .trim()
    .replace(/\s*\n\s*/gu, " / ");

  return line.slice(-SNAPSHOT.STDERR_TAIL);
}

const runningSource = (sessionId: string) =>
  Effect.gen(function* () {
    const sandboxes = yield* sessionPlacedSandbox(sessionId);
    const sandbox = yield* agentSandboxOf(sandboxes, sessionId);

    if (sandbox === undefined) return undefined;

    if (!UP_STATUSES.has(sandbox.status) && !(yield* isRecordedSandbox(sessionId, sandbox))) {
      return undefined;
    }

    const running = yield* recordedSandboxRunning(sandboxes, sessionId, sandbox);

    return running === undefined ? undefined : { sandboxes, running };
  });

const copyIn = <R>(ask: SnapshotAsk<R>) =>
  Effect.gen(function* () {
    const source = yield* runningSource(ask.sessionId);

    if (source === undefined) return { copied: false, miss: SNAPSHOT_MISS.FAILED } as const;
    const { sandboxes, running } = source;
    const env = yield* ask.env({ session: ask.sessionId, ...running });

    if (env === undefined) {
      yield* Effect.logWarning("the source's work was not copied: its git proxy was not set up");

      return { copied: false, miss: SNAPSHOT_MISS.FAILED } as const;
    }

    const ran = yield* ranWithCredentialFolder(sandboxes, running, (folder) =>
      agentUserCommand({
        command: "sh",
        args: ["-c", SNAPSHOT_SCRIPT, "sh", ask.branch, ask.message],
        cwd: ask.folder,
        env: folder.opened(env),
      }),
    );

    const printed = ran.exitCode === 0 ? printedCommits(ran.stdout) : undefined;

    if (printed === undefined) {
      yield* Effect.logWarning(
        `the source's work was not copied: the copy exited ${ran.exitCode}: ${stderrTail(ran.stderr)}`,
      );

      return { copied: false, miss: SNAPSHOT_MISS.FAILED } as const;
    }

    return {
      copied: true,
      branch: ask.branch,
      commit: printed.commit,
      uncommitted: printed.commit !== printed.head,
    } as const;
  });

export const snapshotSource = /* @__PURE__ */ Effect.fn("web/snapshotSource")(function* <R>(
  ask: SnapshotAsk<R>,
): Effect.fn.Return<SnapshotOutcome, never, R | DatabaseServices | SandboxRegistry> {
  const outcome = yield* copyIn(ask).pipe(
    Effect.timeoutOption(SNAPSHOT.TIMEOUT),
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning(`the source's work was not copied: ${String(failure)}`),
        Option.some<SnapshotOutcome>({ copied: false, miss: SNAPSHOT_MISS.FAILED }),
      ),
    ),
  );

  if (Option.isSome(outcome)) return outcome.value;
  yield* Effect.logWarning("the source's work was not copied in time");

  return { copied: false, miss: SNAPSHOT_MISS.FAILED };
});

const foldersWithWork = Effect.fnUntraced(function* (
  sessionId: string,
  folders: readonly string[],
) {
  if (folders.length === 0) return Option.some<ReadonlySet<string>>(new Set());
  const source = yield* runningSource(sessionId);

  if (source === undefined) return Option.none();

  const ran = yield* source.sandboxes.run(
    source.running,
    agentUserCommand({
      command: "sh",
      args: ["-c", WORK_SCRIPT, "sh", ...folders],
      cwd: REPOSITORY_SANDBOX_CONTRACT.PATH.WORKSPACE,
    }),
  );

  if (ran.exitCode === 0) {
    return Option.some<ReadonlySet<string>>(new Set(ran.stdout.split("\n")));
  }

  yield* Effect.logWarning(
    `the source's repositories were not read: exited ${ran.exitCode}: ${stderrTail(ran.stderr)}`,
  );

  return Option.none();
});

const besideWithWork = (userId: string, source: Agent, sessionId: string) =>
  Effect.gen(function* () {
    const beside = (yield* workedRepositories(userId, source))
      .filter(({ repository }) => !sameRepository(repository, source.repository))
      .map(({ repository }) => ({ repository, folder: repositoryFolderOf(source, repository) }));

    const found = yield* foldersWithWork(
      sessionId,
      beside.map(({ folder }) => folder),
    );

    return Option.map(found, (folders) => beside.filter(({ folder }) => folders.has(folder)));
  }).pipe(
    Effect.timeoutOption(SNAPSHOT.TIMEOUT),
    Effect.map(Option.flatten),
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning(`the source's repositories were not read: ${String(failure)}`),
        Option.none(),
      ),
    ),
  );

const pushEnv = Effect.fnUntraced(function* (
  target: ConversationTarget,
  source: Agent,
  repository: string,
  claims: BoxClaims,
) {
  const onMemberToken = (yield* repositoryMember(source, repository)) !== undefined;

  if (onMemberToken) {
    const hosted = yield* Effect.serviceOption(HostedEnvironment);

    if (Option.isNone(hosted)) return undefined;

    return yield* boxGitEnv(claims, source).pipe(
      Effect.provideService(HostedEnvironment, hosted.value),
    );
  }

  const minted = yield* agentRepositoryToken(target, source, repository);

  return githubCommandEnv(sandboxCredentialOf(repositoryCredentialOf(minted)));
});

const TAKEN_UP = { CONTINUED: "continued", FORKED: "forked" } as const;

function snapshotBranch(source: Agent, forked: boolean, idempotencyKey: string): string {
  const base = source.branch ?? `${CODER.BRANCH_PREFIX}agent-${source.id.slice(0, 8)}`;
  const start = createHash("sha256").update(idempotencyKey).digest("hex").slice(0, 8);

  return `${base}-${forked ? TAKEN_UP.FORKED : TAKEN_UP.CONTINUED}-${start}`;
}

export type SourceCopyServices =
  | DatabaseServices
  | HttpClient.HttpClient
  | GitHubApp
  | SandboxRegistry;

export const copySourceWork = /* @__PURE__ */ Effect.fn("web/copySourceWork")(function* (
  userId: string,
  source: Agent,
  forked: boolean,
  idempotencyKey: string,
): Effect.fn.Return<SourceCopies, never, SourceCopyServices> {
  const missed: SourceCopies = {
    copy: { copied: false, miss: SNAPSHOT_MISS.FAILED },
    beside: [],
  };

  return yield* Effect.gen(function* () {
    if (Option.isSome(yield* readAgentByKey(userId, idempotencyKey))) {
      return missed;
    }

    const [session] = yield* standingSessionsOf(source.userId, [source.conversationId]);

    if (session === undefined) return missed;
    const { sessionId } = session;
    const target = { userId, conversationId: source.conversationId };

    const copied = (named: string, folder: string) =>
      snapshotSource({
        sessionId,
        folder,
        branch: snapshotBranch(source, forked, idempotencyKey),
        message: `Snapshot of ${source.title ?? source.model} for ${forked ? TAKEN_UP.FORKED : TAKEN_UP.CONTINUED} agent`,
        env: (claims) => pushEnv(target, source, named, claims),
      });

    const withWork = yield* besideWithWork(userId, source, sessionId);

    const own: SnapshotOutcome = hasRepository(source)
      ? yield* copied(source.repository, ownFolderOf(source))
      : {
          copied: false,
          miss: Option.isSome(withWork) ? SNAPSHOT_MISS.NO_OWN_REPOSITORY : SNAPSHOT_MISS.FAILED,
        };

    const beside = yield* Effect.forEach(
      Option.getOrElse(withWork, () => []),
      ({ repository: named, folder }) =>
        Effect.map(copied(named, folder), (copy): RepositoryCopy => ({ repository: named, copy })),
      { concurrency: FAN_OUT.SANDBOX },
    );

    return { copy: own, beside };
  }).pipe(
    Effect.catch((failure) =>
      Effect.as(Effect.logWarning(`the source's work was not copied: ${String(failure)}`), missed),
    ),
  );
});
