import { signedInAccountId } from "@repo/credentials/snapshot";
import type { ListedAgent } from "@repo/features/agent-wire";
import { type DmsList, dmsListOf } from "@repo/features/dms-list-model";
import { MANAGER_SORT } from "@repo/features/workspace-managers-model";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { WINDOW_READ, windowRows } from "@repo/host/read-window";
import { AGENT_WINDOW } from "@repo/host/task-list-windows";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useAgentWindowRead } from "../tasks/task-windows.js";
import { useTasksWorkspace, useWaiting } from "../tasks/use-tasks.js";
import { useDrawnAgentPins } from "./agent-pins-drawn.js";
import { type ManagerSortControl, useManagerSort } from "./manager-sort.js";
import { useWithPendingManagers } from "./pending-managers.js";
import { useWorkspaceManagersRead } from "./use-managers.js";

function selectAccountId(state: AppStateSnapshot): string | undefined {
  return signedInAccountId(state.account);
}

export interface DmsShown {
  readonly list: DmsList<ListedAgent>;
  readonly workspaceId: string | undefined;
  readonly sorting: ManagerSortControl;
  readonly read: boolean;
}

export function useDms(): DmsShown {
  const workspaceId = useTasksWorkspace()?.id;
  const listed = useWorkspaceManagersRead(workspaceId);
  const managersRead = listed.read;
  // Note that a Manager still on its way stands among them as Starting, sorted as the one it becomes is.
  const managers = useWithPendingManagers(workspaceId, listed.managers);
  const { data: readerId } = useQuery({ ...appStateQuery, select: selectAccountId });

  const startedRead = useAgentWindowRead(
    workspaceId === undefined || readerId === undefined
      ? undefined
      : { kind: AGENT_WINDOW.STARTED_BY_MEMBER, workspaceId, userId: readerId },
  );

  const started = windowRows(startedRead);
  const pins = useDrawnAgentPins();
  const { byAgent } = useWaiting(workspaceId);
  const sorting = useManagerSort(workspaceId, MANAGER_SORT.RECENT_ACTIVITY);
  const { sort } = sorting;

  const list = useMemo(
    () => dmsListOf({ managers, started, pins, waiting: byAgent, sort }),
    [managers, started, pins, byAgent, sort],
  );

  const read = managersRead && startedRead.status !== WINDOW_READ.READING;

  return { list, workspaceId, sorting, read };
}

export function useDmsBadge(): number {
  return useDms().list.unread;
}
