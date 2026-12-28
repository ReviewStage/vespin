import type { AppHostRead, AppStateSnapshot } from "@repo/host/app-state";
import { type HeldRead, heldRead } from "@repo/host/held-read";
import type { KeptFollow } from "@repo/host/kept-now";

import { useMemo, useState } from "react";
import { useKeptNow } from "./kept-now-context.js";
import { appState, useAppState } from "./use-app-state.js";

export function useHeld<Rows>(
  select: (state: AppStateSnapshot) => AppHostRead<Rows> | undefined,
): HeldRead<Rows> {
  const data = useAppState(select);

  return useMemo(() => heldRead(data), [data]);
}

export function useKeptFirst<Slice>(
  select: (state: AppStateSnapshot) => Slice | undefined,
  follow: KeptFollow | undefined,
): Slice | undefined {
  const live = useAppState(select);
  const keptNow = useKeptNow();

  const seedOf = () => {
    const state = appState.now();

    return {
      select,
      kept:
        live !== undefined || state === undefined || follow === undefined
          ? undefined
          : select(keptNow(state, [follow])),
    };
  };

  const [held, setHeld] = useState(seedOf);
  let seed = held;

  if (held.select !== select) seed = seedOf();
  else if (live !== undefined && held.kept !== undefined) seed = { select, kept: undefined };

  if (seed !== held) setHeld(seed);

  return live ?? seed.kept;
}

export function useHeldFirst<Rows>(
  select: (state: AppStateSnapshot) => AppHostRead<Rows> | undefined,
  follow: KeptFollow | undefined,
): HeldRead<Rows> {
  const data = useKeptFirst(select, follow);

  return useMemo(() => heldRead(data), [data]);
}
