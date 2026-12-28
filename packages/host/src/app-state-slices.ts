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

interface SliceRead<Slice> {
  readonly state: AppStateSnapshot | undefined;
  readonly slice: Slice | undefined;
}

function appStateSlice<Slice>(
  source: AppStateSource,
  select: (state: AppStateSnapshot) => Slice,
): AppStateSlice<Slice> {
  let read: SliceRead<Slice> = { state: undefined, slice: undefined };
  let moved = false;

  const sliced = (state: AppStateSnapshot | undefined): Slice | undefined => {
    if (state !== read.state) {
      const slice = state === undefined ? undefined : shareAppState(read.slice, select(state));

      if (slice !== read.slice) moved = true;
      read = { state, slice };
    }

    return read.slice;
  };

  const now = () => sliced(source.now());
  const readers = new Set<() => void>();
  let stop: (() => void) | undefined;

  const heard = (state: AppStateSnapshot | undefined) => {
    try {
      sliced(state);
    } catch {
      moved = true;
    }

    if (!moved) return;
    moved = false;

    for (const reader of readers) reader();
  };

  return {
    now,
    subscribe: (reader) => {
      if (readers.size === 0) {
        now();
        moved = false;
        stop = source.hear(heard);
      }

      readers.add(reader);

      return () => {
        readers.delete(reader);

        if (readers.size > 0) return;
        stop?.();
        stop = undefined;
        read = { state: undefined, slice: undefined };
      };
    },
  };
}

export function appStateSlices(source: AppStateSource): AppStateSlices {
  const bySelect = new WeakMap<object, AppStateSlice<unknown>>();

  return <Slice>(select: (state: AppStateSnapshot) => Slice): AppStateSlice<Slice> => {
    const held = bySelect.get(select);

    if (held !== undefined) {
      // SAFETY: a slice is kept under the select that cuts it, so the one found under `select` is a `Slice`'s.
      return held as AppStateSlice<Slice>;
    }

    const made = appStateSlice(source, select);
    bySelect.set(select, made);

    return made;
  };
}

export interface AppStateStore extends AppStateSource {
  readonly write: (state: AppStateSnapshot | undefined) => void;
  readonly slice: AppStateSlices;
}

export function appStateStore(later: (tell: () => void) => void): AppStateStore {
  let held: AppStateSnapshot | undefined;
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
      const next = held === undefined || state === undefined ? state : shareAppState(held, state);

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
