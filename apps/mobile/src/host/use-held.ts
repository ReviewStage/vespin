import type { AppHostRead, AppStateSnapshot } from "@repo/host/app-state";
import { type HeldRead, heldRead } from "@repo/host/held-read";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { appStateQuery } from "./app-state-query.js";

export function useHeld<Rows>(
  select: (state: AppStateSnapshot) => AppHostRead<Rows> | undefined,
): HeldRead<Rows> {
  const { data } = useQuery({ ...appStateQuery, select });

  return useMemo(() => heldRead(data), [data]);
}
