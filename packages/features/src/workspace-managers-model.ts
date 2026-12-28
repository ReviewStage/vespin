import { AGENT_KIND, type AgentSummary, type ListedAgent, MANAGER_ROLE } from "./agent-wire.js";
import { inPinOrder, type PinPlace } from "./pin-order.js";
import { readsUnread } from "./read-mark.js";
import { agentLastMovedAt } from "./task-agents-model.js";
import type { TaskAgentPin } from "./task-wire.js";

type ListedManager = Pick<
  ListedAgent,
  "id" | "kind" | "managerRole" | "taskId" | "workspaceId" | "archivedAt" | "createdAt"
>;

function newestFirst(a: ListedManager, b: ListedManager): number {
  if (a.createdAt !== b.createdAt) return b.createdAt - a.createdAt;

  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

export const MANAGER_SORT = {
  RECENT_ACTIVITY: "recent-activity",
  NAME: "name",
  CREATED: "created",
} as const;

export type ManagerSort = (typeof MANAGER_SORT)[keyof typeof MANAGER_SORT];

export const MANAGER_SORT_WORDS = {
  [MANAGER_SORT.RECENT_ACTIVITY]: "Recent activity",
  [MANAGER_SORT.NAME]: "Name",
  [MANAGER_SORT.CREATED]: "Date created",
} as const satisfies Record<ManagerSort, string>;

export const DEFAULT_MANAGER_SORT: ManagerSort = MANAGER_SORT.RECENT_ACTIVITY;

type SortedManager = ListedManager &
  Pick<ListedAgent, "title" | "status" | "runStartedAt" | "settledAt">;

function byName(a: SortedManager, b: SortedManager): number {
  const named = (a.title ?? "").localeCompare(b.title ?? "", undefined, { sensitivity: "base" });

  return named !== 0 ? named : newestFirst(a, b);
}

function lastMovedFirst(a: SortedManager, b: SortedManager): number {
  const moved = agentLastMovedAt(b) - agentLastMovedAt(a);

  return moved !== 0 ? moved : newestFirst(a, b);
}

export function sortedManagers<Agent extends SortedManager>(
  managers: readonly Agent[],
  sort: ManagerSort,
): readonly Agent[] {
  switch (sort) {
    case MANAGER_SORT.RECENT_ACTIVITY:
      return managers.toSorted(lastMovedFirst);
    case MANAGER_SORT.NAME:
      return managers.toSorted(byName);
    case MANAGER_SORT.CREATED:
      return managers.toSorted(newestFirst);
  }
}

export function isManager(agent: Pick<AgentSummary, "kind" | "taskId">): boolean {
  return agent.kind === AGENT_KIND.MANAGER && agent.taskId === null;
}

export function managerEligible(
  agent: Pick<ListedAgent, "kind" | "taskId" | "workspaceId" | "archivedAt">,
  workspaceId: string,
): boolean {
  return isManager(agent) && agent.workspaceId === workspaceId && agent.archivedAt === undefined;
}

export function workspaceManagersOf<Agent extends ListedManager>(
  listed: readonly Agent[],
  workspaceId: string,
): readonly Agent[] {
  return listed
    .filter((agent) => managerEligible(agent, workspaceId) && !isChiefOfStaff(agent))
    .toSorted(newestFirst);
}

export function managerChoicesOf<Agent extends ListedManager>(
  listed: readonly Agent[],
  workspaceId: string,
): readonly Agent[] {
  const chiefs = listed.filter(
    (agent) => managerEligible(agent, workspaceId) && isChiefOfStaff(agent),
  );

  return [...chiefs, ...workspaceManagersOf(listed, workspaceId)];
}

type ManagerPrivacy = Pick<ListedAgent, "id" | "isPrivate" | "managerRole">;

function closesItsTasks(manager: ManagerPrivacy | null | undefined): boolean {
  return manager?.isPrivate === true && !isChiefOfStaff(manager);
}

export function taskMayMoveBetween(
  from: ManagerPrivacy | undefined,
  to: ManagerPrivacy | null | undefined,
): boolean {
  return !closesItsTasks(from) && !closesItsTasks(to);
}

export interface TaskManagerChoices<Agent> {
  readonly managers: readonly Agent[];
  readonly clearable: boolean;
}

export function taskManagerChoicesOf<Agent extends ManagerPrivacy>(
  choices: readonly Agent[],
  current: ManagerPrivacy | undefined,
): TaskManagerChoices<Agent> {
  return {
    managers: choices.filter(
      (agent) => agent.id === current?.id || taskMayMoveBetween(current, agent),
    ),
    clearable: taskMayMoveBetween(current, null),
  };
}

export const CHIEF_OF_STAFF_NAME = "Chief of Staff";

export function isChiefOfStaff(agent: {
  readonly managerRole?: AgentSummary["managerRole"] | null;
}): boolean {
  return agent.managerRole === MANAGER_ROLE.CHIEF_OF_STAFF;
}

export function managersFirst<Agent>(
  agents: readonly Agent[],
  summaryOf: (agent: Agent) => Pick<AgentSummary, "kind" | "managerRole" | "taskId"> | undefined,
): readonly Agent[] {
  const rank = (agent: Agent): number => {
    const summary = summaryOf(agent);

    if (summary === undefined || !isManager(summary)) return 2;

    return isChiefOfStaff(summary) ? 0 : 1;
  };

  return agents.toSorted((one, other) => rank(one) - rank(other));
}

export interface ManagersApart<Agent> {
  readonly managers: readonly Agent[];
  readonly agents: readonly Agent[];
}

export function managersApart<Agent>(
  agents: readonly Agent[],
  summaryOf: (agent: Agent) => Pick<AgentSummary, "kind" | "managerRole" | "taskId"> | undefined,
): ManagersApart<Agent> {
  const manager = (agent: Agent): boolean => {
    const summary = summaryOf(agent);

    return summary !== undefined && isManager(summary);
  };

  const sorted = managersFirst(agents, summaryOf);

  return {
    managers: sorted.filter(manager),
    agents: sorted.filter((agent) => !manager(agent)),
  };
}

type ServingManager = Pick<
  ListedAgent,
  "kind" | "managerRole" | "taskId" | "workspaceId" | "startedBy"
>;

export function chiefOfStaffOf<Agent extends ServingManager>(
  listed: readonly Agent[],
  workspaceId: string,
  userId: string,
): Agent | undefined {
  return listed.find(
    (agent) =>
      isManager(agent) &&
      agent.managerRole === MANAGER_ROLE.CHIEF_OF_STAFF &&
      agent.workspaceId === workspaceId &&
      agent.startedBy?.userId === userId,
  );
}

export function managerChatUnread(
  agent: Pick<AgentSummary, "kind" | "saidAt" | "readThrough" | "markedUnread">,
): boolean {
  if (agent.kind !== AGENT_KIND.MANAGER) return false;

  if (agent.markedUnread === true) return true;

  if (agent.saidAt === undefined) return false;

  return readsUnread(
    { ...(agent.readThrough === undefined ? undefined : { readThrough: agent.readThrough }) },
    agent.saidAt,
  );
}

export interface PinnedManager<Agent extends Pick<AgentSummary, "id"> = ListedAgent> {
  readonly agent: Agent;
  readonly place: PinPlace;
}

export function pinnedManagersOf<Agent extends Pick<AgentSummary, "id">>(
  managers: readonly Agent[],
  pins: readonly TaskAgentPin[],
): readonly PinnedManager<Agent>[] {
  const byId = new Map(managers.map((agent) => [agent.id, agent]));

  const pinned = pins.flatMap((pin): PinnedManager<Agent>[] => {
    const agent = pin.taskId === null ? byId.get(pin.agentId) : undefined;

    return agent === undefined
      ? []
      : [{ agent, place: { at: pin.pinnedAt, position: pin.pinPosition } }];
  });

  return inPinOrder(pinned, (each) => each.place);
}

export interface PendingAgentPin {
  readonly pinned: boolean;
  readonly taskId: string | null;
  readonly at: number;
}

export function agentPinsWith(
  pins: readonly TaskAgentPin[],
  pending: ReadonlyMap<string, PendingAgentPin>,
): readonly TaskAgentPin[] {
  if (pending.size === 0) return pins;
  const left = pins.filter(({ agentId }) => !pending.has(agentId));

  const kept = [...pending].flatMap(([agentId, { pinned, taskId, at }]) =>
    pinned
      ? [pins.find((pin) => pin.agentId === agentId) ?? { agentId, taskId, pinnedAt: at }]
      : [],
  );

  return [...left, ...kept];
}
