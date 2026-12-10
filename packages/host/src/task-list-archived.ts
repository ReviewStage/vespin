import type { ListedAgent } from "@repo/features/agent-wire";
import {
  type ArchivedActivity,
  agentGraceEnd,
  agentPullRequestOf,
  archivedActivityOf,
  type ContinuedBy,
  listedAgentOf,
} from "@repo/features/task-list-live";
import type { ListedPullRequest } from "@repo/features/task-wire";
import { heldOrder, mergedInOrder } from "./held-order.js";
import type { AgentRow } from "./task-list-rows.js";

interface HeldAgent {
  readonly row: AgentRow;
  listed: ListedAgent | undefined;
  readonly pullRequest: ListedPullRequest | undefined;
}

export interface ArchivedAgents {
  readonly drawn: (keys: readonly string[], rowOf: (key: string) => AgentRow | undefined) => void;
  readonly continued: (agentIds: Iterable<string>) => void;
  readonly taskAgents: () => readonly ListedAgent[];
  readonly agentPullRequests: () => readonly ListedPullRequest[];
  readonly activityOf: (taskId: string) => ArchivedActivity | undefined;
  readonly activityMoved: () => number;
}

export function heldApart(row: AgentRow): boolean {
  return row.archivedAt !== null && agentGraceEnd(row) === undefined;
}

function firstStarted(
  a: { readonly id: string; readonly createdAt: number },
  b: { readonly id: string; readonly createdAt: number },
): number {
  if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;

  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function heldFirstStarted(one: HeldAgent, other: HeldAgent): number {
  return firstStarted(one.row, other.row);
}

export function mergedByStart<Value extends { readonly id: string; readonly createdAt: number }>(
  live: readonly Value[],
  apart: readonly Value[],
): readonly Value[] {
  return mergedInOrder(live, apart, firstStarted);
}

export function archivedAgents(
  continuedOf: (agentId: string) => ContinuedBy | undefined,
): ArchivedAgents {
  const held = heldOrder(heldFirstStarted);
  const ofTask = new Map<string, Set<string>>();
  const activities = new Map<string, ArchivedActivity>();
  let activityMoved = 0;
  let listed: readonly ListedAgent[] | undefined;
  let pullRequests: readonly ListedPullRequest[] | undefined;

  const moveTask = (id: string, was: string | null | undefined, taskId: string | null) => {
    if (was === taskId) return [];

    if (was !== undefined && was !== null) {
      const agents = ofTask.get(was);
      agents?.delete(id);

      if (agents?.size === 0) ofTask.delete(was);
    }

    if (taskId !== null) ofTask.set(taskId, (ofTask.get(taskId) ?? new Set()).add(id));

    return [was, taskId].flatMap((each) => (each === undefined || each === null ? [] : [each]));
  };

  const activityDrawn = (taskId: string) => {
    const now = archivedActivityOf(
      [...(ofTask.get(taskId) ?? [])].flatMap((id) => {
        const row = held.get(id)?.row;

        return row === undefined ? [] : [row];
      }),
    );

    const was = activities.get(taskId);

    if (now?.activityAt === was?.activityAt && now?.latestStart === was?.latestStart) return;
    activityMoved += 1;

    if (now === undefined) activities.delete(taskId);
    else activities.set(taskId, now);
  };

  const drawn = (keys: readonly string[], rowOf: (key: string) => AgentRow | undefined) => {
    const tasks = new Set<string>();

    for (const key of keys) {
      const drawnRow = rowOf(key);
      const row = drawnRow !== undefined && heldApart(drawnRow) ? drawnRow : undefined;
      const was = held.get(key);

      if (row === was?.row) continue;

      for (const taskId of moveTask(key, was?.row.taskId, row?.taskId ?? null)) tasks.add(taskId);

      if (row?.taskId != null) tasks.add(row.taskId);

      const now =
        row === undefined
          ? undefined
          : {
              row,
              listed: listedAgentOf(row, false, continuedOf(row.id)),
              pullRequest: agentPullRequestOf(row),
            };

      if (now === undefined) held.delete(key);
      else held.set(key, now);
      listed = undefined;

      if (was?.pullRequest !== undefined || now?.pullRequest !== undefined) {
        pullRequests = undefined;
      }
    }

    for (const taskId of tasks) activityDrawn(taskId);
  };

  const continued = (agentIds: Iterable<string>) => {
    for (const id of agentIds) {
      const agent = held.get(id);

      if (agent === undefined) continue;
      agent.listed = undefined;
      listed = undefined;
    }
  };

  const listedOf = (agent: HeldAgent): ListedAgent =>
    (agent.listed ??= listedAgentOf(agent.row, false, continuedOf(agent.row.id)));

  const taskAgents = (): readonly ListedAgent[] => {
    listed ??= held.entries().map(listedOf);

    return listed;
  };

  const agentPullRequests = (): readonly ListedPullRequest[] => {
    if (pullRequests !== undefined) return pullRequests;
    const each: ListedPullRequest[] = [];

    for (const { pullRequest } of held.entries()) {
      if (pullRequest !== undefined) each.push(pullRequest);
    }

    pullRequests = each;

    return each;
  };

  return {
    drawn,
    continued,
    taskAgents,
    agentPullRequests,
    activityOf: (taskId) => activities.get(taskId),
    activityMoved: () => activityMoved,
  };
}
