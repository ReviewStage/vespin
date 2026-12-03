/**
 * workspace-managers-model.ts -- the workspace's Managers as every client lists them: its unarchived agents of kind `manager` on no task, newest started first, and whether a Manager's chat said something the reader has not read.
 *
 * A Manager is an agent on no task that its workspace shares, which the live
 * task list carries beside the tasks' agents (`TASK_LIST_READ`), so the
 * list is the listed agents narrowed to the workspace's unarchived Managers.
 * The desktop's sidebar (`@repo/panel`'s `workspace-managers.ts`) and the
 * iOS app's DMs tab and Search list them alike from here. A reader may
 * sort them otherwise (`MANAGER_SORT`, `sortedManagers`): by when each last
 * moved, by name, or by when each was started, the default. The ones the
 * reader pinned stand under Pinned instead (`pinnedManagersOf`), each where
 * its pin stands. A member's Chief of Staff is their own Manager, never
 * one the workspace shares, so it is left out of the list and found apart
 * (`chiefOfStaffOf`); it is still a Manager a task may stand under
 * (`managerEligible`), offered to its own member beside the shared ones
 * (`managerChoicesOf`).
 */

import { AGENT_KIND, type AgentSummary, type ListedAgent, MANAGER_ROLE } from "./agent-wire.js";
import { inPinOrder, type PinPlace } from "./pin-order.js";
import { readsUnread } from "./read-mark.js";
import { agentLastMovedAt } from "./task-agents-model.js";
import type { TaskAgentPin } from "./task-wire.js";

/** An agent as a list of Managers reads it: who it is, where, whether archived, and when it started. */
type ListedManager = Pick<
  ListedAgent,
  "id" | "kind" | "managerRole" | "taskId" | "workspaceId" | "archivedAt" | "createdAt"
>;

/** Newest started first, and by id among those started at one instant. */
function newestFirst(a: ListedManager, b: ListedManager): number {
  if (a.createdAt !== b.createdAt) return b.createdAt - a.createdAt;

  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

/** How a list of Managers is sorted: by when each last moved, by name, or newest started first. */
export const MANAGER_SORT = {
  RECENT_ACTIVITY: "recent-activity",
  NAME: "name",
  CREATED: "created",
} as const;

export type ManagerSort = (typeof MANAGER_SORT)[keyof typeof MANAGER_SORT];

/** What each sort is called among a Managers list's Sort by choices, in the order they are offered, on every client. */
export const MANAGER_SORT_WORDS = {
  [MANAGER_SORT.RECENT_ACTIVITY]: "Recent activity",
  [MANAGER_SORT.NAME]: "Name",
  [MANAGER_SORT.CREATED]: "Date created",
} as const satisfies Record<ManagerSort, string>;

/** What a list of Managers is sorted by where the reader chose nothing: newest started first, as it always stood. */
export const DEFAULT_MANAGER_SORT: ManagerSort = MANAGER_SORT.CREATED;

/** An agent as a sorted list of Managers reads it: when it started and last moved, and its name. */
type SortedManager = ListedManager &
  Pick<ListedAgent, "title" | "status" | "runStartedAt" | "settledAt">;

/** By name, ignoring case and accents, then newest started first among those named alike. */
function byName(a: SortedManager, b: SortedManager): number {
  const named = (a.title ?? "").localeCompare(b.title ?? "", undefined, { sensitivity: "base" });

  return named !== 0 ? named : newestFirst(a, b);
}

/** Moved last first, then newest started first among those that moved at one instant. */
function lastMovedFirst(a: SortedManager, b: SortedManager): number {
  const moved = agentLastMovedAt(b) - agentLastMovedAt(a);

  return moved !== 0 ? moved : newestFirst(a, b);
}

/** `managers` sorted as `sort` says. */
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

/** Whether `agent` is a Manager, an agent of kind `manager` on no task. */
export function isManager(agent: Pick<AgentSummary, "kind" | "taskId">): boolean {
  return agent.kind === AGENT_KIND.MANAGER && agent.taskId === null;
}

/**
 * Whether a task of `workspaceId` may stand under `agent`, as the service
 * admits one (`managerAdmitted` in `@repo/database`'s `task-store.ts`): an
 * unarchived Manager of the workspace, a member's Chief of Staff included.
 * Note that a reader's list carries no Chief of Staff but their own, so
 * one is offered only to the member it serves.
 */
export function managerEligible(
  agent: Pick<ListedAgent, "kind" | "taskId" | "workspaceId" | "archivedAt">,
  workspaceId: string,
): boolean {
  return isManager(agent) && agent.workspaceId === workspaceId && agent.archivedAt === undefined;
}

/** The unarchived Managers `workspaceId` shares among `listed`, newest started first: every one but a member's Chief of Staff. */
export function workspaceManagersOf<Agent extends ListedManager>(
  listed: readonly Agent[],
  workspaceId: string,
): readonly Agent[] {
  return listed
    .filter((agent) => managerEligible(agent, workspaceId) && !isChiefOfStaff(agent))
    .toSorted(newestFirst);
}

/** The Managers a task of `workspaceId` may be put under among `listed`: the reader's own Chief of Staff first, then the Managers the workspace shares (`workspaceManagersOf`). */
export function managerChoicesOf<Agent extends ListedManager>(
  listed: readonly Agent[],
  workspaceId: string,
): readonly Agent[] {
  const chiefs = listed.filter(
    (agent) => managerEligible(agent, workspaceId) && isChiefOfStaff(agent),
  );

  return [...chiefs, ...workspaceManagersOf(listed, workspaceId)];
}

/** Whether the agent is a member's Chief of Staff (`MANAGER_ROLE`), whose name is fixed and which is never archived or deleted but with its member's account. */
export function isChiefOfStaff(agent: {
  readonly managerRole?: AgentSummary["managerRole"] | null;
}): boolean {
  return agent.managerRole === MANAGER_ROLE.CHIEF_OF_STAFF;
}

/** An agent as a member's Chief of Staff is found among: what it is, where, and whose. */
type ServingManager = Pick<
  ListedAgent,
  "kind" | "managerRole" | "taskId" | "workspaceId" | "startedBy"
>;

/**
 * The Chief of Staff of `workspaceId` among `listed` that serves `userId`,
 * archived or not, or none. Note that the wire never says whom a Chief of
 * Staff serves (`serves_user_id` stays in the service), so it is found by
 * who owns it, since a Chief of Staff is made under the account of the
 * member it serves; a workspace holds one per member (`agent_chief_of_staff`).
 */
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

/** Whether a Manager's chat reads unread for the reader (`read-mark.ts`): marked so by hand (Mark as unread), or said something after their mark of it; never a coder's, whose row carries no mark. */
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

/** A Manager the reader pinned, and where its pin stands among the reader's other pins. */
export interface PinnedManager<Agent extends AgentSummary = ListedAgent> {
  readonly agent: Agent;
  readonly place: PinPlace;
}

/**
 * The Managers of `managers` the reader pinned, by `pins`, the reader's pins
 * of agents, each with where its pin stands, in the order Pinned stands its
 * pins: those dragged to a place by it, then the rest newest pinned first
 * (`pin-order.ts`).
 */
export function pinnedManagersOf<Agent extends AgentSummary>(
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

/** An agent this window pinned or unpinned, on the task it stands on (none for a Manager on none), and when, which the service has not answered. */
export interface PendingAgentPin {
  readonly pinned: boolean;
  readonly taskId: string | null;
  readonly at: number;
}

/** `pins` with each agent still out pinned or unpinned, a pin made here standing last among them; the same array where none is out. */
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
