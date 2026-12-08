import { causeKind } from "@repo/runtime/effect";
import { isRefusedForGood } from "@repo/sandbox";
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
import { FatalError } from "workflow";
import { agentImage } from "../native-agents.js";
import { runWeb } from "../runtime.js";
import { installWorkflowSteps } from "./workflow-steps.js";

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
      Effect.catch((failure) =>
        isRefusedForGood(failure)
          ? Effect.die(new FatalError(failure.message))
          : Effect.fail(failure),
      ),
    ),
  );
}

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
  driveBuildOpened: (workspaceId, whenBaseMissing) =>
    driveStep(workspaceId, driveBuildOpened(workspaceId, whenBaseMissing)),
  driveRoundStarted: (builder, round, landed) =>
    driveStep(builder.workspaceId, driveRoundStarted(builder, round, landed)),
  driveRoundPolled: (builder, round) =>
    driveStep(builder.workspaceId, driveRoundPolled(builder, round)),
  driveBuildClosed: (workspaceId, built) =>
    driveStep(workspaceId, driveBuildClosed(workspaceId, built)),
  agentCopyStarted: (agentId, userId, sessionId, run) =>
    copyStep(agentId, agentCopyStarted(agentId, userId, sessionId, run)),
  agentCopyPolled: (copy) => copyStep(copy.agentId, agentCopyPolled(copy)),
  agentCopyEnded: (copy) => copyStep(copy.agentId, agentCopyEnded(copy)),
});
