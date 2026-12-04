import type { DriveBuilder, DriveRound } from "@repo/service/agents/workspace-drive-build";

export interface WorkflowSteps {
  readonly driveBuildOpened: (workspaceId: string) => Promise<DriveBuilder | null>;
  readonly driveRoundStarted: (builder: DriveBuilder, round: number) => Promise<DriveRound | null>;
  readonly driveRoundPolled: (builder: DriveBuilder, round: DriveRound) => Promise<DriveRound>;
  readonly driveBuildClosed: (workspaceId: string) => Promise<void>;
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
