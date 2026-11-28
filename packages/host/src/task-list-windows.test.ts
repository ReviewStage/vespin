import { AGENT_KIND, type ListedAgent } from "@repo/features/agent-wire";
import { TASK_STATUS, type TaskStatus, type TaskSummary } from "@repo/features/task-wire";
import {
  type Collection,
  createCollection,
  createLiveQueryCollection,
  localOnlyCollectionOptions,
} from "@tanstack/db";
import { expect, test } from "vitest";
import {
  AGENT_WINDOW,
  type AgentWindow,
  agentWindowWhere,
  TASK_WINDOW,
  type TaskWindow,
  taskWindowWhere,
} from "./task-list-windows.js";

/**
 * task-list-windows.test.ts -- each window a screen reads holds the rows
 * that screen draws and no other: the Tasks tab's open work keeps a pinned
 * settled task and leaves a settled unpinned one out, a parent's children
 * come whatever their status, a person's tasks are those they are on or
 * made, and an agent window leaves the archived out unless it says so.
 */

const ACME = "workspace-acme";
const OTHER = "workspace-other";
const ADA = "user-ada";
const GRACE = "user-grace";

/** A task of `workspaceId` standing in `status`, started at `createdAt`. */
function task(
  id: string,
  status: TaskStatus,
  createdAt: number,
  more: Partial<TaskSummary> = {},
): TaskSummary {
  return {
    id,
    workspaceId: ACME,
    name: id,
    createdAt,
    updatedAt: createdAt,
    openedAt: createdAt,
    repository: null,
    status,
    ...more,
  };
}

const TASKS: readonly TaskSummary[] = [
  task("open-todo", TASK_STATUS.TODO, 10, { assignee: { userId: ADA, name: "Ada" } }),
  task("open-backlog", TASK_STATUS.BACKLOG, 20),
  task("done-pinned", TASK_STATUS.DONE, 30, { pinnedAt: 31 }),
  task("done-child", TASK_STATUS.DONE, 40, { parentTaskId: "open-todo" }),
  task("canceled-old", TASK_STATUS.CANCELED, 50, { createdBy: { userId: ADA, name: "Ada" } }),
  task("elsewhere-open", TASK_STATUS.IN_PROGRESS, 60, { workspaceId: OTHER }),
  task("made-by-manager", TASK_STATUS.DONE, 70, {
    origin: { actor: "agent", agentId: "manager" },
  }),
];

/** An agent of `ACME` on `taskId`, started by `starter`. */
function agent(id: string, taskId: string | null, more: Partial<ListedAgent> = {}): ListedAgent {
  // SAFETY: a window filters on the fields set here alone, so the rest of an agent's summary, which no filter reads, is left out.
  return {
    id,
    taskId,
    workspaceId: ACME,
    title: id,
    model: "anthropic/claude-opus-5.5",
    status: "running",
    createdAt: 0,
    ...more,
  } as ListedAgent;
}

const AGENTS: readonly ListedAgent[] = [
  agent("on-todo", "open-todo", { startedBy: { userId: ADA, name: "Ada" } }),
  agent("on-todo-archived", "open-todo", { archivedAt: 5 }),
  agent("by-manager", "open-backlog", { startedByAgentId: "manager" }),
  agent("manager", null, { kind: AGENT_KIND.MANAGER, startedBy: { userId: GRACE, name: "Grace" } }),
  agent("elsewhere", "elsewhere-open", { workspaceId: OTHER }),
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
    "an agent's made tasks are those it made",
    { kind: TASK_WINDOW.MADE_BY_AGENT, workspaceId: ACME, agentId: "manager" },
    ["made-by-manager"],
  ],
])("%s", async (_, window, expected) => {
  const ids = await kept(TASKS, (tasks) =>
    createLiveQueryCollection((q) =>
      q.from({ task: tasks }).where(({ task }) => taskWindowWhere(task, window)),
    ),
  );

  expect(ids).toEqual(expected);
});

test.each<[string, AgentWindow, readonly string[]]>([
  [
    "a task's agents leave the archived out unless the window takes them",
    { kind: AGENT_WINDOW.ON_TASKS, taskIds: ["open-todo"], archived: false },
    ["on-todo"],
  ],
  [
    "a task's agents with the archived",
    { kind: AGENT_WINDOW.ON_TASKS, taskIds: ["open-todo"], archived: true },
    ["on-todo", "on-todo-archived"],
  ],
  [
    "a member's agents are those they started in the workspace",
    { kind: AGENT_WINDOW.STARTED_BY_MEMBER, workspaceId: ACME, userId: GRACE },
    ["manager"],
  ],
  [
    "a workspace's Managers are its agents of that kind on no task",
    { kind: AGENT_WINDOW.MANAGERS, workspaceId: ACME },
    ["manager"],
  ],
])("%s", async (_, window, expected) => {
  const ids = await kept(AGENTS, (agents) =>
    createLiveQueryCollection((q) =>
      q.from({ agent: agents }).where(({ agent }) => agentWindowWhere(agent, window)),
    ),
  );

  expect(ids).toEqual(expected);
});
