import type { ListedAgent } from "@repo/features/agent-wire";
import { machineAsksByAgent } from "@repo/features/machine-ask-live";
import {
  groupedTasksOf,
  type PinnedAgent,
  pinnedAgentsOf,
  shownUnderFold,
  sidebarAgentGroups,
  sidebarExpandState,
} from "@repo/features/sidebar-agents-model";
import { type DrawnSection, sectionedTasks } from "@repo/features/task-sections-model";
import type { TaskManagerRef, TaskSummary } from "@repo/features/task-wire";
import { isChiefOfStaff } from "@repo/features/workspace-managers-model";
import { agentOfTab } from "@repo/ui/tab-strip-model";
import { eq, useLiveQuery } from "@tanstack/react-db";
import { useCallback, useMemo } from "react";
import { useMachineAsks } from "../machine-asks.js";
import { useSidebarAgentsOf, useTaskListCollections } from "../task-list-collections.js";
import { useListedInbox } from "../tasks/use-inbox-slices.js";
import type { Pins } from "../tasks/use-pin-writes.js";
import { useListedAgentPullRequests } from "../tasks/use-workspace-agents.js";
import { useWorkspaceManagers } from "../tasks/workspace-managers.js";
import type { FoldedGroups } from "./folded-groups.js";
import type { SidebarAgentGroups, SidebarAgentRows } from "./sidebar-agent-rows.js";
import { type SidebarOpen, type SidebarTasksControl, useSidebarOpen } from "./sidebar-open.js";

const NONE: readonly ListedAgent[] = [];

interface TaskLook {
  readonly id: string;
  readonly manager?: TaskManagerRef | undefined;
  readonly assignee?: TaskSummary["assignee"] | undefined;
}

export interface SidebarAgentLists {
  readonly groups: SidebarAgentGroups;
  readonly pinned: readonly PinnedAgent[];
  readonly sections: readonly DrawnSection[];
  readonly sectioned: ReadonlySet<string>;
  readonly other: readonly ListedAgent[];
  readonly agents: readonly ListedAgent[];
  readonly asking: ReadonlySet<string>;
  readonly taskListed: (taskId: string) => boolean;
  readonly agentOf: (agentId: string) => ListedAgent | undefined;
}

function useTaskLooks(workspaceId: string | undefined): ReadonlyMap<string, TaskLook> {
  const collections = useTaskListCollections();

  const { data } = useLiveQuery((q) =>
    workspaceId === undefined
      ? undefined
      : q
          .from({ task: collections.tasks })
          .where(({ task }) => eq(task.workspaceId, workspaceId))
          .select(({ task }) => ({
            id: task.id,
            manager: task.manager,
            assignee: task.assignee,
          })),
  );

  return useMemo(() => new Map((data ?? []).map((look) => [look.id, look])), [data]);
}

export function shownAgentOf(open: SidebarOpen): string | undefined {
  const { agentView, mainTabs, boundFor } = open.tasks;

  if (agentView.agentId !== undefined) return agentView.agentId;

  return open.marking && boundFor !== undefined ? agentOfTab(mainTabs.tab) : undefined;
}

export function useShownAgent(): string | undefined {
  return useSidebarOpen(shownAgentOf);
}

export function useSidebarAgents({
  tasks,
  folds,
  sectionsShown,
  chief,
  onOpen,
}: {
  tasks: SidebarTasksControl & Pins;
  folds: FoldedGroups;
  sectionsShown: boolean;
  chief: ListedAgent | undefined;
  onOpen: (agent: ListedAgent) => void;
}): SidebarAgentLists {
  const workspaceId = tasks.workspace?.id;
  const carried = tasks.signedIn && tasks.agentsCarried;
  const agents = useSidebarAgentsOf(carried ? workspaceId : undefined) ?? NONE;
  const { managers } = useWorkspaceManagers(workspaceId, tasks.signedIn, tasks.agentsCarried);
  const looks = useTaskLooks(carried ? workspaceId : undefined);
  const listedPullRequests = useListedAgentPullRequests(carried);
  const { inbox } = useListedInbox(tasks);

  const { taskAgentPins, taskSections, me } = tasks;

  const byId = useMemo(() => new Map(agents.map((agent) => [agent.id, agent])), [agents]);

  const pinned = useMemo(
    () =>
      pinnedAgentsOf(taskAgentPins, (agentId) => {
        const agent = byId.get(agentId);

        return agent === undefined || isChiefOfStaff(agent) ? undefined : agent;
      }),
    [taskAgentPins, byId],
  );

  const sectioned = useMemo(() => {
    const pinnedIds = new Set(pinned.map(({ agent }) => agent.id));

    return sectionedTasks(
      taskSections,
      sectionsShown ? workspaceId : undefined,
      [],
      agents.filter((agent) => !pinnedIds.has(agent.id) && !isChiefOfStaff(agent)),
    );
  }, [taskSections, sectionsShown, workspaceId, agents, pinned]);

  const pullRequests = useMemo(
    () =>
      new Map((listedPullRequests ?? []).map((each) => [each.agentId, each.pullRequest] as const)),
    [listedPullRequests],
  );

  const waits = useMemo(() => {
    const counted = new Map<string, number>();

    for (const item of inbox.flatMap((each) => each.items)) {
      counted.set(item.agentId, (counted.get(item.agentId) ?? 0) + 1);
    }

    return counted;
  }, [inbox]);

  const machineAsks = useMachineAsks();

  const asking = useMemo(
    () => new Set([...waits.keys(), ...machineAsksByAgent(machineAsks).keys()]),
    [waits, machineAsks],
  );

  const managerIds = useMemo(
    () =>
      new Set([
        ...(managers ?? NONE).map((manager) => manager.id),
        ...(chief === undefined ? [] : [chief.id]),
      ]),
    [managers, chief],
  );

  const grouped = useMemo(() => {
    const apart = new Set([...pinned.map(({ agent }) => agent.id), ...sectioned.agentIds]);

    return sidebarAgentGroups({
      agents,
      managerIds,
      taskById: groupedTasksOf(looks.values()),
      readerId: me,
      apart,
    });
  }, [agents, managerIds, looks, me, pinned, sectioned]);

  const groupFolded =
    folds.pinnedFolded || sectioned.sections.some((drawn) => folds.sectionFolded(drawn.section.id));

  const shown = useSidebarOpen((open) =>
    shownUnderFold({
      shown: shownAgentOf(open),
      byManager: grouped.byManager,
      managerOpened: folds.managerOpened,
      groupFolded,
    }),
  );

  const rows = useMemo(
    (): SidebarAgentRows => ({ pullRequests, waits, onOpen }),
    [pullRequests, waits, onOpen],
  );

  const groups = useMemo((): SidebarAgentGroups => {
    const { holding, everyOpen, noneOpen } = sidebarExpandState(
      grouped.byManager,
      folds.managerOpened,
    );

    return {
      byManager: grouped.byManager,
      folded: (managerId) => !folds.managerOpened(managerId),
      onToggle: folds.toggleManager,
      everyOpen,
      noneOpen,
      onOpenAll: (open) => folds.setManagersOpened(holding, open),
      shown,
      rows,
    };
  }, [grouped, folds, shown, rows]);

  const taskListed = useCallback((taskId: string) => looks.has(taskId), [looks]);

  return {
    groups,
    agents,
    asking,
    taskListed,
    pinned,
    sections: sectioned.sections,
    sectioned: sectioned.agentIds,
    other: grouped.other,
    agentOf: (agentId) => byId.get(agentId),
  };
}
