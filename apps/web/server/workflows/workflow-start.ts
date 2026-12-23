import { failureKind } from "@repo/runtime/effect";
import { Effect } from "effect";
import { start } from "workflow/api";
import { HookConflictError } from "workflow/errors";
import type { WORKFLOW_ID } from "./workflow-ids.js";

export const workflowStarted = (workflow: {
  readonly workflowId: (typeof WORKFLOW_ID)[keyof typeof WORKFLOW_ID];
  readonly args: unknown[];
  readonly token: string;
  readonly label: string;
}): Effect.Effect<boolean> =>
  Effect.tryPromise(() =>
    start({ workflowId: workflow.workflowId }, workflow.args, { hook: { token: workflow.token } }),
  ).pipe(
    Effect.flatMap((run) =>
      Effect.as(Effect.logInfo(`${workflow.label} started: ${run.runId}`), true),
    ),
    Effect.catch((failure) =>
      HookConflictError.is(failure.cause)
        ? Effect.as(Effect.logDebug(`${workflow.label} runs already`), true)
        : Effect.as(
            Effect.logError(`${workflow.label} was not started: ${failureKind(failure.cause)}`),
            false,
          ),
    ),
  );
