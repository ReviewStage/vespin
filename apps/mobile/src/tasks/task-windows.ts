// task-windows.ts -- the one way a screen reads the task list: a window of its tasks or of its agents (`@repo/host/task-list-windows`), a few of either by their keys, and the pull requests of the rows it holds, each a live query that reads no other row.

/**
 * Each read stands on one of two sources, which the host picks for its
 * life (`TaskListRowsSource.stored`). Where the task list's plans and agents
 * are kept on disk, as a live run on the phone keeps them, a window is read
 * over the pool's kept kinds, the rows a member's writes draw over them, and
 * the tasks read outside the list, merged (`keptRowsMerged`), and drawn into
 * the list's own summaries at window size (`@repo/host/task-list-kept-rows`):
 * a plan with every agent on it, an agent with those started from it, at an
 * instant moved on as each starting grace among them ends. Elsewhere, as a
 * fixture run stages the list on the document, it is read over the client's
 * copy of the host's drawing (`task-list-following.ts`). Both are asked on
 * every render, the one the host does not stand on with no query, so a
 * screen's hooks stand in one order.
 */

import type { AgentStatus, ListedAgent } from "@repo/features/agent-wire";
import { agentGlyphState, GLYPH_STATE } from "@repo/features/glyph-state";
import type { ManagerFace } from "@repo/features/manager-face";
import { TASK_LIVE_WINDOW_MILLIS } from "@repo/features/task-list-live";
import type {
  ListedPullRequest,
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
  coldPlanWindowWhere,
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

/** No id named, the same array every render, which reads nothing. */
const NO_IDS: readonly string[] = [];

/** No row read, the same array every render. */
const NO_ROWS: readonly never[] = [];

/** No write standing over any row. */
const NONE_PENDING: ReadonlyMap<string, never> = new Map<string, never>();

/** Still reading, with nothing read yet. */
const READING = { status: WINDOW_READ.READING } as const;

/** The ids of `rows`, the same array while they name the same rows in the same order, so a window over them is not read again. */
function useIdsOf(rows: readonly { readonly id: string }[]): readonly string[] {
  const [held, hold] = useState<readonly string[]>(NO_IDS);
  const ids = rows.map(({ id }) => id);
  const same = ids.length === held.length && ids.every((id, at) => id === held[at]);

  // Note that the ids are held in state set while rendering, React's own way of keeping a value from an earlier render, so a window over them is asked again only where they moved.
  if (!same) hold(ids);

  return same ? held : ids;
}

/** Whether two standings name the same collection and the same keys a write stands over, all a window reads of them beside its queries. */
function samePending<Row extends object>(
  one: StandingRows<Row> | undefined,
  other: StandingRows<Row> | undefined,
): boolean {
  if (one === undefined || other === undefined) return one === other;

  if (one.collection !== other.collection || one.pending.size !== other.pending.size) return false;

  for (const key of one.pending.keys()) if (!other.pending.has(key)) return false;

  return true;
}

/**
 * A kept kind's rows as they stand, read again only as the keys a write
 * stands over move. Note that the pool tells each moving of a kind's
 * collection, every step of a working agent's turn among them, which a
 * window's live queries hear for themselves, and the rows the writes draw
 * reach it through the query over their own collection, so a screen draws
 * again for neither through here, only where a write comes or goes.
 */
function useStanding<Row extends object>(
  source: TaskListRowsSource,
  read: () => StandingRows<Row> | undefined,
): StandingRows<Row> | undefined {
  const [standing, setStanding] = useState(() => (source.stored ? read() : undefined));

  // Note that the rows are read again once the watch stands, since a move between the render's read and the watch is told nobody.
  useEffect(() => {
    if (!source.stored) return undefined;
    let held = read();
    setStanding(held);

    return source.watch(() => {
      const next = read();

      if (samePending(held, next)) return;
      held = next;
      setStanding(next);
    });
  }, [source, read]);

  return standing;
}

/**
 * The instant the summaries of a window are drawn at: the first render's,
 * moved on as each starting grace among `agents` ends (`graceEdge`), so an
 * agent's status that waits on its grace reads as it should with nothing
 * else moving, as the host's clock drew it.
 */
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

/**
 * The plans `where` finds, as the kept kinds hold them merged with the rows
 * the writes standing draw and the tasks read outside the list
 * (`keptRowsMerged`); reading while nothing is asked.
 */
function useKeptPlans(
  where: ((plan: Ref<PlanRow>) => IR.BasicExpression<boolean>) | undefined,
  coldWhere: ((plan: Ref<PlanRow>) => IR.BasicExpression<boolean>) | undefined = where,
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
      coldWhere !== undefined && cold !== undefined
        ? q.from({ plan: cold }).where(({ plan }) => coldWhere(plan))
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

/** The agents `where` finds, as `useKeptPlans` finds plans. */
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

/** The window `drawn` stands as, drawn from `reads`: reading until each first answered; settled once each is. */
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

/**
 * The tasks the kept kinds hold that `where` finds, each drawn with every
 * agent on it as the list draws it, newest started first; reading while
 * nothing is asked.
 */
function useKeptTasks(
  where: ((plan: Ref<PlanRow>) => IR.BasicExpression<boolean>) | undefined,
  coldWhere: ((plan: Ref<PlanRow>) => IR.BasicExpression<boolean>) | undefined = where,
  named?: readonly string[],
): ReadWindow<TaskSummary> {
  const plans = useKeptPlans(where, coldWhere);
  const planRows = windowRows(plans);
  const foundIds = useIdsOf(planRows);
  // Note that a window of named tasks reads their agents by the names, so a task read outside the list landing among them, as the Inbox's holders take them in turn, asks the agents again of none.
  const taskIds = named ?? foundIds;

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

/**
 * The agents the kept kinds hold that `where` finds, as the list draws them,
 * first started first, each with those started from it where `continued`;
 * reading while nothing is asked.
 */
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

/** The client copy's tasks `window` holds, newest started first; reading while none is asked. */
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

/** The client copy's agents `window` holds, first started first; reading while none is asked. */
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

/**
 * The tasks `window` holds, newest started first, as a read state, drawn
 * again only as one of them moves; reading while no window is named, which
 * reads nothing.
 */
export function useTaskWindowRead(window: TaskWindow | undefined): ReadWindow<TaskSummary> {
  const { stored } = useTaskListRowsSource();
  const copied = useCopiedTasks(stored ? undefined : window);

  const kept = useKeptTasks(
    stored && window !== undefined ? (plan) => planWindowWhere(plan, window) : undefined,
    stored && window !== undefined ? (plan) => coldPlanWindowWhere(plan, window) : undefined,
  );

  return stored ? kept : copied;
}

/** The tasks `window` holds, newest started first (`useTaskWindowRead`); none while it reads, or no window is named. */
export function useTaskWindow(window: TaskWindow | undefined): readonly TaskSummary[] {
  return windowRows(useTaskWindowRead(window));
}

/**
 * The agents `window` holds, first started first, as a read state, drawn
 * again only as one of them moves; reading while no window is named.
 */
export function useAgentWindowRead(window: AgentWindow | undefined): ReadWindow<ListedAgent> {
  const { stored } = useTaskListRowsSource();
  const copied = useCopiedAgents(stored ? undefined : window);

  const kept = useKeptListedAgents(
    stored && window !== undefined ? (agent) => agentRowWindowWhere(agent, window) : undefined,
    false,
  );

  return stored ? kept : copied;
}

/** The agents `window` holds, first started first (`useAgentWindowRead`); none while it reads, or no window is named. */
export function useAgentWindow(window: AgentWindow | undefined): readonly ListedAgent[] {
  return windowRows(useAgentWindowRead(window));
}

/** The task `taskId` names as the list draws it, drawn again only as it moves; none where the list holds no such task, or none is named. */
export function useTaskRow(taskId: string | undefined): TaskSummary | undefined {
  const { stored } = useTaskListRowsSource();
  const { tasks } = useTaskListCollections();
  const copied = useTaskListRow(tasks, stored ? undefined : taskId);

  const named = useMemo(() => (taskId === undefined ? NO_IDS : [taskId]), [taskId]);

  const kept = useKeptTasks(
    stored && taskId !== undefined
      ? (plan) => planWindowWhere(plan, { kind: TASK_WINDOW.IDS, ids: named })
      : undefined,
    undefined,
    named,
  );

  return stored ? windowRows(kept)[0] : copied;
}

/**
 * The agent `agentId` names as the list draws it, with the agents started
 * from it, drawn again only as it moves; none where the list holds no such
 * agent, or none is named.
 */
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

/** Each of `rows` that `keys` names, in the keys' order. */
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

/**
 * The tasks `taskIds` names as the list draws them, in the ids' order, an id
 * it holds no task for left out, drawn again only as one of them moves; so a
 * list that needs a few of the account's tasks, as the Inbox's holders, reads
 * no other.
 */
export function useTaskRowsOf(taskIds: readonly string[]): readonly TaskSummary[] {
  const { stored } = useTaskListRowsSource();
  const { tasks } = useTaskListCollections();
  const copied = useTaskListRowsOf(tasks, stored ? NO_IDS : taskIds);

  const kept = windowRows(
    useKeptTasks(
      stored && taskIds.length > 0
        ? (plan) => planWindowWhere(plan, { kind: TASK_WINDOW.IDS, ids: taskIds })
        : undefined,
      undefined,
      taskIds,
    ),
  );

  const ordered = useMemo(() => inKeyOrder(kept, taskIds), [kept, taskIds]);

  return stored ? ordered : copied;
}

/** The agents `agentIds` names as the list draws them, in the ids' order, as `useTaskRowsOf` reads tasks. */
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

/**
 * The tasks a list newest started first leads with, newest started first
 * (`TASK_WINDOW.RECENT`): those started within the live list's window
 * (`TASK_LIVE_WINDOW_MILLIS`) of the instant the reader first drew, and
 * every one still open, as a chip that starts on the newest task's
 * repository reads them; none while `reading` is false.
 */
export function useRecentTasksRead(reading = true): ReadWindow<TaskSummary> {
  const [since] = useState(() => Date.now() - TASK_LIVE_WINDOW_MILLIS);

  return useTaskWindowRead(reading ? { kind: TASK_WINDOW.RECENT, since } : undefined);
}

/** The tasks a list newest started first leads with (`useRecentTasksRead`); none while it reads, or `reading` is false. */
function useRecentTasks(reading = true): readonly TaskSummary[] {
  return windowRows(useRecentTasksRead(reading));
}

/**
 * The facts of the tasks a list newest started first leads with
 * (`TASK_WINDOW.RECENT`), in no order, for a reader that only finds their
 * repositories: a projection of the kept plans where the list is kept on
 * disk (`useKeptTaskFactsRead`), which no agent's move reaches, and the
 * client copy's tasks elsewhere; none while it reads.
 */
export function useRecentTaskFacts(): readonly TaskFacts[] {
  const { stored } = useTaskListRowsSource();
  const [since] = useState(() => Date.now() - TASK_LIVE_WINDOW_MILLIS);
  const copied = useRecentTasks(!stored);

  const kept = windowRows(
    useKeptTaskFactsRead(stored ? { kind: TASK_WINDOW.RECENT, since } : undefined),
  );

  return stored ? kept : copied;
}

/**
 * The tasks of `workspaceId` a search, a picker, or the `@` offer finds
 * among, newest started first (`TASK_WINDOW.FOUND`): its live list as of the
 * live list's window (`TASK_LIVE_WINDOW_MILLIS`) before the reader first
 * drew, and every task read outside it, as the service's search draws the
 * older ones it finds; none while no workspace is named.
 */
export function useFoundTasks(workspaceId: string | undefined): readonly TaskSummary[] {
  const [since] = useState(() => Date.now() - TASK_LIVE_WINDOW_MILLIS);

  return useTaskWindow(
    workspaceId === undefined ? undefined : { kind: TASK_WINDOW.FOUND, workspaceId, since },
  );
}

/** What a reader that only names tasks, or finds their repositories, reads of each (`useKeptTaskFactsRead`). */
export type TaskFacts = Pick<
  TaskSummary,
  "id" | "name" | "status" | "workspaceId" | "repository" | "createdAt"
>;

/**
 * The facts of each task `window` holds where the list is kept on disk, its
 * id, name, status, workspace, repository, and start, read as a projection of the kept plans
 * with the rows the writes standing draw laid over them, in no order. Note
 * that a projection hears no move of a field it leaves out, so neither an
 * agent's move nor any other field of a plan moving draws it again, and a
 * reader of the whole list, as Spotlight's index, reads none of its agents;
 * reading while no window is named, or the list is not kept on disk.
 */
export function useKeptTaskFactsRead(window: TaskWindow | undefined): ReadWindow<TaskFacts> {
  const source = useTaskListRowsSource();
  const standing = useStanding(source, source.plans);
  const asked = window !== undefined && standing !== undefined;

  const kept = useWindow((q) =>
    asked
      ? q
          .from({ plan: standing.collection })
          .where(({ plan }) => planWindowWhere(plan, window))
          .select(({ plan }) => ({
            id: plan.id,
            name: plan.name,
            status: plan.status,
            workspaceId: plan.workspaceId,
            repository: plan.repository,
            createdAt: plan.createdAt,
          }))
      : undefined,
  );

  const drawn = windowRows(
    useWindow((q) =>
      asked
        ? q
            .from({ plan: standing.drawn })
            .where(({ plan }) => planWindowWhere(plan, window))
            .select(({ plan }) => ({
              id: plan.id,
              name: plan.name,
              status: plan.status,
              workspaceId: plan.workspaceId,
              repository: plan.repository,
              createdAt: plan.createdAt,
            }))
        : undefined,
    ),
  );

  const pending = standing?.pending ?? NONE_PENDING;

  return useMemo(
    () =>
      kept.status === WINDOW_READ.ROWS
        ? { ...kept, rows: keptRowsMerged<TaskFacts>(kept.rows, drawn, pending, NO_ROWS) }
        : kept,
    [kept, drawn, pending],
  );
}

/** The kept agents `window` holds, as their rows, for a window's pull requests to be drawn from; none while none is asked. */
function useKeptAgentRows(window: AgentWindow | undefined): readonly AgentRow[] {
  return windowRows(
    useKeptAgents(window === undefined ? undefined : (agent) => agentRowWindowWhere(agent, window)),
  );
}

/** The pull requests of the tasks `taskIds` names, in no order; none while none is named. */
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

/** The pull request of each agent `agentIds` names that opened one, in no order; none while none is named. */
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

/** The pull request of each agent on the tasks `taskIds` names that opened one, in no order; none while none is named. */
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

/** The pull requests of the task `taskId` names, as the list draws them; none where it holds none, or none is named. */
export function useTaskPullRequestsRow(taskId: string | undefined): TaskPullRequests | undefined {
  return useTaskPullRequestsOf(taskId === undefined ? NO_IDS : [taskId]).find(
    (listed) => listed.taskId === taskId,
  );
}

/** The pull request the agent `agentId` names opened, as the list draws it; none where it holds none, or none is named. */
export function useAgentPullRequestRow(agentId: string | undefined): ListedPullRequest | undefined {
  return useAgentPullRequestsOf(agentId === undefined ? NO_IDS : [agentId]).find(
    (listed) => listed.agentId === agentId,
  );
}

/**
 * Whether the list holds any task, as the setup gate asks it: where kept on
 * disk, whether any kept task is loaded, beside which the gate reads the
 * service's word on the workspaces holding any (`taskWorkspaces`), since no
 * kept task is read whole to count them.
 */
export function useTaskListHoldsAnyTask(): boolean {
  const source = useTaskListRowsSource();
  const { tasks } = useTaskListCollections();
  const copied = useTaskListHoldsAny(tasks);
  const standing = useStanding(source, source.plans);

  return source.stored ? (standing?.collection.size ?? 0) > 0 : copied;
}

/** What a line of words reads of the list by key as it draws its chips: a task's status, and an agent as the list draws it, of those the list holds in memory now. */
export interface TaskListMarks {
  readonly taskStatus: (taskId: string) => TaskStatus | undefined;
  readonly agent: (agentId: string) => ListedAgent | undefined;
}

/** Whether a Manager's face is the same, character, color and emoji, whatever object carries it. */
function sameFace(one: ManagerFace | undefined, other: ManagerFace | undefined): boolean {
  return (
    one?.character === other?.character &&
    one?.color === other?.color &&
    one?.emoji === other?.emoji
  );
}

/** Whether an agent at `status` is at work, which a Manager's face wears. */
function isWorking(status: AgentStatus): boolean {
  return agentGlyphState(status) === GLYPH_STATE.WORKING;
}

/** Whether two agents read alike in what a chip draws of them: their model, their face, and whether they work. */
function sameAgentMark(one: ListedAgent, other: ListedAgent): boolean {
  return (
    one.model === other.model &&
    sameFace(one.face, other.face) &&
    isWorking(one.status) === isWorking(other.status)
  );
}

/** A change a collection hands its subscribers, as far as a mark reads it. */
interface MarkChange<Row> {
  readonly type: string;
  readonly value: Row;
  readonly previousValue?: Row | undefined;
}

/** A count moved each time one of `collections` hands a change `moved` says a mark reads. */
function useMarkMoves<Row extends object>(
  collections: readonly (
    | {
        readonly subscribeChanges: (heard: (changes: readonly MarkChange<Row>[]) => void) => {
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
            collection.subscribeChanges((changes) => {
              if (changes.some(moved)) move();
            }),
          ],
    );

    return () => {
      for (const subscription of subscriptions) subscription.unsubscribe();
    };
    // Note that `moved` is a module function, the same for the reader's life.
  }, collections);

  return moves;
}

/** Whether a change moves a task's status, all a chip draws of a task. */
function taskMarkMoved(change: MarkChange<{ readonly status?: TaskStatus | undefined }>): boolean {
  return (
    change.type !== "update" ||
    change.previousValue === undefined ||
    change.previousValue.status !== change.value.status
  );
}

/** Whether a change moves what a chip draws of a listed agent. */
function listedAgentMarkMoved(change: MarkChange<ListedAgent>): boolean {
  return (
    change.type !== "update" ||
    change.previousValue === undefined ||
    !sameAgentMark(change.previousValue, change.value)
  );
}

/** Whether a change moves what a chip draws of a kept agent, as the list draws it now. */
function agentRowMarkMoved(change: MarkChange<AgentRow>): boolean {
  if (change.type !== "update" || change.previousValue === undefined) return true;
  const now = Date.now();

  return !sameAgentMark(
    listedAgentNow(change.previousValue, now),
    listedAgentNow(change.value, now),
  );
}

/**
 * The list's tasks and agents as a line of words reads them by key as it
 * draws its chips, at the moment each is asked, among those the list holds
 * in memory now: the client's copy, or where the list is kept on disk, the
 * rows a write draws, the kept rows a window loaded, and the tasks read
 * outside the list. Made again only as a task's status, or an agent's model,
 * face, or whether it works moves, all a chip draws of each, so nothing is
 * read over the account's rows as a line draws, and a step of a working
 * agent's turn makes none again.
 */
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
    // Note that the moves are read only to make the readers again each time a mark moves.
    if (taskMoves + copiedAgentMoves + keptAgentMoves < 0 || !source.stored) {
      return {
        taskStatus: (taskId) => tasks.get(taskId)?.status,
        agent: (agentId) => agents.get(agentId),
      };
    }

    // Note that each read takes the kinds as they stand at the moment it asks, the rows a write draws among them.
    return {
      taskStatus: (taskId) => heldRowOf(source.plans(), coldPlans, taskId)?.status,
      agent: (agentId) => {
        const row = heldRowOf(source.agents(), coldAgents, agentId);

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

/**
 * The agent `agentId` names among those the list holds in memory, read at
 * the moment it is asked, with nothing heard: for a read taken as a screen
 * is declared, such as a pushed page's first bar (`agentRouteBar`), which
 * the stack asks for as it draws the push. Note that it subscribes to
 * nothing, because the stack it serves would otherwise draw every screen
 * it holds again each time an agent moved; the page refines what it read.
 */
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
