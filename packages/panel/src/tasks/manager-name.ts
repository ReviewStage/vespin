import { FEATURE_FLAG } from "@repo/features/feature-flags";
import { agentName, managerDisplayName } from "@repo/features/model-label";
import { useFeatureFlag } from "../feature-flags.js";

export type ManagerNameOf = typeof managerDisplayName;

export function useManagerNameOf(): ManagerNameOf {
  return useFeatureFlag(FEATURE_FLAG.MANAGER_PERSONAL_NAME) === true
    ? managerDisplayName
    : agentName;
}
