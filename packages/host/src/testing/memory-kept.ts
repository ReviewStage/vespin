import { Effect } from "effect";
import type { HeldKeptStore } from "../held-kept.js";

export function memoryKept(
  rows: readonly { readonly read: string; readonly key: string; readonly json: string }[] = [],
): HeldKeptStore {
  const kept = new Map<string, Map<string, string>>();

  const readOf = (read: string) => {
    const keys = kept.get(read) ?? new Map<string, string>();
    kept.set(read, keys);

    return keys;
  };

  for (const { read, key, json } of rows) readOf(read).set(key, json);

  return {
    loaded: (name) => Effect.sync(() => kept.get(name.read)?.get(name.key)),
    kept: (name, json) => Effect.sync(() => void readOf(name.read).set(name.key, json)),
    forgotten: (name) => Effect.sync(() => void kept.get(name.read)?.delete(name.key)),
  };
}
