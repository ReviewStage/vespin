import type { AppHostRead, AppStateSnapshot } from "@repo/host/app-state";
import { type HeldRead, heldRead } from "@repo/host/held-read";

import { useMemo } from "react";
import { useAppState } from "./use-app-state.js";

export function useHeld<Rows>(
  select: (state: AppStateSnapshot) => AppHostRead<Rows> | undefined,
): HeldRead<Rows> {
  const data = useAppState(select);

  return useMemo(() => heldRead(data), [data]);
}
