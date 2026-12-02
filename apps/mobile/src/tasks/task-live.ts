// task-live.ts -- whether what a screen shows of a task is the service's word this session, so an act that turns on that state may act on it.

import { LIVE_READ } from "@repo/features/live-wire";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { HELD_STANDING, heldRead, taskListStanding } from "@repo/host/held-read";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { appStateQuery } from "../host/app-state-query.js";

/** Whether the task list stands as the service answered it this session (`taskListStanding`). */
function listLive(state: AppStateSnapshot): boolean {
  return taskListStanding(state.tasks) === HELD_STANDING.LIVE;
}

/**
 * Whether what the phone shows of the task `taskId` names is the service's
 * word this session: the task list answered this session, or the task's own
 * description read answered (`LIVE_READ.HELD_TASK`), as a task the list does
 * not hold is drawn from. Note that an act whose meaning turns on the task's
 * state, such as a move, a relation, or a follow, waits on it, standing
 * dimmed while the state is what an earlier session kept; one that starts
 * something new never does.
 */
export function useTaskLive(taskId: string | undefined): boolean {
  const select = useMemo(
    () => (state: AppStateSnapshot) =>
      listLive(state) ||
      (taskId !== undefined &&
        heldRead(state[LIVE_READ.HELD_TASK][taskId]).standing === HELD_STANDING.LIVE),
    [taskId],
  );

  return useQuery({ ...appStateQuery, select }).data === true;
}

/** Whether the task list stands as the service answered it this session, so a task it does not name is not there. */
export function useTaskListLive(): boolean {
  return useQuery({ ...appStateQuery, select: listLive }).data === true;
}
