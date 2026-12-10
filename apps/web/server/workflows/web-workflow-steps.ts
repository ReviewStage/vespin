import { causeKind } from "@repo/runtime/effect";
import { isRefusedForGood } from "@repo/sandbox";
import {
  agentCopyEnded,
  agentCopyPolled,
  agentCopyStarted,
} from "@repo/service/agents/agent-repository-copy";
import type { AgentImage } from "@repo/service/agents/coder-host/agent-image";
import {
  driveBuildClosed,
  driveBuildOpened,
  driveRoundPolled,
  driveRoundStarted,
  driveStepTried,
} from "@repo/service/agents/workspace-drive-build";
import type { WebServices } from "@repo/service/runtime";
import { Cause, Effect } from "effect";
import { FatalError, getStepMetadata } from "workflow";
import { agentImage } from "../native-agents.js";
import { runWeb } from "../runtime.js";
import { installWorkflowSteps } from "./workflow-steps.js";

function driveStep<A, E>(
  workspaceId: string,
  step: Effect.Effect<A, E, WebServices | AgentImage>,
): Promise<A> {
  return runWeb(
    driveStepTried(workspaceId, getStepMetadata(), step.pipe(Effect.provide(agentImage))).pipe(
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
  driveBuildOpened: (workspaceId, provider, whenBaseMissing) =>
    driveStep(workspaceId, driveBuildOpened(workspaceId, provider, whenBaseMissing)),
  driveRoundStarted: (builder, round, landed) =>
    driveStep(builder.workspaceId, driveRoundStarted(builder, round, landed)),
  driveRoundPolled: (builder, round) =>
    driveStep(builder.workspaceId, driveRoundPolled(builder, round)),
  driveBuildClosed: (workspaceId, provider, built) =>
    driveStep(workspaceId, driveBuildClosed(workspaceId, provider, built)),
  agentCopyStarted: (agentId, userId, sessionId, run) =>
    copyStep(agentId, agentCopyStarted(agentId, userId, sessionId, run)),
  agentCopyPolled: (copy) => copyStep(copy.agentId, agentCopyPolled(copy)),
  agentCopyEnded: (copy) => copyStep(copy.agentId, agentCopyEnded(copy)),
});
