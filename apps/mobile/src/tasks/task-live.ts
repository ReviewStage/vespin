import { LIVE_READ } from "@repo/features/live-wire";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { HELD_STANDING, heldRead, taskListStanding } from "@repo/host/held-read";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useTaskRow } from "./task-windows.js";

function listLive(state: AppStateSnapshot): boolean {
  return taskListStanding(state.tasks) === HELD_STANDING.LIVE;
}

function ownLive(state: AppStateSnapshot, taskId: string): boolean {
  const own = heldRead(state[LIVE_READ.HELD_TASK][taskId]);

  return own.standing === HELD_STANDING.LIVE && "task" in own.value;
}

export function useTaskLive(taskId: string | undefined): boolean {
  const listed = useTaskRow(taskId) !== undefined;

  const select = useMemo(
    () => (state: AppStateSnapshot) =>
      taskId !== undefined && (listed ? listLive(state) : ownLive(state, taskId)),
    [taskId, listed],
  );

  return useQuery({ ...appStateQuery, select }).data === true;
}
