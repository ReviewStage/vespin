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
