import { useState, useSyncExternalStore } from "react";

export interface WindowStore<Value> {
  readonly now: () => Value;
  readonly write: (next: Value) => void;
  readonly settle: (next: Value) => void;
}

interface HeldStore<Value> extends WindowStore<Value> {
  readonly told: () => object;
  readonly subscribe: (reader: () => void) => () => void;
}

function makeWindowStore<Value>(first: Value): HeldStore<Value> {
  const readers = new Set<() => void>();
  let value = first;
  let told = {};

  return {
    now: () => value,
    told: () => told,
    write: (next) => {
      if (next === value) return;
      value = next;
      told = {};

      for (const reader of readers) reader();
    },
    settle: (next) => {
      value = next;
    },
    subscribe: (reader) => {
      readers.add(reader);

      return () => readers.delete(reader);
    },
  };
}

export function useWindowStore<Value>(first: () => Value): WindowStore<Value> {
  const [store] = useState(() => makeWindowStore(first()));
  useSyncExternalStore(store.subscribe, store.told, store.told);

  return store;
}
