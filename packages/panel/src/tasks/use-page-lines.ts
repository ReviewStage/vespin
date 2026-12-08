import type { PageLine, PagePlace } from "@repo/features/page-wire";
import { SURFACE_FAMILY, SURFACE_KIND, SURFACE_PLACEHOLDER } from "@repo/features/surface-open";
import { SYNC_FAMILY } from "@repo/features/sync-families";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { POOL_INDEX, POOL_KIND, type PoolKindRows } from "@repo/host/pool-rows";
import { windowRows } from "@repo/host/read-window";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef } from "react";
import { pagesQuery, useHeld } from "../live-reads.js";
import { usePoolRows } from "../pool-rows.js";
import {
  beginSurfaceOpen,
  endSurfaceOpen,
  FIRST_DRAW,
  type FirstDraw,
  type SurfaceOpening,
} from "../surface-open-span.js";
import { appStateQuery, selectSyncApplied } from "../use-app-state.js";

const SELECT_TASKS_APPLIED = selectSyncApplied(SYNC_FAMILY.TASKS.switch);

type StoredPage = PoolKindRows[typeof POOL_KIND.PAGE];

export interface DrawnPages {
  readonly lines: readonly PageLine[] | undefined;
  readonly failed: boolean;
  readonly local: boolean;
  readonly from: FirstDraw | undefined;
  readonly applied: boolean;
}

function newestFirst(left: StoredPage, right: StoredPage): number {
  if (left.at !== right.at) return right.at - left.at;

  return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
}

function ownedBy(page: StoredPage, place: PagePlace): boolean {
  return "taskId" in place ? page.taskId === place.taskId : page.agentId === place.agentId;
}

function storedLines(
  rows: readonly StoredPage[],
  place: PagePlace | undefined,
): readonly PageLine[] | undefined {
  if (place === undefined) return undefined;
  const own = rows.filter((page) => ownedBy(page, place));

  if (own.length === 0) return undefined;

  return [...own].sort(newestFirst).map(({ taskId: _taskId, agentId: _agentId, ...line }) => line);
}

export function usePageLines(place: PagePlace | undefined): DrawnPages {
  const read = useQuery(pagesQuery(place));
  const held = useHeld(pagesQuery(place));
  const applied = useQuery({ ...appStateQuery, select: SELECT_TASKS_APPLIED }).data === true;
  const keptPlace = applied ? place : undefined;

  const kept = usePoolRows(
    POOL_KIND.PAGE,
    keptPlace !== undefined && "agentId" in keptPlace ? POOL_INDEX.AGENT : POOL_INDEX.TASK,
    keptPlace === undefined
      ? undefined
      : "taskId" in keptPlace
        ? keptPlace.taskId
        : keptPlace.agentId,
  );

  const keptRows = windowRows(kept);
  const stored = useMemo(() => storedLines(keptRows, keptPlace), [keptRows, keptPlace]);
  const { isError } = read;
  const { standing } = held;
  const heldRows = heldValue(held);
  const rows = read.data ?? (keptPlace === undefined ? undefined : heldRows);
  const heldLive = standing === HELD_STANDING.LIVE;
  const heldKept = standing === HELD_STANDING.KEPT;
  const refused = isError || standing === HELD_STANDING.NEVER_FAILED;

  return useMemo(() => {
    if (rows === undefined && !refused && stored !== undefined) {
      return { lines: stored, failed: false, local: true, from: FIRST_DRAW.STORED, applied };
    }

    const from = rows === undefined ? undefined : heldKept ? FIRST_DRAW.KEPT : FIRST_DRAW.LIVE;

    return { lines: rows, failed: isError, local: heldLive, from, applied };
  }, [rows, refused, stored, isError, heldLive, heldKept, applied]);
}

export function usePageOpenSpan(
  pageId: string | undefined,
  onScreen: boolean,
  drawn: DrawnPages,
): void {
  const opening = useRef<SurfaceOpening | undefined>(undefined);
  const drawnNow = useRef(drawn);
  drawnNow.current = drawn;

  useEffect(() => {
    if (pageId === undefined || !onScreen) return;
    const { lines, local, applied } = drawnNow.current;
    const some = lines?.some((line) => line.id === pageId) === true;

    opening.current = beginSurfaceOpen(
      {
        family: SURFACE_FAMILY.TASKS,
        kind: SURFACE_KIND.PAGE,
        switched: applied,
        heldSome: some,
        heldNewest: some && local,
        placeholder: some ? SURFACE_PLACEHOLDER.NONE : SURFACE_PLACEHOLDER.SPINNER,
      },
      pageId,
    );

    return () => {
      opening.current = undefined;
    };
  }, [pageId, onScreen]);

  const { lines, failed, from } = drawn;
  const listed = lines?.some((line) => line.id === pageId) === true;

  useEffect(() => {
    const begun = opening.current;

    if (begun === undefined || (!listed && !failed)) return;
    opening.current = undefined;

    if (listed) endSurfaceOpen(begun, 1, from);
  }, [pageId, listed, failed, from, onScreen]);
}
