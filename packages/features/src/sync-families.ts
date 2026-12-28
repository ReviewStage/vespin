interface SyncFamilyDeclaration {
  readonly switch: string;
}

export const SYNC_FAMILY = {
  TASKS: {
    switch: "sync-tasks",
  },
  MESSAGES: {
    switch: "sync-messages",
  },
  TRANSCRIPTS: {
    switch: "sync-transcripts",
  },
} as const satisfies Record<string, SyncFamilyDeclaration>;

export type SyncFamily = (typeof SYNC_FAMILY)[keyof typeof SYNC_FAMILY];

export type SyncSwitch = SyncFamily["switch"];

const SYNC_FAMILY_LIST: readonly SyncFamily[] = Object.values(SYNC_FAMILY);

export const SYNC_SWITCHES: readonly SyncSwitch[] = SYNC_FAMILY_LIST.map((family) => family.switch);
