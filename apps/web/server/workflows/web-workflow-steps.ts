/**
 * web-workflow-steps.ts -- the workflows' steps as the Workflow function runs them, installed as it loads: each `@repo/service` step run on the web runtime, a failure reported before its workflow retries it.
 */

import { causeKind } from "@repo/runtime/effect";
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

installWorkflowSteps({
  driveBuildOpened: (workspaceId) => driveStep(workspaceId, driveBuildOpened(workspaceId)),
  driveRoundStarted: (builder, round) =>
    driveStep(builder.workspaceId, driveRoundStarted(builder, round)),
  driveRoundPolled: (builder, round) =>
    driveStep(builder.workspaceId, driveRoundPolled(builder, round)),
  driveBuildClosed: (workspaceId) => driveStep(workspaceId, driveBuildClosed(workspaceId)),
});
