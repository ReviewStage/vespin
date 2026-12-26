import {
  CHECKOUT_DIFF_EXIT,
  CHECKOUT_DIFF_SCRIPT,
  type CheckoutDiffRange,
  checkoutDiffEnv,
} from "@repo/agent-runner/checkout-diff";
import type { DatabaseServices } from "@repo/database/core/query";
import { redactCredentials } from "@repo/features/credential-redaction";
import {
  Sandbox,
  type SandboxRegistry,
  type SandboxService,
  scrubbedOutput,
  UP_STATUSES,
} from "@repo/sandbox";
import { Duration, Effect, Option } from "effect";
import {
  agentSandboxOf,
  isRecordedSandbox,
  recordedSandboxRunning,
} from "../agent-sandbox-open.js";
import { agentUserCommand } from "../agent-user-command.js";
import { CHECKOUT_DIFF_OUTCOME, type CheckoutDiffOutcome } from "../machine/agent-machine.js";
import { foldersOfSession, ownFolderOf } from "../repository-folder.js";
import { touchAgentSandbox } from "../sandbox-use.js";

const CHECKOUT_DIFF = {
  TIMEOUT: Duration.seconds(60),
  STDERR_TAIL: 600,
} as const;

function stderrTail(stderr: string): string {
  return redactCredentials(scrubbedOutput(stderr))
    .trim()
    .replace(/\s*\n\s*/gu, " / ")
    .slice(-CHECKOUT_DIFF.STDERR_TAIL);
}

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

    const running = yield* recordedSandboxRunning(sandboxes, sessionId, sandbox);

    if (running === undefined) return undefined;
    yield* touchAgentSandbox(sandbox.name);
    const folder = ownFolderOf(yield* foldersOfSession(sessionId));

    return yield* sandboxes.run(
      running,
      agentUserCommand({
        command: "sh",
        args: ["-c", script],
        cwd: folder,
        env,
      }),
    );
  }).pipe(Effect.provideService(Sandbox, sandboxes));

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
): Effect.fn.Return<CheckoutDiffOutcome, never, DatabaseServices | SandboxRegistry> {
  const outcome = yield* diffIn(sandboxes, ask).pipe(
    Effect.timeoutOption(CHECKOUT_DIFF.TIMEOUT),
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
