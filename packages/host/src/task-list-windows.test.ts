import { AGENT_KIND } from "@repo/features/agent-wire";
import { listedAgentOf, taskSummaryOf } from "@repo/features/task-list-live";
import { TASK_STATUS, type TaskStatus } from "@repo/features/task-wire";
import {
  type Collection,
  createCollection,
  createLiveQueryCollection,
  localOnlyCollectionOptions,
} from "@tanstack/db";
import { expect, test } from "vitest";
import type { AgentRow, PlanRow } from "./task-list-rows.js";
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
} from "./task-list-windows.js";
import { agentListRow, planListRow } from "./testing/task-list-rows.js";

/**
 * task-list-windows.test.ts -- each window a screen reads holds the rows
 * that screen draws and no other, over the list as the host draws it and
 * over the rows the pool keeps alike: the Tasks tab's open work keeps a
 * pinned settled task and leaves a settled unpinned one out, a parent's
 * children come whatever their status, a person's tasks are those they are
 * on or made, and an agent window leaves the archived out unless it says so.
 */

const ACME = "workspace-acme";
const OTHER = "workspace-other";
const ADA = "user-ada";
const GRACE = "user-grace";

/** A plan of `ACME` standing in `status`, started at `createdAt`. */
function plan(id: string, status: TaskStatus, createdAt: number, more: Partial<PlanRow> = {}) {
  return {
    ...planListRow(id, id),
    workspaceId: ACME,
    ownerId: GRACE,
    ownerName: "Grace",
    createdAt,
    updatedAt: createdAt,
    status,
    ...more,
  } satisfies PlanRow;
}

const PLANS: readonly PlanRow[] = [
  plan("open-todo", TASK_STATUS.TODO, 10, { assigneeId: ADA, assigneeName: "Ada" }),
  plan("open-backlog", TASK_STATUS.BACKLOG, 20),
  plan("done-pinned", TASK_STATUS.DONE, 30, { pinnedAt: 31 }),
  plan("done-child", TASK_STATUS.DONE, 40, { parentTaskId: "open-todo" }),
  plan("canceled-old", TASK_STATUS.CANCELED, 50, { ownerId: ADA, ownerName: "Ada" }),
  plan("elsewhere-open", TASK_STATUS.IN_PROGRESS, 60, { workspaceId: OTHER }),
  plan("made-by-manager", TASK_STATUS.DONE, 70, {
    creatorActor: "agent",
    creatorAgentId: "manager",
  }),
];

/** An agent of `ACME` on `taskId`, started by Grace. */
function agent(id: string, taskId: string | null, more: Partial<AgentRow> = {}) {
  return {
    ...agentListRow(taskId ?? "", 0),
    id,
    taskId,
    workspaceId: ACME,
    starterId: GRACE,
    starterName: "Grace",
    ...more,
  } satisfies AgentRow;
}

const AGENTS: readonly AgentRow[] = [
  agent("on-todo", "open-todo", { starterId: ADA, starterName: "Ada" }),
  agent("on-todo-archived", "open-todo", { archivedAt: 5 }),
  agent("by-manager", "open-backlog", { startedByAgentId: "manager" }),
  agent("manager", null, { kind: AGENT_KIND.MANAGER }),
  agent("elsewhere", "elsewhere-open", { workspaceId: OTHER }),
  agent("continues-on-todo", "open-todo", {
    startedFrom: { agentId: "on-todo", steps: 1, totalSteps: 1 },
  }),
];

/** A live query over the rows, as a window reads them. */
interface Read {
  readonly preload: () => Promise<void>;
  readonly values: () => Iterable<{ readonly id: string }>;
}

/** The ids of the rows `where` keeps of `rows`, in the order they were laid. */
async function kept<Row extends { readonly id: string }>(
  rows: readonly Row[],
  where: (row: Collection<Row, string>) => Read,
): Promise<readonly string[]> {
  const source = createCollection(
    localOnlyCollectionOptions<Row, string>({ getKey: (row) => row.id, initialData: [...rows] }),
  );

  const query = where(source);
  await query.preload();
  const ids = new Set([...query.values()].map((row) => row.id));

  return rows.flatMap(({ id }) => (ids.has(id) ? [id] : []));
}

test.each<[string, TaskWindow, readonly string[]]>([
  [
    "the open work keeps every unsettled task and every pinned one of the workspace, never a settled unpinned one",
    { kind: TASK_WINDOW.OPEN, workspaceId: ACME },
    ["open-todo", "open-backlog", "done-pinned"],
  ],
  [
    "a parent's children come whatever their status",
    { kind: TASK_WINDOW.CHILDREN, parentIds: ["open-todo"] },
    ["done-child"],
  ],
  [
    "a person's tasks are those they are on or made",
    { kind: TASK_WINDOW.PERSON, workspaceId: ACME, userId: ADA },
    ["open-todo", "canceled-old"],
  ],
  [
    "the recent tasks are those started since, and every open one in any workspace",
    { kind: TASK_WINDOW.RECENT, since: 45 },
    ["open-todo", "open-backlog", "canceled-old", "elsewhere-open", "made-by-manager"],
  ],
  [
    "New task's relations are the workspace's unsettled tasks and the parent whatever its status",
    { kind: TASK_WINDOW.UNSETTLED, workspaceId: ACME, ids: ["done-child"] },
    ["open-todo", "open-backlog", "done-child"],
  ],
  [
    "the live list is the workspace's open and pinned tasks and those touched since",
    { kind: TASK_WINDOW.LIVE, workspaceId: ACME, since: 45 },
    ["open-todo", "open-backlog", "done-pinned", "canceled-old", "made-by-manager"],
  ],
  [
    "a search finds every task of the workspace the list holds, a settled one past its days among them",
    { kind: TASK_WINDOW.FOUND, workspaceId: ACME },
    ["open-todo", "open-backlog", "done-pinned", "done-child", "canceled-old", "made-by-manager"],
  ],
  [
    "an agent's made tasks are those it made",
    { kind: TASK_WINDOW.MADE_BY_AGENT, workspaceId: ACME, agentId: "manager" },
    ["made-by-manager"],
  ],
])("%s, over the summaries and the rows alike", async (_, window, expected) => {
  const summaries = await kept(
    PLANS.map((row) => taskSummaryOf(row, undefined)),
    (tasks) =>
      createLiveQueryCollection((q) =>
        q.from({ task: tasks }).where(({ task }) => taskWindowWhere(task, window)),
      ),
  );

  const rows = await kept(PLANS, (plans) =>
    createLiveQueryCollection((q) =>
      q.from({ plan: plans }).where(({ plan }) => planWindowWhere(plan, window)),
    ),
  );

  expect({ summaries, rows }).toEqual({ summaries: expected, rows: expected });
});

test.each<[string, AgentWindow, readonly string[]]>([
  [
    "a task's agents leave the archived out unless the window takes them",
    { kind: AGENT_WINDOW.ON_TASKS, taskIds: ["open-todo"], archived: false },
    ["on-todo", "continues-on-todo"],
  ],
  [
    "a task's agents with the archived",
    { kind: AGENT_WINDOW.ON_TASKS, taskIds: ["open-todo"], archived: true },
    ["on-todo", "on-todo-archived", "continues-on-todo"],
  ],
  [
    "a member's agents are those they started in the workspace",
    { kind: AGENT_WINDOW.STARTED_BY_MEMBER, workspaceId: ACME, userId: ADA },
    ["on-todo"],
  ],
  [
    "a workspace's Managers are its agents of that kind on no task",
    { kind: AGENT_WINDOW.MANAGERS, workspaceId: ACME },
    ["manager"],
  ],
])("%s, over the summaries and the rows alike", async (_, window, expected) => {
  const summaries = await kept(
    AGENTS.map((row) => listedAgentOf(row, false, undefined)),
    (agents) =>
      createLiveQueryCollection((q) =>
        q.from({ agent: agents }).where(({ agent }) => agentWindowWhere(agent, window)),
      ),
  );

  const rows = await kept(AGENTS, (agents) =>
    createLiveQueryCollection((q) =>
      q.from({ agent: agents }).where(({ agent }) => agentRowWindowWhere(agent, window)),
    ),
  );

  expect({ summaries, rows }).toEqual({ summaries: expected, rows: expected });
});

test("an agent's continuations are the agents started from it", async () => {
  const ids = await kept(AGENTS, (agents) =>
    createLiveQueryCollection((q) =>
      q.from({ agent: agents }).where(({ agent }) => continuingWhere(agent, ["on-todo"])),
    ),
  );

  expect(ids).toEqual(["continues-on-todo"]);
});
