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
import { useAppState } from "../host/use-app-state.js";
import { useInboxWaiting } from "../inbox/inbox-groups.js";
import { SIDEBAR_FOLD } from "../sidebar-folds.js";
import { useDrawnSections } from "../tasks/sidebar-drawn.js";
import { useAgentWindowRead, useTaskRowsOf } from "../tasks/task-windows.js";
import { useTasksWorkspace } from "../tasks/tasks-workspace.js";
import { useListRead } from "../tasks/use-list-read.js";
import { useDrawnAgentPins } from "./agent-pins-drawn.js";
import { type ManagerSortControl, useManagerSort } from "./manager-sort.js";
import { useWithPendingManagers } from "./pending-managers.js";
import { useChiefOfStaff, useWorkspaceManagersRead } from "./use-managers.js";

const NO_GROUPS: readonly (string | null)[] = [];

const NO_SECTIONS: readonly string[] = [];

const NO_OPENED: readonly string[] = [];

function selectSections(state: AppStateSnapshot) {
  return state.tasks.taskSections ?? NO_TASK_SECTIONS;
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
  readonly unreadBeside: (shown: string | undefined) => (agent: ListedAgent) => boolean;
  readonly folds: AgentListFolds;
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

const shownBeside = heldValue<string | undefined>(undefined);

export function useHoldShownBeside(shown: string | undefined): void {
  useLayoutEffect(() => {
    shownBeside.set(shown);

    return () => shownBeside.set(undefined);
  }, [shown]);
}

export function useShownBeside(): string | undefined {
  return useHeldValue(shownBeside);
}

export const AgentListContext = createContext<HeldValue<DmsShown> | undefined>(undefined);

function useAgentListRead(): DmsShown {
  const workspaceId = useTasksWorkspace()?.id;
  const listed = useWorkspaceManagersRead(workspaceId);
  const managers = useWithPendingManagers(workspaceId, listed.managers);
  const chief = useChiefOfStaff(workspaceId);
  const readerId = useAppState(selectAccountId);

  const readSections = useAppState(selectSections) ?? NO_TASK_SECTIONS;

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
  const { byAgent } = useInboxWaiting(workspaceId);
  const sorting = useSteadySorting(workspaceId);
  const folds = useAgentListFolds();
  const { sort } = sorting;

  const taskById = useMemo(() => new Map(tasks.map((task) => [task.id, task])), [tasks]);

  const rowUnread = useMemo(
    () => (shown: string | undefined) => {
      const watched = agents.find((agent) => agent.id === shown)?.taskId ?? undefined;

      return (agent: ListedAgent) => {
        const task = agent.taskId === null ? undefined : taskById.get(agent.taskId);

        return agentRowUnread(agent, task === undefined ? undefined : unreadTaskOf(task), {
          watched,
          staged: false,
        });
      };
    },
    [taskById, agents],
  );

  const list = useMemo(() => {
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

  const windowsRead = listed.read && chief.read && agentsRead.status !== WINDOW_READ.READING;

  const read =
    agentsRead.status === WINDOW_READ.FAILED && listed.read && chief.read
      ? LIST_READ.FAILED
      : windowsRead
        ? listRead
        : LIST_READ.READING;

  return useMemo(() => {
    const needsYou = (agentId: string) => byAgent.get(agentId) ?? 0;

    const unreadBeside = (shown: string | undefined) => {
      const unread = rowUnread(shown);

      return (agent: ListedAgent) => needsYou(agent.id) > 0 || unread(agent);
    };

    return {
      list,
      drawn: sidebarAgentsDrawn(list),
      needsYou,
      unreadBeside,
      folds,
      workspaceId,
      sorting,
      read,
    };
  }, [list, byAgent, rowUnread, folds, workspaceId, sorting, read]);
}

export function useAgentListHeld(): HeldValue<DmsShown> {
  const dms = useAgentListRead();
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

export function useDmsOf<S>(select: (dms: DmsShown) => S): S {
  return useHeldValue(useAgentListStore(), select);
}

export function useDmsNow(): () => DmsShown {
  return useAgentListStore().read;
}
