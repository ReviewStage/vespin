import type { ListedAgent } from "@repo/features/agent-wire";
import {
  type AgentHolds,
  type GroupedTask,
  OPEN_PULL_REQUEST_STATES,
  type PinnedAgent,
  pinnedAgentsOf,
  sidebarAgentGroups,
} from "@repo/features/sidebar-agents-model";
import { type DrawnSection, sectionedTasks } from "@repo/features/task-sections-model";
import type { TaskManagerRef, TaskSummary } from "@repo/features/task-wire";
import {
  isChiefOfStaff,
  isManager,
  managerChatUnread,
} from "@repo/features/workspace-managers-model";
import { agentOfTab } from "@repo/ui/tab-strip-model";
import { caseWhen, coalesce, eq, gt, useLiveQuery } from "@tanstack/react-db";
import { useMemo } from "react";
import { useTaskListCollections } from "../task-list-collections.js";
import { useListedInbox } from "../tasks/use-inbox-slices.js";
import type { Pins } from "../tasks/use-pin-writes.js";
import { useListedAgentPullRequests, useUnarchivedAgents } from "../tasks/use-workspace-agents.js";
import { useWorkspaceManagers } from "../tasks/workspace-managers.js";
import type { FoldedGroups } from "./folded-groups.js";
import type { SidebarAgentGroups, SidebarAgentRows } from "./sidebar-agent-rows.js";
import { type SidebarOpen, type SidebarTasksControl, useSidebarOpen } from "./sidebar-open.js";

const NONE: readonly ListedAgent[] = [];

interface TaskLook {
  readonly id: string;
  readonly manager?: TaskManagerRef | undefined;
  readonly assignee?: TaskSummary["assignee"] | undefined;
  readonly markedUnread?: boolean | undefined;
  readonly changedSinceRead: boolean;
}

function groupedTasksOf(looks: ReadonlyMap<string, TaskLook>): ReadonlyMap<string, GroupedTask> {
  return new Map(
    [...looks.values()].map((look) => [
      look.id,
      {
        ...(look.manager === undefined ? undefined : { manager: look.manager }),
        ...(look.assignee === undefined ? undefined : { assignee: look.assignee }),
      },
    ]),
  );
}

export interface SidebarAgentLists {
  readonly groups: SidebarAgentGroups;
  readonly pinned: readonly PinnedAgent[];
  readonly sections: readonly DrawnSection[];
  readonly sectioned: ReadonlySet<string>;
  readonly other: readonly ListedAgent[];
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
          .select(({ task }) => {
            const agentsAt = coalesce(task.agents?.activityAt, 0);
            const newest = caseWhen(gt(agentsAt, task.updatedAt), agentsAt, task.updatedAt);

            return {
              id: task.id,
              manager: task.manager,
              assignee: task.assignee,
              markedUnread: task.markedUnread,
              changedSinceRead: caseWhen(gt(newest, task.readThrough), true, false),
            };
          }),
  );

  return useMemo(() => new Map((data ?? []).map((look) => [look.id, look])), [data]);
}

function shownAgentOf(open: SidebarOpen, marking: boolean): string | undefined {
  const { agentView, mainTabs, boundFor } = open.tasks;

  if (agentView.agentId !== undefined) return agentView.agentId;

  return marking && boundFor !== undefined ? agentOfTab(mainTabs.tab) : undefined;
}

export function useShownAgent(marking: boolean): string | undefined {
  return useSidebarOpen((open) => shownAgentOf(open, marking));
}

function listedIds(
  groups: {
    readonly byManager: ReadonlyMap<string, readonly ListedAgent[]>;
    readonly other: readonly ListedAgent[];
  },
  beside: Iterable<string>,
): ReadonlySet<string> {
  const listed = new Set(beside);

  for (const agent of groups.other) listed.add(agent.id);

  for (const agents of groups.byManager.values()) for (const agent of agents) listed.add(agent.id);

  return listed;
}

export function useSidebarAgents({
  tasks,
  folds,
  marking,
  staged,
  sectionsShown,
  chief,
  onOpen,
}: {
  tasks: SidebarTasksControl & Pins;
  folds: FoldedGroups;
  marking: boolean;
  staged: boolean;
  sectionsShown: boolean;
  chief: ListedAgent | undefined;
  onOpen: (agent: ListedAgent) => void;
}): SidebarAgentLists {
  const workspaceId = tasks.workspace?.id;
  const carried = tasks.signedIn && tasks.agentsCarried;
  const agents = useUnarchivedAgents(carried ? workspaceId : undefined) ?? NONE;
  const { managers } = useWorkspaceManagers(workspaceId, tasks.signedIn, tasks.agentsCarried);
  const looks = useTaskLooks(carried ? workspaceId : undefined);
  const listedPullRequests = useListedAgentPullRequests(carried);
  const { inbox } = useListedInbox(tasks);

  const watched = useSidebarOpen((open) =>
    open.watched !== undefined && looks.get(open.watched)?.changedSinceRead === true
      ? open.watched
      : undefined,
  );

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

  const managerIds = useMemo(
    () =>
      new Set([
        ...(managers ?? NONE).map((manager) => manager.id),
        ...(chief === undefined ? [] : [chief.id]),
      ]),
    [managers, chief],
  );

  const grouped = useMemo(() => {
    const holdsFor = (shown: string | undefined): AgentHolds => ({
      unread: (agent) => {
        if (staged) return false;

        if (isManager(agent)) return managerChatUnread(agent);
        const look = agent.taskId === null ? undefined : looks.get(agent.taskId);

        return (
          look !== undefined &&
          (look.markedUnread === true || (look.id !== watched && look.changedSinceRead))
        );
      },
      waiting: new Set(waits.keys()),
      pullRequestOpen: new Set(
        [...pullRequests].flatMap(([agentId, pullRequest]) =>
          OPEN_PULL_REQUEST_STATES.has(pullRequest.state) ? [agentId] : [],
        ),
      ),
      shown,
    });

    const apart = new Set([...pinned.map(({ agent }) => agent.id), ...sectioned.agentIds]);

    const groupedFor = (shown: string | undefined) =>
      sidebarAgentGroups({
        agents,
        managerIds,
        taskById: groupedTasksOf(looks),
        readerId: me,
        holds: holdsFor(shown),
        apart,
      });

    const unshown = groupedFor(undefined);

    return { unshown, listed: listedIds(unshown, [...managerIds, ...apart]), groupedFor };
  }, [agents, managerIds, looks, me, staged, watched, waits, pullRequests, pinned, sectioned]);

  const shown = useSidebarOpen((open) => {
    const agentId = shownAgentOf(open, marking);

    return agentId === undefined || (!folds.agentsFolded && grouped.listed.has(agentId))
      ? undefined
      : agentId;
  });

  const byManager = useMemo(
    () => (shown === undefined ? grouped.unshown : grouped.groupedFor(shown)),
    [grouped, shown],
  );

  const rows = useMemo(
    (): SidebarAgentRows => ({ marking, pullRequests, waits, onOpen }),
    [marking, pullRequests, waits, onOpen],
  );

  const groups = useMemo(
    (): SidebarAgentGroups => ({
      byManager: byManager.byManager,
      folded: folds.folded,
      onToggle: folds.toggle,
      shown,
      rows,
    }),
    [byManager, folds, shown, rows],
  );

  return {
    groups,
    pinned,
    sections: sectioned.sections,
    sectioned: sectioned.agentIds,
    other: byManager.other,
    agentOf: (agentId) => byId.get(agentId),
  };
}
