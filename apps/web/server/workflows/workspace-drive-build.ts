/**
 * workspace-drive-build.ts -- the workflow that builds a workspace's drive: its builder opened, its repositories copied in rounds while the workflow sleeps between polls, and its builder closed.
 *
 * The copy runs in the builder's sandbox as a detached command, so nothing
 * here waits on a clone: the workflow sleeps durably between short polls,
 * each a step that records what landed, for as long as the copy takes. A
 * round copies what the drive misses as it then stands, so the next round
 * tries again what one failed, and one connected meanwhile. A builder that
 * stopped ends the build. The builder is closed however the build ends, its
 * opening failed included, so the drive is ready again even after a step
 * failed past its retries. Each step is `@repo/service`'s
 * (`agents/workspace-drive-build.ts`), run through the steps the Workflow
 * function installed (`workflow-steps.ts`); this body only orders them, as
 * a workflow must, with no I/O of its own.
 */

import type { DriveBuilder, DriveRound } from "@repo/service/agents/workspace-drive-build";
import { sleep } from "workflow";
import { workflowSteps } from "./workflow-steps.js";

/** How many rounds a build copies in: the first, and two that try again what failed. */
const ROUNDS = 3;

/** How long the workflow sleeps before its `poll`th poll of a round: ten seconds at first, growing to a minute, so a long copy costs few polls. */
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

/** A workspace's drive built: nothing where it holds what the workspace connects, and otherwise copied in rounds and its builder closed. */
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
