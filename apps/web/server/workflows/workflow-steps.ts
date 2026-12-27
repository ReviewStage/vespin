import type { HostWorkspaceSeedKey } from "@repo/database/models/host-workspace-seeds";
import type { SettledAgentTurn } from "@repo/database/models/writer";
import type { AgentCopy } from "@repo/service/agents/agent-repository-copy";
import type { AgentSetupRun } from "@repo/service/agents/agent-setup-record";
import type { SeedBuilder, SeedRound } from "@repo/service/agents/host-workspace-seed";
import type {
  DriveBuilder,
  DriveBuilt,
  DriveRound,
} from "@repo/service/agents/workspace-drive-build";
import type {
  DriveBaseMissing,
  DriveWaitingForBase,
} from "@repo/service/agents/workspace-drive-build-vocabulary";
import type { SandboxProviderKey } from "@repo/wire";

export interface WorkflowSteps {
  readonly driveBuildOpened: (
    workspaceId: string,
    provider: SandboxProviderKey,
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
    provider: SandboxProviderKey,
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
  readonly agentSetupPolled: (setup: AgentSetupRun) => Promise<AgentSetupRun>;
  readonly seedBuildOpened: (key: HostWorkspaceSeedKey) => Promise<SeedBuilder | null>;
  readonly seedRoundStarted: (builder: SeedBuilder) => Promise<SeedRound | null>;
  readonly seedRoundPolled: (builder: SeedBuilder, round: SeedRound) => Promise<SeedRound>;
  readonly seedBuildClosed: (builder: SeedBuilder, round: SeedRound | null) => Promise<void>;
  readonly turnSettledStepRan: (turn: SettledAgentTurn, name: string) => Promise<void>;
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
