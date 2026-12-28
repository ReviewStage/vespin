import { SYNC_FAMILY, SYNC_SWITCHES, type SyncSwitch } from "@repo/features/sync-families";
import { type ExperimentChoices, flagOn } from "./experiments.js";

export function syncFamiliesOn(choices: ExperimentChoices): ReadonlySet<SyncSwitch> {
  return new Set(
    SYNC_SWITCHES.filter(
      (family) => family === SYNC_FAMILY.MESSAGES.switch || flagOn(choices, family),
    ),
  );
}
