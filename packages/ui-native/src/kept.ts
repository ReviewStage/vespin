import { Array as Arr, Predicate } from "effect";
import { useMemo, useState } from "react";

export function useKept<T>(built: T, keep: (held: T, built: T) => T): T {
  const [box] = useState(() => ({ held: built }));

  return useMemo(() => {
    box.held = keep(box.held, built);

    return box.held;
  }, [box, built, keep]);
}

export function keptMembers<T>(held: ReadonlySet<T>, built: ReadonlySet<T>): ReadonlySet<T> {
  return held.size === built.size && [...built].every((member) => held.has(member)) ? held : built;
}

export function keptItems<T>(held: readonly T[], built: readonly T[]): readonly T[] {
  return held.length === built.length && built.every((item, at) => held[at] === item)
    ? held
    : built;
}

function drawsSame<T>(held: T, built: T): boolean {
  if (Object.is(held, built)) return true;

  if (Predicate.isFunction(held)) return Predicate.isFunction(built);

  if (Arr.isArray(held))
    return (
      Arr.isArray(built) &&
      held.length === built.length &&
      held.every((item, at) => drawsSame(item, built[at]))
    );

  if (!Predicate.isObject(held) || !Predicate.isObject(built)) return false;

  const keys = Object.keys(held);

  return (
    keys.length === Object.keys(built).length &&
    keys.every((key) => Object.hasOwn(built, key) && drawsSame(held[key], built[key]))
  );
}

export function keptDrawing<T>(held: T, built: T): T {
  return drawsSame(held, built) ? held : built;
}
