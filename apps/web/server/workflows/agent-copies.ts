/**
 * agent-copies.ts -- an agent's background repository copy started as its workflow's run, one at a time for each agent.
 *
 * A run is started on the workflow by its id (`workflow-ids.ts`), as a drive
 * build is (`drive-builds.ts`), and takes a hook token of its agent's sandbox
 * session as it is admitted, so a start while that session's copy runs
 * starts nothing, and the copy that runs carries on.
 */

import { failureKind } from "@repo/runtime/effect";
import { AgentRepositoryCopies } from "@repo/service/agents/agent-repository-copy";
import { Effect, Layer } from "effect";
import { start } from "workflow/api";
import { HookConflictError } from "workflow/errors";
import { WORKFLOW_ID } from "./workflow-ids.js";

/** The token an agent's copy holds while it runs in a sandbox session, so a sandbox made again copies at once, whatever the last one's copy still winds down. */
function copyToken(agentId: string, sessionId: string): string {
  return `agent-repository-copy:${agentId}:${sessionId}`;
}

const copyStarted = (agentId: string, userId: string, sessionId: string) =>
  Effect.tryPromise(() =>
    start({ workflowId: WORKFLOW_ID.AGENT_REPOSITORY_COPY }, [agentId, userId, sessionId], {
      hook: { token: copyToken(agentId, sessionId) },
    }),
  ).pipe(
    Effect.flatMap((run) => Effect.logInfo(`an agent's repository copy started: ${run.runId}`)),
    Effect.catch((failure) =>
      HookConflictError.is(failure.cause)
        ? Effect.logDebug("an agent's repository copy runs already")
        : Effect.logError(
            `an agent's repository copy was not started: ${failureKind(failure.cause)}`,
          ),
    ),
    Effect.annotateLogs({ agentId }),
  );

/** Agents' copies started as workflow runs, as a Vercel deployment offers them. */
export const agentRepositoryCopiesLayer = Layer.succeed(AgentRepositoryCopies, {
  started: copyStarted,
});
