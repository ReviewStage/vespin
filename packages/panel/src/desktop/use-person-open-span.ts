import { SURFACE_FAMILY, SURFACE_KIND } from "@repo/features/surface-open";
import { HELD_STANDING, type HeldStanding } from "@repo/host/held-read";
import { useEffect, useRef } from "react";
import {
  beginSurfaceOpen,
  endSurfaceOpen,
  FIRST_DRAW,
  type SurfaceOpening,
} from "../surface-open-span.js";

export interface PersonDrawn {
  readonly userId: string;
  readonly shown: boolean;
  readonly named: boolean;
  readonly listed: boolean;
  readonly missing: boolean;
  readonly listFailed: boolean;
  readonly standing: HeldStanding;
  readonly kept: boolean;
  readonly rows: number;
}

function drawnFrom(standing: HeldStanding, kept: boolean) {
  if (standing === HELD_STANDING.LIVE) return FIRST_DRAW.LIVE;

  return standing === HELD_STANDING.KEPT || kept ? FIRST_DRAW.STORED : FIRST_DRAW.KEPT;
}

export function usePersonOpenSpan(person: PersonDrawn): void {
  const { userId, shown, named, listed, missing, listFailed, standing, kept, rows } = person;

  const drawn = named && listed;
  const neverStood = standing === HELD_STANDING.NEVER_FAILED && !kept;
  const opening = useRef<SurfaceOpening | undefined>(undefined);

  const settledFor = useRef<string | undefined>(undefined);

  const first = drawnFrom(standing, kept);
  const drawnNow = useRef({ drawn, first });
  drawnNow.current = { drawn, first };

  useEffect(() => {
    if (!shown || settledFor.current === userId) return;
    const now = drawnNow.current;
    settledFor.current = userId;

    opening.current = beginSurfaceOpen(
      {
        family: SURFACE_FAMILY.TASKS,
        kind: SURFACE_KIND.PERSON,
        switched: true,
        heldSome: now.drawn,
        heldNewest: now.drawn && now.first !== FIRST_DRAW.KEPT,
      },
      userId,
    );

    return () => {
      opening.current = undefined;
    };
  }, [userId, shown]);

  useEffect(() => {
    const begun = opening.current;

    if (begun === undefined) return;

    if (missing || neverStood || (!listed && listFailed)) {
      opening.current = undefined;

      return;
    }

    if (!drawn) return;
    opening.current = undefined;
    endSurfaceOpen(begun, rows, first);
  }, [userId, shown, drawn, listed, missing, neverStood, listFailed, first, rows]);
}
