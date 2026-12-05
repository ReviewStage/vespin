import type { AgentPullRequest, AgentStatus, ListedAgent } from "@repo/features/agent-wire";
import { agentGlyphState, GLYPH_STATE } from "@repo/features/glyph-state";
import type { ManagerFace } from "@repo/features/manager-face";
import { TASK_LIVE_WINDOW_MILLIS } from "@repo/features/task-list-live";
import type {
  ListedPullRequest,
  TaskPullRequestLine,
  TaskPullRequests,
  TaskStatus,
  TaskSummary,
} from "@repo/features/task-wire";
import { type ReadWindow, WINDOW_READ, windowRows } from "@repo/host/read-window";
import {
  type AgentWindow,
  agentWindowWhere,
  parentOfTask,
  TASK_WINDOW,
  type TaskWindow,
  taskOfAgent,
  taskOfPullRequest,
  taskWindowWhere,
} from "@repo/host/task-list-windows";
import { useCallback, useEffect, useMemo, useReducer, useState } from "react";
import {
  useTaskListCollections,
  useTaskListGroupsRead,
  useTaskListHoldsAny,
  useTaskListRow,
  useTaskListRowsOf,
} from "../host/host-provider.js";
import { useWindow } from "../host/use-window.js";

const NO_IDS: readonly string[] = [];

const NO_ROWS: readonly never[] = [];

function byCodeUnit(one: string, other: string): number {
  if (one === other) return 0;

  return one < other ? -1 : 1;
}

function newestTaskFirst(one: TaskSummary, other: TaskSummary): number {
  return other.createdAt - one.createdAt || byCodeUnit(other.id, one.id);
}

function oldestAgentFirst(one: ListedAgent, other: ListedAgent): number {
  return one.createdAt - other.createdAt || byCodeUnit(one.id, other.id);
}

function byAgentOfPullRequest(one: ListedPullRequest, other: ListedPullRequest): number {
  return byCodeUnit(one.agentId, other.agentId);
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
  return useCopiedTasks(window);
}

export function useTaskWindow(window: TaskWindow | undefined): readonly TaskSummary[] {
  return windowRows(useTaskWindowRead(window));
}

export function useAgentWindowRead(window: AgentWindow | undefined): ReadWindow<ListedAgent> {
  return useCopiedAgents(window);
}

export function useAgentWindow(window: AgentWindow | undefined): readonly ListedAgent[] {
  return windowRows(useAgentWindowRead(window));
}

export function useTaskRow(taskId: string | undefined): TaskSummary | undefined {
  const { tasks } = useTaskListCollections();

  return useTaskListRow(tasks, taskId);
}

export function useAgentRow(agentId: string | undefined): ListedAgent | undefined {
  const { agents } = useTaskListCollections();

  return useTaskListRow(agents, agentId);
}

export function useTaskRowsOf(taskIds: readonly string[]): readonly TaskSummary[] {
  const { tasks } = useTaskListCollections();

  return useTaskListRowsOf(tasks, taskIds);
}

export function useAgentRowsOf(agentIds: readonly string[]): readonly ListedAgent[] {
  const { agents } = useTaskListCollections();

  return useTaskListRowsOf(agents, agentIds);
}

export function useRecentTasksRead(reading = true): ReadWindow<TaskSummary> {
  const [since] = useState(() => Date.now() - TASK_LIVE_WINDOW_MILLIS);

  return useTaskWindowRead(reading ? { kind: TASK_WINDOW.RECENT, since } : undefined);
}

export function useRecentTasks(reading = true): readonly TaskSummary[] {
  return windowRows(useRecentTasksRead(reading));
}

export function useTaskChildrenOf(parentIds: readonly string[]): readonly TaskSummary[] {
  const { tasks } = useTaskListCollections();

  return windowRows(useTaskListGroupsRead(tasks, parentOfTask, parentIds, newestTaskFirst));
}

export function useAgentsOnTasksRead(
  taskIds: readonly string[],
  archived: boolean,
): ReadWindow<ListedAgent> {
  const { agents } = useTaskListCollections();
  const read = useTaskListGroupsRead(agents, taskOfAgent, taskIds, oldestAgentFirst);

  return useMemo(
    () =>
      archived || read.status !== WINDOW_READ.ROWS
        ? read
        : { ...read, rows: read.rows.filter((agent) => agent.archivedAt === undefined) },
    [read, archived],
  );
}

export function useAgentsOnTasks(
  taskIds: readonly string[],
  archived: boolean,
): readonly ListedAgent[] {
  return windowRows(useAgentsOnTasksRead(taskIds, archived));
}

export function useTaskPullRequestsOf(taskIds: readonly string[]): readonly TaskPullRequests[] {
  const { taskPullRequests } = useTaskListCollections();

  return useTaskListRowsOf(taskPullRequests, taskIds);
}

export function useAgentPullRequestsOf(agentIds: readonly string[]): readonly ListedPullRequest[] {
  const { agentPullRequests } = useTaskListCollections();

  return useTaskListRowsOf(agentPullRequests, agentIds);
}

export function useAgentPullRequestsOnTasks(
  taskIds: readonly string[],
): readonly ListedPullRequest[] {
  const { agentPullRequests } = useTaskListCollections();

  return windowRows(
    useTaskListGroupsRead(agentPullRequests, taskOfPullRequest, taskIds, byAgentOfPullRequest),
  );
}

export function useTaskPullRequestsRow(taskId: string | undefined): TaskPullRequests | undefined {
  const { taskPullRequests } = useTaskListCollections();

  return useTaskListRow(taskPullRequests, taskId);
}

export function useTaskAgentPullRequests(
  taskId: string | undefined,
): readonly (AgentPullRequest | TaskPullRequestLine)[] {
  const named = taskId === undefined ? NO_IDS : [taskId];
  const marked = useAgentPullRequestsOnTasks(named);
  const listed = useTaskPullRequestsRow(taskId)?.pullRequests ?? NO_ROWS;

  return useMemo(() => {
    if (taskId === undefined) return NO_ROWS;
    const own = marked.filter((each) => each.taskId === taskId).map((each) => each.pullRequest);

    return [...own, ...listed];
  }, [taskId, marked, listed]);
}

export function useAgentPullRequestRow(agentId: string | undefined): ListedPullRequest | undefined {
  const { agentPullRequests } = useTaskListCollections();

  return useTaskListRow(agentPullRequests, agentId);
}

export function useAgentPullRequestLines(agentId: string | undefined): readonly AgentPullRequest[] {
  const named = agentId === undefined || agentId === "" ? undefined : agentId;
  const marked = useAgentPullRequestRow(named);

  return useMemo(() => (marked === undefined ? NO_ROWS : [marked.pullRequest]), [marked]);
}

export function useTaskListHoldsAnyTask(): boolean {
  const { tasks } = useTaskListCollections();

  return useTaskListHoldsAny(tasks);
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

export function useTaskListMarks(): TaskListMarks {
  const { tasks, agents } = useTaskListCollections();
  const taskMoves = useMarkMoves([tasks], taskMarkMoved);
  const agentMoves = useMarkMoves([agents], listedAgentMarkMoved);

  return useMemo(
    () => ({
      taskStatus: (taskId) => tasks.get(taskId)?.status,
      agent: (agentId) => agents.get(agentId),
    }),
    [tasks, agents, taskMoves, agentMoves],
  );
}

export function useHeldAgentOf(): (agentId: string) => ListedAgent | undefined {
  const { agents } = useTaskListCollections();

  return useCallback((agentId: string) => agents.get(agentId), [agents]);
}
