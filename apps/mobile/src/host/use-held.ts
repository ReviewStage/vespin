// use-held.ts -- the one way a screen reads a held read of the host's document: what the phone kept, what the service answered, or why there is still nothing to draw (`@repo/host/held-read`).

import type { AppHostRead, AppStateSnapshot } from "@repo/host/app-state";
import { type HeldRead, heldRead } from "@repo/host/held-read";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { appStateQuery } from "./app-state-query.js";

/**
 * The held read `select` picks from the document, as a screen draws it
 * (`heldRead`): kept or live wherever it holds an answer, so the screen
 * draws at once and the service's answer replaces it in place; never read,
 * or never read and failed, the one state it offers Try again on. Note that
 * `select` is the same function until what it picks by changes, as every
 * `useQuery` select here is, so the screen draws again only as the read
 * moves.
 */
export function useHeld<Rows>(
  select: (state: AppStateSnapshot) => AppHostRead<Rows> | undefined,
): HeldRead<Rows> {
  const { data } = useQuery({ ...appStateQuery, select });

  return useMemo(() => heldRead(data), [data]);
}
