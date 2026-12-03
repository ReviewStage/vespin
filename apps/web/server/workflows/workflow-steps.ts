/**
 * workflow-steps.ts -- the steps a workflow's step functions run, installed by the function that runs them.
 *
 * A workflow's step functions are compiled into the Workflow function by the
 * Workflow SDK's own bundler (`../workflow-bundle.ts`), which keeps them to
 * these few lines: each reads the step it runs from here and runs it. The
 * steps themselves, and the services they run on, are bundled by the web
 * build as every function's code is, and installed here by the Workflow
 * function as it loads (`installWorkflowSteps`). The two bundles each carry
 * a copy of this module, so the steps stand on the process's global under a
 * name both copies read.
 */

import type { AgentCopy } from "@repo/service/agents/agent-repository-copy";
import type { DriveBuilder, DriveRound } from "@repo/service/agents/workspace-drive-build";

/** What each step function runs: one step of a workflow, its arguments and answer as the workflow keeps them. */
export interface WorkflowSteps {
  readonly driveBuildOpened: (workspaceId: string) => Promise<DriveBuilder | null>;
  readonly driveRoundStarted: (builder: DriveBuilder, round: number) => Promise<DriveRound | null>;
  readonly driveRoundPolled: (builder: DriveBuilder, round: DriveRound) => Promise<DriveRound>;
  readonly driveBuildClosed: (workspaceId: string) => Promise<void>;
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
  /** The steps the Workflow function installed, which every copy of this module reads. */
  var vespinWorkflowSteps: WorkflowSteps | undefined;
}

/** The steps installed for this process's step functions to run. */
export function installWorkflowSteps(steps: WorkflowSteps): void {
  globalThis.vespinWorkflowSteps = steps;
}

/** The steps installed; a step function run where none were installed fails, so its workflow retries it rather than doing nothing. */
export function workflowSteps(): WorkflowSteps {
  const steps = globalThis.vespinWorkflowSteps;

  if (steps === undefined) throw new Error("no workflow steps were installed in this function");

  return steps;
}
