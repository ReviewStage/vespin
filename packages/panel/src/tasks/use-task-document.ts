import { SURFACE_FAMILY, SURFACE_KIND } from "@repo/features/surface-open";
import { SYNC_FAMILY } from "@repo/features/sync-families";
import type { Task, TaskSummary } from "@repo/features/task-wire";
import { type HeldDocumentRead, taskAsListed } from "@repo/features/tasks-model";
import type { HeldTask } from "@repo/features/tasks-view";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { POOL_INDEX, POOL_KIND } from "@repo/host/pool-rows";
import { windowRows } from "@repo/host/read-window";

import { useEffect, useMemo, useRef } from "react";
import { heldTaskQuery, useHeld } from "../live-reads.js";
import { usePoolRows } from "../pool-rows.js";
import {
  beginSurfaceOpen,
  endSurfaceOpen,
  FIRST_DRAW,
  type FirstDraw,
  type SurfaceOpening,
} from "../surface-open-span.js";
import { selectSyncApplied, useAppStateSlice } from "../use-app-state.js";

const SELECT_TASKS_APPLIED = selectSyncApplied(SYNC_FAMILY.TASKS.switch);

const DOCUMENT_DRAW = {
  READING: "reading",
  DRAWN: "drawn",
  ENDED: "ended",
} as const;

type DocumentDraw = (typeof DOCUMENT_DRAW)[keyof typeof DOCUMENT_DRAW];

export interface TaskDocument {
  readonly read: HeldDocumentRead;
  readonly local: boolean;
  readonly from: FirstDraw | undefined;
  readonly applied: boolean;
}

function storedOutranks(stored: Task, held: Task | undefined, heldLive: boolean): boolean {
  if (held === undefined || stored.updatedAt > held.updatedAt) return true;

  return stored.updatedAt === held.updatedAt && !heldLive;
}

function drawnDocument(
  held: HeldTask | undefined,
  heldLive: boolean,
  heldFailed: boolean,
  stored: Task | undefined,
  applied: boolean,
): TaskDocument {
  if (held !== undefined && "gone" in held) {
    return { read: { rows: held }, local: false, from: undefined, applied };
  }

  const fromDevice = stored !== undefined && storedOutranks(stored, held?.task, heldLive);

  if (fromDevice) {
    return { read: { rows: { task: stored } }, local: true, from: FIRST_DRAW.STORED, applied };
  }

  return {
    read: { rows: held, failed: held === undefined && heldFailed },
    local: held !== undefined && heldLive,
    from: held === undefined ? undefined : heldLive ? FIRST_DRAW.LIVE : FIRST_DRAW.KEPT,
    applied,
  };
}

function drawOf(read: HeldDocumentRead, taskId: string): DocumentDraw {
  const { rows } = read;

  if (rows !== undefined && "gone" in rows) return DOCUMENT_DRAW.ENDED;

  if (rows !== undefined && rows.task.id === taskId) return DOCUMENT_DRAW.DRAWN;

  return read.failed === true ? DOCUMENT_DRAW.ENDED : DOCUMENT_DRAW.READING;
}

export function useTaskDocument(
  taskId: string | undefined,
  listed: TaskSummary | undefined,
): TaskDocument {
  const held = useHeld(heldTaskQuery(taskId));
  const applied = useAppStateSlice(SELECT_TASKS_APPLIED) === true;
  const kept = usePoolRows(POOL_KIND.TASK_RECORD, POOL_INDEX.TASK, applied ? taskId : undefined);
  const record = windowRows(kept).find((task) => task.id === taskId);

  const stored = useMemo(
    () => (record === undefined ? undefined : taskAsListed(record, listed)),
    [record, listed],
  );

  const heldRows = heldValue(held);
  const heldLive = held.standing === HELD_STANDING.LIVE;
  const heldFailed = held.standing === HELD_STANDING.NEVER_FAILED;

  return useMemo(
    () => drawnDocument(heldRows, heldLive, heldFailed, stored, applied),
    [heldRows, heldLive, heldFailed, stored, applied],
  );
}

export function useTaskOpenSpan(
  taskId: string | undefined,
  onScreen: boolean,
  document: TaskDocument,
): void {
  const opening = useRef<SurfaceOpening | undefined>(undefined);
  const documentNow = useRef(document);
  documentNow.current = document;

  useEffect(() => {
    if (taskId === undefined || !onScreen) return;
    const { read, local, applied } = documentNow.current;
    const some = drawOf(read, taskId) === DOCUMENT_DRAW.DRAWN;

    opening.current = beginSurfaceOpen(
      {
        family: SURFACE_FAMILY.TASKS,
        kind: SURFACE_KIND.TASK,
        switched: applied,
        heldSome: some,
        heldNewest: some && local,
      },
      taskId,
    );

    return () => {
      opening.current = undefined;
    };
  }, [taskId, onScreen]);

  const { read, from } = document;

  useEffect(() => {
    const begun = opening.current;

    if (begun === undefined || taskId === undefined) return;
    const draw = drawOf(read, taskId);

    if (draw === DOCUMENT_DRAW.READING) return;
    opening.current = undefined;

    if (draw === DOCUMENT_DRAW.DRAWN) endSurfaceOpen(begun, 1, from);
  }, [read, from, taskId, onScreen]);
}
