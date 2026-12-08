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

export interface PersonDrawn {
  readonly userId: string;
  readonly workspaceId: string | undefined;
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
  const { userId, workspaceId, shown, named, listed, missing, listFailed, standing, kept, rows } =
    person;

  const drawn = named && listed;
  const neverStood = standing === HELD_STANDING.NEVER_FAILED && !kept;
  const applied = useQuery({ ...appStateQuery, select: SELECT_TASKS_APPLIED }).data === true;
  const opening = useRef<SurfaceOpening | undefined>(undefined);

  const settledFor = useRef<{ userId: string; workspaceId: string | undefined } | undefined>(
    undefined,
  );

  const drawnNow = useRef({ drawn, applied, first: drawnFrom(standing, kept) });
  drawnNow.current = { drawn, applied, first: drawnFrom(standing, kept) };

  useEffect(() => {
    const settled = settledFor.current;

    if (!shown || (settled?.userId === userId && settled.workspaceId === workspaceId)) return;
    const now = drawnNow.current;
    settledFor.current = { userId, workspaceId };

    opening.current = beginSurfaceOpen(
      {
        family: SURFACE_FAMILY.TASKS,
        kind: SURFACE_KIND.PERSON,
        switched: now.applied,
        heldSome: now.drawn,
        heldNewest: now.drawn && now.first !== FIRST_DRAW.KEPT,
        placeholder: now.drawn ? SURFACE_PLACEHOLDER.NONE : SURFACE_PLACEHOLDER.SKELETON,
      },
      userId,
    );

    return () => {
      opening.current = undefined;
    };
  }, [userId, workspaceId, shown]);

  useEffect(() => {
    const begun = opening.current;

    if (begun === undefined) return;

    if (missing || neverStood || (!listed && listFailed)) {
      opening.current = undefined;

      return;
    }

    if (!drawn) return;
    opening.current = undefined;
    endSurfaceOpen(
      { ...begun, start: { ...begun.start, switched: applied } },
      rows,
      drawnFrom(standing, kept),
    );
  }, [
    userId,
    shown,
    drawn,
    listed,
    missing,
    neverStood,
    listFailed,
    standing,
    kept,
    rows,
    applied,
  ]);
}
