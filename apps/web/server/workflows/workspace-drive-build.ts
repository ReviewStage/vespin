import type { DriveBuilder, DriveRound } from "@repo/service/agents/workspace-drive-build";
import { sleep } from "workflow";
import { workflowSteps } from "./workflow-steps.js";

const ROUNDS = 3;

function pollDelay(poll: number): number {
  return Math.min(60, 10 + 5 * poll) * 1000;
}

async function driveBuildOpened(workspaceId: string): Promise<DriveBuilder | null> {
  "use step";

  return workflowSteps().driveBuildOpened(workspaceId);
}

async function driveRoundStarted(builder: DriveBuilder, round: number): Promise<DriveRound | null> {
  "use step";

  return workflowSteps().driveRoundStarted(builder, round);
}

async function driveRoundPolled(builder: DriveBuilder, round: DriveRound): Promise<DriveRound> {
  "use step";

  return workflowSteps().driveRoundPolled(builder, round);
}

async function driveBuildClosed(workspaceId: string): Promise<void> {
  "use step";

  return workflowSteps().driveBuildClosed(workspaceId);
}

export async function workspaceDriveBuild(workspaceId: string): Promise<void> {
  "use workflow";

  try {
    const builder = await driveBuildOpened(workspaceId);

    if (builder === null) return;

    for (let round = 1; round <= ROUNDS; round += 1) {
      let copying = await driveRoundStarted(builder, round);

      if (copying === null) return;

      for (let poll = 0; !copying.done; poll += 1) {
        await sleep(pollDelay(poll));
        copying = await driveRoundPolled(builder, copying);
      }

      if (copying.builderGone) return;
    }
  } finally {
    await driveBuildClosed(workspaceId);
  }
}
