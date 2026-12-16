import {
  type ManagerSuggestionDonation,
  managerSuggestionDonationOf,
  managerSuggestionSeedsOf,
  type ShareDestinations,
} from "@repo/features/ios-share-wire";
import type { ManagerFace } from "@repo/features/manager-face";
import { systemActivityModule } from "./system-activity/system-activity-module.js";

export interface ManagerSuggestionInput {
  readonly workspaceId: string;
  readonly agentId: string;
  readonly name: string;
  readonly face?: ManagerFace | undefined;
  readonly at?: number | undefined;
}

const donatedAt = new Map<string, number>();
const inFlight = new Set<string>();
let generation = 0;
let queue: Promise<void> = Promise.resolve();

function enqueue(work: () => Promise<void>): void {
  queue = queue.then(work, work);
}

async function runDonation(
  donation: ManagerSuggestionDonation,
  runGeneration: number,
  label: string,
): Promise<void> {
  if (generation !== runGeneration) return;

  try {
    const donated = await systemActivityModule.donateManager(donation);

    if (donated && generation === runGeneration) {
      donatedAt.set(donation.conversationId, Date.now());
    }
  } catch (cause: unknown) {
    console.error(label, cause);
  } finally {
    inFlight.delete(donation.conversationId);
  }
}

export function donateManagerSuggestion(input: ManagerSuggestionInput): void {
  const donation = managerSuggestionDonationOf(input);
  const runGeneration = generation;
  inFlight.add(donation.conversationId);
  enqueue(() =>
    runDonation(donation, runGeneration, "Failed to donate a Manager share suggestion."),
  );
}

export function seedManagerSuggestions(destinations: ShareDestinations): void {
  const now = Date.now();

  const seeds = managerSuggestionSeedsOf(destinations, donatedAt, now).filter(
    (seed) => !inFlight.has(seed.conversationId),
  );

  if (seeds.length === 0) return;

  const runGeneration = generation;

  for (const seed of seeds) inFlight.add(seed.conversationId);

  enqueue(async () => {
    for (const seed of seeds) {
      if (generation !== runGeneration) {
        inFlight.delete(seed.conversationId);
        continue;
      }

      await runDonation(seed, runGeneration, "Failed to seed a Manager share suggestion.");
    }
  });
}

export function clearManagerSuggestions(): void {
  generation += 1;
  donatedAt.clear();
  inFlight.clear();
  enqueue(async () => {
    try {
      await systemActivityModule.clearManagerSuggestions();
    } catch (cause: unknown) {
      console.error("Failed to clear Manager share suggestions.", cause);
    }
  });
}
