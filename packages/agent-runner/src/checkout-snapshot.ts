import { Clock, Context, Duration, Effect, Layer, Option, Result, Stream } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import {
  CHECKOUT_DIFF_FORMAT,
  CHECKOUT_DIFF_SCRIPT,
  checkoutDiffEnv,
  turnFilesSummary,
} from "./checkout-diff.js";
import { CHECKOUT_SNAPSHOT, type CheckoutSnapshot, type TurnFilesSummary } from "./protocol.js";

const SNAPSHOT_BOUNDS = {
  TIMEOUT: Duration.seconds(20),
  KILL_GRACE: Duration.seconds(2),
  STDERR_TAIL: 400,
} as const;

const SNAPSHOT_COMMITTER = {
  NAME: "Checkout snapshot",
  EMAIL: "checkout-snapshot@runner.invalid",
} as const;

export interface CheckoutSnapshotsService {
  readonly take: (
    cwd: string,
    agentId: string,
    lineId: string,
  ) => Effect.Effect<CheckoutSnapshot | undefined>;
  readonly summarize: (cwd: string, from: string) => Effect.Effect<TurnFilesSummary | undefined>;
}

export class CheckoutSnapshots extends Context.Service<
  CheckoutSnapshots,
  CheckoutSnapshotsService
>()("@repo/agent-runner/CheckoutSnapshots") {}

const SNAPSHOT_SCRIPT = [
  "set -eu",
  "umask 0002",
  "git_dir=$(git rev-parse --git-dir)",
  'index="$git_dir/vespin-snapshot-index"',
  'if [ -f "$git_dir/index" ]; then cp "$git_dir/index" "$index"; else rm -f "$index"; fi',
  'GIT_INDEX_FILE="$index"',
  "export GIT_INDEX_FILE",
  "head=$(git rev-parse --verify --quiet HEAD) || head=",
  "git add -A -- .",
  "tree=$(git write-tree)",
  'if [ -n "$head" ]; then commit=$(git commit-tree "$tree" -p "$head" -m "The checkout before a turn"); else commit=$(git commit-tree "$tree" -m "The checkout before a turn"); fi',
  'rm -f "$index"',
  "unset GIT_INDEX_FILE",
  'git update-ref "$1" "$commit"',
  "prefix=${1%/*}/",
  'git for-each-ref --sort=-refname --format="%(refname)" "$prefix" | tail -n +"$(($2 + 1))" | while read -r stale; do git update-ref -d "$stale"; done',
  "git gc --auto --quiet 2>/dev/null || true",
  "branch=$(git symbolic-ref --short --quiet HEAD) || branch=",
  'printf \'%s\\n%s\\n%s\\n\' "$commit" "$head" "$branch"',
].join("\n");

const STAMP_DIGITS = 16;

function snapshotRef(agentId: string, now: number, lineId: string): string {
  return `${CHECKOUT_SNAPSHOT.REF_PREFIX}${agentId}/${String(now).padStart(STAMP_DIGITS, "0")}-${lineId}`;
}

const SHA = /^[0-9a-f]{40,64}$/u;

function printedSnapshot(stdout: string): CheckoutSnapshot | undefined {
  const [commit, head, branch] = stdout.split("\n");

  if (commit === undefined || !SHA.test(commit)) return undefined;

  return {
    commit,
    ...(head !== undefined && SHA.test(head) ? { head } : undefined),
    ...(branch !== undefined && branch !== "" ? { branch } : undefined),
  };
}

function stderrTail(stderr: string): string {
  return stderr
    .trim()
    .replace(/\s*\n\s*/gu, " / ")
    .slice(-SNAPSHOT_BOUNDS.STDERR_TAIL);
}

interface ScriptRun {
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number;
}

const ranScript = Effect.fn("agent-runner/checkoutScript")(function* (
  env: Readonly<Record<string, string | undefined>>,
  cwd: string,
  args: readonly string[],
  own: Readonly<Record<string, string>>,
) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

  return yield* Effect.gen(function* () {
    const handle = yield* spawner.spawn(
      ChildProcess.make("sh", ["-c", ...args], {
        cwd,
        env: {
          ...(env.PATH === undefined ? undefined : { PATH: env.PATH }),
          ...(env.HOME === undefined ? undefined : { HOME: env.HOME }),
          GIT_TERMINAL_PROMPT: "0",
          ...own,
        },
        extendEnv: false,
        stdin: "ignore",
        forceKillAfter: SNAPSHOT_BOUNDS.KILL_GRACE,
      }),
    );

    const [stdout, stderr, exitCode] = yield* Effect.all(
      [
        handle.stdout.pipe(Stream.decodeText(), Stream.mkString),
        handle.stderr.pipe(Stream.decodeText(), Stream.mkString),
        handle.exitCode,
      ],
      { concurrency: "unbounded" },
    );

    const run: ScriptRun = { stdout, stderr, exitCode: Number(exitCode) };

    return run;
  }).pipe(
    Effect.scoped,
    Effect.timeoutOption(SNAPSHOT_BOUNDS.TIMEOUT),
    Effect.mapError((failure) => String(failure)),
    Effect.result,
  );
});

const takeIn = Effect.fn("agent-runner/checkoutSnapshot")(function* (
  env: Readonly<Record<string, string | undefined>>,
  cwd: string,
  agentId: string,
  lineId: string,
): Effect.fn.Return<CheckoutSnapshot | undefined, never, ChildProcessSpawner.ChildProcessSpawner> {
  const ran = yield* ranScript(
    env,
    cwd,
    [
      SNAPSHOT_SCRIPT,
      "sh",
      snapshotRef(agentId, yield* Clock.currentTimeMillis, lineId),
      String(CHECKOUT_SNAPSHOT.KEEP),
    ],
    {
      GIT_AUTHOR_NAME: SNAPSHOT_COMMITTER.NAME,
      GIT_AUTHOR_EMAIL: SNAPSHOT_COMMITTER.EMAIL,
      GIT_COMMITTER_NAME: SNAPSHOT_COMMITTER.NAME,
      GIT_COMMITTER_EMAIL: SNAPSHOT_COMMITTER.EMAIL,
    },
  );

  if (Result.isFailure(ran)) {
    yield* Effect.logWarning(`agent-runner: the checkout was not snapshotted: ${ran.failure}`);

    return undefined;
  }

  if (Option.isNone(ran.success)) {
    yield* Effect.logWarning("agent-runner: the checkout was not snapshotted in time");

    return undefined;
  }

  const { stdout, stderr, exitCode } = ran.success.value;
  const snapshot = exitCode === 0 ? printedSnapshot(stdout) : undefined;

  if (snapshot === undefined) {
    yield* Effect.logWarning(
      `agent-runner: the checkout was not snapshotted: the snapshot exited ${exitCode}: ${stderrTail(stderr)}`,
    );

    return undefined;
  }

  return snapshot;
});

const summarizeIn = Effect.fn("agent-runner/turnFiles")(function* (
  env: Readonly<Record<string, string | undefined>>,
  cwd: string,
  from: string,
): Effect.fn.Return<TurnFilesSummary | undefined, never, ChildProcessSpawner.ChildProcessSpawner> {
  const ran = yield* ranScript(
    env,
    cwd,
    [CHECKOUT_DIFF_SCRIPT],
    checkoutDiffEnv({ from, to: null }, CHECKOUT_DIFF_FORMAT.NUMSTAT),
  );

  if (Result.isFailure(ran) || Option.isNone(ran.success)) {
    yield* Effect.logWarning("agent-runner: the turn's files were not read");

    return undefined;
  }

  const { stdout, stderr, exitCode } = ran.success.value;

  if (exitCode !== 0) {
    yield* Effect.logWarning(
      `agent-runner: the turn's files were not read: the diff exited ${exitCode}: ${stderrTail(stderr)}`,
    );

    return undefined;
  }

  return turnFilesSummary(stdout);
});

export function checkoutSnapshotsLive(
  env: Readonly<Record<string, string | undefined>>,
): Layer.Layer<CheckoutSnapshots, never, ChildProcessSpawner.ChildProcessSpawner> {
  return Layer.effect(
    CheckoutSnapshots,
    Effect.map(ChildProcessSpawner.ChildProcessSpawner, (spawner) => ({
      take: (cwd, agentId, lineId) =>
        takeIn(env, cwd, agentId, lineId).pipe(
          Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
        ),
      summarize: (cwd, from) =>
        summarizeIn(env, cwd, from).pipe(
          Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
        ),
    })),
  );
}
