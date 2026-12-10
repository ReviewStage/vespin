import type { SandboxProviderKey } from "@repo/wire";
import type { AgentCopy } from "@repo/service/agents/agent-repository-copy";
import type {
  DriveBuilder,
  DriveBuilt,
  DriveRound,
} from "@repo/service/agents/workspace-drive-build";
import type {
  DriveBaseMissing,
  DriveWaitingForBase,
} from "@repo/service/agents/workspace-drive-build-vocabulary";

export interface WorkflowSteps {
  readonly driveBuildOpened: (
    workspaceId: string,
    provider: SandboxProviderKey | undefined,
    whenBaseMissing: DriveBaseMissing,
  ) => Promise<DriveBuilder | DriveWaitingForBase | null>;
  readonly driveRoundStarted: (
    builder: DriveBuilder,
    round: number,
    landed: readonly string[],
  ) => Promise<DriveRound | null>;
  readonly driveRoundPolled: (builder: DriveBuilder, round: DriveRound) => Promise<DriveRound>;
  readonly driveBuildClosed: (
    workspaceId: string,
    provider: SandboxProviderKey | undefined,
    built: DriveBuilt | null,
  ) => Promise<void>;
  readonly agentCopyStarted: (
    agentId: string,
    userId: string,
    sessionId: string,
    run: string,
  ) => Promise<AgentCopy | null>;
  readonly agentCopyPolled: (copy: AgentCopy) => Promise<AgentCopy>;
  readonly agentCopyEnded: (copy: AgentCopy) => Promise<void>;
}

declare global {
  var vespinWorkflowSteps: WorkflowSteps | undefined;
}

export function installWorkflowSteps(steps: WorkflowSteps): void {
  globalThis.vespinWorkflowSteps = steps;
}

export function workflowSteps(): WorkflowSteps {
  const steps = globalThis.vespinWorkflowSteps;

  if (steps === undefined) throw new Error("no workflow steps were installed in this function");

  return steps;
}
