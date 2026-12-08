import { SURFACE_FAMILY, SURFACE_KIND, SURFACE_PLACEHOLDER } from "@repo/features/surface-open";
import { SYNC_FAMILY } from "@repo/features/sync-families";
import type { DescriptionRevisionsAnswer } from "@repo/features/task-wire";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { POOL_INDEX, POOL_KIND } from "@repo/host/pool-rows";
import { windowRows } from "@repo/host/read-window";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef } from "react";
import { historyQuery, useHeld } from "../live-reads.js";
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

export interface DrawnHistory {
  readonly rows: DescriptionRevisionsAnswer | undefined;
  readonly failed: boolean;
  readonly pageable: boolean;
  readonly local: boolean;
  readonly from: FirstDraw | undefined;
  readonly applied: boolean;
}

export function useHistoryRows(taskId: string | undefined): DrawnHistory {
  const read = useQuery(historyQuery(taskId));
  const held = useHeld(historyQuery(taskId));
  const applied = useQuery({ ...appStateQuery, select: SELECT_TASKS_APPLIED }).data === true;
  const keptTask = applied ? taskId : undefined;
  const kept = usePoolRows(POOL_KIND.REVISION, POOL_INDEX.TASK, keptTask);
  const keptRows = windowRows(kept);

  const stored = useMemo(() => {
    const own = keptRows.find((row) => row.id === keptTask);

    if (own === undefined) return undefined;
    const { id: _id, ...history } = own;

    return history;
  }, [keptRows, keptTask]);

  const { isError } = read;
  const { standing } = held;
  const heldRows = heldValue(held);
  const rows = read.data ?? (keptTask === undefined ? undefined : heldRows);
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
        applied,
      };
    }

    const from = rows === undefined ? undefined : heldKept ? FIRST_DRAW.KEPT : FIRST_DRAW.LIVE;

    return { rows, failed: isError, pageable: true, local: heldLive, from, applied };
  }, [rows, refused, stored, isError, heldLive, heldKept, applied]);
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
    const { rows, local, applied } = drawnNow.current;
    const some = rows !== undefined;

    opening.current = beginSurfaceOpen(
      {
        family: SURFACE_FAMILY.TASKS,
        kind: SURFACE_KIND.HISTORY,
        switched: applied,
        heldSome: some,
        heldNewest: some && local,
        placeholder: some ? SURFACE_PLACEHOLDER.NONE : SURFACE_PLACEHOLDER.SKELETON,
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
