import type {
  DriveBuilder,
  DriveBuilt,
  DriveRound,
} from "@repo/service/agents/workspace-drive-build";
import {
  DRIVE_BASE_MISSING,
  DRIVE_BUILD_BOUNDS,
  DRIVE_BUILD_STARTED_BEFORE_PROVIDERS,
  type DriveBaseMissing,
  type DriveWaitingForBase,
} from "@repo/service/agents/workspace-drive-build-vocabulary";
import type { SandboxProviderKey } from "@repo/wire";
import { sleep } from "workflow";
import { workflowSteps } from "./workflow-steps.js";

const BASE_WAITS = 12;

function pollDelay(poll: number): number {
  return Math.min(60, 10 + 5 * poll) * 1000;
}

async function driveBuildOpened(
  workspaceId: string,
  provider: SandboxProviderKey,
  whenBaseMissing: DriveBaseMissing,
): Promise<DriveBuilder | DriveWaitingForBase | null> {
  "use step";

  return workflowSteps().driveBuildOpened(workspaceId, provider, whenBaseMissing);
}

function waitingForBase(
  opened: DriveBuilder | DriveWaitingForBase | null,
): opened is DriveWaitingForBase {
  return opened !== null && "waitingForBase" in opened;
}

async function builderOnceBaseReady(
  workspaceId: string,
  provider: SandboxProviderKey,
): Promise<DriveBuilder | null> {
  let opened = await driveBuildOpened(workspaceId, provider, DRIVE_BASE_MISSING.WAIT);

  for (let wait = 1; waitingForBase(opened); wait += 1) {
    await sleep(pollDelay(wait));
    opened = await driveBuildOpened(
      workspaceId,
      provider,
      wait < BASE_WAITS ? DRIVE_BASE_MISSING.WAIT : DRIVE_BASE_MISSING.FAIL,
    );
  }

  return opened;
}

async function driveRoundStarted(
  builder: DriveBuilder,
  round: number,
  landed: readonly string[],
): Promise<DriveRound | null> {
  "use step";

  return workflowSteps().driveRoundStarted(builder, round, landed);
}

async function driveRoundPolled(builder: DriveBuilder, round: DriveRound): Promise<DriveRound> {
  "use step";

  return workflowSteps().driveRoundPolled(builder, round);
}

async function driveBuildClosed(
  workspaceId: string,
  provider: SandboxProviderKey,
  built: DriveBuilt | null,
): Promise<void> {
  "use step";

  return workflowSteps().driveBuildClosed(workspaceId, provider, built);
}

export async function workspaceDriveBuild(
  workspaceId: string,
  provider?: SandboxProviderKey,
): Promise<void> {
  "use workflow";

  let built: DriveBuilt | null = null;

  const placed = provider ?? DRIVE_BUILD_STARTED_BEFORE_PROVIDERS;

  try {
    const builder = await builderOnceBaseReady(workspaceId, placed);

    if (builder === null) return;
    built = { builder, landed: [] };

    for (let round = 1; round <= DRIVE_BUILD_BOUNDS.ROUNDS; round += 1) {
      let copying = await driveRoundStarted(builder, round, built.landed);

      if (copying === null) return;

      for (let poll = 0; !copying.done; poll += 1) {
        await sleep(pollDelay(poll));
        copying = await driveRoundPolled(builder, copying);
      }

      built = { builder, landed: [...built.landed, ...copying.landed] };

      if (copying.builderGone) return;
    }
  } finally {
    await driveBuildClosed(workspaceId, placed, built);
  }
}
