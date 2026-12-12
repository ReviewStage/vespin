import {
  CHECKOUT_DIFF_EXIT,
  CHECKOUT_DIFF_SCRIPT,
  type CheckoutDiffRange,
  checkoutDiffEnv,
} from "@repo/agent-runner/checkout-diff";
import type { DatabaseServices } from "@repo/database/core/query";
import {
  CHECKOUT_RESTORE_EXIT,
  CHECKOUT_RESTORE_SCRIPT,
  type CheckoutRestoreSnapshot,
  checkoutRestoreEnv,
} from "@repo/features/checkout-restore";
import { redactCredentials } from "@repo/features/credential-redaction";
import {
  type ListedSandbox,
  resumedRunning,
  SANDBOX_STATUS,
  Sandbox,
  type SandboxRunning,
  type SandboxService,
  SandboxUnavailable,
  UP_STATUSES,
} from "@repo/sandbox";
import { Duration, Effect, Option } from "effect";
import {
  agentSandboxOf,
  isPutAway,
  isRecordedSandbox,
  savedSandboxRunning,
} from "../agent-sandbox-open.js";
import {
  CHECKOUT_DIFF_OUTCOME,
  type CheckoutDiffOutcome,
  RESTORE_OUTCOME,
  type RestoreOutcome,
} from "../machine/agent-machine.js";
import { REPOSITORY_SANDBOX_CONTRACT } from "../repository-sandbox-contract.js";
import { touchAgentSandbox } from "../sandbox-use.js";
import { AgentSandbox } from "../terminal/agent-sandbox.js";

const CHECKOUT_RESTORE = {
  TIMEOUT: Duration.seconds(60),
  STDERR_TAIL: 600,
} as const;

export interface RestoreAsk {
  readonly sessionId: string;
  readonly snapshot: CheckoutRestoreSnapshot;
}

function runningOf(sandbox: ListedSandbox): SandboxRunning | undefined {
  return sandbox.status === SANDBOX_STATUS.RUNNING && sandbox.running !== undefined
    ? { name: sandbox.name, running: sandbox.running }
    : undefined;
}

function stderrTail(stderr: string): string {
  return redactCredentials(stderr)
    .trim()
    .replace(/\s*\n\s*/gu, " / ")
    .slice(-CHECKOUT_RESTORE.STDERR_TAIL);
}

const wokenOnDrive = (sandboxes: SandboxService, sessionId: string, name: string) =>
  Effect.gen(function* () {
    yield* (yield* AgentSandbox).resume(sessionId);
    const woken = yield* sandboxes.get(name);
    const running = woken === undefined ? undefined : runningOf(woken);

    if (running === undefined) {
      return yield* new SandboxUnavailable({ detail: "the agent's sandbox is still starting" });
    }

    return running;
  });

const ranInCheckout = (
  sandboxes: SandboxService,
  sessionId: string,
  script: string,
  env: Readonly<Record<string, string>>,
) =>
  Effect.gen(function* () {
    const sandbox = yield* agentSandboxOf(sandboxes, sessionId);

    if (sandbox === undefined) return undefined;

    if (!UP_STATUSES.has(sandbox.status) && !(yield* isRecordedSandbox(sessionId, sandbox))) {
      return undefined;
    }

    const running =
      runningOf(sandbox) ??
      ((yield* isPutAway(sessionId, sandbox))
        ? yield* savedSandboxRunning(sessionId, sandbox)
        : (yield* sandboxes.ownDriveStands(sandbox.name))
          ? yield* wokenOnDrive(sandboxes, sessionId, sandbox.name)
          : yield* resumedRunning(sandbox.name).pipe(
              Effect.catchTag("SnapshotGone", () => Effect.succeed(undefined)),
            ));

    if (running === undefined) return undefined;
    yield* touchAgentSandbox(sandbox.name);

    return yield* sandboxes.run(running, {
      command: "sh",
      args: ["-c", script],
      cwd: REPOSITORY_SANDBOX_CONTRACT.PATH.CHECKOUT,
      env,
    });
  }).pipe(Effect.provideService(Sandbox, sandboxes));

const restoreIn = (sandboxes: SandboxService, ask: RestoreAsk) =>
  Effect.gen(function* () {
    const ran = yield* ranInCheckout(
      sandboxes,
      ask.sessionId,
      CHECKOUT_RESTORE_SCRIPT,
      checkoutRestoreEnv(ask.snapshot),
    );

    if (ran === undefined) return RESTORE_OUTCOME.MISSING;

    if (ran.exitCode === 0) return RESTORE_OUTCOME.RESTORED;

    if (ran.exitCode === CHECKOUT_RESTORE_EXIT.MISSING) return RESTORE_OUTCOME.MISSING;
    yield* Effect.logWarning(
      `the checkout was not restored: the restore exited ${ran.exitCode}: ${stderrTail(ran.stderr)}`,
    );

    return RESTORE_OUTCOME.FAILED;
  });

export interface DiffAsk {
  readonly sessionId: string;
  readonly range: CheckoutDiffRange;
}

const diffIn = (sandboxes: SandboxService, ask: DiffAsk) =>
  Effect.gen(function* () {
    const ran = yield* ranInCheckout(
      sandboxes,
      ask.sessionId,
      CHECKOUT_DIFF_SCRIPT,
      checkoutDiffEnv(ask.range),
    );

    const missing: CheckoutDiffOutcome = { outcome: CHECKOUT_DIFF_OUTCOME.MISSING };

    if (ran === undefined) return missing;

    if (ran.exitCode === 0) {
      const diffed: CheckoutDiffOutcome = {
        outcome: CHECKOUT_DIFF_OUTCOME.DIFFED,
        diff: ran.stdout,
      };

      return diffed;
    }

    if (ran.exitCode === CHECKOUT_DIFF_EXIT.MISSING) return missing;
    yield* Effect.logWarning(
      `the checkout was not diffed: the diff exited ${ran.exitCode}: ${stderrTail(ran.stderr)}`,
    );
    const failed: CheckoutDiffOutcome = { outcome: CHECKOUT_DIFF_OUTCOME.FAILED };

    return failed;
  });

export const diffCheckout = /* @__PURE__ */ Effect.fn("web/diffCheckout")(function* (
  sandboxes: SandboxService,
  ask: DiffAsk,
): Effect.fn.Return<CheckoutDiffOutcome, never, DatabaseServices | AgentSandbox> {
  const outcome = yield* diffIn(sandboxes, ask).pipe(
    Effect.timeoutOption(CHECKOUT_RESTORE.TIMEOUT),
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning(`the checkout was not diffed: ${String(failure)}`),
        Option.some<CheckoutDiffOutcome>({ outcome: CHECKOUT_DIFF_OUTCOME.FAILED }),
      ),
    ),
  );

  if (Option.isSome(outcome)) return outcome.value;
  yield* Effect.logWarning("the checkout was not diffed in time");

  return { outcome: CHECKOUT_DIFF_OUTCOME.FAILED };
});

export const restoreCheckout = /* @__PURE__ */ Effect.fn("web/restoreCheckout")(function* (
  sandboxes: SandboxService,
  ask: RestoreAsk,
): Effect.fn.Return<RestoreOutcome, never, DatabaseServices | AgentSandbox> {
  const outcome = yield* restoreIn(sandboxes, ask).pipe(
    Effect.timeoutOption(CHECKOUT_RESTORE.TIMEOUT),
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning(`the checkout was not restored: ${String(failure)}`),
        Option.some<RestoreOutcome>(RESTORE_OUTCOME.FAILED),
      ),
    ),
  );

  if (Option.isSome(outcome)) return outcome.value;
  yield* Effect.logWarning("the checkout was not restored in time");

  return RESTORE_OUTCOME.FAILED;
});
