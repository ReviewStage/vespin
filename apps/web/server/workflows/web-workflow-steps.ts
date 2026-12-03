/**
 * web-workflow-steps.ts -- the workflows' steps as the Workflow function runs them, installed as it loads: each `@repo/service` step run on the web runtime, a failure reported before its workflow retries it.
 */

import { causeKind } from "@repo/runtime/effect";
import {
  agentCopyEnded,
  agentCopyPolled,
  agentCopyStarted,
} from "@repo/service/agents/agent-repository-copy";
import type { AgentImage } from "@repo/service/agents/coder-host/agent-image";
import { DRIVE_BROKEN, reportedBroken } from "@repo/service/agents/workspace-drive";
import {
  driveBuildClosed,
  driveBuildOpened,
  driveRoundPolled,
  driveRoundStarted,
} from "@repo/service/agents/workspace-drive-build";
import type { WebServices } from "@repo/service/runtime";
import { Cause, Effect } from "effect";
import { agentImage } from "../native-agents.js";
import { runWeb } from "../runtime.js";
import { installWorkflowSteps } from "./workflow-steps.js";

/** One step of a workspace's drive build run on the web runtime, its failure reported for the workspace before the workflow retries it. */
function driveStep<A, E>(
  workspaceId: string,
  step: Effect.Effect<A, E, WebServices | AgentImage>,
): Promise<A> {
  return runWeb(
    step.pipe(
      Effect.provide(agentImage),
      Effect.tapCause((cause) =>
        Cause.hasInterruptsOnly(cause)
          ? Effect.void
          : reportedBroken(workspaceId, DRIVE_BROKEN.BUILD_FAILED, causeKind(cause)),
      ),
    ),
  );
}

/** One step of an agent's copy run on the web runtime, its failure said in the log before the workflow retries it. */
function copyStep<A, E>(agentId: string, step: Effect.Effect<A, E, WebServices>): Promise<A> {
  return runWeb(
    step.pipe(
      Effect.tapCause((cause) =>
        Cause.hasInterruptsOnly(cause)
          ? Effect.void
          : Effect.logWarning(`an agent's repository copy step failed: ${causeKind(cause)}`).pipe(
              Effect.annotateLogs({ agentId }),
            ),
      ),
    ),
  );
}

installWorkflowSteps({
  driveBuildOpened: (workspaceId) => driveStep(workspaceId, driveBuildOpened(workspaceId)),
  driveRoundStarted: (builder, round) =>
    driveStep(builder.workspaceId, driveRoundStarted(builder, round)),
  driveRoundPolled: (builder, round) =>
    driveStep(builder.workspaceId, driveRoundPolled(builder, round)),
  driveBuildClosed: (workspaceId) => driveStep(workspaceId, driveBuildClosed(workspaceId)),
  agentCopyStarted: (agentId, userId, sessionId, run) =>
    copyStep(agentId, agentCopyStarted(agentId, userId, sessionId, run)),
  agentCopyPolled: (copy) => copyStep(copy.agentId, agentCopyPolled(copy)),
  agentCopyEnded: (copy) => copyStep(copy.agentId, agentCopyEnded(copy)),
});
