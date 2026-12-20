import { AGENT_KIND, AGENT_STATUS, type ListedAgent } from "@repo/features/agent-wire";
import { sameSidebarAgents } from "@repo/features/sidebar-agents-model";
import { TASK_SETTLED, type TaskSummary } from "@repo/features/task-wire";
import {
  renamedTask,
  renamedTasks,
  sidebarTasks,
  type TaskNames,
} from "@repo/features/tasks-model";
import type { TaskListRowsWanted } from "@repo/host/app-state";
import type { TaskListCollections } from "@repo/host/task-list-following";
import {
  type AskedRows,
  askedRows,
  listenToGroups,
  listenToRow,
  type RowHeard,
  rowKeysInGroup,
} from "@repo/host/task-list-row-readers";
import { parentOfTask } from "@repo/host/task-list-windows";
import {
  type ChangeMessage,
  type Collection,
  caseWhen,
  coalesce,
  createLiveQueryCollection,
  eq,
  gt,
  inArray,
  or,
  useLiveQuery,
} from "@tanstack/react-db";
import {
  createContext,
  type ReactNode,
  use,
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

export const NAMED_ORDER = {
  STARTED: "started",
  PINNED_FIRST: "pinned-first",
} as const;

export type NamedOrder = (typeof NAMED_ORDER)[keyof typeof NAMED_ORDER];

const NO_NAMES_TYPED: TaskNames = new Map();

const NUMBER_STEP = /^\d+$/u;

const NO_STEPPED: readonly TaskSummary[] = [];

const NO_NAMED_TASKS: readonly TaskSummary[] = [];

const LISTEN_TO_NOTHING = (): (() => void) => () => {};

const NOTHING_HEARD = (): void => {};

const RELEASED_QUERY_GC_MS = 1;

const SETTLED_STATUSES: ReadonlySet<string | undefined> = new Set(TASK_SETTLED);

const NO_IDS: readonly string[] = [];

interface RowsAsked {
  readonly wanted: TaskListRowsWanted;
  readonly ask: number;
}

function useRowsPending(wanted: TaskListRowsWanted, needed: boolean): boolean {
  const { paging } = useTaskListCollections();
  const [asked, setAsked] = useState<RowsAsked | undefined>(undefined);

  useEffect(() => {
    if (!needed || paging.complete()) return;
    setAsked({ wanted, ask: paging.want(wanted) });
  }, [paging, wanted, needed]);

  const ask = asked !== undefined && asked.wanted === wanted ? asked.ask : undefined;

  const read = (): boolean =>
    needed && !paging.complete() && (ask === undefined || paging.answered() < ask);

  return useSyncExternalStore(paging.listen, read, read);
}

export function useTaskListComplete(): boolean {
  const { paging } = useTaskListCollections();

  return useSyncExternalStore(paging.listen, paging.complete, paging.complete);
}

export function useAgentsPending(agentIds: readonly string[]): boolean {
  const wanted = useMemo(() => ({ agentIds, agentsOfTasks: NO_IDS }), [agentIds]);

  return useRowsPending(wanted, agentIds.length > 0);
}

export function useAgentPending(agentId: string | undefined): boolean {
  const listed = useTaskListRow(useTaskListCollections().agents, agentId);
  const agentIds = useMemo(() => (agentId === undefined ? NO_IDS : [agentId]), [agentId]);
  const wanted = useMemo(() => ({ agentIds, agentsOfTasks: NO_IDS }), [agentIds]);

  return useRowsPending(wanted, agentId !== undefined && listed === undefined);
}

export function useTaskAgentsPending(taskId: string | undefined): boolean {
  const settled = useTaskListRowAs(useTaskListCollections().tasks, taskId, (task) =>
    SETTLED_STATUSES.has(task?.status),
  );

  const wanted = useMemo(
    () => ({ agentIds: NO_IDS, agentsOfTasks: taskId === undefined ? NO_IDS : [taskId] }),
    [taskId],
  );

  return useRowsPending(wanted, settled);
}

export function useTaskListRow<Row extends object>(
  collection: Collection<Row, string>,
  key: string | undefined,
): Row | undefined {
  const subscribe = useCallback(
    (heard: RowHeard) =>
      key === undefined ? LISTEN_TO_NOTHING() : listenToRow(collection, key, heard),
    [collection, key],
  );

  const read = (): Row | undefined => (key === undefined ? undefined : collection.get(key));

  return useSyncExternalStore(subscribe, read, read);
}

export function useTaskListRowAs<Row extends object, Picked>(
  collection: Collection<Row, string>,
  key: string | undefined,
  pick: (row: Row | undefined) => Picked,
): Picked {
  const subscribe = useCallback(
    (heard: RowHeard) =>
      key === undefined ? LISTEN_TO_NOTHING() : listenToRow(collection, key, heard),
    [collection, key],
  );

  const read = (): Picked => pick(key === undefined ? undefined : collection.get(key));

  return useSyncExternalStore(subscribe, read, read);
}

export function useNamedTask(
  taskId: string | undefined,
  typedNames: TaskNames,
): TaskSummary | undefined {
  const row = useTaskListRow(useTaskListCollections().tasks, taskId);
  const typed = taskId === undefined ? undefined : typedNames.get(taskId);

  return useMemo(
    () => (row === undefined || typed === undefined ? row : { ...row, name: typed }),
    [row, typed],
  );
}

function namedTasksLive(tasks: Collection<TaskSummary, string>, workspaceId: string | undefined) {
  return createLiveQueryCollection({
    query: (q) => {
      const all = q
        .from({ task: tasks })
        .orderBy(({ task }) => task.createdAt, "desc")
        .orderBy(({ task }) => task.id, { direction: "desc", stringSort: "lexical" });

      return workspaceId === undefined
        ? all
        : all.where(({ task }) => eq(task.workspaceId, workspaceId));
    },
    startSync: true,
    gcTime: RELEASED_QUERY_GC_MS,
  });
}

type NamedTasksLive = ReturnType<typeof namedTasksLive>;

interface KeptNamedTasks {
  readonly workspaceId: string | undefined;
  readonly query: NamedTasksLive;
  readonly release: () => void;
}

const keptNamedTasks = new WeakMap<Collection<TaskSummary, string>, KeptNamedTasks>();

function namedTasksQuery(
  tasks: Collection<TaskSummary, string>,
  workspaceId: string | undefined,
): NamedTasksLive {
  const kept = keptNamedTasks.get(tasks);

  if (kept !== undefined && kept.workspaceId === workspaceId) return kept.query;
  kept?.release();

  const query = namedTasksLive(tasks, workspaceId);
  const held = query.subscribeChanges(NOTHING_HEARD, { includeInitialState: false });
  keptNamedTasks.set(tasks, { workspaceId, query, release: () => held.unsubscribe() });

  return query;
}

export function useNamedTasks(
  typedNames: TaskNames,
  order: NamedOrder,
  workspaceId?: string | undefined,
  asked = true,
): readonly TaskSummary[] {
  const collections = useTaskListCollections();

  const every = useLiveQuery(() =>
    asked ? namedTasksQuery(collections.tasks, workspaceId) : undefined,
  ).data;

  return useMemo(() => {
    if (every === undefined) return NO_NAMED_TASKS;
    const named = renamedTasks(every, typedNames);

    if (order === NAMED_ORDER.STARTED) return named;
    const { pinned, rest } = sidebarTasks(named);

    return [...pinned, ...rest];
  }, [every, typedNames, order]);
}

export type TasksAbout =
  | { readonly userId: string; readonly taskIds: readonly string[] }
  | { readonly agentId: string; readonly taskIds: readonly string[] };

export function useTasksAbout(
  typedNames: TaskNames,
  workspaceId: string | undefined,
  about: TasksAbout,
): readonly TaskSummary[] {
  const collections = useTaskListCollections();
  const userId = "userId" in about ? about.userId : undefined;
  const agentId = "agentId" in about ? about.agentId : undefined;
  const { taskIds } = about;

  const { data } = useLiveQuery((q) => {
    const all = q
      .from({ task: collections.tasks })
      .orderBy(({ task }) => task.createdAt, "desc")
      .orderBy(({ task }) => task.id, { direction: "desc", stringSort: "lexical" });

    const held =
      workspaceId === undefined ? all : all.where(({ task }) => eq(task.workspaceId, workspaceId));

    const about =
      userId === undefined
        ? held.where(({ task }) =>
            or(
              inArray(task.id, [...taskIds]),
              eq(task.origin?.agentId, agentId),
              eq(task.manager?.agentId, agentId),
            ),
          )
        : held.where(({ task }) =>
            or(
              inArray(task.id, [...taskIds]),
              eq(task.assignee?.userId, userId),
              eq(coalesce(task.createdBy?.userId, task.ownerId), userId),
            ),
          );

    return about.select(({ task }) => {
      const agentsAt = coalesce(task.agents?.activityAt, 0);

      return {
        ...task,
        agents: undefined,
        activeAt: caseWhen(gt(agentsAt, task.updatedAt), agentsAt, task.updatedAt),
      };
    });
  });

  return useMemo(() => {
    const rows = data.flatMap((row): TaskSummary[] => {
      const task = collections.tasks.get(row.id);

      return task === undefined ? [] : [task];
    });

    const { pinned, rest } = sidebarTasks(renamedTasks(rows, typedNames));

    return [...pinned, ...rest];
  }, [data, collections.tasks, typedNames]);
}

export function useNamedTasksAtRest(
  typedNames: TaskNames,
  order: NamedOrder,
  workspaceId?: string | undefined,
  asked = true,
): readonly TaskSummary[] {
  const collections = useTaskListCollections();

  const { data } = useLiveQuery((q) => {
    if (!asked) return undefined;

    const all = q
      .from({ task: collections.tasks })
      .orderBy(({ task }) => task.createdAt, "desc")
      .orderBy(({ task }) => task.id, { direction: "desc", stringSort: "lexical" });

    const held =
      workspaceId === undefined ? all : all.where(({ task }) => eq(task.workspaceId, workspaceId));

    return held.select(({ task }) => ({ ...task, agents: undefined }));
  });

  return useMemo(() => {
    if (data === undefined) return NO_NAMED_TASKS;

    const rows = data.flatMap((row): TaskSummary[] => {
      const task = collections.tasks.get(row.id);

      return task === undefined ? [] : [task];
    });

    const named = renamedTasks(rows, typedNames);

    if (order === NAMED_ORDER.STARTED) return named;
    const { pinned, rest } = sidebarTasks(named);

    return [...pinned, ...rest];
  }, [data, collections.tasks, typedNames, order]);
}

function failedIn(agents: Iterable<ListedAgent>): readonly ListedAgent[] {
  const failed: ListedAgent[] = [];

  for (const agent of agents) if (agent.status === AGENT_STATUS.FAILED) failed.push(agent);

  return failed;
}

function sameRows(a: readonly ListedAgent[], b: readonly ListedAgent[]): boolean {
  return a.length === b.length && a.every((agent, index) => agent === b[index]);
}

export function useFailedAgents(): readonly ListedAgent[] {
  return useAgentsDerived(failedIn, sameRows);
}

function managerWorkspacesIn(agents: Iterable<ListedAgent>): ReadonlyMap<string, string> {
  const workspaces = new Map<string, string>();

  for (const agent of agents) {
    if (agent.kind === AGENT_KIND.MANAGER) workspaces.set(agent.id, agent.workspaceId);
  }

  return workspaces;
}

function sameWorkspaces(a: ReadonlyMap<string, string>, b: ReadonlyMap<string, string>): boolean {
  return a.size === b.size && [...a].every(([id, workspaceId]) => b.get(id) === workspaceId);
}

function useAgentsDerived<Value>(
  derive: (agents: Iterable<ListedAgent>) => Value,
  same: (a: Value, b: Value) => boolean,
): Value {
  const { agents } = useTaskListCollections();

  const kept = useRef<{ from: object; derive: object; moved: number; value: Value } | undefined>(
    undefined,
  );

  const moved = useRef(0);
  const heard = useRef(false);

  const subscribe = useCallback(
    (changed: RowHeard) => {
      const subscription = agents.subscribeChanges(
        () => {
          moved.current += 1;
          changed();
        },
        { includeInitialState: false },
      );

      moved.current += 1;
      heard.current = true;

      return () => {
        heard.current = false;
        subscription.unsubscribe();
      };
    },
    [agents],
  );

  const read = useCallback(() => {
    const held = kept.current;
    const fresh = held !== undefined && held.from === agents && held.derive === derive;

    if (fresh && heard.current && held.moved === moved.current) return held.value;
    const now = derive(agents.values());
    const value = fresh && same(held.value, now) ? held.value : now;
    kept.current = { from: agents, derive, moved: moved.current, value };

    return value;
  }, [agents, derive, same]);

  return useSyncExternalStore(subscribe, read, read);
}

function unarchivedIn(agents: Iterable<ListedAgent>, workspaceId: string): readonly ListedAgent[] {
  const unarchived: ListedAgent[] = [];

  for (const agent of agents) {
    if (agent.workspaceId === workspaceId && agent.archivedAt === undefined) unarchived.push(agent);
  }

  return unarchived;
}

export function useSidebarAgentsOf(
  workspaceId: string | undefined,
): readonly ListedAgent[] | undefined {
  const derive = useCallback(
    (agents: Iterable<ListedAgent>) =>
      workspaceId === undefined ? undefined : unarchivedIn(agents, workspaceId),
    [workspaceId],
  );

  return useAgentsDerived(derive, sameSidebarAgents);
}

function firstStartedAt(agents: Iterable<ListedAgent>, userId: string): number | undefined {
  let first: number | undefined;

  for (const agent of agents) {
    if (agent.startedBy?.userId === userId && (first === undefined || agent.createdAt < first)) {
      first = agent.createdAt;
    }
  }

  return first;
}

export function useFirstAgentStartedAt(userId: string | undefined): number | undefined {
  const derive = useCallback(
    (agents: Iterable<ListedAgent>) =>
      userId === undefined ? undefined : firstStartedAt(agents, userId),
    [userId],
  );

  return useAgentsDerived(derive, Object.is);
}

export function useManagerWorkspaces(): ReadonlyMap<string, string> {
  return useAgentsDerived(managerWorkspacesIn, sameWorkspaces);
}

interface NumberIndex {
  readonly byNumber: Map<number, Set<string>>;
  readonly numberOf: Map<string, number>;
}

const numberIndexes = new WeakMap<object, NumberIndex>();

function fileNumber(index: NumberIndex, key: string, number: number | undefined): void {
  const was = index.numberOf.get(key);

  if (was === number) return;

  if (was !== undefined) {
    const filed = index.byNumber.get(was);
    filed?.delete(key);

    if (filed?.size === 0) index.byNumber.delete(was);
    index.numberOf.delete(key);
  }

  if (number === undefined) return;
  index.numberOf.set(key, number);
  index.byNumber.set(number, (index.byNumber.get(number) ?? new Set<string>()).add(key));
}

function numberIndexOf(tasks: Collection<TaskSummary, string>): NumberIndex {
  const known = numberIndexes.get(tasks);

  if (known !== undefined) return known;
  const index: NumberIndex = { byNumber: new Map(), numberOf: new Map() };

  for (const [key, task] of tasks.entries()) fileNumber(index, key, task.number);
  tasks.subscribeChanges(
    (changes) => {
      for (const change of changes) {
        fileNumber(index, change.key, change.type === "delete" ? undefined : change.value.number);
      }
    },
    { includeInitialState: false },
  );
  numberIndexes.set(tasks, index);

  return index;
}

function steppedOf(
  tasks: Collection<TaskSummary, string>,
  step: string | undefined,
): readonly TaskSummary[] {
  if (step === undefined) return NO_STEPPED;
  const byId = tasks.get(step);

  const numbered = NUMBER_STEP.test(step)
    ? numberIndexOf(tasks).byNumber.get(Number(step))
    : undefined;

  const stepped = byId === undefined ? [] : [byId];

  for (const key of numbered ?? []) {
    const task = key === step ? undefined : tasks.get(key);

    if (task !== undefined) stepped.push(task);
  }

  return stepped.length === 0 ? NO_STEPPED : stepped;
}

function sameStepped(one: readonly TaskSummary[], other: readonly TaskSummary[]): boolean {
  return one.length === other.length && one.every((task, at) => other[at] === task);
}

export function useSteppedTasks(step: string | undefined): readonly TaskSummary[] {
  const { tasks } = useTaskListCollections();
  const held = useRef<readonly TaskSummary[]>(NO_STEPPED);

  const subscribe = useCallback(
    (heard: RowHeard) => {
      if (step === undefined) return LISTEN_TO_NOTHING();
      const number = NUMBER_STEP.test(step) ? Number(step) : undefined;
      const index = numberIndexOf(tasks);

      const subscription = tasks.subscribeChanges(
        (changes) => {
          const moved = changes.some(
            ({ key }) =>
              key === step ||
              (number !== undefined && index.numberOf.get(key) === number) ||
              held.current.some((task) => task.id === key),
          );

          if (moved) heard();
        },
        { includeInitialState: false },
      );

      return () => subscription.unsubscribe();
    },
    [tasks, step],
  );

  const read = (): readonly TaskSummary[] => {
    const stepped = steppedOf(tasks, step);

    if (!sameStepped(stepped, held.current)) held.current = stepped;

    return held.current;
  };

  return useSyncExternalStore(subscribe, read, read);
}

export const TASKS_BELOW = {
  CHILDREN: "children",
  DESCENDANTS: "descendants",
} as const;

export type TasksBelow = (typeof TASKS_BELOW)[keyof typeof TASKS_BELOW];

function tasksBelow(
  tasks: Collection<TaskSummary, string>,
  roots: readonly string[],
  reach: TasksBelow,
  workspaceId: string | undefined,
): readonly TaskSummary[] {
  const walked = new Set(roots);
  const below: TaskSummary[] = [];
  let edge = roots;

  while (edge.length > 0) {
    const next: string[] = [];

    for (const parentId of edge) {
      for (const key of rowKeysInGroup(tasks, parentOfTask, parentId)) {
        const task = walked.has(key) ? undefined : tasks.get(key);

        if (task === undefined || (workspaceId !== undefined && task.workspaceId !== workspaceId)) {
          continue;
        }

        walked.add(key);
        below.push(task);
        next.push(key);
      }
    }

    edge = reach === TASKS_BELOW.DESCENDANTS ? next : [];
  }

  return below.length === 0 ? NO_STEPPED : below;
}

function sameIds(one: readonly string[], other: readonly string[]): boolean {
  return one.length === other.length && one.every((id, at) => other[at] === id);
}

export function useTasksBelow(
  asked: readonly string[],
  reach: TasksBelow,
  workspaceId: string | undefined,
): readonly TaskSummary[] {
  const { tasks } = useTaskListCollections();
  const held = useRef<readonly TaskSummary[]>(NO_STEPPED);
  const heldRoots = useRef(asked);

  if (!sameIds(heldRoots.current, asked)) heldRoots.current = asked;
  const roots = heldRoots.current;

  const read = useCallback((): readonly TaskSummary[] => {
    const below = tasksBelow(tasks, roots, reach, workspaceId);

    if (!sameStepped(below, held.current)) held.current = below;

    return held.current;
  }, [tasks, roots, reach, workspaceId]);

  const subscribe = useCallback(
    (heard: RowHeard) =>
      listenToGroups(tasks, parentOfTask, () => {
        const was = held.current;

        if (read() !== was) heard();
      }),
    [tasks, read],
  );

  return useSyncExternalStore(subscribe, read, read);
}

export function useParentTask(
  task: Pick<TaskSummary, "id" | "parentTaskId" | "workspaceId"> | undefined,
  typedNames: TaskNames,
): TaskSummary | undefined {
  const { tasks } = useTaskListCollections();
  const listedParentId = useTaskListRowAs(tasks, task?.id, (row) => row?.parentTaskId);
  const parent = useTaskListRow(tasks, listedParentId ?? task?.parentTaskId);
  const workspaceId = task?.workspaceId;

  return useMemo(
    () =>
      parent === undefined || parent.workspaceId !== workspaceId
        ? undefined
        : renamedTask(parent, typedNames),
    [parent, workspaceId, typedNames],
  );
}

function onlyAgentsMoved(change: ChangeMessage<TaskSummary, string>): boolean {
  const was = change.previousValue;

  if (change.type !== "update" || was === undefined) return false;
  const wasShown = Object.entries({ ...was, agents: undefined });
  const nowShown = new Map(Object.entries({ ...change.value, agents: undefined }));

  return (
    wasShown.length === nowShown.size &&
    wasShown.every(([key, value]) => Object.is(value, nowShown.get(key)))
  );
}

function pickerMoved(change: ChangeMessage<TaskSummary, string>, workspaceId: string): boolean {
  const inWorkspace =
    change.value.workspaceId === workspaceId || change.previousValue?.workspaceId === workspaceId;

  return inWorkspace && !onlyAgentsMoved(change);
}

function workspaceTasksNow(
  tasks: Collection<TaskSummary, string>,
  typedNames: TaskNames,
  workspaceId: string,
): readonly TaskSummary[] {
  const ofWorkspace = tasks.toArray
    .filter((task) => task.workspaceId === workspaceId)
    .sort((one, other) => other.createdAt - one.createdAt || (other.id < one.id ? -1 : 1));

  const { pinned, rest } = sidebarTasks(renamedTasks(ofWorkspace, typedNames));

  return [...pinned, ...rest];
}

export function useWorkspaceTasksWhileOpen(
  typedNames: TaskNames,
  workspaceId: string | undefined,
  open: boolean,
): readonly TaskSummary[] {
  const { tasks } = useTaskListCollections();
  const moves = useRef(0);

  const subscribe = useCallback(
    (heard: RowHeard) => {
      if (!open || workspaceId === undefined) return LISTEN_TO_NOTHING();

      const subscription = tasks.subscribeChanges(
        (changes) => {
          if (!changes.some((change) => pickerMoved(change, workspaceId))) return;
          moves.current += 1;
          heard();
        },
        { includeInitialState: false },
      );

      return () => subscription.unsubscribe();
    },
    [tasks, open, workspaceId],
  );

  const readMoves = () => moves.current;
  const moved = useSyncExternalStore(subscribe, readMoves, readMoves);

  return useMemo(
    () =>
      !open || workspaceId === undefined
        ? NO_NAMED_TASKS
        : workspaceTasksNow(tasks, typedNames, workspaceId),
    [tasks, typedNames, workspaceId, open, moved],
  );
}

export function useTaskMovesWhile(
  open: boolean,
  moved: (change: ChangeMessage<TaskSummary, string>) => boolean,
): number {
  const { tasks } = useTaskListCollections();
  const moves = useRef(0);

  const subscribe = useCallback(
    (heard: RowHeard) => {
      if (!open) return LISTEN_TO_NOTHING();

      const subscription = tasks.subscribeChanges(
        (changes) => {
          if (!changes.some(moved)) return;
          moves.current += 1;
          heard();
        },
        { includeInitialState: false },
      );

      return () => subscription.unsubscribe();
    },
    [tasks, open, moved],
  );

  const read = () => moves.current;

  return useSyncExternalStore(subscribe, read, read);
}

export interface TaskListRows {
  readonly task: (taskId: string) => TaskSummary | undefined;
  readonly agent: (agentId: string) => NamedAgentRow | undefined;
}

type NamedAgentRow = Pick<ListedAgent, "id" | "taskId" | "title" | "model" | "automationName">;

function namedAgentOf(row: ListedAgent | undefined): NamedAgentRow | undefined {
  if (row === undefined) return undefined;
  const { id, taskId, title, model, automationName } = row;

  return automationName === undefined
    ? { id, taskId, title, model }
    : { id, taskId, title, model, automationName };
}

function sameNamedAgent(a: NamedAgentRow | undefined, b: NamedAgentRow | undefined): boolean {
  return (
    a === b ||
    (a !== undefined &&
      b !== undefined &&
      a.taskId === b.taskId &&
      a.title === b.title &&
      a.model === b.model &&
      a.automationName === b.automationName)
  );
}

const countMove = (moves: number): number => moves + 1;

function rowReplaced<Row extends object>(change: ChangeMessage<Row, string>): boolean {
  return change.type !== "update" || change.previousValue !== change.value;
}

function namedAgentMoved(change: ChangeMessage<ListedAgent, string>): boolean {
  return (
    change.type !== "update" ||
    !sameNamedAgent(namedAgentOf(change.previousValue), namedAgentOf(change.value))
  );
}

function useMovesOf<Row extends object>(rows: AskedRows<Row>): number {
  const [moves, move] = useReducer(countMove, 0);

  useEffect(() => rows.listen(move), [rows]);

  return moves;
}

export function useTaskListRows(typedNames: TaskNames = NO_NAMES_TYPED): TaskListRows {
  const { tasks, agents } = useTaskListCollections();
  const taskRows = useMemo(() => askedRows(tasks, rowReplaced), [tasks]);
  const agentRows = useMemo(() => askedRows(agents, namedAgentMoved), [agents]);
  const taskMoves = useMovesOf(taskRows);
  const agentMoves = useMovesOf(agentRows);

  return useMemo(
    () => ({
      task: (taskId: string) => {
        const row = taskRows.read(taskId);

        return row === undefined ? undefined : renamedTask(row, typedNames);
      },
      agent: (agentId: string) => namedAgentOf(agentRows.read(agentId)),
    }),
    [taskRows, agentRows, typedNames, taskMoves, agentMoves],
  );
}

const TaskListCollectionsContext = createContext<TaskListCollections | undefined>(undefined);

export function TaskListCollectionsProvider({
  collections,
  children,
}: {
  collections: TaskListCollections;
  children: ReactNode;
}) {
  return <TaskListCollectionsContext value={collections}>{children}</TaskListCollectionsContext>;
}

export function useTaskListCollections(): TaskListCollections {
  const collections = use(TaskListCollectionsContext);

  if (collections === undefined) {
    throw new Error("The task list's collections are read outside the root that mounts them.");
  }

  return collections;
}

export function useManagerRepository(
  managerId: string,
  workspaceId: string,
  own: string | null,
): string | null {
  const collections = useTaskListCollections();

  const { data } = useLiveQuery((q) =>
    q
      .from({ task: collections.tasks })
      .where(({ task }) => eq(task.workspaceId, workspaceId))
      .where(({ task }) => eq(task.manager?.agentId, managerId))
      .select(({ task }) => ({ ...task, agents: undefined })),
  );

  return useMemo(() => mostUsedRepository(data, own), [data, own]);
}

function mostUsedRepository(
  tasks: readonly { readonly repository: string | null | undefined }[],
  own: string | null,
): string | null {
  const counts = new Map<string, number>();

  for (const { repository } of tasks) {
    if (repository === null || repository === undefined) continue;
    counts.set(repository, (counts.get(repository) ?? 0) + 1);
  }

  let most: string | null = own;
  let mostCount = own === null ? 0 : (counts.get(own) ?? 0);

  for (const [repository, count] of counts) {
    if (count > mostCount) {
      most = repository;
      mostCount = count;
    }
  }

  return most;
}
