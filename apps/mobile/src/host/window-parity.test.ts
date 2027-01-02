import { NodeFileSystem } from "@effect/platform-node";
import { it } from "@effect/vitest";
import {
  listedAgentOf,
  TASK_LIST_READ,
  type TaskListLiveRows,
  taskSummaryOf,
} from "@repo/features/task-list-live";
import type { TaskSummary } from "@repo/features/task-wire";
import { DEVICE_STORED } from "@repo/host/device-stored";
import { taskListFollowing } from "@repo/host/task-list-following";
import {
  AGENT_WINDOW,
  type AgentWindow,
  agentWindowWhere,
  managerAskedForAgent,
  managerAskedForTask,
  parentOfTask,
  starterOfAgent,
  TASK_WINDOW,
  type TaskWindow,
  taskOfAgent,
  taskWindowWhere,
  workspaceOfManager,
} from "@repo/host/task-list-windows";
import { poolOn } from "@repo/host/testing/pool-on-disk";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { ephemeral, invalidationBus, NOT_KEPT, type RowKind, type StoredKind } from "@repo/sync";
import { memoryQueryEngine, memoryRowStore } from "@repo/sync/memory-row-store";
import {
  AGENT_VIEWPORT,
  ENTITY_KIND,
  type EntityRows,
  PLAN_VIEWPORT,
  type QueryEngine,
  type RowStore,
  type ViewportCursor,
  type ViewportScope,
} from "@repo/sync/store-contract";
import { createLiveQueryCollection } from "@tanstack/react-db";
import { Effect, Schema, type Scope } from "effect";
import { describe, expect } from "vitest";
import { nodeOpenDatabaseAsync } from "./node-sqlite-stand-in.js";
import { sqliteQueryEngine, sqliteRowStore } from "./sqlite-row-store.js";
import { syncedAccountOpened } from "./synced-account.js";
import { tablesCarriedOver } from "./tables-carried.js";

type PlanRow = TaskListLiveRows["tasks"][number];

type AgentRow = TaskListLiveRows["agents"][number];

type SentRows = typeof TASK_LIST_READ.rows.Encoded;

interface WindowRows extends EntityRows {
  readonly plan: PlanRow;
  readonly agent: AgentRow;
}

const uuid = (last: number) => `00000000-0000-4000-8000-${String(last).padStart(12, "0")}`;

const MANAGER = uuid(901);
const OTHER_MANAGER = uuid(902);
const PARENT = uuid(1);
const FACE = { character: "orbit", color: "blue" };
const fromMessage = (agentId: string) => ({ agentId, chatId: uuid(800), how: "named" });

const plan = (id: number, change: Partial<SentRows["tasks"][number]> = {}) => ({
  id: uuid(id),
  workspaceId: "w1",
  name: `Task ${id}`,
  repository: null,
  ownerId: "u9",
  ownerName: "Dana",
  assigneeId: null,
  assigneeName: null,
  pinnedAt: null,
  pinPosition: null,
  createdAt: id,
  updatedAt: 10,
  status: "todo",
  priority: "none",
  number: id,
  ...change,
});

const DONE = { status: "done" };
const ASSIGNED = { assigneeId: "u1", assigneeName: "Ari" };
const OWNED = { ownerId: "u1", ownerName: "Ari" };
const MADE = { creatorActor: "agent", creatorAgentId: MANAGER };
const MANAGED = { managerAgentId: MANAGER, managerName: "Mo", managerFace: FACE };

const agent = (id: number, change: Partial<SentRows["agents"][number]> = {}) => ({
  id: uuid(id),
  taskId: null,
  workspaceId: "w1",
  model: "model",
  effort: "high",
  contextWindow: null,
  title: "Agent",
  brief: "prompt",
  repository: null,
  starterId: "u9",
  starterName: "Dana",
  automationId: null,
  automationName: null,
  archivedAt: null,
  archivedBy: null,
  archiverName: null,
  disabledServers: null,
  published: null,
  startedFrom: null,
  pinnedAt: null,
  pinPosition: null,
  createdAt: id,
  turnId: null,
  turnStatus: null,
  cancelRequested: null,
  queuedAt: null,
  startedAt: null,
  settledAt: null,
  turnSessionEnded: null,
  awaitingLineAt: null,
  ...change,
});

const STARTED = { starterId: "u1", starterName: "Ari" };

const ROWS = Schema.decodeUnknownSync(TASK_LIST_READ.rows)({
  tasks: [
    plan(1),
    plan(2, { parentTaskId: PARENT, status: "in-progress" }),
    plan(3, { ...DONE, parentTaskId: PARENT }),
    plan(4, { ...DONE, pinnedAt: 5 }),
    plan(5, { pinnedAt: 6, createdAt: 2 }),
    plan(6, { ...DONE, updatedAt: 50 }),
    plan(7, { status: "canceled", updatedAt: 49 }),
    plan(8, ASSIGNED),
    plan(9, { ...OWNED, ...DONE }),
    plan(10, { ...OWNED, ...ASSIGNED }),
    plan(11, { ...OWNED, workspaceId: "w2" }),
    plan(12, MADE),
    plan(13, { ...MANAGED, ...DONE }),
    plan(14, { ...MADE, ...MANAGED }),
    plan(15, { ...MANAGED, workspaceId: "w2" }),
    plan(16, { fromMessage: fromMessage(MANAGER) }),
    plan(17, { fromMessage: fromMessage(OTHER_MANAGER) }),
    plan(18, { workspaceId: "w2", number: 2 }),
    plan(19, { workspaceId: "w2", ...DONE, pinnedAt: 7 }),
  ],
  agents: [
    agent(101, STARTED),
    agent(102, { ...STARTED, worksFor: ["u2"] }),
    agent(103, { worksFor: ["u2", "u1"], createdAt: 101 }),
    agent(104, { worksFor: [] }),
    agent(105, { ...STARTED, archivedAt: 9 }),
    agent(106, { ...STARTED, workspaceId: "w2" }),
    agent(107, { taskId: PARENT }),
    agent(108, { taskId: PARENT, archivedAt: 9 }),
    agent(109, { startedByAgentId: MANAGER }),
    agent(110, { startedByAgentId: MANAGER, archivedAt: 9 }),
    agent(111, { fromMessage: fromMessage(MANAGER), archivedAt: 9 }),
    agent(112, { kind: "manager", face: FACE }),
    agent(113, { kind: "manager", face: FACE, archivedAt: 9 }),
    agent(114, { kind: "manager", face: FACE, taskId: PARENT }),
    agent(115, { kind: "manager", face: FACE, workspaceId: "w2" }),
  ],
});

const TASKS: readonly TaskSummary[] = ROWS.tasks.map((row) => taskSummaryOf(row, undefined));

const AGENTS = ROWS.agents.map((row) => listedAgentOf(row, false, undefined));

type PlanWhere = ViewportScope<typeof ENTITY_KIND.PLAN>["where"];

type AgentWhere = ViewportScope<typeof ENTITY_KIND.AGENT>["where"];

const newestFirst = <Row extends { readonly id: string; readonly createdAt: number }>(
  one: Row,
  other: Row,
) => other.createdAt - one.createdAt || (one.id < other.id ? 1 : -1);

const idsOf = (rows: readonly { readonly id: string }[]) => rows.map(({ id }) => id);

const copied = Effect.sync(() => {
  const following = taskListFollowing();
  following.write(1, { tasks: TASKS, taskAgents: AGENTS });

  return following.collections;
});

const tasksIn = Effect.fnUntraced(function* (window: TaskWindow) {
  const { tasks } = yield* copied;

  const query = createLiveQueryCollection((q) =>
    q
      .from({ task: tasks })
      .where(({ task }) => taskWindowWhere(task, window))
      .orderBy(({ task }) => task.createdAt, "desc")
      .orderBy(({ task }) => task.id, { direction: "desc", stringSort: "lexical" }),
  );

  return idsOf(yield* Effect.promise(() => query.toArrayWhenReady()));
});

const agentsIn = Effect.fnUntraced(function* (window: AgentWindow) {
  const { agents } = yield* copied;

  const query = createLiveQueryCollection((q) =>
    q
      .from({ agent: agents })
      .where(({ agent }) => agentWindowWhere(agent, window))
      .orderBy(({ agent }) => agent.createdAt)
      .orderBy(({ agent }) => agent.id, { stringSort: "lexical" }),
  );

  return idsOf(yield* Effect.promise(() => query.toArrayWhenReady()));
});

const tasksGrouped = (groupOf: (task: TaskSummary) => string | undefined, group: string) =>
  idsOf(TASKS.filter((task) => groupOf(task) === group).toSorted(newestFirst));

const agentsGrouped = (
  groupOf: (agent: (typeof AGENTS)[number]) => string | null | undefined,
  group: string,
) =>
  idsOf(
    AGENTS.filter((agent) => groupOf(agent) === group).toSorted((one, other) =>
      newestFirst(other, one),
    ),
  );

const WORKSPACES = ["w1", undefined] as const;

const named = (workspaceId: string | undefined) =>
  workspaceId === undefined ? "every workspace" : "one workspace";

interface TaskCase {
  readonly name: string;
  readonly where: PlanWhere;
  readonly window: TaskWindow;
}

interface AgentCase {
  readonly name: string;
  readonly where: AgentWhere;
  readonly window: AgentWindow;
}

const TASK_CASES: readonly TaskCase[] = [
  ...WORKSPACES.flatMap((workspaceId): readonly TaskCase[] => [
    {
      name: `open, ${named(workspaceId)}`,
      where: { by: PLAN_VIEWPORT.OPEN_OR_PINNED, workspaceId },
      window: { kind: TASK_WINDOW.OPEN, workspaceId },
    },
    {
      name: `a person's, ${named(workspaceId)}`,
      where: { by: PLAN_VIEWPORT.PERSON, userId: "u1", workspaceId },
      window: { kind: TASK_WINDOW.PERSON, userId: "u1", workspaceId },
    },
    {
      name: `about an agent, ${named(workspaceId)}`,
      where: { by: PLAN_VIEWPORT.ABOUT_AGENT, agentId: MANAGER, workspaceId },
      window: { kind: TASK_WINDOW.ABOUT_AGENT, agentId: MANAGER, workspaceId },
    },
    {
      name: `whole, ${named(workspaceId)}`,
      where: { by: PLAN_VIEWPORT.WORKSPACE, workspaceId },
      window: { kind: TASK_WINDOW.WORKSPACE, workspaceId },
    },
  ]),
  {
    name: "recent",
    where: { by: PLAN_VIEWPORT.RECENT, since: 50 },
    window: { kind: TASK_WINDOW.RECENT, since: 50 },
  },
  {
    name: "a number",
    where: { by: PLAN_VIEWPORT.NUMBER, number: 2 },
    window: { kind: TASK_WINDOW.NUMBERS, numbers: [2] },
  },
];

const AGENT_CASES: readonly AgentCase[] = WORKSPACES.flatMap(
  (workspaceId): readonly AgentCase[] => [
    {
      name: `working for a member, ${named(workspaceId)}`,
      where: { by: AGENT_VIEWPORT.WORKING_FOR, userId: "u1", workspaceId },
      window: { kind: AGENT_WINDOW.WORKING_FOR_MEMBER, userId: "u1", workspaceId },
    },
    {
      name: `unarchived, ${named(workspaceId)}`,
      where: { by: AGENT_VIEWPORT.WORKSPACE, workspaceId },
      window: { kind: AGENT_WINDOW.WORKSPACE, archived: false, workspaceId },
    },
    {
      name: `archived too, ${named(workspaceId)}`,
      where: { by: AGENT_VIEWPORT.WITH_ARCHIVED, workspaceId },
      window: { kind: AGENT_WINDOW.WORKSPACE, archived: true, workspaceId },
    },
  ],
);

const TASK_GROUPS: readonly {
  readonly name: string;
  readonly where: PlanWhere;
  readonly ids: readonly string[];
}[] = [
  {
    name: "under a parent",
    where: { by: PLAN_VIEWPORT.CHILDREN, parentTaskId: PARENT },
    ids: tasksGrouped(parentOfTask, PARENT),
  },
  {
    name: "asked for in a manager's chat",
    where: { by: PLAN_VIEWPORT.ASKED_IN, agentId: MANAGER },
    ids: tasksGrouped(managerAskedForTask, MANAGER),
  },
];

const AGENT_GROUPS: readonly {
  readonly name: string;
  readonly where: AgentWhere;
  readonly ids: readonly string[];
}[] = [
  {
    name: "on a task",
    where: { by: AGENT_VIEWPORT.TASK, taskId: PARENT },
    ids: agentsGrouped(taskOfAgent, PARENT),
  },
  {
    name: "started by an agent",
    where: { by: AGENT_VIEWPORT.STARTED_BY, agentId: MANAGER },
    ids: agentsGrouped(starterOfAgent, MANAGER),
  },
  {
    name: "asked for in a manager's chat",
    where: { by: AGENT_VIEWPORT.ASKED_IN, agentId: MANAGER },
    ids: agentsGrouped(managerAskedForAgent, MANAGER),
  },
  {
    name: "a workspace's managers",
    where: { by: AGENT_VIEWPORT.MANAGERS, workspaceId: "w1" },
    ids: agentsGrouped(workspaceOfManager, "w1"),
  },
];

const NO_COLUMNS = () => ({});

const storedIn = Effect.fnUntraced(function* (file: string) {
  const database = yield* syncedAccountOpened(nodeOpenDatabaseAsync, file);

  const store = sqliteRowStore<WindowRows>({
    database,
    bus: invalidationBus(),
    kinds: {
      turn: {},
      message: {},
      plan: {},
      agent: {},
      manager_thread: {},
      transcript_head: {},
      inbox_thread: {},
      inbox_message: {},
      task_record: {},
      comment_thread: {},
      page: {},
      revision: {},
    },
    hostColumns: {
      turn: NO_COLUMNS,
      message: NO_COLUMNS,
      plan: NO_COLUMNS,
      agent: NO_COLUMNS,
      manager_thread: NO_COLUMNS,
      transcript_head: NO_COLUMNS,
      inbox_thread: NO_COLUMNS,
      inbox_message: () => ({ words: "" }),
      task_record: NO_COLUMNS,
      comment_thread: NO_COLUMNS,
      page: NO_COLUMNS,
      revision: NO_COLUMNS,
    },
  });

  return { store, engine: sqliteQueryEngine<WindowRows>(database), sql: database.sql };
});

const onDisk = Effect.gen(function* () {
  const root = yield* temporaryDirectoryScoped().pipe(Effect.provide(NodeFileSystem.layer));

  return yield* storedIn(`${root}/account.sqlite`);
});

const carriedOnDisk = Effect.gen(function* () {
  const root = yield* temporaryDirectoryScoped().pipe(Effect.provide(NodeFileSystem.layer));
  const file = `${root}/account.sqlite`;
  const { pool, close } = yield* poolOn(file);

  const kept = <Row extends { readonly id: string }>(stored: StoredKind, rows: readonly Row[]) =>
    Effect.gen(function* () {
      const kind: RowKind<Row, never> = { key: ({ id }) => id, stored, drawn: () => undefined };

      const held = yield* pool.stand(kind, {
        redraw: () => Effect.void,
        confirmation: () => undefined,
        kept: ephemeral(NOT_KEPT.POOL),
        owns: true,
      });

      yield* held.answer(rows);
      yield* held.accepted;
    });

  yield* Effect.scoped(
    Effect.all([kept(DEVICE_STORED.PLAN, ROWS.tasks), kept(DEVICE_STORED.AGENT, ROWS.agents)]),
  );
  yield* close;

  const subject = yield* storedIn(file);

  yield* Effect.promise(() =>
    tablesCarriedOver(
      subject.sql,
      undefined,
      (_migration, step) => step(),
      (cause) => Promise.reject(cause),
    ),
  );

  return subject;
});

const inMemory = Effect.sync(() => {
  const store = memoryRowStore<WindowRows>();

  return { store, engine: memoryQueryEngine<WindowRows>(store, () => "") };
});

interface Subject {
  readonly store: RowStore<WindowRows, unknown>;
  readonly engine: QueryEngine<WindowRows, unknown>;
}

const filled = (subject: Effect.Effect<Subject, unknown, Scope.Scope>) =>
  Effect.tap(subject, ({ store }) =>
    store.commit([
      { kind: ENTITY_KIND.PLAN, upserts: ROWS.tasks, deletes: [] },
      { kind: ENTITY_KIND.AGENT, upserts: ROWS.agents, deletes: [] },
    ]),
  );

const paged = Effect.fnUntraced(function* (
  { engine }: Subject,
  scope: ViewportScope<typeof ENTITY_KIND.PLAN> | ViewportScope<typeof ENTITY_KIND.AGENT>,
) {
  const ids: string[] = [];
  let after: ViewportCursor | undefined;

  do {
    const page: { readonly rows: readonly { readonly id: string }[] } & {
      readonly nextCursor: ViewportCursor | undefined;
    } = yield* engine.viewport({ ...scope, limit: 2, after });

    ids.push(...idsOf(page.rows));
    after = page.nextCursor;
  } while (after !== undefined);

  return { ids, counted: yield* engine.count(scope) };
});

const drawnAs = (ids: readonly string[]) => ({ ids, counted: ids.length });

const BACKENDS: readonly {
  readonly backend: string;
  readonly subject: Effect.Effect<Subject, unknown, Scope.Scope>;
}[] = [
  { backend: "account.sqlite", subject: filled(onDisk) },
  { backend: "account.sqlite, carried over", subject: carriedOnDisk },
  { backend: "in memory", subject: filled(inMemory) },
];

describe.each(BACKENDS)("the task list's windows: $backend", ({ subject }) => {
  it.effect.each(TASK_CASES)("tasks: $name", ({ where, window }) =>
    Effect.gen(function* () {
      const ids = yield* tasksIn(window);
      expect(ids.length).toBeGreaterThan(0);
      expect(yield* paged(yield* subject, { kind: ENTITY_KIND.PLAN, where })).toEqual(drawnAs(ids));
    }),
  );

  it.effect.each(AGENT_CASES)("agents: $name", ({ where, window }) =>
    Effect.gen(function* () {
      const ids = yield* agentsIn(window);
      expect(ids.length).toBeGreaterThan(0);
      expect(yield* paged(yield* subject, { kind: ENTITY_KIND.AGENT, where })).toEqual(
        drawnAs(ids),
      );
    }),
  );

  it.effect.each(TASK_GROUPS)("tasks: $name", ({ where, ids }) =>
    Effect.gen(function* () {
      expect(ids.length).toBeGreaterThan(0);
      expect(yield* paged(yield* subject, { kind: ENTITY_KIND.PLAN, where })).toEqual(drawnAs(ids));
    }),
  );

  it.effect.each(AGENT_GROUPS)("agents: $name", ({ where, ids }) =>
    Effect.gen(function* () {
      expect(ids.length).toBeGreaterThan(0);
      expect(yield* paged(yield* subject, { kind: ENTITY_KIND.AGENT, where })).toEqual(
        drawnAs(ids),
      );
    }),
  );

  it.effect("tasks and agents by id", () =>
    Effect.gen(function* () {
      const { store } = yield* subject;
      const taskIds = [uuid(3), uuid(18), uuid(700)];
      const agentIds = [uuid(105), uuid(106), uuid(700)];

      const tasks = yield* store.getByKeys(ENTITY_KIND.PLAN, taskIds);
      const agents = yield* store.getByKeys(ENTITY_KIND.AGENT, agentIds);

      expect([...tasks.keys()].toSorted().toReversed()).toEqual(
        yield* tasksIn({ kind: TASK_WINDOW.IDS, ids: taskIds }),
      );
      expect([...agents.keys()].toSorted()).toEqual(
        yield* agentsIn({ kind: AGENT_WINDOW.IDS, ids: agentIds }),
      );
    }),
  );
});
