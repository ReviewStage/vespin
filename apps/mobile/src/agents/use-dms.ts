import { signedInAccountId } from "@repo/credentials/snapshot";
import type { ListedAgent } from "@repo/features/agent-wire";
import {
  type AgentHolds,
  type GroupedTask,
  OPEN_PULL_REQUEST_STATES,
  type SidebarAgentList,
  sidebarAgentList,
  sidebarAgentsDrawn,
} from "@repo/features/sidebar-agents-model";
import { NO_TASK_SECTIONS } from "@repo/features/task-sections-model";
import { taskReadsUnread } from "@repo/features/task-tree-model";
import type { TaskSummary } from "@repo/features/task-wire";
import { TASKS_READ } from "@repo/features/tasks-view";
import { foldsPressed } from "@repo/features/view-choice-folds";
import { isManager, managerChatUnread } from "@repo/features/workspace-managers-model";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { WINDOW_READ, windowRows } from "@repo/host/read-window";
import { AGENT_WINDOW } from "@repo/host/task-list-windows";
import { type HeldValue, heldValue, useHeldValue } from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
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

const NO_GROUPS: readonly (string | null)[] = [];

const NO_SECTIONS: readonly string[] = [];

function selectAccountId(state: AppStateSnapshot): string | undefined {
  return signedInAccountId(state.account);
}

function selectSections(state: AppStateSnapshot) {
  return state.tasks.taskSections ?? NO_TASK_SECTIONS;
}

function selectAgentsCarried(state: AppStateSnapshot): boolean {
  const { listed, listStatus, listKept } = state.tasks;

  return listed === true || (listStatus === TASKS_READ.FAILED && listKept !== true);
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
  const changes = useRef({ changePinned, changeManagers, changeSections, changeGroups });

  useEffect(() => {
    changes.current = { changePinned, changeManagers, changeSections, changeGroups };
  });

  return useMemo(
    () => ({
      pinned,
      onPinned: (folded) => changes.current.changePinned(() => folded),
      managers,
      onManagers: (folded) => changes.current.changeManagers(() => folded),
      section: (sectionId) => sections.includes(sectionId),
      onSection: (sectionId, folded) =>
        changes.current.changeSections((held) =>
          foldsPressed(held, [{ id: sectionId, on: folded }]),
        ),
      group: (key) => groups.includes(key),
      onGroup: (key, folded) =>
        changes.current.changeGroups((held) => foldsPressed(held, [{ id: key, on: folded }])),
    }),
    [pinned, managers, sections, groups],
  );
}

function useSteadySorting(workspaceId: string | undefined): ManagerSortControl {
  const { sort, onSort } = useManagerSort(workspaceId);
  const choose = useRef(onSort);

  useEffect(() => {
    choose.current = onSort;
  });

  return useMemo(() => ({ sort, onSort: (next) => choose.current(next) }), [sort]);
}

export const AgentListContext = createContext<HeldValue<DmsShown> | undefined>(undefined);

function useAgentListRead(shown: string | undefined): DmsShown {
  const workspaceId = useTasksWorkspace()?.id;
  const listed = useWorkspaceManagersRead(workspaceId);
  const managers = useWithPendingManagers(workspaceId, listed.managers);
  const chief = useChiefOfStaff(workspaceId);
  const { data: readerId } = useQuery({ ...appStateQuery, select: selectAccountId });

  const { data: readSections = NO_TASK_SECTIONS } = useQuery({
    ...appStateQuery,
    select: selectSections,
  });

  const { data: carried = false } = useQuery({ ...appStateQuery, select: selectAgentsCarried });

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
  const sorting = useSteadySorting(workspaceId);
  const folds = useAgentListFolds();
  const { sort } = sorting;

  const taskById = useMemo(() => new Map(tasks.map((task) => [task.id, task])), [tasks]);

  const list = useMemo(() => {
    const agentById = new Map(agents.map((agent) => [agent.id, agent]));

    const holds: AgentHolds = {
      unread: (agent) => {
        const listedAgent = agentById.get(agent.id);

        return listedAgent !== undefined && agentStandsUnread(listedAgent, taskById);
      },
      waiting: new Set(byAgent.keys()),
      pullRequestOpen: new Set(
        pullRequests.flatMap(({ agentId, pullRequest }) =>
          OPEN_PULL_REQUEST_STATES.has(pullRequest.state) ? [agentId] : [],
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
    taskById,
    readerId,
    byAgent,
    pullRequests,
    shown,
  ]);

  const read = carried && listed.read && chief.read && agentsRead.status !== WINDOW_READ.READING;

  return useMemo(() => {
    const drawn = sidebarAgentsDrawn(list);
    const needsYou = (agentId: string) => byAgent.get(agentId) ?? 0;

    const unread = (agent: ListedAgent) =>
      needsYou(agent.id) > 0 || agentStandsUnread(agent, taskById);

    return {
      list,
      drawn,
      needsYou,
      unread,
      unreadCount: drawn.filter(unread).length,
      folds,
      workspaceId,
      sorting,
      read,
    };
  }, [list, byAgent, taskById, folds, workspaceId, sorting, read]);
}

export function useAgentListHeld(shown: string | undefined): HeldValue<DmsShown> {
  const dms = useAgentListRead(shown);
  const [held] = useState(() => heldValue(dms));

  useLayoutEffect(() => held.set(dms), [held, dms]);

  return held;
}

function useAgentListStore(): HeldValue<DmsShown> {
  const held = useContext(AgentListContext);

  if (held === undefined) throw new Error("The Agents list stands under AgentListProvider.");

  return held;
}

export function useDms(): DmsShown {
  return useHeldValue(useAgentListStore());
}

export function useDmsBadge(): number {
  return useHeldValue(useAgentListStore(), (dms) => dms.unreadCount);
}
