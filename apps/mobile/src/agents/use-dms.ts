import { signedInAccountId } from "@repo/credentials/snapshot";
import { type ListedAgent, PULL_REQUEST_STATE } from "@repo/features/agent-wire";
import {
  type AgentHolds,
  type GroupedTask,
  type SidebarAgentList,
  sidebarAgentList,
  sidebarAgentsDrawn,
} from "@repo/features/sidebar-agents-model";
import { NO_TASK_SECTIONS } from "@repo/features/task-sections-model";
import { taskReadsUnread } from "@repo/features/task-tree-model";
import type { TaskSummary } from "@repo/features/task-wire";
import { foldsPressed } from "@repo/features/view-choice-folds";
import { isManager, managerChatUnread } from "@repo/features/workspace-managers-model";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { WINDOW_READ, windowRows } from "@repo/host/read-window";
import { AGENT_WINDOW } from "@repo/host/task-list-windows";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { useDeviceFold } from "../device-folds.js";
import { appStateQuery } from "../host/app-state-query.js";
import { SIDEBAR_FOLD } from "../sidebar-folds.js";
import { useDrawnSections } from "../tasks/sidebar-drawn.js";
import {
  useAgentPullRequestsOf,
  useAgentWindowRead,
  useTaskRowsOf,
} from "../tasks/task-windows.js";
import { useTasksWorkspace, useWaiting } from "../tasks/use-tasks.js";
import { useDrawnAgentPins } from "./agent-pins-drawn.js";
import { type ManagerSortControl, useManagerSort } from "./manager-sort.js";
import { useWithPendingManagers } from "./pending-managers.js";
import { useChiefOfStaff, useWorkspaceManagersRead } from "./use-managers.js";

const OPEN_PULL_REQUEST: ReadonlySet<string> = new Set([
  PULL_REQUEST_STATE.OPEN,
  PULL_REQUEST_STATE.DRAFT,
]);

const NO_GROUPS: readonly (string | null)[] = [];

const NO_SECTIONS: readonly string[] = [];

function selectAccountId(state: AppStateSnapshot): string | undefined {
  return signedInAccountId(state.account);
}

function selectSections(state: AppStateSnapshot) {
  return state.tasks.taskSections ?? NO_TASK_SECTIONS;
}

function rowUnread(agent: ListedAgent, needsYou: number): boolean {
  return needsYou > 0 || agent.markedUnread === true || managerChatUnread(agent);
}

function agentStandsUnread(
  agent: ListedAgent,
  taskById: ReadonlyMap<string, TaskSummary>,
): boolean {
  if (isManager(agent)) return managerChatUnread(agent);
  const task = agent.taskId === null ? undefined : taskById.get(agent.taskId);

  return agent.markedUnread === true || (task !== undefined && taskReadsUnread(task));
}

function groupedTasksOf(tasks: readonly TaskSummary[]): ReadonlyMap<string, GroupedTask> {
  return new Map(
    tasks.map((task) => [
      task.id,
      {
        ...(task.manager === undefined ? undefined : { manager: task.manager }),
        ...(task.assignee === undefined ? undefined : { assignee: task.assignee }),
      },
    ]),
  );
}

interface AgentListFolds {
  readonly pinned: boolean;
  readonly onPinned: (folded: boolean) => void;
  readonly managers: boolean;
  readonly onManagers: (folded: boolean) => void;
  readonly section: (sectionId: string) => boolean;
  readonly onSection: (sectionId: string, folded: boolean) => void;
  readonly group: (key: string) => boolean;
  readonly onGroup: (key: string, folded: boolean) => void;
}

export interface DmsShown {
  readonly list: SidebarAgentList;
  readonly drawn: readonly ListedAgent[];
  readonly needsYou: (agentId: string) => number;
  readonly unread: (agent: ListedAgent) => boolean;
  readonly unreadCount: number;
  readonly folds: AgentListFolds;
  readonly workspaceId: string | undefined;
  readonly sorting: ManagerSortControl;
  readonly read: boolean;
}

function useAgentListFolds(): AgentListFolds {
  const [pinned, changePinned] = useDeviceFold(SIDEBAR_FOLD.PINNED, false);
  const [managers, changeManagers] = useDeviceFold(SIDEBAR_FOLD.MANAGERS, false);
  const [sections, changeSections] = useDeviceFold(SIDEBAR_FOLD.SECTIONS, NO_SECTIONS);
  const [groups, changeGroups] = useDeviceFold(SIDEBAR_FOLD.GROUPS, NO_GROUPS);

  return {
    pinned,
    onPinned: (folded) => changePinned(() => folded),
    managers,
    onManagers: (folded) => changeManagers(() => folded),
    section: (sectionId) => sections.includes(sectionId),
    onSection: (sectionId, folded) =>
      changeSections((held) => foldsPressed(held, [{ id: sectionId, on: folded }])),
    group: (key) => groups.includes(key),
    onGroup: (key, folded) => changeGroups((held) => foldsPressed(held, [{ id: key, on: folded }])),
  };
}

export function useDms(shown?: string | undefined): DmsShown {
  const workspaceId = useTasksWorkspace()?.id;
  const listed = useWorkspaceManagersRead(workspaceId);
  const managers = useWithPendingManagers(workspaceId, listed.managers);
  const chief = useChiefOfStaff(workspaceId);
  const { data: readerId } = useQuery({ ...appStateQuery, select: selectAccountId });

  const { data: readSections = NO_TASK_SECTIONS } = useQuery({
    ...appStateQuery,
    select: selectSections,
  });

  const sections = useDrawnSections(readSections);

  const agentsRead = useAgentWindowRead(
    workspaceId === undefined
      ? undefined
      : { kind: AGENT_WINDOW.WORKSPACE, workspaceId, archived: false },
  );

  const agents = windowRows(agentsRead);

  const taskIds = useMemo(
    () => [...new Set(agents.flatMap((agent) => (agent.taskId === null ? [] : [agent.taskId])))],
    [agents],
  );

  const agentIds = useMemo(
    () => agents.flatMap((agent) => (isManager(agent) ? [] : [agent.id])),
    [agents],
  );

  const tasks = useTaskRowsOf(taskIds);
  const pullRequests = useAgentPullRequestsOf(agentIds);
  const pins = useDrawnAgentPins();
  const { byAgent } = useWaiting(workspaceId);
  const sorting = useManagerSort(workspaceId);
  const folds = useAgentListFolds();
  const { sort } = sorting;

  const list = useMemo(() => {
    const taskById = new Map(tasks.map((task) => [task.id, task]));
    const agentById = new Map(agents.map((agent) => [agent.id, agent]));

    const holds: AgentHolds = {
      unread: (agent) => {
        const listedAgent = agentById.get(agent.id);

        return listedAgent !== undefined && agentStandsUnread(listedAgent, taskById);
      },
      waiting: new Set(byAgent.keys()),
      pullRequestOpen: new Set(
        pullRequests.flatMap(({ agentId, pullRequest }) =>
          OPEN_PULL_REQUEST.has(pullRequest.state) ? [agentId] : [],
        ),
      ),
      shown,
    };

    return sidebarAgentList({
      workspaceId,
      agents,
      managers,
      chief: chief.agent,
      pins,
      sections,
      sort,
      taskById: groupedTasksOf(tasks),
      readerId,
      holds,
    });
  }, [
    workspaceId,
    agents,
    managers,
    chief.agent,
    pins,
    sections,
    sort,
    tasks,
    readerId,
    byAgent,
    pullRequests,
    shown,
  ]);

  const drawn = useMemo(() => sidebarAgentsDrawn(list), [list]);
  const needsYou = (agentId: string) => byAgent.get(agentId) ?? 0;
  const unread = (agent: ListedAgent) => rowUnread(agent, needsYou(agent.id));

  const unreadCount = useMemo(
    () => drawn.filter((agent) => rowUnread(agent, byAgent.get(agent.id) ?? 0)).length,
    [drawn, byAgent],
  );

  const read = listed.read && chief.read && agentsRead.status !== WINDOW_READ.READING;

  return {
    list,
    drawn,
    needsYou,
    unread,
    unreadCount,
    folds,
    workspaceId,
    sorting,
    read,
  };
}

export function useDmsBadge(): number {
  return useDms().unreadCount;
}
