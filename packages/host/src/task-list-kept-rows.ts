/**
 * task-list-kept-rows.ts -- the task list as a screen reads it where its plans and agents are kept on disk: the pool's kept kinds, the rows a member's writes draw over them, the tasks read outside the list, merged, and drawn into the list's own summaries at window size.
 *
 * Where the platform keeps the task list's plans and agents on disk
 * (`taskListKinds`), the host draws no list: a screen reads the window it
 * shows (`task-list-windows.ts`) through live queries over the kinds'
 * collections, which load from the account's database only what each
 * window's filter finds there. A write a member asks stands over the rows in
 * the pool, never in the collection (`entity-pool.ts`), so the same window is
 * read over the rows the writes standing draw (`StandingRows.drawn`), and a
 * key a write stands over is taken from there; a task read outside the list
 * stands in memory alone, in the plain kinds (`PLAN`, `AGENT`), and is shown
 * where the kept kinds answer no row of its key, as the Inbox's outside
 * threads are (`inbox-rows.ts`).
 *
 * The rows a window holds are drawn into the summaries the list's readers
 * draw (`TaskSummary`, `ListedAgent`, and their pull requests) by the list's
 * own derivations at one instant (`@repo/features/task-list-live`), each
 * plan with its agents and each agent with those started from it, so a row
 * reads as the host's drawing read it. Each is drawn again only where its
 * rows, or whether an agent's starting grace has ended, moved, and is
 * otherwise the very object drawn before, so a list's rows that did not move
 * stay put; the nearest grace still to end (`graceEdge`) is when a screen
 * draws again, as the host armed its clock for it.
 */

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

/** The task list's kept kinds as the screens read them, and the moving of them. */
export interface TaskListRowsSource {
  /** Whether the plans and agents are kept on disk, so a screen reads them here rather than from the client's copy of the list. */
  readonly stored: boolean;
  /** The plans' kept collection and the rows the writes standing over it draw; none before anything stood on the kind. */
  readonly plans: () => StandingRows<PlanRow> | undefined;
  readonly agents: () => StandingRows<AgentRow> | undefined;
  /** The tasks read outside the list and their agents, held in memory; none before any was read. */
  readonly coldPlans: () => RowCollection<PlanRow, string> | undefined;
  readonly coldAgents: () => RowCollection<AgentRow, string> | undefined;
  /** Hears each moving of a kind's collection, of the writes standing over it, or of a row they draw; answers how to stop hearing. */
  readonly watch: (heard: () => void) => () => void;
}

/** The task list's kept kinds over `pool`, as `kinds` names them. */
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

/**
 * The rows a window shows, each read out without TanStack's own fields:
 * those the kept collection's query found, but for every key a write stands
 * over (`pending`), shown as the query over the rows the writes draw found
 * it (`drawn`), or not at all where it no longer matches or the writes took
 * it away; and the tasks read outside the list (`cold`) whose key neither
 * holds.
 */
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

/**
 * The row `key` names among those held in memory now: as the writes standing
 * draw it, as kept, or as read outside the list, in that order; none where a
 * write took it away, or none holds it.
 */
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

/** Whether `row`'s starting grace has ended by `now`, which its status reads. */
function pastGrace(row: AgentRow, now: number): boolean {
  const end = agentGraceEnd(row);

  return end !== undefined && now >= end;
}

/** The nearest instant after `now` an agent of `agents` comes past its starting grace, which a screen draws again at; none where none waits on one. */
export function graceEdge(agents: readonly AgentRow[], now: number): number | undefined {
  let edge: number | undefined;

  for (const row of agents) {
    const end = agentGraceEnd(row);

    if (end !== undefined && end > now) edge = edge === undefined ? end : Math.min(edge, end);
  }

  return edge;
}

/** Whether `one` and `other` hold the very same rows, in order. */
function sameRows(one: readonly object[], other: readonly object[]): boolean {
  return one.length === other.length && one.every((row, at) => row === other[at]);
}

/** Whether `one` and `other` read each agent past its grace alike. */
function sameGraces(one: readonly boolean[], other: readonly boolean[]): boolean {
  return one.length === other.length && one.every((graced, at) => graced === other[at]);
}

/** One row drawn, and what it was drawn from. */
interface Drawn<Value> {
  readonly from: readonly object[];
  readonly graces: readonly boolean[];
  readonly value: Value;
}

/** The rows of `rows` grouped by `keyOf`, each group in the order the rows came; a row whose key is none is left out. */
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

/**
 * A keeper of one window's summaries of its plans: each plan with every
 * agent on it, the archived among them, drawn as the list draws it at `now`
 * (`taskListOfLiveRows`), newest started first, a plan whose row, agents,
 * and graces did not move drawn as the very summary drawn before.
 */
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

/** `plan` with its agents as the list draws it at `now`. */
function summaryOf(plan: PlanRow, agents: readonly AgentRow[], now: number): TaskSummary {
  const [summary] = taskListOfLiveRows({ tasks: [plan], agents: [...agents] }, now).tasks;

  if (summary === undefined) throw new Error("A plan drew no summary.");

  return summary;
}

/**
 * A keeper of one window's agents as the list draws them at `now`
 * (`taskAgentsOfLiveRows`), first started first, each with the agents of
 * `continuing` started from it, an agent whose row, continuations, and
 * grace did not move drawn as the very agent drawn before.
 */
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

/** `agent` as the list draws it at `now`, with the agents of `continued` started from it. */
function listedAgentAt(agent: AgentRow, continued: readonly AgentRow[], now: number): ListedAgent {
  const listed = taskAgentsOfLiveRows({ tasks: [], agents: [agent, ...continued] }, now).find(
    (each) => each.id === agent.id,
  );

  if (listed === undefined) throw new Error("An agent drew no listing.");

  return listed;
}

/** `agent` as the list draws it at `now`, with no agent started from it named. */
export function listedAgentNow(agent: AgentRow, now: number): ListedAgent {
  return listedAgentAt(agent, [], now);
}

/** The pull requests of each task `agents` stand on that opened any, as the list draws them. */
export function taskPullRequestsOfAgents(agents: readonly AgentRow[]): readonly TaskPullRequests[] {
  return taskPullRequestsOfLiveRows({ tasks: [], agents: [...agents] });
}

/** The pull request of each agent of `agents` whose row keeps one, as the list draws it. */
export function agentPullRequestsOfAgents(
  agents: readonly AgentRow[],
): readonly ListedPullRequest[] {
  return agents.flatMap((row) => {
    const pullRequest = agentPullRequestOf(row);

    return pullRequest === undefined ? [] : [pullRequest];
  });
}
