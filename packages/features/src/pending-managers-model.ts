import { AGENT_KIND, AGENT_STATUS, type ListedAgent } from "./agent-wire.js";
import type { ManagerFace } from "./manager-face.js";

export interface PendingManager {
  readonly key: string;
  readonly accountId: string | undefined;
  readonly workspaceId: string;
  readonly name: string;
  readonly face: ManagerFace | undefined;
  readonly model: string;
  readonly effort: string;
  readonly at: number;
  readonly agentId?: string | undefined;
}

const rowsOf = new WeakMap<PendingManager, ListedAgent>();

const pendingRows = new WeakSet<ListedAgent>();

function rowOf(manager: PendingManager): ListedAgent {
  const made = rowsOf.get(manager);

  if (made !== undefined) return made;

  const row: ListedAgent = {
    id: manager.key,
    taskId: null,
    model: manager.model,
    effort: manager.effort,
    title: manager.name,
    kind: AGENT_KIND.MANAGER,
    ...(manager.face === undefined ? undefined : { face: manager.face }),
    createdAt: manager.at,
    status: AGENT_STATUS.STARTING,
    turnId: null,
    workspaceId: manager.workspaceId,
    repository: null,
  };

  rowsOf.set(manager, row);
  pendingRows.add(row);

  return row;
}

export function isPendingManager(agent: ListedAgent): boolean {
  return pendingRows.has(agent);
}

export function pendingAsked(
  pending: readonly PendingManager[],
  manager: PendingManager,
): readonly PendingManager[] {
  return [...pending.filter((each) => each.key !== manager.key), manager];
}

export function pendingMade(
  pending: readonly PendingManager[],
  key: string,
  agentId: string,
): readonly PendingManager[] {
  return pending.map((each) => (each.key === key ? { ...each, agentId } : each));
}

export function pendingLetGo(
  pending: readonly PendingManager[],
  key: string,
): readonly PendingManager[] {
  return pending.filter((each) => each.key !== key);
}

export interface ManagersWithPending {
  readonly managers: readonly ListedAgent[];
  readonly carried: readonly PendingManager[];
}

export function managersWithPending(
  managers: readonly ListedAgent[],
  pending: readonly PendingManager[],
  { workspaceId, accountId }: Pick<PendingManager, "workspaceId" | "accountId">,
): ManagersWithPending {
  const mine = pending.filter(
    (each) => each.workspaceId === workspaceId && each.accountId === accountId,
  );

  if (mine.length === 0) return { managers, carried: [] };
  const ids = new Set(managers.map((agent) => agent.id));
  const carried = mine.filter((each) => each.agentId !== undefined && ids.has(each.agentId));
  const standing = mine.filter((each) => !carried.includes(each));

  return {
    managers: standing.length === 0 ? managers : [...managers, ...standing.map(rowOf)],
    carried,
  };
}
