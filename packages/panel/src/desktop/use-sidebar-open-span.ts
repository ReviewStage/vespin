import { SURFACE_FAMILY, SURFACE_KIND } from "@repo/features/surface-open";
import { HELD_STANDING, type HeldStanding } from "@repo/host/held-read";
import { useEffect, useRef } from "react";
import {
  beginSurfaceOpen,
  endSurfaceOpen,
  FIRST_DRAW,
  type SurfaceOpening,
} from "../surface-open-span.js";

export interface SidebarDrawn {
  readonly subject: string | undefined;
  readonly shown: boolean;
  readonly standing: HeldStanding;
  readonly rows: number;
}

function drawnFrom(standing: HeldStanding) {
  if (standing === HELD_STANDING.KEPT) return FIRST_DRAW.STORED;

  return standing === HELD_STANDING.LIVE ? FIRST_DRAW.LIVE : undefined;
}

export function useSidebarOpenSpan({ subject, shown, standing, rows }: SidebarDrawn): void {
  const opening = useRef<SurfaceOpening | undefined>(undefined);
  const settledFor = useRef<string | undefined>(undefined);
  const standingNow = useRef(standing);
  standingNow.current = standing;

  useEffect(() => {
    if (subject === undefined) {
      settledFor.current = undefined;

      return;
    }

    if (!shown || settledFor.current === subject) return;
    settledFor.current = subject;

    if (standingNow.current !== HELD_STANDING.NEVER) return;

    opening.current = beginSurfaceOpen(
      {
        family: SURFACE_FAMILY.TASKS,
        kind: SURFACE_KIND.SIDEBAR,
        switched: true,
        heldSome: false,
        heldNewest: false,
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
    endSurfaceOpen(begun, rows, first);
  }, [subject, standing, rows]);
}
