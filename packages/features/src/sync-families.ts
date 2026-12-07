export const SYNC_FAMILY = {
  TASKS: "tasks",
} as const;

export type SyncFamily = (typeof SYNC_FAMILY)[keyof typeof SYNC_FAMILY];

interface SyncFamilyDeclaration {
  readonly switch: string;
  readonly anchor: string;
  readonly name: string;
  readonly detail: string;
  readonly owner: string;
  readonly since: string;
}

export const SYNC_FAMILIES = {
  [SYNC_FAMILY.TASKS]: {
    switch: "sync-tasks",
    anchor: "experiment-sync-tasks",
    name: "Tasks from this device",
    detail: "Open a task's description from what this device keeps, refreshed as it changes.",
    owner: "Charles",
    since: "2026-12-07",
  },
} as const satisfies Record<SyncFamily, SyncFamilyDeclaration>;

export type SyncSwitch = (typeof SYNC_FAMILIES)[SyncFamily]["switch"];

export const SYNC_FAMILY_LIST: readonly SyncFamily[] = Object.values(SYNC_FAMILY);

export const SYNC_SWITCHES: readonly SyncSwitch[] = SYNC_FAMILY_LIST.map(
  (family) => SYNC_FAMILIES[family].switch,
);

export function bySyncSwitch<Value>(
  valued: (family: SyncFamily) => Value,
): Readonly<Record<SyncSwitch, Value>> {
  // SAFETY: one entry is made for each family's switch, and `SYNC_SWITCHES` names every switch.
  return Object.fromEntries(
    SYNC_FAMILY_LIST.map((family) => [SYNC_FAMILIES[family].switch, valued(family)]),
  ) as Readonly<Record<SyncSwitch, Value>>;
}
