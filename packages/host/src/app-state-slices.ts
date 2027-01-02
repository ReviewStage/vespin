import type { AppStateSnapshot } from "./app-state.js";
import { shareAppState } from "./app-state-reads.js";

export interface AppStateSource {
  readonly now: () => AppStateSnapshot | undefined;
  readonly hear: (heard: (state: AppStateSnapshot | undefined) => void) => () => void;
}

interface AppStateSlice<Slice> {
  readonly now: () => Slice | undefined;
  readonly subscribe: (heard: () => void) => () => void;
}

export type AppStateSlices = <Slice>(
  select: (state: AppStateSnapshot) => Slice,
) => AppStateSlice<Slice>;

type AppStateEntry = keyof AppStateSnapshot;

type EntriesRead = ReadonlyMap<AppStateEntry, AppStateSnapshot[AppStateEntry]>;

interface SliceRead<Slice> {
  readonly whole: AppStateSnapshot | undefined;
  readonly slice: Slice | undefined;
  readonly entries: EntriesRead;
}

const NO_ENTRIES: EntriesRead = new Map();

const NOTHING_READ = { whole: undefined, slice: undefined, entries: NO_ENTRIES } as const;

function notingEntries(
  state: AppStateSnapshot,
  entries: Map<AppStateEntry, AppStateSnapshot[AppStateEntry]>,
): AppStateSnapshot {
  // SAFETY: a select names the document's entries by their own keys.
  const entryOf = (key: string | symbol) => key as AppStateEntry;
  const note = (key: string | symbol) => entries.set(entryOf(key), state[entryOf(key)]);

  return new Proxy(state, {
    get: (held, key) => {
      note(key);

      return held[entryOf(key)];
    },
    has: (held, key) => {
      note(key);

      return Reflect.has(held, key);
    },
    getOwnPropertyDescriptor: (held, key) => {
      note(key);

      return Reflect.getOwnPropertyDescriptor(held, key);
    },
    ownKeys: (held) => {
      note("version");

      return Reflect.ownKeys(held);
    },
  });
}

function readsBesideEntries(state: AppStateSnapshot, entries: EntriesRead): boolean {
  const readsStageOutsideDocument = state.run.fixtureMode;

  return readsStageOutsideDocument || entries.size === 0;
}

function readStands(read: SliceRead<unknown>, next: AppStateSnapshot): boolean {
  if (readsBesideEntries(next, read.entries)) return read.whole === next;

  for (const [entry, held] of read.entries) if (held !== next[entry]) return false;

  return true;
}

interface PartitionedSlice {
  readonly heard: (state: AppStateSnapshot | undefined) => void;
  readonly entries: () => EntriesRead;
}

interface SlicePartition {
  readonly join: (slice: PartitionedSlice) => void;
  readonly leave: (slice: PartitionedSlice) => void;
  readonly refile: (slice: PartitionedSlice, readFrom: AppStateSnapshot | undefined) => void;
}

function slicePartition(source: AppStateSource): SlicePartition {
  const filed = new Map<PartitionedSlice, EntriesRead>();
  const byEntry = new Map<AppStateEntry, Set<PartitionedSlice>>();
  const unsettled = new Set<PartitionedSlice>();
  let told: AppStateSnapshot | undefined;
  let stop: (() => void) | undefined;

  const unfile = (slice: PartitionedSlice) => {
    for (const entry of filed.get(slice)?.keys() ?? []) {
      const readers = byEntry.get(entry);
      readers?.delete(slice);

      if (readers?.size === 0) byEntry.delete(entry);
    }
  };

  const file = (slice: PartitionedSlice, readFrom: AppStateSnapshot | undefined) => {
    const entries = slice.entries();
    unfile(slice);
    filed.set(slice, entries);

    if (readFrom === undefined || readFrom !== told) unsettled.add(slice);

    for (const entry of entries.keys()) {
      const readers = byEntry.get(entry) ?? new Set();
      byEntry.set(entry, readers.add(slice));
    }
  };

  const reached = (state: AppStateSnapshot | undefined): ReadonlySet<PartitionedSlice> => {
    if (told === undefined || state === undefined || state.run.fixtureMode) {
      return new Set(filed.keys());
    }

    const slices = new Set(unsettled);

    for (const [entry, readers] of byEntry) {
      if (told[entry] === state[entry]) continue;

      for (const slice of readers) slices.add(slice);
    }

    return slices;
  };

  const heard = (state: AppStateSnapshot | undefined) => {
    const slices = reached(state);
    told = state;

    for (const slice of slices) unsettled.add(slice);

    for (const slice of slices) {
      unsettled.delete(slice);

      if (filed.has(slice)) slice.heard(told);
    }
  };

  return {
    join: (slice) => {
      file(slice, undefined);
      stop ??= source.hear(heard);
    },
    leave: (slice) => {
      unfile(slice);
      filed.delete(slice);
      unsettled.delete(slice);

      if (filed.size > 0) return;
      stop?.();
      stop = undefined;
      told = undefined;
    },
    refile: (slice, readFrom) => {
      if (filed.has(slice)) file(slice, readFrom);
    },
  };
}

function appStateSlice<Slice>(
  source: AppStateSource,
  partition: SlicePartition,
  select: (state: AppStateSnapshot) => Slice,
): AppStateSlice<Slice> {
  let read: SliceRead<Slice> = NOTHING_READ;
  let moved = false;
  const readers = new Set<() => void>();

  const take = (next: SliceRead<Slice>, readFrom: AppStateSnapshot | undefined) => {
    if (next.slice !== read.slice) moved = true;
    read = next;
    partition.refile(partitioned, readFrom);
  };

  const sliced = (state: AppStateSnapshot | undefined): Slice | undefined => {
    if (state === undefined) {
      if (read !== NOTHING_READ) take(NOTHING_READ, undefined);

      return undefined;
    }

    if (readStands(read, state)) return read.slice;

    const entries = new Map<AppStateEntry, AppStateSnapshot[AppStateEntry]>();
    const slice = shareAppState(read.slice, select(notingEntries(state, entries)));
    take({ whole: readsBesideEntries(state, entries) ? state : undefined, slice, entries }, state);

    return slice;
  };

  const partitioned: PartitionedSlice = {
    entries: () => read.entries,
    heard: (state) => {
      try {
        sliced(state);
      } catch {
        moved = true;
        partition.refile(partitioned, undefined);
      }

      const heardByEveryWrite = read.entries.size === 0;

      if (heardByEveryWrite) partition.refile(partitioned, undefined);

      if (!moved) return;
      moved = false;

      for (const reader of readers) reader();
    },
  };

  const now = () => sliced(source.now());

  return {
    now,
    subscribe: (reader) => {
      if (readers.size === 0) {
        now();
        moved = false;
        partition.join(partitioned);
      }

      readers.add(reader);

      return () => {
        readers.delete(reader);

        if (readers.size > 0) return;
        partition.leave(partitioned);
        read = NOTHING_READ;
      };
    },
  };
}

export function appStateSlices(source: AppStateSource): AppStateSlices {
  const bySelect = new WeakMap<object, AppStateSlice<unknown>>();
  const partition = slicePartition(source);

  return <Slice>(select: (state: AppStateSnapshot) => Slice): AppStateSlice<Slice> => {
    const held = bySelect.get(select);

    if (held !== undefined) {
      // SAFETY: a slice is kept under the select that cuts it, so the one found under `select` is a `Slice`'s.
      return held as AppStateSlice<Slice>;
    }

    const made = appStateSlice(source, partition, select);
    bySelect.set(select, made);

    return made;
  };
}

export interface AppStateStore extends AppStateSource {
  readonly write: (state: AppStateSnapshot | undefined) => void;
  readonly slice: AppStateSlices;
}

function withUnmovedEntriesHeld(
  held: AppStateSnapshot,
  written: AppStateSnapshot,
  state: AppStateSnapshot,
): AppStateSnapshot {
  const unmoved = Object.entries(held).filter(([name]) => {
    // SAFETY: a snapshot's own keys are its entry names.
    const entry = name as AppStateEntry;

    return Object.hasOwn(state, entry) && state[entry] === written[entry];
  });

  return { ...state, ...Object.fromEntries(unmoved) };
}

export function appStateStore(later: (tell: () => void) => void): AppStateStore {
  let held: AppStateSnapshot | undefined;
  let written: AppStateSnapshot | undefined;
  let telling = false;
  const hearing = new Set<(state: AppStateSnapshot | undefined) => void>();

  const source: AppStateSource = {
    now: () => held,
    hear: (heard) => {
      hearing.add(heard);

      return () => hearing.delete(heard);
    },
  };

  return {
    ...source,
    write: (state) => {
      const next =
        held === undefined || written === undefined || state === undefined
          ? state
          : shareAppState(held, withUnmovedEntriesHeld(held, written, state));

      written = state;

      if (next === held) return;
      held = next;

      if (telling) return;
      telling = true;
      later(() => {
        telling = false;

        for (const heard of [...hearing]) heard(held);
      });
    },
    slice: appStateSlices(source),
  };
}
