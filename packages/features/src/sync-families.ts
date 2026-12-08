interface SyncFamilyDeclaration {
  readonly switch: string;
  readonly anchor: string;
  readonly name: string;
  readonly detail: string;
  readonly owner: string;
  readonly since: string;
}

export const SYNC_FAMILY = {
  TASKS: {
    switch: "sync-tasks",
    anchor: "experiment-sync-tasks",
    name: "Tasks from this device",
    detail:
      "Open a task's description from what this device keeps, refreshed as it changes. Applies the next time the app starts.",
    owner: "Charles",
    since: "2026-12-07",
  },
  MESSAGES: {
    switch: "sync-messages",
    anchor: "experiment-sync-messages",
    name: "Messages from this device",
    detail:
      "Open a Manager's chat, its threads and pins, and the Inbox from what this device keeps, refreshed as they change. Applies the next time the app starts.",
    owner: "Charles",
    since: "2026-12-07",
  },
  TRANSCRIPTS: {
    switch: "sync-transcripts",
    anchor: "experiment-sync-transcripts",
    name: "Transcripts from this device",
    detail:
      "Open an agent's transcript from what this device keeps, refreshed as it changes. Applies the next time the app starts.",
    owner: "Charles",
    since: "2026-12-08",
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
