import { createHash } from "node:crypto";
import type { DatabaseServices } from "@repo/database/core/query";
import { type Agent, hasRepository, readAgentByKey } from "@repo/database/models/agent-store";
import { standingSessionsOf } from "@repo/database/models/recorded-session";
import { redactCredentials } from "@repo/features/credential-redaction";
import {
  type ListedSandbox,
  SANDBOX_STATUS,
  type SandboxRegistry,
  type SandboxRunning,
  scrubbedOutput,
  UP_STATUSES,
} from "@repo/sandbox";
import { Duration, Effect, Option } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import type { GitHubApp } from "../../github/github-app.js";
import {
  agentSandboxOf,
  isPutAway,
  isRecordedSandbox,
  savedSandboxRunning,
} from "../agent-sandbox-open.js";
import { githubCommandEnv, type RepositoryCredential } from "../github-credential.js";
import { REPOSITORY_SANDBOX_CONTRACT } from "../repository-sandbox-contract.js";
import { sessionPlacedSandbox } from "../sandbox-placement.js";
import { CODER } from "./bounds.js";
import { agentRepositoryToken, repositoryCredentialOf } from "./checkout.js";

export const SNAPSHOT = {
  TIMEOUT: Duration.seconds(30),
  STDERR_TAIL: 600,
} as const;

export const SNAPSHOT_MISS = {
  STARTED: "started",
  MOVED: "moved",
  NO_SANDBOX: "no-sandbox",
  ON_DEVICE: "on-device",
  FAILED: "failed",
  TIMED_OUT: "timed-out",
} as const;

export type SnapshotMiss = (typeof SNAPSHOT_MISS)[keyof typeof SNAPSHOT_MISS];

export type SnapshotOutcome =
  | {
      readonly copied: true;
      readonly branch: string;
      readonly commit: string;
      readonly uncommitted: boolean;
    }
  | { readonly copied: false; readonly miss: SnapshotMiss };

export interface SnapshotAsk<R> {
  readonly userId: string;
  readonly sessionId: string;
  readonly branch: string;
  readonly message: string;
  readonly credential: Effect.Effect<RepositoryCredential, unknown, R>;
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

const SNAPSHOT_SCRIPT = [
  "set -eu",
  "index_dir=$(mktemp -d)",
  "trap 'rm -rf \"$index_dir\"' EXIT",
  'GIT_INDEX_FILE="$index_dir/index"',
  "export GIT_INDEX_FILE",
  "head=$(git rev-parse --verify HEAD)",
  'git read-tree "$head"',
  `git add -A -- . ${UNCOPIED_PATHS.map((path) => `':(exclude,glob)${path}'`).join(" ")}`,
  "tree=$(git write-tree)",
  'if [ "$tree" = "$(git rev-parse "$head^{tree}")" ]; then commit=$head; else commit=$(git commit-tree "$tree" -p "$head" -m "$2"); fi',
  'git push --quiet --no-verify --force origin "$commit:refs/heads/$1"',
  'printf \'%s %s\\n\' "$commit" "$head"',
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

function runningOf(sandbox: ListedSandbox): SandboxRunning | undefined {
  return sandbox.status === SANDBOX_STATUS.RUNNING && sandbox.running !== undefined
    ? { name: sandbox.name, running: sandbox.running }
    : undefined;
}

function stderrTail(stderr: string): string {
  const line = redactCredentials(scrubbedOutput(stderr))
    .trim()
    .replace(/\s*\n\s*/gu, " / ");

  return line.slice(-SNAPSHOT.STDERR_TAIL);
}

const copyIn = <R>(ask: SnapshotAsk<R>) =>
  Effect.gen(function* () {
    const sandboxes = yield* sessionPlacedSandbox(ask.sessionId);
    const sandbox = yield* agentSandboxOf(sandboxes, ask.sessionId);

    if (sandbox === undefined) {
      return { copied: false, miss: SNAPSHOT_MISS.NO_SANDBOX } as const;
    }

    if (!UP_STATUSES.has(sandbox.status) && !(yield* isRecordedSandbox(ask.sessionId, sandbox))) {
      return { copied: false, miss: SNAPSHOT_MISS.FAILED } as const;
    }

    const running =
      runningOf(sandbox) ??
      ((yield* isPutAway(ask.sessionId, sandbox))
        ? yield* savedSandboxRunning(ask.sessionId, sandbox)
        : undefined);

    if (running === undefined) {
      return { copied: false, miss: SNAPSHOT_MISS.FAILED } as const;
    }

    const credential = yield* ask.credential;

    const ran = yield* sandboxes.run(running, {
      command: "sh",
      args: ["-c", SNAPSHOT_SCRIPT, "sh", ask.branch, ask.message],
      cwd: REPOSITORY_SANDBOX_CONTRACT.PATH.CHECKOUT,
      env: githubCommandEnv(credential),
    });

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

  return { copied: false, miss: SNAPSHOT_MISS.TIMED_OUT };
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
  repository: string | null,
  forked: boolean,
  idempotencyKey: string,
): Effect.fn.Return<SnapshotOutcome, never, SourceCopyServices> {
  const missed = (miss: SnapshotMiss): SnapshotOutcome => ({ copied: false, miss });

  return yield* Effect.gen(function* () {
    if (Option.isSome(yield* readAgentByKey(userId, idempotencyKey))) {
      return missed(SNAPSHOT_MISS.STARTED);
    }

    if (!hasRepository(source) || repository?.toLowerCase() !== source.repository.toLowerCase()) {
      return missed(SNAPSHOT_MISS.MOVED);
    }

    const [session] = yield* standingSessionsOf(source.userId, [source.conversationId]);

    if (session === undefined) return missed(SNAPSHOT_MISS.NO_SANDBOX);
    const target = { userId, conversationId: source.conversationId };

    return yield* snapshotSource({
      userId: source.userId,
      sessionId: session.sessionId,
      branch: snapshotBranch(source, forked, idempotencyKey),
      message: `Snapshot of ${source.title ?? source.model} for ${forked ? TAKEN_UP.FORKED : TAKEN_UP.CONTINUED} agent`,
      credential: Effect.map(agentRepositoryToken(target, source), repositoryCredentialOf),
    });
  }).pipe(
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning(`the source's work was not copied: ${String(failure)}`),
        missed(SNAPSHOT_MISS.FAILED),
      ),
    ),
  );
});
