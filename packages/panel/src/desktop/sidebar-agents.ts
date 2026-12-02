/**
 * sidebar-agents.ts -- the sidebar's agents as the column draws them: the pinned, each of the reader's sections, each Manager's agents, and Other agents, read off the window's live task list.
 *
 * Every list the column draws below its places is a list of agents
 * (`@repo/features/sidebar-agents-model`). The workspace's unarchived agents
 * are read as one live query of the window's agent collection, and its
 * tasks' Managers and read marks as another, which selects only those, so a
 * step of an agent's turn draws the rows that show it (`sidebar-agent-rows.tsx`)
 * and regroups only where it moves an agent's standing. An agent the reader
 * pinned stands under Pinned alone, and one they put in a section stands
 * there alone; every other open one stands under its Manager, or Other
 * agents. A task's own pin and section entry are kept, but drawn nowhere,
 * as are a Chief of Staff's, whose one row is its place at the sidebar's head.
 */

import { type ListedAgent, PULL_REQUEST_STATE } from "@repo/features/agent-wire";
import { type AgentHolds, sidebarAgentGroups } from "@repo/features/sidebar-agents-model";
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
import type { SidebarAgentGroups } from "./sidebar-agent-rows.js";
import { type SidebarTasksControl, useSidebarOpen } from "./sidebar-open.js";
import { type PinnedAgent, pinnedAgentsOf } from "./sidebar-pinned.js";

/** The pull request states that keep an agent standing: open, or a draft. */
const OPEN_PULL_REQUEST: ReadonlySet<string> = new Set([
  PULL_REQUEST_STATE.OPEN,
  PULL_REQUEST_STATE.DRAFT,
]);

/** No agents, the same list each time. */
const NONE: readonly ListedAgent[] = [];

/** What of a task the grouping reads: its Manager, and whether it reads unread. */
interface TaskLook {
  readonly id: string;
  readonly manager?: TaskManagerRef | undefined;
  readonly markedUnread?: boolean | undefined;
  readonly changedSinceRead: boolean;
}

/** The workspace's tasks' Managers by task id, as `managerOfAgent` reads them. */
function managersOf(
  looks: ReadonlyMap<string, TaskLook>,
): ReadonlyMap<string, Pick<TaskSummary, "manager">> {
  return new Map(
    [...looks.values()].map((look) => [
      look.id,
      look.manager === undefined ? {} : { manager: look.manager },
    ]),
  );
}

/** The lists the column draws, and what every row of them reads (`SidebarAgentGroupsContext`). */
export interface SidebarAgentLists {
  readonly groups: SidebarAgentGroups;
  readonly pinned: readonly PinnedAgent[];
  readonly sections: readonly DrawnSection[];
  /** The agents standing in one of the reader's sections. */
  readonly sectioned: ReadonlySet<string>;
  readonly other: readonly ListedAgent[];
  /** An unarchived agent of the workspace by its id; none where the list holds no such agent. */
  readonly agentOf: (agentId: string) => ListedAgent | undefined;
}

/**
 * The workspace's tasks, each by its id with only what the grouping reads of
 * it, so a delivery that moves no task's Manager or read mark tells it nothing.
 */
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
              markedUnread: task.markedUnread,
              changedSinceRead: caseWhen(gt(newest, task.readThrough), true, false),
            };
          }),
  );

  return useMemo(() => new Map((data ?? []).map((look) => [look.id, look])), [data]);
}

/** The agent whose page or tab the window shows; none while it shows neither. */
function useShownAgent(marking: boolean): string | undefined {
  return useSidebarOpen((open) => {
    const { agentView, mainTabs, boundFor } = open.tasks;

    if (agentView.agentId !== undefined) return agentView.agentId;

    return marking && boundFor !== undefined ? agentOfTab(mainTabs.tab) : undefined;
  });
}

/** The sidebar's agents; see the module's head. `onOpen` opens an agent, `marking` says whether the open row is marked. */
export function useSidebarAgents({
  tasks,
  folds,
  marking,
  staged,
  sectionsShown,
  onOpen,
}: {
  tasks: SidebarTasksControl & Pins;
  folds: FoldedGroups;
  marking: boolean;
  staged: boolean;
  sectionsShown: boolean;
  onOpen: (agent: ListedAgent) => void;
}): SidebarAgentLists {
  const workspaceId = tasks.workspace?.id;
  const carried = tasks.signedIn && tasks.agentsCarried;
  const agents = useUnarchivedAgents(carried ? workspaceId : undefined) ?? NONE;
  const { managers } = useWorkspaceManagers(workspaceId, tasks.signedIn, tasks.agentsCarried);
  const looks = useTaskLooks(carried ? workspaceId : undefined);
  const listedPullRequests = useListedAgentPullRequests(carried);
  const { inbox } = useListedInbox(tasks);
  const shown = useShownAgent(marking);
  const watched = useSidebarOpen((open) => open.watched);
  const { taskAgentPins, taskSections } = tasks;

  const byId = useMemo(() => new Map(agents.map((agent) => [agent.id, agent])), [agents]);

  // Note that a Chief of Staff is drawn only as the place row heading the sidebar, so a pin or section entry it was given before it became one is drawn nowhere.
  const pinned = useMemo(
    () =>
      pinnedAgentsOf(taskAgentPins, (agentId) => {
        const agent = byId.get(agentId);

        return agent === undefined || isChiefOfStaff(agent) ? undefined : agent;
      }),
    [taskAgentPins, byId],
  );

  // Note that a section keeps no task's row any more, so it is read with none, only its agents, a pinned one left out as a pinned task once was.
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

  // How many threads of each agent wait on the reader, those with a reminder still ahead among them.
  const waits = useMemo(() => {
    const counted = new Map<string, number>();

    for (const item of inbox.flatMap((each) => each.items)) {
      counted.set(item.agentId, (counted.get(item.agentId) ?? 0) + 1);
    }

    return counted;
  }, [inbox]);

  const byManager = useMemo(() => {
    const holds: AgentHolds = {
      // A Manager reads unread by its chat; any other agent by its task, but the one the window looks at.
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
          OPEN_PULL_REQUEST.has(pullRequest.state) ? [agentId] : [],
        ),
      ),
      shown,
    };

    return sidebarAgentGroups({
      agents,
      managerIds: new Set((managers ?? NONE).map((manager) => manager.id)),
      taskById: managersOf(looks),
      holds,
      apart: new Set([...pinned.map(({ agent }) => agent.id), ...sectioned.agentIds]),
    });
  }, [agents, managers, looks, staged, watched, waits, pullRequests, shown, pinned, sectioned]);

  const groups = useMemo(
    (): SidebarAgentGroups => ({
      byManager: byManager.byManager,
      folded: folds.folded,
      onToggle: folds.toggle,
      shown,
      marking,
      pullRequests,
      waits,
      onOpen,
    }),
    [byManager, folds, shown, marking, pullRequests, waits, onOpen],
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
