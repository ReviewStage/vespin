import {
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

export function donateManagerSuggestion(input: ManagerSuggestionInput): void {
  const donation = managerSuggestionDonationOf(input);
  donatedAt.set(donation.conversationId, Date.now());
  void systemActivityModule.donateManager(donation).catch((cause: unknown) => {
    console.error("Failed to donate a Manager share suggestion.", cause);
  });
}

export function seedManagerSuggestions(destinations: ShareDestinations): void {
  const now = Date.now();
  const seeds = managerSuggestionSeedsOf(destinations, donatedAt, now);

  if (seeds.length === 0) return;

  for (const seed of seeds) donatedAt.set(seed.conversationId, now);

  void (async () => {
    for (const seed of seeds) {
      try {
        await systemActivityModule.donateManager(seed);
      } catch (cause: unknown) {
        console.error("Failed to seed a Manager share suggestion.", cause);
      }
    }
  })();
}

export function clearManagerSuggestions(): void {
  donatedAt.clear();
  void systemActivityModule.clearManagerSuggestions().catch((cause: unknown) => {
    console.error("Failed to clear Manager share suggestions.", cause);
  });
}
