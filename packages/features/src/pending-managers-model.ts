/**
 * pending-managers-model.ts -- a New Manager still on its way, as a Managers list draws it: a row of its own under the create's key, sorted among the workspace's Managers as the one it becomes is, until the list carries the Manager the service made.
 *
 * The service mints a Manager's id as it makes it, so a client cannot draw
 * the Manager under its own id before the service answers. Each client
 * holds the Managers it asked for (the panel's `pending-managers.tsx`, the
 * iOS app's `pending-managers.ts`) and draws them through this one model:
 * a pending Manager's row names it, Starting, with its face, and once the
 * service answered with the Manager it made, the row stands until the list
 * carries that Manager and is left out in the very read that carries it,
 * so the new row takes its slot rather than standing beside it.
 */

import { AGENT_KIND, AGENT_STATUS, type ListedAgent } from "./agent-wire.js";
import type { ManagerFace } from "./manager-face.js";

/** A Manager asked for and not yet carried by the list. */
export interface PendingManager {
  /** The create's idempotency key, which its row is known by until the Manager it made lands. */
  readonly key: string;
  readonly workspaceId: string;
  readonly name: string;
  readonly face: ManagerFace | undefined;
  readonly model: string;
  readonly effort: string;
  /** When it was asked, in epoch milliseconds, which it is sorted by as the Manager it becomes is. */
  readonly at: number;
  /** The Manager the service made, once it answered. */
  readonly agentId?: string | undefined;
}

/** Each pending Manager's row, the very object every read, so a row can be told one by itself. */
const rowsOf = new WeakMap<PendingManager, ListedAgent>();

/** Every row drawn for a pending Manager. */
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

/** Whether `agent` is the row of a Manager still on its way, which opens nothing and offers nothing until the Manager it becomes lands. */
export function isPendingManager(agent: ListedAgent): boolean {
  return pendingRows.has(agent);
}

/** `pending` with `manager` asked under its key, in the place of any asked before under it. */
export function pendingAsked(
  pending: readonly PendingManager[],
  manager: PendingManager,
): readonly PendingManager[] {
  return [...pending.filter((each) => each.key !== manager.key), manager];
}

/** `pending` with the Manager the service made for `key`. */
export function pendingMade(
  pending: readonly PendingManager[],
  key: string,
  agentId: string,
): readonly PendingManager[] {
  return pending.map((each) => (each.key === key ? { ...each, agentId } : each));
}

/** `pending` without the Manager asked under `key`. */
export function pendingLetGo(
  pending: readonly PendingManager[],
  key: string,
): readonly PendingManager[] {
  return pending.filter((each) => each.key !== key);
}

/** What a list draws of its pending Managers: its Managers with a row for each still on its way, and those the list carries now, to let go of. */
export interface ManagersWithPending {
  readonly managers: readonly ListedAgent[];
  readonly carried: readonly PendingManager[];
}

/** `managers` of `workspaceId` with a row for each of its pending Managers they do not carry yet. */
export function managersWithPending(
  managers: readonly ListedAgent[],
  pending: readonly PendingManager[],
  workspaceId: string,
): ManagersWithPending {
  const mine = pending.filter((each) => each.workspaceId === workspaceId);

  if (mine.length === 0) return { managers, carried: [] };
  const ids = new Set(managers.map((agent) => agent.id));
  const carried = mine.filter((each) => each.agentId !== undefined && ids.has(each.agentId));
  const standing = mine.filter((each) => !carried.includes(each));

  return {
    managers: standing.length === 0 ? managers : [...managers, ...standing.map(rowOf)],
    carried,
  };
}
