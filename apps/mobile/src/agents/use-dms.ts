/**
 * use-dms.ts -- the chosen workspace's DMs as the DMs tab, its badge, and an iPad's DMs place read them: its Managers and the agents the reader started, unread first, then the reader's pins, then the reader's sort (`@repo/features/dms-list-model`).
 *
 * The Managers are the workspace's own list (`useWorkspaceManagers`); the agents the
 * reader started are the live list's window of them, none archived
 * (`AGENT_WINDOW.STARTED_BY_MEMBER`); the pins are the ones the phone draws,
 * a press still out included (`useDrawnAgentPins`); and what waits on the
 * reader is the app's one read of the Inbox (`useWaiting`). The rest stand in
 * the account's sort of the workspace's Managers (`manager-sort.ts`), most
 * recently moved first until one is chosen, as a list of conversations
 * stands them. The list is derived once per change of what it reads.
 */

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
import { useWorkspaceManagersRead } from "./use-managers.js";

/** The account signed in, the reader whose agents the DMs list. */
function selectAccountId(state: AppStateSnapshot): string | undefined {
  return signedInAccountId(state.account);
}

/** The DMs of the chosen workspace as the tab draws them. */
export interface DmsShown {
  readonly list: DmsList<ListedAgent>;
  /** The workspace whose DMs these are; none before the workspaces are read. */
  readonly workspaceId: string | undefined;
  /** The account's sort of the rows neither unread nor pinned, and the press that changes it. */
  readonly sorting: ManagerSortControl;
  /** Whether the workspace and the windows its DMs stand on have been read, from the device or the service, before which a list of none says nothing. */
  readonly read: boolean;
}

/** The chosen workspace's DMs, derived from the Managers, the reader's agents, their pins, and what waits on the reader. */
export function useDms(): DmsShown {
  const workspaceId = useTasksWorkspace()?.id;
  const { managers, read: managersRead } = useWorkspaceManagersRead(workspaceId);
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

/** How many of the chosen workspace's DMs read unread, which the DMs tab and an iPad's DMs place carry as their count. */
export function useDmsBadge(): number {
  return useDms().list.unread;
}
