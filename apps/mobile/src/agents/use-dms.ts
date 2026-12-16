import type { ListedAgent } from "@repo/features/agent-wire";
import { LIST_READ, type ListRead } from "@repo/features/list-read-model";
import {
  agentRowUnread,
  groupedTasksOf,
  type SidebarAgentList,
  sidebarAgentList,
  sidebarAgentsDrawn,
  unreadTaskOf,
} from "@repo/features/sidebar-agents-model";
import { NO_TASK_SECTIONS } from "@repo/features/task-sections-model";
import { foldsPressed } from "@repo/features/view-choice-folds";
import { openedBounded } from "@repo/features/view-choice-wire";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { selectAccountId } from "@repo/host/app-state-reads";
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
import { useAgentWindowRead, useTaskRowsOf } from "../tasks/task-windows.js";
import { useListRead } from "../tasks/use-list-read.js";
import { useTasksWorkspace, useWaiting } from "../tasks/use-tasks.js";
import { useDrawnAgentPins } from "./agent-pins-drawn.js";
import { type ManagerSortControl, useManagerSort } from "./manager-sort.js";
import { useWithPendingManagers } from "./pending-managers.js";
import { useChiefOfStaff, useWorkspaceManagersRead } from "./use-managers.js";

const NO_GROUPS: readonly (string | null)[] = [];

const NO_SECTIONS: readonly string[] = [];

const NO_OPENED: readonly string[] = [];

const NO_LIST: SidebarAgentList = {
  chief: undefined,
  pinned: [],
  sections: [],
  managers: [],
  byManager: new Map(),
  other: [],
};

function selectSections(state: AppStateSnapshot) {
  return state.tasks.taskSections ?? NO_TASK_SECTIONS;
}

function selectPinsStated(state: AppStateSnapshot): boolean {
  return state.tasks.taskAgentPins !== undefined;
}

function useWholeList(list: SidebarAgentList, whole: boolean): SidebarAgentList {
  const [drawn, setDrawn] = useState(whole);

  if (whole && !drawn) setDrawn(true);

  return whole || drawn ? list : NO_LIST;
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
  readonly managerOpen: (managerId: string) => boolean;
  readonly onManagerOpen: (managerId: string, open: boolean) => void;
  readonly onOpenManagers: (managerIds: readonly string[], open: boolean) => void;
}

export interface DmsShown {
  readonly list: SidebarAgentList;
  readonly drawn: readonly ListedAgent[];
  readonly needsYou: (agentId: string) => number;
  readonly unread: (agent: ListedAgent) => boolean;
  readonly unreadCount: number;
  readonly folds: AgentListFolds;
  readonly shown: string | undefined;
  readonly workspaceId: string | undefined;
  readonly sorting: ManagerSortControl;
  readonly read: ListRead;
}

function useAgentListFolds(): AgentListFolds {
  const [pinned, changePinned] = useDeviceFold(SIDEBAR_FOLD.PINNED, false);
  const [managers, changeManagers] = useDeviceFold(SIDEBAR_FOLD.MANAGERS, false);
  const [sections, changeSections] = useDeviceFold(SIDEBAR_FOLD.SECTIONS, NO_SECTIONS);
  const [groups, changeGroups] = useDeviceFold(SIDEBAR_FOLD.GROUPS, NO_GROUPS);
  const [opened, changeOpened] = useDeviceFold(SIDEBAR_FOLD.OPENED_MANAGERS, NO_OPENED);

  const changes = useRef({
    changePinned,
    changeManagers,
    changeSections,
    changeGroups,
    changeOpened,
  });

  useEffect(() => {
    changes.current = { changePinned, changeManagers, changeSections, changeGroups, changeOpened };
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
      managerOpen: (managerId) => opened.includes(managerId),
      onManagerOpen: (managerId, open) =>
        changes.current.changeOpened((held) =>
          openedBounded(foldsPressed(held, [{ id: managerId, on: open }])),
        ),
      onOpenManagers: (managerIds, open) =>
        changes.current.changeOpened((held) =>
          openedBounded(
            foldsPressed(
              held,
              managerIds.map((id) => ({ id, on: open })),
            ),
          ),
        ),
    }),
    [pinned, managers, sections, groups, opened],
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

  const { data: pinsStated = false } = useQuery({ ...appStateQuery, select: selectPinsStated });

  const listRead = useListRead();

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

  const tasks = useTaskRowsOf(taskIds);
  const pins = useDrawnAgentPins();
  const { byAgent } = useWaiting(workspaceId);
  const sorting = useSteadySorting(workspaceId);
  const folds = useAgentListFolds();
  const { sort } = sorting;

  const taskById = useMemo(() => new Map(tasks.map((task) => [task.id, task])), [tasks]);

  const watched = useMemo(
    () => agents.find((agent) => agent.id === shown)?.taskId ?? undefined,
    [agents, shown],
  );

  const rowUnread = useMemo(
    () => (agent: ListedAgent) => {
      const task = agent.taskId === null ? undefined : taskById.get(agent.taskId);

      return agentRowUnread(agent, task === undefined ? undefined : unreadTaskOf(task), {
        watched,
        staged: false,
      });
    },
    [taskById, watched],
  );

  const sortedList = useMemo(() => {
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
    });
  }, [workspaceId, agents, managers, chief.agent, pins, sections, sort, tasks, readerId]);

  const agentsFailed = agentsRead.status === WINDOW_READ.FAILED;
  const windowsRead = listed.read && chief.read && agentsRead.status !== WINDOW_READ.READING;
  const listSettled = listRead !== LIST_READ.READING;

  const whole =
    windowsRead && readerId !== undefined && (pinsStated || agentsFailed || listSettled);

  const list = useWholeList(sortedList, whole);

  const read =
    agentsFailed && listed.read && chief.read
      ? LIST_READ.FAILED
      : whole
        ? listRead
        : LIST_READ.READING;

  return useMemo(() => {
    const drawn = sidebarAgentsDrawn(list);
    const needsYou = (agentId: string) => byAgent.get(agentId) ?? 0;

    const unread = (agent: ListedAgent) => needsYou(agent.id) > 0 || rowUnread(agent);

    return {
      list,
      drawn,
      needsYou,
      unread,
      unreadCount: drawn.filter(unread).length,
      folds,
      shown,
      workspaceId,
      sorting,
      read,
    };
  }, [list, byAgent, rowUnread, folds, shown, workspaceId, sorting, read]);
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
