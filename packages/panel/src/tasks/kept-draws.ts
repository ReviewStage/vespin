import type { ComputerApp, ComputerApps } from "@repo/features/agent-parts";
import { shareAppState } from "@repo/host/app-state-reads";
import { useCallback, useRef } from "react";

const PLAIN_PROTOTYPES: ReadonlySet<object | null> = new Set([Object.prototype, null]);

export function useSteady<A extends unknown[]>(
  press: ((...args: A) => void) | undefined,
): ((...args: A) => void) | undefined {
  const latest = useRef(press);
  latest.current = press;
  const steady = useCallback((...args: A) => latest.current?.(...args), []);

  return press === undefined ? undefined : steady;
}

export function useKept<T>(value: T, same: (a: T, b: T) => boolean): T {
  const kept = useRef(value);

  if (!same(kept.current, value)) kept.current = value;

  return kept.current;
}

export function useShared<T>(value: T): T {
  const kept = useRef(value);
  kept.current = shareAppState(kept.current, value);

  return kept.current;
}

export function sameIds(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, index) => id === b[index]);
}

export function sameNotes<T>(a: ReadonlyMap<string, T>, b: ReadonlyMap<string, T>): boolean {
  return a.size === b.size && [...a].every(([id, note]) => b.get(id) === note);
}

export function sameSet<T>(a: ReadonlySet<T>, b: ReadonlySet<T>): boolean {
  if (a === b) return true;

  if (a.size !== b.size) return false;

  for (const member of a) if (!b.has(member)) return false;

  return true;
}

export function sameFields<T extends object>(a: T | undefined, b: T | undefined): boolean {
  if (a === b) return true;

  if (a === undefined || b === undefined) return false;

  if (
    !PLAIN_PROTOTYPES.has(Object.getPrototypeOf(a)) ||
    !PLAIN_PROTOTYPES.has(Object.getPrototypeOf(b))
  )
    return false;
  const ours = Object.entries(a);
  const theirs = new Map(Object.entries(b));

  return (
    ours.length === theirs.size &&
    ours.every(([key, value]) => theirs.has(key) && Object.is(theirs.get(key), value))
  );
}

export function sameEntries<V>(
  a: ReadonlyMap<string, V> | undefined,
  b: ReadonlyMap<string, V> | undefined,
): boolean {
  if (a === b) return true;

  if (a === undefined || b === undefined || a.size !== b.size) return false;

  for (const [key, value] of a) if (!b.has(key) || !Object.is(b.get(key), value)) return false;

  return true;
}

function sameApp(a: ComputerApp, b: ComputerApp): boolean {
  return (
    a === b ||
    (a.id === b.id &&
      a.name === b.name &&
      a.bundleId === b.bundleId &&
      a.icon === b.icon &&
      a.window === b.window &&
      sameFields(a.machine, b.machine))
  );
}

function sameApps(
  a: ReadonlyMap<string, ComputerApp>,
  b: ReadonlyMap<string, ComputerApp>,
): boolean {
  if (a === b) return true;

  if (a.size !== b.size) return false;

  for (const [key, app] of a) {
    const theirs = b.get(key);

    if (theirs === undefined || !sameApp(app, theirs)) return false;
  }

  return true;
}

export function sameComputerApps(a: ComputerApps, b: ComputerApps): boolean {
  if (a === b) return true;

  if (!sameApps(a.byCall, b.byCall) || !sameApps(a.bySpelling, b.bySpelling)) return false;

  if (a.byMachine.size !== b.byMachine.size) return false;

  for (const [machine, apps] of a.byMachine) {
    const theirs = b.byMachine.get(machine);

    if (theirs === undefined || !sameApps(apps, theirs)) return false;
  }

  return true;
}
