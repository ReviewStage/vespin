import { failureKind } from "@repo/runtime/effect";
import { AgentRepositoryCopies } from "@repo/service/agents/agent-repository-copy";
import { Effect, Layer } from "effect";
import { start } from "workflow/api";
import { HookConflictError } from "workflow/errors";
import { WORKFLOW_ID } from "./workflow-ids.js";

function copyToken(agentId: string, sessionId: string): string {
  return `agent-repository-copy:${agentId}:${sessionId}`;
}

const copyStarted = (agentId: string, userId: string, sessionId: string) =>
  Effect.tryPromise(() =>
    start({ workflowId: WORKFLOW_ID.AGENT_REPOSITORY_COPY }, [agentId, userId, sessionId], {
      hook: { token: copyToken(agentId, sessionId) },
    }),
  ).pipe(
    Effect.flatMap((run) =>
      Effect.as(Effect.logInfo(`an agent's repository copy started: ${run.runId}`), true),
    ),
    Effect.catch((failure) =>
      HookConflictError.is(failure.cause)
        ? Effect.as(Effect.logDebug("an agent's repository copy runs already"), true)
        : Effect.as(
            Effect.logError(
              `an agent's repository copy was not started: ${failureKind(failure.cause)}`,
            ),
            false,
          ),
    ),
    Effect.annotateLogs({ agentId }),
  );

export const agentRepositoryCopiesLayer = Layer.succeed(AgentRepositoryCopies, {
  inBackground: true,
  started: copyStarted,
});
