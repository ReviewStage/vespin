import { SYNC_FAMILIES, SYNC_FAMILY_LIST, type SyncFamily } from "@repo/features/sync-families";
import type { ExperimentChoices } from "./experiments.js";

export function syncFamiliesOn(choices: ExperimentChoices): ReadonlySet<SyncFamily> {
  return new Set(
    SYNC_FAMILY_LIST.filter((family) => choices[SYNC_FAMILIES[family].switch] === true),
  );
}
