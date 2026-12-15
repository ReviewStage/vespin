import { runTurnSettledStep } from "@repo/durable-agent/vercel-workflow";
import { causeKind, failureKind } from "@repo/runtime/effect";
import { isFinalRefusal } from "@repo/sandbox";
import {
  agentCopyEnded,
  agentCopyPolled,
  agentCopyStarted,
} from "@repo/service/agents/agent-repository-copy";
import type { AgentImage } from "@repo/service/agents/coder-host/agent-image";
import { vespinPostTurnSteps } from "@repo/service/agents/durable-agent/vespin-post-turn-steps";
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
import { FatalError, getStepMetadata, RetryableError } from "workflow";
import { agentImage } from "../native-agents.js";
import { runWeb } from "../runtime.js";
import { installWorkflowSteps } from "./workflow-steps.js";

function stepFailed<E>(failure: E): Effect.Effect<never> {
  const words = failure instanceof Error ? failure.message : failureKind(failure);

  return Effect.die(isFinalRefusal(failure) ? new FatalError(words) : new RetryableError(words));
}

function driveStep<A, E>(
  workspaceId: string,
  step: Effect.Effect<A, E, WebServices | AgentImage>,
): Promise<A> {
  return runWeb(
    driveStepTried(workspaceId, getStepMetadata(), step.pipe(Effect.provide(agentImage))).pipe(
      Effect.catch(stepFailed),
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
      Effect.catch(stepFailed),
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
  turnSettledStepRan: async (turn, name) =>
    runTurnSettledStep(await runWeb(vespinPostTurnSteps()), name, turn),
});
