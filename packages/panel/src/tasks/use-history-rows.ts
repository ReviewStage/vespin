import { SURFACE_FAMILY, SURFACE_KIND } from "@repo/features/surface-open";
import type { DescriptionRevisionsAnswer } from "@repo/features/task-wire";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { POOL_INDEX, POOL_KIND } from "@repo/host/pool-rows";
import { windowRows } from "@repo/host/read-window";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef } from "react";
import { historyQuery, useLiveRead } from "../live-reads.js";
import { usePoolRows } from "../pool-rows.js";
import {
  beginSurfaceOpen,
  endSurfaceOpen,
  FIRST_DRAW,
  type FirstDraw,
  type SurfaceOpening,
} from "../surface-open-span.js";

export interface DrawnHistory {
  readonly rows: DescriptionRevisionsAnswer | undefined;
  readonly failed: boolean;
  readonly pageable: boolean;
  readonly local: boolean;
  readonly from: FirstDraw | undefined;
  readonly retry: () => void;
}

export function useHistoryRows(taskId: string | undefined): DrawnHistory {
  const read = useQuery(historyQuery(taskId));
  const { held, retry } = useLiveRead(historyQuery(taskId));
  const kept = usePoolRows(POOL_KIND.REVISION, POOL_INDEX.TASK, taskId);
  const keptRows = windowRows(kept);

  const stored = useMemo(() => {
    const own = keptRows.find((row) => row.id === taskId);

    if (own === undefined) return undefined;
    const { id: _id, ...history } = own;

    return history;
  }, [keptRows, taskId]);

  const { isError } = read;
  const { standing } = held;
  const rows = read.data ?? heldValue(held);
  const heldLive = standing === HELD_STANDING.LIVE;
  const heldKept = standing === HELD_STANDING.KEPT;
  const refused = isError || standing === HELD_STANDING.NEVER_FAILED;

  return useMemo(() => {
    if (rows === undefined && !refused && stored !== undefined) {
      return {
        rows: stored,
        failed: false,
        pageable: false,
        local: true,
        from: FIRST_DRAW.STORED,
        retry,
      };
    }

    const from = rows === undefined ? undefined : heldKept ? FIRST_DRAW.KEPT : FIRST_DRAW.LIVE;

    return { rows, failed: isError, pageable: true, local: heldLive, from, retry };
  }, [rows, refused, stored, isError, heldLive, heldKept, retry]);
}

export function useHistoryOpenSpan(
  taskId: string | undefined,
  onScreen: boolean,
  drawn: DrawnHistory,
): void {
  const opening = useRef<SurfaceOpening | undefined>(undefined);
  const drawnNow = useRef(drawn);
  drawnNow.current = drawn;

  useEffect(() => {
    if (taskId === undefined || !onScreen) return;
    const { rows, local } = drawnNow.current;
    const some = rows !== undefined;

    opening.current = beginSurfaceOpen(
      {
        family: SURFACE_FAMILY.TASKS,
        kind: SURFACE_KIND.HISTORY,
        switched: true,
        heldSome: some,
        heldNewest: some && local,
      },
      taskId,
    );

    return () => {
      opening.current = undefined;
    };
  }, [taskId, onScreen]);

  const { rows, failed, from } = drawn;
  const read = rows !== undefined;

  useEffect(() => {
    const begun = opening.current;

    if (begun === undefined || (!read && !failed)) return;
    opening.current = undefined;

    if (read) endSurfaceOpen(begun, rows.revisions.length, from);
  }, [taskId, read, failed, rows, from, onScreen]);
}
