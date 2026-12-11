import { SYNC_FAMILY, SYNC_SWITCHES, type SyncSwitch } from "@repo/features/sync-families";
import { type ExperimentChoices, syncFamiliesOn } from "@repo/settings";
import type { CollectionsStore, PoolStore, StoredKind } from "@repo/sync";
import { INBOX_THREAD } from "./inbox-collections.js";
import { INBOX_MESSAGE } from "./inbox-messages.js";

export const SWITCHED_STORED = {
  TASK_RECORD: { name: "taskRecord", version: 1 },
  MESSAGE: { name: "message", version: 3 },
  PAGE: { name: "page", version: 1 },
  COMMENT_THREAD: { name: "commentThread", version: 1 },
  REVISION: { name: "revision", version: 1 },
  PLAN: { name: "plan", version: 1 },
  AGENT: { name: "agent", version: 1 },
  TURN: { name: "turn", version: 1 },
  MANAGER_THREAD: { name: "managerThread", version: 2 },
  MANAGER_PIN: { name: "managerPin", version: 1 },
  TRANSCRIPT_HEAD: { name: "transcriptHead", version: 1 },
} as const satisfies Record<string, StoredKind>;

const FAMILY_STORED = {
  [SYNC_FAMILY.TASKS.switch]: [
    SWITCHED_STORED.TASK_RECORD,
    SWITCHED_STORED.PAGE,
    SWITCHED_STORED.COMMENT_THREAD,
    SWITCHED_STORED.REVISION,
    SWITCHED_STORED.PLAN,
    SWITCHED_STORED.AGENT,
  ],
  [SYNC_FAMILY.MESSAGES.switch]: [
    SWITCHED_STORED.MESSAGE,
    SWITCHED_STORED.MANAGER_THREAD,
    SWITCHED_STORED.MANAGER_PIN,
  ],
  [SYNC_FAMILY.TRANSCRIPTS.switch]: [SWITCHED_STORED.TURN, SWITCHED_STORED.TRANSCRIPT_HEAD],
} as const satisfies Record<SyncSwitch, readonly StoredKind[]>;

const FAMILY_OF_STORED: ReadonlyMap<string, SyncSwitch> = new Map(
  SYNC_SWITCHES.flatMap((family) =>
    FAMILY_STORED[family].map((kind): [string, SyncSwitch] => [kind.name, family]),
  ),
);

const SWITCHED_KINDS: ReadonlySet<StoredKind["name"]> = new Set(FAMILY_OF_STORED.keys());

export const INBOX_SWITCHED: ReadonlyMap<StoredKind["name"], SyncSwitch> = new Map(
  [INBOX_THREAD.stored, INBOX_MESSAGE.stored].flatMap((kind): [string, SyncSwitch][] =>
    kind === undefined ? [] : [[kind.name, SYNC_FAMILY.MESSAGES.switch]],
  ),
);

export const DEVICE_KEPT_KINDS: ReadonlySet<StoredKind["name"]> = new Set([
  ...SWITCHED_KINDS,
  ...INBOX_SWITCHED.keys(),
]);

const NONE_BESIDE: ReadonlyMap<StoredKind["name"], SyncSwitch> = new Map();

export interface SyncSwitches {
  readonly on: (family: SyncSwitch) => boolean;
  readonly applied: () => readonly SyncSwitch[];
  readonly keeps: (name: StoredKind["name"]) => boolean;
  readonly opened: (choices: ExperimentChoices) => void;
  readonly kept: (store: PoolStore) => PoolStore;
  readonly heard: (moved: () => void) => () => void;
}

export function syncSwitches(
  beside: ReadonlyMap<StoredKind["name"], SyncSwitch> = NONE_BESIDE,
): SyncSwitches {
  let families: ReadonlySet<SyncSwitch> = new Set();
  const movedHeard = new Set<() => void>();
  const switched = new WeakMap<CollectionsStore, CollectionsStore>();

  const keeps = (name: StoredKind["name"]): boolean => {
    const family = FAMILY_OF_STORED.get(name) ?? beside.get(name);

    return family === undefined || families.has(family);
  };

  const switchedOf = (collections: CollectionsStore): CollectionsStore => {
    const made = switched.get(collections);

    if (made !== undefined) return made;

    const kept: CollectionsStore = {
      keep: (stored) => (keeps(stored.name) ? collections.keep(stored) : undefined),
      scope: collections.scope,
      heldRows: collections.heldRows,
    };

    switched.set(collections, kept);

    return kept;
  };

  return {
    on: (family) => families.has(family),
    applied: () => [...families],
    keeps,
    opened: (choices) => {
      const was = families;
      families = syncFamiliesOn(choices);

      if (was.size === families.size && [...families].every((family) => was.has(family))) return;

      for (const moved of movedHeard) moved();
    },
    heard: (moved) => {
      movedHeard.add(moved);

      return () => {
        movedHeard.delete(moved);
      };
    },
    kept: (store) => {
      const { collections } = store;

      if (collections === undefined) return store;

      return {
        ...store,
        collections: () => {
          const opened = collections();

          return opened === undefined ? undefined : switchedOf(opened);
        },
      };
    },
  };
}
