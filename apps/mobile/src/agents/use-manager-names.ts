import { FEATURE_FLAG } from "@repo/features/feature-flags";
import { useFeatureFlag } from "../early-access.js";
import { type ManagerNames, managerNames } from "./manager-names.js";

export function useManagerNames(): ManagerNames {
  return managerNames(useFeatureFlag(FEATURE_FLAG.MANAGER_PERSONAL_NAME));
}
