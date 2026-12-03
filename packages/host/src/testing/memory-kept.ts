/**
 * memory-kept.ts -- a held reads' store that keeps each read's last answer in memory, as the device's would across a launch.
 */

import { Effect } from "effect";
import type { HeldKeptStore } from "../held-kept.js";

/** A store that keeps each read's last answer in memory, as the device's would across a launch. */
export function memoryKept(): HeldKeptStore {
  /** Each read's kept answers, by the read, then its key. */
  const kept = new Map<string, Map<string, string>>();

  const readOf = (read: string) => {
    const keys = kept.get(read) ?? new Map<string, string>();
    kept.set(read, keys);

    return keys;
  };

  return {
    loaded: (name) => Effect.sync(() => kept.get(name.read)?.get(name.key)),
    kept: (name, json) => Effect.sync(() => void readOf(name.read).set(name.key, json)),
    forgotten: (name) => Effect.sync(() => void kept.get(name.read)?.delete(name.key)),
  };
}
