import { LIVE_READ } from "@repo/features/live-wire";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { HELD_STANDING, type HeldStanding, heldRead, taskListStanding } from "@repo/host/held-read";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useTaskListLanding } from "../host/host-provider.js";
import { useTaskRow } from "./task-windows.js";

function selectListStanding(state: AppStateSnapshot): HeldStanding {
  return taskListStanding(state.tasks);
}

function ownLive(state: AppStateSnapshot, taskId: string): boolean {
  const own = heldRead(state[LIVE_READ.HELD_TASK][taskId]);

  return own.standing === HELD_STANDING.LIVE && "task" in own.value;
}

export function useTaskListStanding(): HeldStanding {
  const { data: standing = HELD_STANDING.NEVER } = useQuery({
    ...appStateQuery,
    select: selectListStanding,
  });

  const landing = useTaskListLanding();

  return landing !== undefined && standing === HELD_STANDING.LIVE ? HELD_STANDING.KEPT : standing;
}

export function useTaskLive(taskId: string | undefined): boolean {
  const listed = useTaskRow(taskId) !== undefined;
  const listLive = useTaskListStanding() === HELD_STANDING.LIVE;

  const select = useMemo(
    () => (state: AppStateSnapshot) => taskId !== undefined && !listed && ownLive(state, taskId),
    [taskId, listed],
  );

  const own = useQuery({ ...appStateQuery, select }).data === true;

  return taskId !== undefined && (listed ? listLive : own);
}
