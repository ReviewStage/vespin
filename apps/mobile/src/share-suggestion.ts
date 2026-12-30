import {
  type ManagerSuggestionDonation,
  managerSuggestionDonationOf,
  managerSuggestionSeedsOf,
  type ShareDestinations,
} from "@repo/features/ios-share-wire";
import { accountGeneration, onAccountEnd } from "./account-session.js";
import { systemActivityModule } from "./system-activity/system-activity-module.js";

const donatedAt = new Map<string, number>();
const inFlight = new Set<string>();
let queue: Promise<void> = Promise.resolve();

function enqueue(work: () => Promise<void>): void {
  queue = queue.then(work, work);
}

async function runDonation(
  donation: ManagerSuggestionDonation,
  runGeneration: number,
  label: string,
): Promise<void> {
  if (accountGeneration() !== runGeneration) return;

  try {
    const donated = await systemActivityModule.donateManager(donation);

    if (donated && accountGeneration() === runGeneration) {
      donatedAt.set(donation.conversationId, Date.now());
    }
  } catch (cause: unknown) {
    console.error(label, cause);
  } finally {
    inFlight.delete(donation.conversationId);
  }
}

export function donateManagerSuggestion(
  input: Parameters<typeof managerSuggestionDonationOf>[0],
): void {
  const donation = managerSuggestionDonationOf(input);
  const runGeneration = accountGeneration();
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

  const runGeneration = accountGeneration();

  for (const seed of seeds) inFlight.add(seed.conversationId);

  enqueue(async () => {
    for (const seed of seeds) {
      if (accountGeneration() !== runGeneration) {
        inFlight.delete(seed.conversationId);
        continue;
      }

      await runDonation(seed, runGeneration, "Failed to seed a Manager share suggestion.");
    }
  });
}

onAccountEnd(() => {
  donatedAt.clear();
  inFlight.clear();
  enqueue(async () => {
    try {
      await systemActivityModule.clearManagerSuggestions();
    } catch (cause: unknown) {
      console.error("Failed to clear Manager share suggestions.", cause);
    }
  });
});
