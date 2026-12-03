import type { AgentPullRequest, AgentStatus, ListedAgent } from "@repo/features/agent-wire";
import { agentGlyphState, GLYPH_STATE } from "@repo/features/glyph-state";
import type { ManagerFace } from "@repo/features/manager-face";
import { pullRequestsOfRow, TASK_LIVE_WINDOW_MILLIS } from "@repo/features/task-list-live";
import type {
  ListedPullRequest,
  TaskPullRequestLine,
  TaskPullRequests,
  TaskStatus,
  TaskSummary,
} from "@repo/features/task-wire";
import { type ReadWindow, WINDOW_READ, windowRows } from "@repo/host/read-window";
import {
  type AgentRow,
  agentPullRequestsOfAgents,
  graceEdge,
  heldRowOf,
  keptRowsMerged,
  listedAgentNow,
  listedAgentsKeeper,
  type PlanRow,
  type StandingRows,
  type TaskListRowsSource,
  taskPullRequestsOfAgents,
  taskSummariesKeeper,
} from "@repo/host/task-list-kept-rows";
import {
  AGENT_WINDOW,
  type AgentWindow,
  agentRowWindowWhere,
  agentWindowWhere,
  continuingWhere,
  planWindowWhere,
  TASK_WINDOW,
  type TaskWindow,
  taskWindowWhere,
} from "@repo/host/task-list-windows";
import { type IR, inArray, type Ref } from "@tanstack/react-db";
import { useCallback, useEffect, useMemo, useReducer, useState } from "react";
import {
  useTaskListCollections,
  useTaskListHoldsAny,
  useTaskListRow,
  useTaskListRowsOf,
  useTaskListRowsSource,
} from "../host/host-provider.js";
import { useWindow } from "../host/use-window.js";

const NO_IDS: readonly string[] = [];

const NO_ROWS: readonly never[] = [];

const NONE_PENDING: ReadonlyMap<string, never> = new Map<string, never>();

const READING = { status: WINDOW_READ.READING } as const;

function useIdsOf(rows: readonly { readonly id: string }[]): readonly string[] {
  const [held, hold] = useState<readonly string[]>(NO_IDS);
  const ids = rows.map(({ id }) => id);
  const same = ids.length === held.length && ids.every((id, at) => id === held[at]);

  if (!same) hold(ids);

  return same ? held : ids;
}

function useStanding<Row extends object>(
  source: TaskListRowsSource,
  read: () => StandingRows<Row> | undefined,
): StandingRows<Row> | undefined {
  const [moves, moved] = useReducer((count: number) => count + 1, 0);

  useEffect(() => {
    if (!source.stored) return undefined;
    const stop = source.watch(moved);
    moved();

    return stop;
  }, [source]);

  return useMemo(() => (moves >= 0 && source.stored ? read() : undefined), [source, read, moves]);
}

function useGraceNow(agents: readonly AgentRow[]): number {
  const [now, setNow] = useState(() => Date.now());
  const edge = useMemo(() => graceEdge(agents, now), [agents, now]);

  useEffect(() => {
    if (edge === undefined) return undefined;
    const timer = setTimeout(() => setNow(Date.now()), Math.max(0, edge - Date.now()));

    return () => clearTimeout(timer);
  }, [edge]);

  return now;
}

function useKeptPlans(
  where: ((plan: Ref<PlanRow>) => IR.BasicExpression<boolean>) | undefined,
): ReadWindow<PlanRow> {
  const source = useTaskListRowsSource();
  const standing = useStanding(source, source.plans);
  const cold = standing === undefined ? undefined : source.coldPlans();
  const asked = where !== undefined && standing !== undefined;

  const kept = useWindow((q) =>
    asked ? q.from({ plan: standing.collection }).where(({ plan }) => where(plan)) : undefined,
  );

  const drawn = windowRows(
    useWindow((q) =>
      asked ? q.from({ plan: standing.drawn }).where(({ plan }) => where(plan)) : undefined,
    ),
  );

  const coldRows = windowRows(
    useWindow((q) =>
      where !== undefined && cold !== undefined
        ? q.from({ plan: cold }).where(({ plan }) => where(plan))
        : undefined,
    ),
  );

  const pending = standing?.pending ?? NONE_PENDING;

  return useMemo(
    () =>
      kept.status === WINDOW_READ.ROWS
        ? { ...kept, rows: keptRowsMerged(kept.rows, drawn, pending, coldRows) }
        : kept,
    [kept, drawn, pending, coldRows],
  );
}

function useKeptAgents(
  where: ((agent: Ref<AgentRow>) => IR.BasicExpression<boolean>) | undefined,
): ReadWindow<AgentRow> {
  const source = useTaskListRowsSource();
  const standing = useStanding(source, source.agents);
  const cold = standing === undefined ? undefined : source.coldAgents();
  const asked = where !== undefined && standing !== undefined;

  const kept = useWindow((q) =>
    asked ? q.from({ agent: standing.collection }).where(({ agent }) => where(agent)) : undefined,
  );

  const drawn = windowRows(
    useWindow((q) =>
      asked ? q.from({ agent: standing.drawn }).where(({ agent }) => where(agent)) : undefined,
    ),
  );

  const coldRows = windowRows(
    useWindow((q) =>
      where !== undefined && cold !== undefined
        ? q.from({ agent: cold }).where(({ agent }) => where(agent))
        : undefined,
    ),
  );

  const pending = standing?.pending ?? NONE_PENDING;

  return useMemo(
    () =>
      kept.status === WINDOW_READ.ROWS
        ? { ...kept, rows: keptRowsMerged(kept.rows, drawn, pending, coldRows) }
        : kept,
    [kept, drawn, pending, coldRows],
  );
}

function windowOf<Value>(
  drawn: readonly Value[],
  reads: readonly ReadWindow<unknown>[],
): ReadWindow<Value> {
  if (reads.some((read) => read.status === WINDOW_READ.FAILED)) {
    return { status: WINDOW_READ.FAILED };
  }

  if (reads.some((read) => read.status === WINDOW_READ.READING)) return READING;

  return {
    status: WINDOW_READ.ROWS,
    rows: drawn,
    settled: reads.every((read) => read.status === WINDOW_READ.ROWS && read.settled),
  };
}

function useKeptTasks(
  where: ((plan: Ref<PlanRow>) => IR.BasicExpression<boolean>) | undefined,
): ReadWindow<TaskSummary> {
  const plans = useKeptPlans(where);
  const planRows = windowRows(plans);
  const taskIds = useIdsOf(planRows);

  const agents = useKeptAgents(
    taskIds.length === 0
      ? undefined
      : (agent) =>
          agentRowWindowWhere(agent, { kind: AGENT_WINDOW.ON_TASKS, taskIds, archived: true }),
  );

  const agentRows = windowRows(agents);
  const now = useGraceNow(agentRows);
  const [keep] = useState(taskSummariesKeeper);
  const summaries = useMemo(() => keep(planRows, agentRows, now), [keep, planRows, agentRows, now]);

  return useMemo(
    () =>
      where === undefined
        ? READING
        : windowOf(summaries, taskIds.length === 0 ? [plans] : [plans, agents]),
    [where, summaries, plans, agents, taskIds.length],
  );
}

function useKeptListedAgents(
  where: ((agent: Ref<AgentRow>) => IR.BasicExpression<boolean>) | undefined,
  continued: boolean,
): ReadWindow<ListedAgent> {
  const agents = useKeptAgents(where);
  const agentRows = windowRows(agents);
  const agentIds = useIdsOf(agentRows);

  const continuing = windowRows(
    useKeptAgents(
      continued && agentIds.length > 0 ? (agent) => continuingWhere(agent, agentIds) : undefined,
    ),
  );

  const now = useGraceNow(agentRows);
  const [keep] = useState(listedAgentsKeeper);

  const listed = useMemo(
    () => keep(agentRows, continuing, now),
    [keep, agentRows, continuing, now],
  );

  return useMemo(
    () => (where === undefined ? READING : windowOf(listed, [agents])),
    [where, listed, agents],
  );
}

function useCopiedTasks(window: TaskWindow | undefined): ReadWindow<TaskSummary> {
  const { tasks } = useTaskListCollections();

  return useWindow((q) =>
    window === undefined
      ? undefined
      : q
          .from({ task: tasks })
          .where(({ task }) => taskWindowWhere(task, window))
          .orderBy(({ task }) => task.createdAt, "desc")
          .orderBy(({ task }) => task.id, { direction: "desc", stringSort: "lexical" }),
  );
}

function useCopiedAgents(window: AgentWindow | undefined): ReadWindow<ListedAgent> {
  const { agents } = useTaskListCollections();

  return useWindow((q) =>
    window === undefined
      ? undefined
      : q
          .from({ agent: agents })
          .where(({ agent }) => agentWindowWhere(agent, window))
          .orderBy(({ agent }) => agent.createdAt)
          .orderBy(({ agent }) => agent.id, { stringSort: "lexical" }),
  );
}

export function useTaskWindowRead(window: TaskWindow | undefined): ReadWindow<TaskSummary> {
  const { stored } = useTaskListRowsSource();
  const copied = useCopiedTasks(stored ? undefined : window);

  const kept = useKeptTasks(
    stored && window !== undefined ? (plan) => planWindowWhere(plan, window) : undefined,
  );

  return stored ? kept : copied;
}

export function useTaskWindow(window: TaskWindow | undefined): readonly TaskSummary[] {
  return windowRows(useTaskWindowRead(window));
}

export function useAgentWindowRead(window: AgentWindow | undefined): ReadWindow<ListedAgent> {
  const { stored } = useTaskListRowsSource();
  const copied = useCopiedAgents(stored ? undefined : window);

  const kept = useKeptListedAgents(
    stored && window !== undefined ? (agent) => agentRowWindowWhere(agent, window) : undefined,
    false,
  );

  return stored ? kept : copied;
}

export function useAgentWindow(window: AgentWindow | undefined): readonly ListedAgent[] {
  return windowRows(useAgentWindowRead(window));
}

export function useTaskRow(taskId: string | undefined): TaskSummary | undefined {
  const { stored } = useTaskListRowsSource();
  const { tasks } = useTaskListCollections();
  const copied = useTaskListRow(tasks, stored ? undefined : taskId);

  const kept = useKeptTasks(
    stored && taskId !== undefined
      ? (plan) => planWindowWhere(plan, { kind: TASK_WINDOW.IDS, ids: [taskId] })
      : undefined,
  );

  return stored ? windowRows(kept)[0] : copied;
}

export function useAgentRow(agentId: string | undefined): ListedAgent | undefined {
  const { stored } = useTaskListRowsSource();
  const { agents } = useTaskListCollections();
  const copied = useTaskListRow(agents, stored ? undefined : agentId);

  const kept = useKeptListedAgents(
    stored && agentId !== undefined
      ? (agent) => agentRowWindowWhere(agent, { kind: AGENT_WINDOW.IDS, ids: [agentId] })
      : undefined,
    true,
  );

  return stored ? windowRows(kept)[0] : copied;
}

function inKeyOrder<Row extends { readonly id: string }>(
  rows: readonly Row[],
  keys: readonly string[],
): readonly Row[] {
  const byId = new Map(rows.map((row) => [row.id, row]));

  return keys.flatMap((key) => {
    const row = byId.get(key);

    return row === undefined ? [] : [row];
  });
}

export function useTaskRowsOf(taskIds: readonly string[]): readonly TaskSummary[] {
  const { stored } = useTaskListRowsSource();
  const { tasks } = useTaskListCollections();
  const copied = useTaskListRowsOf(tasks, stored ? NO_IDS : taskIds);

  const kept = windowRows(
    useKeptTasks(
      stored && taskIds.length > 0
        ? (plan) => planWindowWhere(plan, { kind: TASK_WINDOW.IDS, ids: taskIds })
        : undefined,
    ),
  );

  const ordered = useMemo(() => inKeyOrder(kept, taskIds), [kept, taskIds]);

  return stored ? ordered : copied;
}

export function useAgentRowsOf(agentIds: readonly string[]): readonly ListedAgent[] {
  const { stored } = useTaskListRowsSource();
  const { agents } = useTaskListCollections();
  const copied = useTaskListRowsOf(agents, stored ? NO_IDS : agentIds);

  const kept = windowRows(
    useKeptListedAgents(
      stored && agentIds.length > 0
        ? (agent) => agentRowWindowWhere(agent, { kind: AGENT_WINDOW.IDS, ids: agentIds })
        : undefined,
      false,
    ),
  );

  const ordered = useMemo(() => inKeyOrder(kept, agentIds), [kept, agentIds]);

  return stored ? ordered : copied;
}

export function useRecentTasksRead(reading = true): ReadWindow<TaskSummary> {
  const [since] = useState(() => Date.now() - TASK_LIVE_WINDOW_MILLIS);

  return useTaskWindowRead(reading ? { kind: TASK_WINDOW.RECENT, since } : undefined);
}

export function useRecentTasks(reading = true): readonly TaskSummary[] {
  return windowRows(useRecentTasksRead(reading));
}

function useKeptAgentRows(window: AgentWindow | undefined): readonly AgentRow[] {
  return windowRows(
    useKeptAgents(window === undefined ? undefined : (agent) => agentRowWindowWhere(agent, window)),
  );
}

export function useTaskPullRequestsOf(taskIds: readonly string[]): readonly TaskPullRequests[] {
  const { stored } = useTaskListRowsSource();
  const { taskPullRequests } = useTaskListCollections();
  const ids = taskIds.length === 0 ? NO_IDS : taskIds;

  const copied = windowRows(
    useWindow((q) =>
      stored || ids.length === 0
        ? undefined
        : q
            .from({ listed: taskPullRequests })
            .where(({ listed }) => inArray(listed.taskId, [...ids])),
    ),
  );

  const agents = useKeptAgentRows(
    stored && ids.length > 0
      ? { kind: AGENT_WINDOW.ON_TASKS, taskIds: ids, archived: true }
      : undefined,
  );

  const kept = useMemo(
    () => (stored ? taskPullRequestsOfAgents(agents) : NO_ROWS),
    [stored, agents],
  );

  return stored ? kept : copied;
}

export function useAgentPullRequestsOf(agentIds: readonly string[]): readonly ListedPullRequest[] {
  const { stored } = useTaskListRowsSource();
  const { agentPullRequests } = useTaskListCollections();
  const ids = agentIds.length === 0 ? NO_IDS : agentIds;

  const copied = windowRows(
    useWindow((q) =>
      stored || ids.length === 0
        ? undefined
        : q
            .from({ listed: agentPullRequests })
            .where(({ listed }) => inArray(listed.agentId, [...ids])),
    ),
  );

  const agents = useKeptAgentRows(
    stored && ids.length > 0 ? { kind: AGENT_WINDOW.IDS, ids } : undefined,
  );

  const kept = useMemo(
    () => (stored ? agentPullRequestsOfAgents(agents) : NO_ROWS),
    [stored, agents],
  );

  return stored ? kept : copied;
}

export function useAgentPullRequestsOnTasks(
  taskIds: readonly string[],
): readonly ListedPullRequest[] {
  const { stored } = useTaskListRowsSource();
  const { agentPullRequests } = useTaskListCollections();
  const ids = taskIds.length === 0 ? NO_IDS : taskIds;

  const copied = windowRows(
    useWindow((q) =>
      stored || ids.length === 0
        ? undefined
        : q
            .from({ listed: agentPullRequests })
            .where(({ listed }) => inArray(listed.taskId, [...ids])),
    ),
  );

  const agents = useKeptAgentRows(
    stored && ids.length > 0
      ? { kind: AGENT_WINDOW.ON_TASKS, taskIds: ids, archived: true }
      : undefined,
  );

  const kept = useMemo(
    () => (stored ? agentPullRequestsOfAgents(agents) : NO_ROWS),
    [stored, agents],
  );

  return stored ? kept : copied;
}

export function useTaskPullRequestsRow(taskId: string | undefined): TaskPullRequests | undefined {
  return useTaskPullRequestsOf(taskId === undefined ? NO_IDS : [taskId]).find(
    (listed) => listed.taskId === taskId,
  );
}

/**
 * Every pull request a task's agents opened, archived agents' among them,
 * as their rows hold each whole, its files changed among it: each agent's
 * every one where the rows are kept on disk; else the one each agent's row
 * marks, then the task's list of the rest, which leaves archived agents'
 * out and holds no files, so a lookup finds the whole record first. Each
 * is held to the task asked for, since a read moving to another task holds
 * over the last task's rows until the new one answers.
 */
export function useTaskAgentPullRequests(
  taskId: string | undefined,
): readonly (AgentPullRequest | TaskPullRequestLine)[] {
  const { stored } = useTaskListRowsSource();
  const named = stored || taskId === undefined ? NO_IDS : [taskId];
  const marked = useAgentPullRequestsOnTasks(named);
  const listed = useTaskPullRequestsRow(stored ? undefined : taskId)?.pullRequests ?? NO_ROWS;

  const agents = useKeptAgentRows(
    stored && taskId !== undefined
      ? { kind: AGENT_WINDOW.ON_TASKS, taskIds: [taskId], archived: true }
      : undefined,
  );

  return useMemo(() => {
    if (taskId === undefined) return NO_ROWS;

    if (stored) return agents.filter((agent) => agent.taskId === taskId).flatMap(pullRequestsOfRow);

    const own = marked.filter((each) => each.taskId === taskId).map((each) => each.pullRequest);

    return [...own, ...listed];
  }, [taskId, stored, agents, marked, listed]);
}

export function useAgentPullRequestRow(agentId: string | undefined): ListedPullRequest | undefined {
  return useAgentPullRequestsOf(agentId === undefined ? NO_IDS : [agentId]).find(
    (listed) => listed.agentId === agentId,
  );
}

export function useAgentPullRequestLines(agentId: string | undefined): readonly AgentPullRequest[] {
  const { stored } = useTaskListRowsSource();
  const named = agentId === undefined || agentId === "" ? undefined : agentId;
  const marked = useAgentPullRequestRow(stored ? undefined : named);

  const agents = useKeptAgentRows(
    stored && named !== undefined ? { kind: AGENT_WINDOW.IDS, ids: [named] } : undefined,
  );

  return useMemo(() => {
    if (stored) return agents.flatMap(pullRequestsOfRow);

    return marked === undefined ? NO_ROWS : [marked.pullRequest];
  }, [stored, agents, marked]);
}

export function useTaskListHoldsAnyTask(): boolean {
  const source = useTaskListRowsSource();
  const { tasks } = useTaskListCollections();
  const copied = useTaskListHoldsAny(tasks);
  const standing = useStanding(source, source.plans);

  return source.stored ? (standing?.collection.size ?? 0) > 0 : copied;
}

export interface TaskListMarks {
  readonly taskStatus: (taskId: string) => TaskStatus | undefined;
  readonly agent: (agentId: string) => ListedAgent | undefined;
}

function sameFace(one: ManagerFace | undefined, other: ManagerFace | undefined): boolean {
  return (
    one?.character === other?.character &&
    one?.color === other?.color &&
    one?.emoji === other?.emoji
  );
}

function isWorking(status: AgentStatus): boolean {
  return agentGlyphState(status) === GLYPH_STATE.WORKING;
}

function sameAgentMark(one: ListedAgent, other: ListedAgent): boolean {
  return (
    one.model === other.model &&
    sameFace(one.face, other.face) &&
    isWorking(one.status) === isWorking(other.status)
  );
}

interface MarkChange<Row> {
  readonly type: string;
  readonly value: Row;
  readonly previousValue?: Row | undefined;
}

function useMarkMoves<Row extends object>(
  collections: readonly (
    | {
        readonly subscribeChanges: (
          heard: (changes: readonly MarkChange<Row>[]) => void,
          options: { readonly includeInitialState: boolean },
        ) => {
          readonly unsubscribe: () => void;
        };
      }
    | undefined
  )[],
  moved: (change: MarkChange<Row>) => boolean,
): number {
  const [moves, move] = useReducer((count: number) => count + 1, 0);

  useEffect(() => {
    const subscriptions = collections.flatMap((collection) =>
      collection === undefined
        ? []
        : [
            collection.subscribeChanges(
              (changes) => {
                if (changes.some(moved)) move();
              },
              { includeInitialState: false },
            ),
          ],
    );

    return () => {
      for (const subscription of subscriptions) subscription.unsubscribe();
    };
  }, collections);

  return moves;
}

function taskMarkMoved(change: MarkChange<{ readonly status?: TaskStatus | undefined }>): boolean {
  return (
    change.type !== "update" ||
    change.previousValue === undefined ||
    change.previousValue.status !== change.value.status
  );
}

function listedAgentMarkMoved(change: MarkChange<ListedAgent>): boolean {
  return (
    change.type !== "update" ||
    change.previousValue === undefined ||
    !sameAgentMark(change.previousValue, change.value)
  );
}

function agentRowMarkMoved(change: MarkChange<AgentRow>): boolean {
  if (change.type !== "update" || change.previousValue === undefined) return true;
  const now = Date.now();

  return !sameAgentMark(
    listedAgentNow(change.previousValue, now),
    listedAgentNow(change.value, now),
  );
}

export function useTaskListMarks(): TaskListMarks {
  const source = useTaskListRowsSource();
  const { tasks, agents } = useTaskListCollections();
  const plans = useStanding(source, source.plans);
  const keptAgents = useStanding(source, source.agents);
  const coldPlans = plans === undefined ? undefined : source.coldPlans();
  const coldAgents = keptAgents === undefined ? undefined : source.coldAgents();

  const taskMoves = useMarkMoves(
    source.stored ? [plans?.collection, plans?.drawn, coldPlans] : [tasks],
    taskMarkMoved,
  );

  const copiedAgentMoves = useMarkMoves(source.stored ? [] : [agents], listedAgentMarkMoved);

  const keptAgentMoves = useMarkMoves(
    source.stored ? [keptAgents?.collection, keptAgents?.drawn, coldAgents] : [],
    agentRowMarkMoved,
  );

  return useMemo(() => {
    if (taskMoves + copiedAgentMoves + keptAgentMoves < 0 || !source.stored) {
      return {
        taskStatus: (taskId) => tasks.get(taskId)?.status,
        agent: (agentId) => agents.get(agentId),
      };
    }

    return {
      taskStatus: (taskId) => heldRowOf(plans, coldPlans, taskId)?.status,
      agent: (agentId) => {
        const row = heldRowOf(keptAgents, coldAgents, agentId);

        return row === undefined ? undefined : listedAgentNow(row, Date.now());
      },
    };
  }, [
    source,
    tasks,
    agents,
    plans,
    keptAgents,
    coldPlans,
    coldAgents,
    taskMoves,
    copiedAgentMoves,
    keptAgentMoves,
  ]);
}

export function useHeldAgentOf(): (agentId: string) => ListedAgent | undefined {
  const source = useTaskListRowsSource();
  const { agents } = useTaskListCollections();

  return useCallback(
    (agentId: string) => {
      if (!source.stored) return agents.get(agentId);
      const row = heldRowOf(source.agents(), source.coldAgents(), agentId);

      return row === undefined ? undefined : listedAgentNow(row, Date.now());
    },
    [source, agents],
  );
}
