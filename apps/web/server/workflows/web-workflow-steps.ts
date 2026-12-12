import { causeKind } from "@repo/runtime/effect";
import { isRefusedForGood } from "@repo/sandbox";
import {
  agentCopyEnded,
  agentCopyPolled,
  agentCopyStarted,
} from "@repo/service/agents/agent-repository-copy";
import type { AgentImage } from "@repo/service/agents/coder-host/agent-image";
import {
  seedBuildClosed,
  seedBuildOpened,
  seedRoundPolled,
  seedRoundStarted,
} from "@repo/service/agents/host-workspace-seed";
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

function seedStep<A, E>(deviceId: string, step: Effect.Effect<A, E, WebServices>): Promise<A> {
  return runWeb(
    step.pipe(
      Effect.tapCause((cause) =>
        Cause.hasInterruptsOnly(cause)
          ? Effect.void
          : Effect.logWarning(`a Mac's workspace seed build step failed: ${causeKind(cause)}`).pipe(
              Effect.annotateLogs({ deviceId }),
            ),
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
  seedBuildOpened: (key) => seedStep(key.deviceId, seedBuildOpened(key)),
  seedRoundStarted: (builder) => seedStep(builder.deviceId, seedRoundStarted(builder)),
  seedRoundPolled: (builder, round) => seedStep(builder.deviceId, seedRoundPolled(builder, round)),
  seedBuildClosed: (builder, round) => seedStep(builder.deviceId, seedBuildClosed(builder, round)),
});
