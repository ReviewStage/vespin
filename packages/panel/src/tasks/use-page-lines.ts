import type { PageLine, PagePlace } from "@repo/features/page-wire";
import { SURFACE_FAMILY, SURFACE_KIND } from "@repo/features/surface-open";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { POOL_INDEX, POOL_KIND, type PoolKindRows } from "@repo/host/pool-rows";
import { pagesQuery, useRead } from "@repo/host/react";
import { windowRows } from "@repo/host/read-window";
import { useEffect, useMemo, useRef } from "react";
import { usePoolRows } from "../pool-rows.js";
import {
  beginSurfaceOpen,
  endSurfaceOpen,
  FIRST_DRAW,
  type FirstDraw,
  type SurfaceOpening,
} from "../surface-open-span.js";

type StoredPage = PoolKindRows[typeof POOL_KIND.PAGE];

export interface DrawnPages {
  readonly lines: readonly PageLine[] | undefined;
  readonly failed: boolean;
  readonly local: boolean;
  readonly from: FirstDraw | undefined;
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
  const held = useRead(pagesQuery(place));

  const kept = usePoolRows(
    POOL_KIND.PAGE,
    place !== undefined && "agentId" in place ? POOL_INDEX.AGENT : POOL_INDEX.TASK,
    place === undefined ? undefined : "taskId" in place ? place.taskId : place.agentId,
  );

  const keptRows = windowRows(kept);
  const stored = useMemo(() => storedLines(keptRows, place), [keptRows, place]);
  const { standing } = held;
  const rows = heldValue(held);
  const heldLive = standing === HELD_STANDING.LIVE;
  const heldKept = standing === HELD_STANDING.KEPT;
  const failed = standing === HELD_STANDING.NEVER_FAILED;

  return useMemo(() => {
    if (rows === undefined && !failed && stored !== undefined) {
      return { lines: stored, failed: false, local: true, from: FIRST_DRAW.STORED };
    }

    const from = rows === undefined ? undefined : heldKept ? FIRST_DRAW.KEPT : FIRST_DRAW.LIVE;

    return { lines: rows, failed, local: heldLive, from };
  }, [rows, failed, stored, heldLive, heldKept]);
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
    const { lines, local } = drawnNow.current;
    const some = lines?.some((line) => line.id === pageId) === true;

    opening.current = beginSurfaceOpen(
      {
        family: SURFACE_FAMILY.TASKS,
        kind: SURFACE_KIND.PAGE,
        switched: true,
        heldSome: some,
        heldNewest: some && local,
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
