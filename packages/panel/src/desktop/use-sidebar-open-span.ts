import { SURFACE_FAMILY, SURFACE_KIND, SURFACE_PLACEHOLDER } from "@repo/features/surface-open";
import { SYNC_FAMILY } from "@repo/features/sync-families";
import { HELD_STANDING, type HeldStanding } from "@repo/host/held-read";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import {
  beginSurfaceOpen,
  endSurfaceOpen,
  FIRST_DRAW,
  type SurfaceOpening,
} from "../surface-open-span.js";
import { appStateQuery, selectSyncApplied } from "../use-app-state.js";

const SELECT_TASKS_APPLIED = selectSyncApplied(SYNC_FAMILY.TASKS.switch);

export interface SidebarDrawn {
  readonly subject: string | undefined;
  readonly shown: boolean;
  readonly standing: HeldStanding;
  readonly kept: boolean;
  readonly rows: number;
}

function drawnFrom(standing: HeldStanding) {
  if (standing === HELD_STANDING.KEPT) return FIRST_DRAW.STORED;

  return standing === HELD_STANDING.LIVE ? FIRST_DRAW.LIVE : undefined;
}

export function useSidebarOpenSpan({ subject, shown, standing, kept, rows }: SidebarDrawn): void {
  const applied = useQuery({ ...appStateQuery, select: SELECT_TASKS_APPLIED }).data === true;
  const opening = useRef<SurfaceOpening | undefined>(undefined);
  const settledFor = useRef<string | undefined>(undefined);
  const drawnNow = useRef({ standing, kept, applied });
  drawnNow.current = { standing, kept, applied };

  useEffect(() => {
    if (subject === undefined) {
      settledFor.current = undefined;

      return;
    }

    if (!shown || settledFor.current === subject) return;
    const drawn = drawnNow.current;
    settledFor.current = subject;

    if (drawnFrom(drawn.standing) !== undefined) return;

    opening.current = beginSurfaceOpen(
      {
        family: SURFACE_FAMILY.TASKS,
        kind: SURFACE_KIND.SIDEBAR,
        switched: drawn.applied,
        heldSome: false,
        heldNewest: false,
        placeholder: drawn.kept ? SURFACE_PLACEHOLDER.NONE : SURFACE_PLACEHOLDER.SKELETON,
      },
      subject,
    );

    return () => {
      opening.current = undefined;
    };
  }, [subject, shown]);

  useEffect(() => {
    const begun = opening.current;

    if (begun === undefined) return;

    if (standing === HELD_STANDING.NEVER_FAILED) {
      opening.current = undefined;

      return;
    }

    const first = drawnFrom(standing);

    if (first === undefined) return;
    opening.current = undefined;
    endSurfaceOpen({ ...begun, start: { ...begun.start, switched: applied } }, rows, first);
  }, [subject, standing, rows, applied]);
}
