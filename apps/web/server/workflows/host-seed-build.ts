import type { HostWorkspaceSeedKey } from "@repo/database/models/host-workspace-seeds";
import type { SeedBuilder, SeedRound } from "@repo/service/agents/host-workspace-seed";
import { sleep } from "workflow";
import { workflowSteps } from "./workflow-steps.js";

function pollDelay(poll: number): number {
  return Math.min(60, 10 + 5 * poll) * 1000;
}

async function seedBuildOpened(key: HostWorkspaceSeedKey): Promise<SeedBuilder | null> {
  "use step";

  return workflowSteps().seedBuildOpened(key);
}

async function seedRoundStarted(builder: SeedBuilder): Promise<SeedRound | null> {
  "use step";

  return workflowSteps().seedRoundStarted(builder);
}

async function seedRoundPolled(builder: SeedBuilder, round: SeedRound): Promise<SeedRound> {
  "use step";

  return workflowSteps().seedRoundPolled(builder, round);
}

async function seedBuildClosed(builder: SeedBuilder, round: SeedRound | null): Promise<void> {
  "use step";

  return workflowSteps().seedBuildClosed(builder, round);
}

export async function hostSeedBuild(key: HostWorkspaceSeedKey): Promise<void> {
  "use workflow";

  const builder = await seedBuildOpened(key);

  if (builder === null) return;
  let round: SeedRound | null = null;

  try {
    round = await seedRoundStarted(builder);

    for (let poll = 0; round !== null && !round.done; poll += 1) {
      await sleep(pollDelay(poll));
      round = await seedRoundPolled(builder, round);
    }
  } finally {
    await seedBuildClosed(builder, round);
  }
}
