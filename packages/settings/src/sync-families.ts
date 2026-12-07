import { type AccountExperiment, EXPERIMENT, type ExperimentChoices } from "./experiments.js";

export const SYNC_FAMILY = {
  TASKS: "tasks",
} as const;

export type SyncFamily = (typeof SYNC_FAMILY)[keyof typeof SYNC_FAMILY];

export const SYNC_FAMILY_SWITCH = {
  [SYNC_FAMILY.TASKS]: EXPERIMENT.SYNC_TASKS,
} as const satisfies Record<SyncFamily, AccountExperiment>;

const SYNC_FAMILY_LIST: readonly SyncFamily[] = Object.values(SYNC_FAMILY);

export function syncFamiliesOn(choices: ExperimentChoices): ReadonlySet<SyncFamily> {
  return new Set(SYNC_FAMILY_LIST.filter((family) => choices[SYNC_FAMILY_SWITCH[family]] === true));
}
