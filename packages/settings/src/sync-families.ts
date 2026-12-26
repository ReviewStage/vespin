import { SYNC_SWITCHES, type SyncSwitch } from "@repo/features/sync-families";
import type { ExperimentChoices } from "./experiments.js";

export function syncFamiliesOn(choices: ExperimentChoices): ReadonlySet<SyncSwitch> {
  return new Set(SYNC_SWITCHES.filter((family) => choices[family] !== false));
}
