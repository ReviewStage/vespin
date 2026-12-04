import type { ListedAgent } from "@repo/features/agent-wire";
import {
  agentGraceEnd,
  agentPullRequestOf,
  taskAgentsOfLiveRows,
  taskListOfLiveRows,
  taskPullRequestsOfLiveRows,
} from "@repo/features/task-list-live";
import type { ListedPullRequest, TaskPullRequests, TaskSummary } from "@repo/features/task-wire";
import {
  type EntityPool,
  ROW_GONE,
  type RowCollection,
  rowOf,
  type StandingRows,
} from "@repo/sync";
import { AGENT, PLAN, type TaskListKinds } from "./task-list-collections.js";
import type { AgentRow, PlanRow } from "./task-list-rows.js";

export type { StandingRows } from "@repo/sync";

export type { AgentRow, PlanRow } from "./task-list-rows.js";

export interface TaskListRowsSource {
  readonly stored: boolean;
  readonly plans: () => StandingRows<PlanRow> | undefined;
  readonly agents: () => StandingRows<AgentRow> | undefined;
  readonly coldPlans: () => RowCollection<PlanRow, string> | undefined;
  readonly coldAgents: () => RowCollection<AgentRow, string> | undefined;
  readonly watch: (heard: () => void) => () => void;
}

export function taskListRowsSource(pool: EntityPool, kinds: TaskListKinds): TaskListRowsSource {
  return {
    stored: kinds.stored,
    plans: () => pool.standing(kinds.plan),
    agents: () => pool.standing(kinds.agent),
    coldPlans: () => (kinds.stored ? pool.standing(PLAN)?.collection : undefined),
    coldAgents: () => (kinds.stored ? pool.standing(AGENT)?.collection : undefined),
    watch: pool.watch,
  };
}

export function keptRowsMerged<Row extends { readonly id: string }>(
  kept: readonly Row[],
  drawn: readonly Row[],
  pending: ReadonlyMap<string, Row | typeof ROW_GONE>,
  cold: readonly Row[],
): readonly Row[] {
  const shown = [...kept.filter((row) => !pending.has(row.id)), ...drawn];
  const held = new Set([...shown.map((row) => row.id), ...pending.keys()]);

  return [...shown, ...cold.filter((row) => !held.has(row.id))].map((row) => rowOf<Row, Row>(row));
}

export function heldRowOf<Row extends object>(
  standing: StandingRows<Row> | undefined,
  cold: RowCollection<Row, string> | undefined,
  key: string,
): Row | undefined {
  const drawn = standing?.pending.get(key);

  if (drawn === ROW_GONE) return undefined;

  if (drawn !== undefined) return drawn;
  const held = standing?.collection.get(key) ?? cold?.get(key);

  return held === undefined ? undefined : rowOf<Row, Row>(held);
}

function pastGrace(row: AgentRow, now: number): boolean {
  const end = agentGraceEnd(row);

  return end !== undefined && now >= end;
}

export function graceEdge(agents: readonly AgentRow[], now: number): number | undefined {
  let edge: number | undefined;

  for (const row of agents) {
    const end = agentGraceEnd(row);

    if (end !== undefined && end > now) edge = edge === undefined ? end : Math.min(edge, end);
  }

  return edge;
}

function sameRows(one: readonly object[], other: readonly object[]): boolean {
  return one.length === other.length && one.every((row, at) => row === other[at]);
}

function sameGraces(one: readonly boolean[], other: readonly boolean[]): boolean {
  return one.length === other.length && one.every((graced, at) => graced === other[at]);
}

interface Drawn<Value> {
  readonly from: readonly object[];
  readonly graces: readonly boolean[];
  readonly value: Value;
}

function groupedBy<Row>(
  rows: readonly Row[],
  keyOf: (row: Row) => string | null | undefined,
): ReadonlyMap<string, readonly Row[]> {
  const groups = new Map<string, Row[]>();

  for (const row of rows) {
    const key = keyOf(row);

    if (key === null || key === undefined) continue;
    const group = groups.get(key);

    if (group === undefined) groups.set(key, [row]);
    else group.push(row);
  }

  return groups;
}

export function taskSummariesKeeper(): (
  plans: readonly PlanRow[],
  agents: readonly AgentRow[],
  now: number,
) => readonly TaskSummary[] {
  let held = new Map<string, Drawn<TaskSummary>>();

  return (plans, agents, now) => {
    const byTask = groupedBy(agents, (row) => row.taskId);
    const next = new Map<string, Drawn<TaskSummary>>();

    const summaries = plans
      .toSorted((one, other) => other.createdAt - one.createdAt || (one.id < other.id ? 1 : -1))
      .map((plan) => {
        const theirs = byTask.get(plan.id) ?? [];
        const from = [plan, ...theirs];
        const graces = theirs.map((row) => pastGrace(row, now));
        const was = held.get(plan.id);

        const drawn =
          was !== undefined && sameRows(was.from, from) && sameGraces(was.graces, graces)
            ? was
            : { from, graces, value: summaryOf(plan, theirs, now) };

        next.set(plan.id, drawn);

        return drawn.value;
      });

    held = next;

    return summaries;
  };
}

function summaryOf(plan: PlanRow, agents: readonly AgentRow[], now: number): TaskSummary {
  const [summary] = taskListOfLiveRows({ tasks: [plan], agents: [...agents] }, now).tasks;

  if (summary === undefined) throw new Error("A plan drew no summary.");

  return summary;
}

export function listedAgentsKeeper(): (
  agents: readonly AgentRow[],
  continuing: readonly AgentRow[],
  now: number,
) => readonly ListedAgent[] {
  let held = new Map<string, Drawn<ListedAgent>>();

  return (agents, continuing, now) => {
    const from = groupedBy(continuing, (row) => row.startedFrom?.agentId);
    const next = new Map<string, Drawn<ListedAgent>>();

    const listed = agents
      .toSorted((one, other) => one.createdAt - other.createdAt || (one.id < other.id ? -1 : 1))
      .map((agent) => {
        const continued = from.get(agent.id) ?? [];
        const rows = [agent, ...continued];
        const graces = [pastGrace(agent, now)];
        const was = held.get(agent.id);

        const drawn =
          was !== undefined && sameRows(was.from, rows) && sameGraces(was.graces, graces)
            ? was
            : { from: rows, graces, value: listedAgentAt(agent, continued, now) };

        next.set(agent.id, drawn);

        return drawn.value;
      });

    held = next;

    return listed;
  };
}

function listedAgentAt(agent: AgentRow, continued: readonly AgentRow[], now: number): ListedAgent {
  const listed = taskAgentsOfLiveRows({ tasks: [], agents: [agent, ...continued] }, now).find(
    (each) => each.id === agent.id,
  );

  if (listed === undefined) throw new Error("An agent drew no listing.");

  return listed;
}

export function listedAgentNow(agent: AgentRow, now: number): ListedAgent {
  return listedAgentAt(agent, [], now);
}

export function taskPullRequestsOfAgents(agents: readonly AgentRow[]): readonly TaskPullRequests[] {
  return taskPullRequestsOfLiveRows({ tasks: [], agents: [...agents] });
}

export function agentPullRequestsOfAgents(
  agents: readonly AgentRow[],
): readonly ListedPullRequest[] {
  return agents.flatMap((row) => {
    const pullRequest = agentPullRequestOf(row);

    return pullRequest === undefined ? [] : [pullRequest];
  });
}
