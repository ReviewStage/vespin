import type { AgentSummary, ListedAgent } from "./agent-wire.js";
import { type ManagedAgent, managerOfAgent } from "./manager-of-agent.js";
import { inPinOrder, type PinPlace } from "./pin-order.js";
import { agentLastMovedAt } from "./task-agents-model.js";
import { taskUnreadAt } from "./task-list-model.js";
import type { TaskSection, TaskSections } from "./task-section-wire.js";
import { sectionedTasks } from "./task-sections-model.js";
import type { TaskAgentPin, TaskSummary } from "./task-wire.js";
import {
  isChiefOfStaff,
  isManager,
  type ManagerSort,
  managerChatUnread,
  sortedManagers,
} from "./workspace-managers-model.js";

export const SIDEBAR_AGENT_HEAD = {
  CHIEF_OF_STAFF: "Chief of Staff",
  PINNED: "Pinned",
  MANAGERS: "Managers",
  OTHER_AGENTS: "Other agents",
} as const;

export const OTHER_AGENTS_FOLD = "other-agents";

export type GroupedAgent = ManagedAgent &
  Pick<
    AgentSummary,
    | "id"
    | "kind"
    | "status"
    | "archivedAt"
    | "pendingApprovals"
    | "createdAt"
    | "runStartedAt"
    | "startedBy"
  > & { readonly settledAt?: number };

export type GroupedTask = Pick<TaskSummary, "manager" | "assignee">;

export interface UnreadTask {
  readonly id: string;
  readonly markedUnread?: boolean | undefined;
  readonly changedSinceRead: boolean;
}

export interface UnreadPlace {
  readonly watched: string | undefined;
  readonly staged: boolean;
}

export function unreadTaskOf(task: TaskSummary): UnreadTask {
  return {
    id: task.id,
    markedUnread: task.markedUnread,
    changedSinceRead: task.readThrough !== undefined && taskUnreadAt(task) > task.readThrough,
  };
}

export function agentRowUnread(
  agent: Pick<AgentSummary, "kind" | "taskId" | "saidAt" | "readThrough" | "markedUnread">,
  task: UnreadTask | undefined,
  place: UnreadPlace,
): boolean {
  if (place.staged) return false;

  if (isManager(agent)) return managerChatUnread(agent);

  return (
    task !== undefined &&
    (task.markedUnread === true || (task.id !== place.watched && task.changedSinceRead))
  );
}

export function groupedTasksOf(
  tasks: Iterable<{
    readonly id: string;
    readonly manager?: GroupedTask["manager"] | undefined;
    readonly assignee?: GroupedTask["assignee"] | undefined;
  }>,
): ReadonlyMap<string, GroupedTask> {
  return new Map(
    [...tasks].map((task) => [
      task.id,
      {
        ...(task.manager === undefined ? undefined : { manager: task.manager }),
        ...(task.assignee === undefined ? undefined : { assignee: task.assignee }),
      },
    ]),
  );
}

export interface SidebarAgentGroups<Agent> {
  readonly byManager: ReadonlyMap<string, readonly Agent[]>;
  readonly other: readonly Agent[];
}

const NONE: readonly never[] = [];

function newestMovedFirst(a: GroupedAgent, b: GroupedAgent): number {
  return agentLastMovedAt(b) - agentLastMovedAt(a) || a.id.localeCompare(b.id);
}

function sameGroupedCoder(was: GroupedAgent, now: GroupedAgent): boolean {
  return (
    was.id === now.id &&
    !isManager(was) &&
    !isManager(now) &&
    was.taskId === now.taskId &&
    was.startedByAgentId === now.startedByAgentId &&
    was.startedBy?.userId === now.startedBy?.userId &&
    was.archivedAt === now.archivedAt &&
    agentLastMovedAt(was) === agentLastMovedAt(now)
  );
}

export function sameSidebarAgents<Agent extends GroupedAgent>(
  was: readonly Agent[] | undefined,
  now: readonly Agent[] | undefined,
): boolean {
  if (was === undefined || now === undefined) return was === now;

  return (
    was.length === now.length &&
    was.every((agent, at) => {
      const other = now[at];

      return other !== undefined && (agent === other || sameGroupedCoder(agent, other));
    })
  );
}

function agentIsReaders(
  agent: GroupedAgent,
  taskById: ReadonlyMap<string, GroupedTask>,
  readerId: string | undefined,
): boolean {
  if (readerId === undefined) return true;
  const assignee = agent.taskId === null ? undefined : taskById.get(agent.taskId)?.assignee;

  return (assignee ?? agent.startedBy)?.userId === readerId;
}

export function sidebarAgentGroups<Agent extends GroupedAgent>(input: {
  readonly agents: readonly Agent[];
  readonly managerIds: ReadonlySet<string>;
  readonly taskById: ReadonlyMap<string, GroupedTask>;
  readonly readerId: string | undefined;
  readonly apart: ReadonlySet<string>;
}): SidebarAgentGroups<Agent> {
  const { managerIds, taskById, readerId, apart } = input;
  const byManager = new Map<string, Agent[]>();
  const other: Agent[] = [];

  for (const agent of input.agents) {
    if (isManager(agent) || apart.has(agent.id)) continue;

    if (agent.archivedAt !== undefined || !agentIsReaders(agent, taskById, readerId)) continue;
    const managerId = managerOfAgent(agent, taskById, managerIds);

    if (managerId === undefined || !managerIds.has(managerId)) {
      other.push(agent);
      continue;
    }

    const group = byManager.get(managerId);

    if (group === undefined) byManager.set(managerId, [agent]);
    else group.push(agent);
  }

  for (const group of byManager.values()) group.sort(newestMovedFirst);

  return { byManager, other: other.length === 0 ? NONE : other.sort(newestMovedFirst) };
}

export interface PinnedAgent<Agent = ListedAgent> {
  readonly agent: Agent;
  readonly place: PinPlace;
}

export function pinnedAgentsOf<Agent extends Pick<AgentSummary, "archivedAt">>(
  pins: readonly TaskAgentPin[],
  agentOf: (agentId: string) => Agent | undefined,
): PinnedAgent<Agent>[] {
  const pinned = pins.flatMap((pin): PinnedAgent<Agent>[] => {
    const agent = agentOf(pin.agentId);

    return agent === undefined || agent.archivedAt !== undefined
      ? []
      : [{ agent, place: { position: pin.pinPosition, at: pin.pinnedAt } }];
  });

  return inPinOrder(pinned, (each) => each.place);
}

interface SidebarAgentSection {
  readonly section: TaskSection;
  readonly agents: readonly ListedAgent[];
}

export interface SidebarAgentList extends SidebarAgentGroups<ListedAgent> {
  readonly chief: ListedAgent | undefined;
  readonly pinned: readonly ListedAgent[];
  readonly sections: readonly SidebarAgentSection[];
  readonly managers: readonly ListedAgent[];
}

export function sidebarAgentList(input: {
  readonly workspaceId: string | undefined;
  readonly agents: readonly ListedAgent[];
  readonly managers: readonly ListedAgent[];
  readonly chief: ListedAgent | undefined;
  readonly pins: readonly TaskAgentPin[];
  readonly sections: TaskSections;
  readonly sort: ManagerSort;
  readonly taskById: ReadonlyMap<string, GroupedTask>;
  readonly readerId: string | undefined;
}): SidebarAgentList {
  const { agents, chief } = input;
  const byId = new Map(agents.map((agent) => [agent.id, agent]));

  const pinned = pinnedAgentsOf(input.pins, (agentId) => {
    const agent = byId.get(agentId);

    return agent === undefined || isChiefOfStaff(agent) ? undefined : agent;
  }).map(({ agent }) => agent);

  const pinnedIds = new Set(pinned.map((agent) => agent.id));

  const sectioned = sectionedTasks(
    input.sections,
    input.workspaceId,
    [],
    agents.filter((agent) => !pinnedIds.has(agent.id) && !isChiefOfStaff(agent)),
  );

  const apart = new Set([...pinnedIds, ...sectioned.agentIds]);

  const managerIds = new Set([
    ...input.managers.map((manager) => manager.id),
    ...(chief === undefined ? [] : [chief.id]),
  ]);

  const groups = sidebarAgentGroups({
    agents,
    managerIds,
    taskById: input.taskById,
    readerId: input.readerId,
    apart,
  });

  const managers = sortedManagers(
    input.managers.filter((manager) => !apart.has(manager.id) && !isChiefOfStaff(manager)),
    input.sort,
  );

  return {
    chief,
    pinned,
    sections: sectioned.sections.map((drawn) => ({
      section: drawn.section,
      agents: drawn.managers.map(({ agent }) => agent),
    })),
    managers,
    byManager: groups.byManager,
    other: groups.other,
  };
}

export interface SidebarExpandState {
  readonly holding: readonly string[];
  readonly everyOpen: boolean;
  readonly noneOpen: boolean;
}

export function sidebarExpandState(
  byManager: ReadonlyMap<string, readonly unknown[]>,
  isOpen: (managerId: string) => boolean,
): SidebarExpandState {
  const holding = [...byManager.keys()];

  return {
    holding,
    everyOpen: holding.every(isOpen),
    noneOpen: !holding.some(isOpen),
  };
}

export function shownUnderFold(input: {
  readonly shown: string | undefined;
  readonly byManager: ReadonlyMap<string, readonly Pick<AgentSummary, "id">[]>;
  readonly managerOpened: (managerId: string) => boolean;
  readonly groupFolded: boolean;
}): string | undefined {
  const { shown } = input;

  if (shown === undefined || input.groupFolded) return shown;

  for (const [managerId, nested] of input.byManager) {
    if (nested.some((agent) => agent.id === shown)) {
      return input.managerOpened(managerId) ? undefined : shown;
    }
  }

  return undefined;
}

export interface RevealsHeld {
  readonly shown: string | undefined;
  readonly rows: ReadonlySet<string>;
}

export function withRevealsHeld(
  held: RevealsHeld | undefined,
  shown: string | undefined,
  managerIds: readonly string[],
): RevealsHeld {
  return {
    shown,
    rows: new Set([
      ...(held !== undefined && held.shown === shown ? held.rows : NONE),
      ...managerIds,
    ]),
  };
}

export function managerDrawnOpen(input: {
  readonly managerId: string;
  readonly stored: boolean;
  readonly nested: readonly Pick<AgentSummary, "id">[];
  readonly shown: string | undefined;
  readonly held: RevealsHeld | undefined;
}): boolean {
  const { shown, held, managerId } = input;

  if (input.stored) return true;

  if (shown === undefined || (held?.shown === shown && held.rows.has(managerId))) return false;

  return input.nested.some((agent) => agent.id === shown);
}

export function sidebarAgentListUnread(
  list: SidebarAgentList,
  unread: (agent: ListedAgent) => boolean,
): SidebarAgentList {
  const byManager = new Map<string, readonly ListedAgent[]>();

  for (const [managerId, agents] of list.byManager) {
    const shown = agents.filter(unread);

    if (shown.length > 0) byManager.set(managerId, shown);
  }

  const kept = (agent: ListedAgent) => unread(agent) || byManager.has(agent.id);

  return {
    chief: list.chief,
    pinned: list.pinned.filter(kept),
    sections: list.sections.flatMap((drawn) => {
      const agents = drawn.agents.filter(kept);

      return agents.length === 0 ? [] : [{ section: drawn.section, agents }];
    }),
    managers: list.managers.filter(kept),
    byManager,
    other: list.other.filter(unread),
  };
}

export function sidebarAgentsDrawn(list: SidebarAgentList): readonly ListedAgent[] {
  const tops = [
    ...(list.chief === undefined ? [] : [list.chief]),
    ...list.pinned,
    ...list.sections.flatMap((drawn) => drawn.agents),
    ...list.managers,
  ];

  return [
    ...tops.flatMap((agent) => [agent, ...(list.byManager.get(agent.id) ?? NONE)]),
    ...list.other,
  ];
}
