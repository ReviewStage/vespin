import { AGENT_KIND, AGENT_STATUS, type ListedAgent } from "@repo/features/agent-wire";
import type { TaskSummary } from "@repo/features/task-wire";
import {
  renamedTask,
  renamedTasks,
  sidebarTasks,
  type TaskNames,
} from "@repo/features/tasks-model";
import type { TaskListCollections } from "@repo/host/task-list-following";
import { listenToRow, type RowHeard } from "@repo/host/task-list-row-readers";
import {
  type ChangeMessage,
  type Collection,
  caseWhen,
  coalesce,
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

export function useNamedTasks(
  typedNames: TaskNames,
  order: NamedOrder,
  workspaceId?: string | undefined,
  asked = true,
): readonly TaskSummary[] {
  const collections = useTaskListCollections();

  const every = useLiveQuery((q) => {
    if (!asked) return undefined;

    const all = q
      .from({ task: collections.tasks })
      .orderBy(({ task }) => task.createdAt, "desc")
      .orderBy(({ task }) => task.id, { direction: "desc", stringSort: "lexical" });

    return workspaceId === undefined
      ? all
      : all.where(({ task }) => eq(task.workspaceId, workspaceId));
  }).data;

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

export function useFailedAgents(): readonly ListedAgent[] {
  const collections = useTaskListCollections();

  const { data } = useLiveQuery((q) =>
    q
      .from({ agent: collections.agents })
      .where(({ agent }) => eq(agent.status, AGENT_STATUS.FAILED))
      .select(({ agent }) => ({
        id: agent.id,
        taskId: agent.taskId,
        title: agent.title,
        model: agent.model,
        workspaceId: agent.workspaceId,
        settledAt: agent.settledAt,
        archivedAt: agent.archivedAt,
        readThrough: agent.readThrough,
        markedUnread: agent.markedUnread,
      })),
  );

  return useMemo(
    () =>
      data.flatMap((row): ListedAgent[] => {
        const agent = collections.agents.get(row.id);

        return agent === undefined ? [] : [agent];
      }),
    [data, collections.agents],
  );
}

export function useManagerWorkspaces(): ReadonlyMap<string, string> {
  const collections = useTaskListCollections();

  const { data } = useLiveQuery((q) =>
    q
      .from({ agent: collections.agents })
      .where(({ agent }) => eq(agent.kind, AGENT_KIND.MANAGER))
      .select(({ agent }) => ({ id: agent.id, workspaceId: agent.workspaceId })),
  );

  return useMemo(() => new Map(data.map((row) => [row.id, row.workspaceId])), [data]);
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

interface ParentIndex {
  readonly childrenOf: Map<string, Set<string>>;
  readonly parentOf: Map<string, string>;
}

const parentIndexes = new WeakMap<object, ParentIndex>();

function fileParent(index: ParentIndex, key: string, parentId: string | undefined): void {
  const was = index.parentOf.get(key);

  if (was === parentId) return;

  if (was !== undefined) {
    const filed = index.childrenOf.get(was);
    filed?.delete(key);

    if (filed?.size === 0) index.childrenOf.delete(was);
    index.parentOf.delete(key);
  }

  if (parentId === undefined || parentId === key) return;
  index.parentOf.set(key, parentId);
  index.childrenOf.set(parentId, (index.childrenOf.get(parentId) ?? new Set<string>()).add(key));
}

function parentIndexOf(tasks: Collection<TaskSummary, string>): ParentIndex {
  const known = parentIndexes.get(tasks);

  if (known !== undefined) return known;
  const index: ParentIndex = { childrenOf: new Map(), parentOf: new Map() };

  for (const [key, task] of tasks.entries()) fileParent(index, key, task.parentTaskId);
  tasks.subscribeChanges(
    (changes) => {
      for (const change of changes) {
        fileParent(
          index,
          change.key,
          change.type === "delete" ? undefined : change.value.parentTaskId,
        );
      }
    },
    { includeInitialState: false },
  );
  parentIndexes.set(tasks, index);

  return index;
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
  const index = parentIndexOf(tasks);
  const walked = new Set(roots);
  const below: TaskSummary[] = [];
  let edge = roots;

  while (edge.length > 0) {
    const next: string[] = [];

    for (const parentId of edge) {
      for (const key of index.childrenOf.get(parentId) ?? []) {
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
    (heard: RowHeard) => {
      const subscription = tasks.subscribeChanges(
        () => {
          const was = held.current;

          if (read() !== was) heard();
        },
        { includeInitialState: false },
      );

      return () => subscription.unsubscribe();
    },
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

interface AskedRows<Row, Read> {
  readonly read: Map<string, Read | undefined>;
  readonly stops: Map<string, () => void>;
  readonly pick: (row: Row | undefined) => Read | undefined;
  readonly same: (a: Read | undefined, b: Read | undefined) => boolean;
}

const countMove = (moves: number): number => moves + 1;

function followAsked<Row extends object, Read>(
  collection: Collection<Row, string>,
  asked: AskedRows<Row, Read>,
  moved: RowHeard,
): void {
  for (const [key, read] of asked.read) {
    if (asked.stops.has(key)) continue;

    const heard = () => {
      if (!asked.same(asked.read.get(key), asked.pick(collection.get(key)))) moved();
    };

    asked.stops.set(key, listenToRow(collection, key, heard));

    if (!asked.same(asked.pick(collection.get(key)), read)) moved();
  }
}

function stopFollowing(asked: Pick<AskedRows<object, unknown>, "stops">): void {
  for (const stop of asked.stops.values()) stop();
  asked.stops.clear();
}

export function useTaskListRows(typedNames: TaskNames = NO_NAMES_TYPED): TaskListRows {
  const collections = useTaskListCollections();

  const asked = useRef<{
    tasks: AskedRows<TaskSummary, TaskSummary>;
    agents: AskedRows<ListedAgent, NamedAgentRow>;
  }>({
    tasks: { read: new Map(), stops: new Map(), pick: (row) => row, same: Object.is },
    agents: { read: new Map(), stops: new Map(), pick: namedAgentOf, same: sameNamedAgent },
  }).current;

  const [moves, moved] = useReducer(countMove, 0);
  useEffect(() => {
    followAsked(collections.tasks, asked.tasks, moved);
    followAsked(collections.agents, asked.agents, moved);
  });
  useEffect(
    () => () => {
      stopFollowing(asked.tasks);
      stopFollowing(asked.agents);
    },
    [collections, asked],
  );

  return useMemo(
    () => ({
      task: (taskId: string) => {
        const row = collections.tasks.get(taskId);
        asked.tasks.read.set(taskId, row);

        return row === undefined ? undefined : renamedTask(row, typedNames);
      },
      agent: (agentId: string) => {
        const row = namedAgentOf(collections.agents.get(agentId));
        asked.agents.read.set(agentId, row);

        return row;
      },
    }),
    [collections, asked, typedNames, moves],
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
