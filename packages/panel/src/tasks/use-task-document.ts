import { SURFACE_FAMILY, SURFACE_KIND, SURFACE_PLACEHOLDER } from "@repo/features/surface-open";
import { SYNC_FAMILY } from "@repo/features/sync-families";
import type { Task, TaskSummary } from "@repo/features/task-wire";
import { type HeldDocumentRead, taskAsListed } from "@repo/features/tasks-model";
import type { HeldTask } from "@repo/features/tasks-view";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { POOL_INDEX, POOL_KIND } from "@repo/host/pool-rows";
import { windowRows } from "@repo/host/read-window";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef } from "react";
import { heldTaskQuery, useHeld } from "../live-reads.js";
import { usePoolRows } from "../pool-rows.js";
import { beginSurfaceOpen, endSurfaceOpen, type SurfaceOpening } from "../surface-open-span.js";
import { appStateQuery, selectSyncApplied } from "../use-app-state.js";

const SELECT_TASKS_APPLIED = selectSyncApplied(SYNC_FAMILY.TASKS.switch);

interface DocumentDrawn {
  readonly read: HeldDocumentRead;
  readonly stored: boolean;
}

function drawnDocument(
  held: HeldTask | undefined,
  stored: Task | undefined,
  heldFailed: boolean,
): DocumentDrawn {
  if (held !== undefined && "gone" in held) return { read: { rows: held }, stored: false };

  const fromDevice =
    stored !== undefined && (held === undefined || stored.updatedAt >= held.task.updatedAt);

  if (fromDevice) return { read: { rows: { task: stored } }, stored: true };

  return { read: { rows: held, failed: held === undefined && heldFailed }, stored: false };
}

function drawsTask(read: HeldDocumentRead, taskId: string): boolean {
  const { rows } = read;

  return rows !== undefined && "task" in rows && rows.task.id === taskId;
}

function useTaskOpenSpan(taskId: string | undefined, applied: boolean, drawn: DocumentDrawn): void {
  const opening = useRef<SurfaceOpening | undefined>(undefined);
  const drawnNow = useRef(drawn);
  drawnNow.current = drawn;

  useEffect(() => {
    if (taskId === undefined) return;
    const { read, stored } = drawnNow.current;
    const some = drawsTask(read, taskId);

    opening.current = beginSurfaceOpen(
      {
        family: SURFACE_FAMILY.TASKS,
        kind: SURFACE_KIND.TASK,
        switched: applied,
        heldSome: some,
        heldNewest: some && stored,
        placeholder: some ? SURFACE_PLACEHOLDER.NONE : SURFACE_PLACEHOLDER.SKELETON,
      },
      taskId,
    );

    return () => {
      opening.current = undefined;
    };
  }, [taskId, applied]);

  useEffect(() => {
    const begun = opening.current;

    if (begun === undefined || taskId === undefined || !drawsTask(drawn.read, taskId)) return;
    opening.current = undefined;
    endSurfaceOpen(begun, 1);
  }, [drawn, taskId]);
}

export function useTaskDocument(
  taskId: string | undefined,
  listed: TaskSummary | undefined,
): HeldDocumentRead {
  const held = useHeld(heldTaskQuery(taskId));
  const applied = useQuery({ ...appStateQuery, select: SELECT_TASKS_APPLIED }).data === true;
  const kept = usePoolRows(POOL_KIND.TASK_RECORD, POOL_INDEX.TASK, applied ? taskId : undefined);
  const record = windowRows(kept).find((task) => task.id === taskId);

  const stored = useMemo(
    () => (record === undefined ? undefined : taskAsListed(record, listed)),
    [record, listed],
  );

  const heldRows = heldValue(held);
  const heldFailed = held.standing === HELD_STANDING.NEVER_FAILED;

  const drawn = useMemo(
    () => drawnDocument(heldRows, stored, heldFailed),
    [heldRows, stored, heldFailed],
  );

  useTaskOpenSpan(taskId, applied, drawn);

  return drawn.read;
}
