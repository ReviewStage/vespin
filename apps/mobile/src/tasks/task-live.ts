// task-live.ts -- whether what a screen shows of a task is the service's word this session, so an act that turns on that state may act on it.

import { LIVE_READ } from "@repo/features/live-wire";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { HELD_STANDING, heldRead, taskListStanding } from "@repo/host/held-read";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useTaskRow } from "./task-windows.js";

/** Whether the task list stands as the service answered it this session (`taskListStanding`). */
function listLive(state: AppStateSnapshot): boolean {
  return taskListStanding(state.tasks) === HELD_STANDING.LIVE;
}

/** Whether the task's own description read answered this session with the task, not with its being gone. */
function ownLive(state: AppStateSnapshot, taskId: string): boolean {
  const own = heldRead(state[LIVE_READ.HELD_TASK][taskId]);

  return own.standing === HELD_STANDING.LIVE && "task" in own.value;
}

/**
 * Whether what the phone shows of the task `taskId` names is the service's
 * word this session, judged by where the sheet draws it from: a row the
 * phone's list holds stands live once the task list answered this session,
 * and a task the list does not hold once its own description read
 * (`LIVE_READ.HELD_TASK`) answered with it. Note that an act whose meaning
 * turns on the task's state, such as a move, a relation, or a follow, waits
 * on it, standing dimmed while the state is what an earlier session kept or
 * the task's read says it is gone; one that starts something new never does.
 */
export function useTaskLive(taskId: string | undefined): boolean {
  const listed = useTaskRow(taskId) !== undefined;

  const select = useMemo(
    () => (state: AppStateSnapshot) =>
      taskId !== undefined && (listed ? listLive(state) : ownLive(state, taskId)),
    [taskId, listed],
  );

  return useQuery({ ...appStateQuery, select }).data === true;
}
