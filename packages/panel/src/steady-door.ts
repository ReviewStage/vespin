import { Array as Arr, Predicate } from "effect";
import type { ReadonlyRecord } from "effect/Record";
import { useCallback, useInsertionEffect, useRef, useState } from "react";

export function useSteadyDoor<Args extends readonly unknown[], Answer>(
  door: (...args: Args) => Answer,
): (...args: Args) => Answer;
export function useSteadyDoor<Args extends readonly unknown[], Answer>(
  door: ((...args: Args) => Answer) | undefined,
): ((...args: Args) => Answer) | undefined;
export function useSteadyDoor<Args extends readonly unknown[], Answer>(
  door: ((...args: Args) => Answer) | undefined,
): ((...args: Args) => Answer) | undefined {
  const latest = useRef(door);

  useInsertionEffect(() => {
    if (door !== undefined) latest.current = door;
  });

  const steady = useCallback((...args: Args): Answer => {
    const newest = latest.current;

    if (newest === undefined) throw new Error("Stable callback called before it was set.");

    return newest(...args);
  }, []);

  return door === undefined ? undefined : steady;
}

export function useSteadyDrawRead<Args extends readonly unknown[], Answer>(
  read: (...args: Args) => Answer,
): (...args: Args) => Answer {
  const latest = useRef(read);
  latest.current = read;

  return useCallback((...args: Args): Answer => latest.current(...args), []);
}

interface KeptPlace {
  readonly handed: unknown;
  readonly steady: unknown;
  readonly door: KeptDoor | undefined;
  readonly within: ReadonlyMap<string | number, KeptPlace> | undefined;
}

interface KeptDoor {
  newest: (...args: never[]) => void;
  readonly call: (...args: never[]) => void;
}

const DOOR_NAME = /^on[A-Z]/;

export const STEADY_DOORS = {
  NAMED: "named",
  OWN_FUNCTIONS: "own-functions",
} as const;

export type SteadyDoors = (typeof STEADY_DOORS)[keyof typeof STEADY_DOORS];

function isPlainRecord(value: ReadonlyRecord<string, unknown>): boolean {
  if ("$$typeof" in value) return false;
  const proto: unknown = Object.getPrototypeOf(value);

  return proto === Object.prototype || proto === null;
}

function keptDoor(kept: KeptPlace | undefined, handed: (...args: never[]) => void): KeptPlace {
  const door: KeptDoor = kept?.door ?? {
    newest: handed,
    call: (...args: never[]) => door.newest(...args),
  };

  door.newest = handed;

  return { handed, steady: door.call, door, within: undefined };
}

function placesKept<Key>(within: Map<Key, KeptPlace>): ReadonlyMap<Key, KeptPlace> | undefined {
  return within.size === 0 ? undefined : within;
}

function keptPlace<Handed>(
  kept: KeptPlace | undefined,
  handed: Handed,
  doorName: boolean,
  isDoor: (key: string) => boolean = (key) => DOOR_NAME.test(key),
): KeptPlace {
  if (kept !== undefined && kept.handed === handed) return kept;

  if (doorName && Predicate.isFunction(handed)) {
    // SAFETY: `doorName` marks a door, a function the panel calls with its own arguments, which `keptDoor` passes through unread.
    return keptDoor(kept, handed as (...args: never[]) => void);
  }

  if (Arr.isArray(handed)) {
    const within = new Map<number, KeptPlace>();

    const items: readonly unknown[] = handed;

    const steady = items.map((item, index) => {
      if (!Predicate.isObjectKeyword(item)) return item;
      const place = keptPlace(kept?.within?.get(index), item, false, isDoor);
      within.set(index, place);

      return place.steady;
    });

    const last = kept?.steady;

    const same =
      Arr.isArray(last) &&
      last.length === steady.length &&
      steady.every((item, index) => item === last[index]);

    const untouched = steady.every((item, index) => item === items[index]);

    return {
      handed,
      steady: same ? last : untouched ? handed : steady,
      door: undefined,
      within: placesKept(within),
    };
  }

  if (Predicate.isObject(handed) && isPlainRecord(handed)) {
    const within = new Map<string, KeptPlace>();
    const entries = Object.entries(handed);

    const steady = Object.fromEntries(
      entries.map(([key, item]) => {
        if (!Predicate.isObjectKeyword(item)) return [key, item];
        const place = keptPlace(kept?.within?.get(key), item, isDoor(key), isDoor);
        within.set(key, place);

        return [key, place.steady];
      }),
    );

    const last = kept?.steady;

    const same =
      Predicate.isObject(last) &&
      isPlainRecord(last) &&
      Object.keys(last).length === entries.length &&
      Object.entries(steady).every(([key, item]) => key in last && last[key] === item);

    const untouched = entries.every(([key, item]) => steady[key] === item);

    return {
      handed,
      steady: same ? last : untouched ? handed : steady,
      door: undefined,
      within: placesKept(within),
    };
  }

  return { handed, steady: handed, door: undefined, within: undefined };
}

function ownFunctionsPlace<Handed>(kept: KeptPlace | undefined, handed: Handed): KeptPlace {
  if (kept !== undefined && kept.handed === handed) return kept;

  if (!Predicate.isObject(handed) || !isPlainRecord(handed)) {
    return { handed, steady: handed, door: undefined, within: undefined };
  }

  const within = new Map<string, KeptPlace>();

  const steady = Object.fromEntries(
    Object.entries(handed).map(([key, item]) => {
      if (!Predicate.isFunction(item)) return [key, item];
      // SAFETY: a field that is a function is a press the panel calls with its own arguments, which `keptDoor` passes through unread.
      const place = keptDoor(kept?.within?.get(key), item as (...args: never[]) => void);
      within.set(key, place);

      return [key, place.steady];
    }),
  );

  const last = kept?.steady;

  const same =
    Predicate.isObject(last) &&
    isPlainRecord(last) &&
    Object.keys(last).length === Object.keys(steady).length &&
    Object.entries(steady).every(([key, item]) => key in last && last[key] === item);

  return { handed, steady: same ? last : steady, door: undefined, within: placesKept(within) };
}

export function useSteadyDoors<Value>(
  value: Value,
  doors: SteadyDoors = STEADY_DOORS.NAMED,
): Value {
  const kept = useRef<KeptPlace | undefined>(undefined);

  const place =
    doors === STEADY_DOORS.OWN_FUNCTIONS
      ? ownFunctionsPlace(kept.current, value)
      : keptPlace(kept.current, value, false);

  kept.current = place;

  // SAFETY: a value's steady copy has the value's own shape, each door in it replaced by a steady one of the same signature.
  return place.steady as Value;
}

export function useSteadyList<Item>(list: readonly Item[]): readonly Item[] {
  const kept = useRef(list);
  const last = kept.current;

  if (last.length !== list.length || list.some((item, at) => item !== last[at]))
    kept.current = list;

  return kept.current;
}

const KEPT_SUBJECTS = 8;

interface MadeFor<Value> {
  readonly deps: readonly unknown[];
  readonly value: Value;
}

function sameDeps(kept: readonly unknown[], deps: readonly unknown[]): boolean {
  return kept.length === deps.length && kept.every((dep, at) => Object.is(dep, deps[at]));
}

export function useMadePer<Value>(
  subject: string | undefined,
  make: () => Value,
  deps: readonly unknown[],
): Value {
  const [made] = useState(() => new Map<string | undefined, MadeFor<Value>>());
  const kept = made.get(subject);
  const held = kept !== undefined && sameDeps(kept.deps, deps) ? kept : { deps, value: make() };
  made.delete(subject);
  made.set(subject, held);

  for (const gone of [...made.keys()].slice(0, -KEPT_SUBJECTS)) made.delete(gone);

  return held.value;
}
