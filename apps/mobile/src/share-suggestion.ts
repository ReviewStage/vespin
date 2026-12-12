import { managerSuggestionDonationOf } from "@repo/features/ios-share-wire";
import type { ManagerFace } from "@repo/features/manager-face";
import { systemActivityModule } from "./system-activity/system-activity-module.js";

export interface ManagerSuggestionInput {
  readonly workspaceId: string;
  readonly agentId: string;
  readonly name: string;
  readonly face?: ManagerFace | undefined;
}

export function donateManagerSuggestion(input: ManagerSuggestionInput): void {
  void systemActivityModule
    .donateManager(managerSuggestionDonationOf(input))
    .catch((cause: unknown) => {
      console.error("Failed to donate a Manager share suggestion.", cause);
    });
}

export function clearManagerSuggestions(): void {
  void systemActivityModule.clearManagerSuggestions().catch((cause: unknown) => {
    console.error("Failed to clear Manager share suggestions.", cause);
  });
}
