interface SyncFamilyDeclaration {
  readonly switch: string;
  readonly anchor: string;
}

export const SYNC_FAMILY = {
  TASKS: {
    switch: "sync-tasks",
    anchor: "experiment-sync-tasks",
  },
  MESSAGES: {
    switch: "sync-messages",
    anchor: "experiment-sync-messages",
  },
  TRANSCRIPTS: {
    switch: "sync-transcripts",
    anchor: "experiment-sync-transcripts",
  },
} as const satisfies Record<string, SyncFamilyDeclaration>;

export type SyncFamily = (typeof SYNC_FAMILY)[keyof typeof SYNC_FAMILY];

export type SyncSwitch = SyncFamily["switch"];

export const SYNC_FAMILY_LIST: readonly SyncFamily[] = Object.values(SYNC_FAMILY);

export const SYNC_SWITCHES: readonly SyncSwitch[] = SYNC_FAMILY_LIST.map((family) => family.switch);

export function bySyncSwitch<Value>(
  valued: (family: SyncFamily) => Value,
): Readonly<Record<SyncSwitch, Value>> {
  // SAFETY: one entry is made for each family's switch, and `SYNC_SWITCHES` names every switch.
  return Object.fromEntries(
    SYNC_FAMILY_LIST.map((family) => [family.switch, valued(family)]),
  ) as Readonly<Record<SyncSwitch, Value>>;
}
