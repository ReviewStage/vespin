// @vitest-environment jsdom

import assert from "node:assert/strict";
import { AGENT_KIND, AGENT_STATUS, type ListedAgent } from "@repo/features/agent-wire";
import { TASK_STATUS, type TaskSummary } from "@repo/features/task-wire";
import type { TaskListParts } from "@repo/features/tasks-view";
import { pagedTaskListDelivery, type TaskListRowsWanted } from "@repo/host/app-state";
import { taskListFollowing } from "@repo/host/task-list-following";
import { Activity, act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import {
  NAMED_ORDER,
  TASKS_BELOW,
  TaskListCollectionsProvider,
  useAgentPending,
  useManagerWorkspaces,
  useNamedTasks,
  useNamedTasksAtRest,
  useTaskAgentsPending,
  useTaskListRows,
  useTasksAbout,
  useTasksBelow,
  useWorkspaceTasksWhileOpen,
} from "./task-list-collections.js";

const ROOT_IDS = ["parent"];

const NO_TASK_IDS: readonly string[] = [];

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
});

function task(id: string, parentTaskId?: string, workspaceId = "workspace"): TaskSummary {
  return {
    id,
    workspaceId,
    name: id,
    createdAt: 1,
    updatedAt: 1,
    repository: null,
    ...(parentTaskId !== undefined && { parentTaskId }),
  };
}

function agent(id: string, title: string): ListedAgent {
  return {
    id,
    taskId: "parent",
    model: "claude-opus-5-5",
    effort: "high",
    title,
    createdAt: 1,
    status: AGENT_STATUS.COMPLETED,
    turnId: null,
    workspaceId: "workspace",
    repository: null,
    startedBy: { userId: "user", name: "Reader" },
  };
}

test("a task moved under another joins its sub-tasks, and one moved away or to another workspace leaves", () => {
  const following = taskListFollowing();
  let version = 0;

  const lay = (tasks: readonly TaskSummary[]) => {
    version += 1;
    following.write(version, { tasks });
  };

  let drawn: readonly string[] = [];

  function Probe() {
    drawn = useTasksBelow(ROOT_IDS, TASKS_BELOW.DESCENDANTS, "workspace").map((each) => each.id);

    return null;
  }

  lay([task("parent"), task("child", "parent"), task("grandchild", "child"), task("other")]);
  const root = createRoot(document.createElement("div"));
  roots.push(root);
  act(() =>
    root.render(
      createElement(TaskListCollectionsProvider, {
        collections: following.collections,
        children: createElement(Probe),
      }),
    ),
  );

  assert.deepEqual(drawn, ["child", "grandchild"]);

  act(() =>
    lay([task("parent"), task("child"), task("grandchild", "child"), task("other", "parent")]),
  );

  assert.deepEqual(drawn, ["other"]);

  act(() => lay([task("parent"), task("other", "parent", "elsewhere")]));

  assert.deepEqual(drawn, []);
});

test("an agent a reader named is drawn under its new title once renamed", () => {
  const following = taskListFollowing();
  let drawn: string | null | undefined;

  function Probe() {
    drawn = useTaskListRows().agent("agent")?.title;

    return null;
  }

  following.write(1, { tasks: [task("parent")], taskAgents: [agent("agent", "first")] });
  const root = createRoot(document.createElement("div"));
  roots.push(root);
  act(() =>
    root.render(
      createElement(TaskListCollectionsProvider, {
        collections: following.collections,
        children: createElement(Probe),
      }),
    ),
  );

  act(() =>
    following.write(2, { tasks: [task("parent")], taskAgents: [agent("agent", "renamed")] }),
  );

  assert.equal(drawn, "renamed");
});

function manager(id: string, workspaceId: string): ListedAgent {
  return {
    id,
    taskId: null,
    model: "claude-opus-5-5",
    effort: "high",
    title: id,
    createdAt: 1,
    status: AGENT_STATUS.COMPLETED,
    turnId: null,
    workspaceId,
    repository: null,
    kind: AGENT_KIND.MANAGER,
  };
}

test("a Manager that moved workspace while its reader was hidden reads in its new workspace once shown", () => {
  const following = taskListFollowing();
  let drawn: ReadonlyMap<string, string> = new Map();

  function Probe() {
    drawn = useManagerWorkspaces();

    return null;
  }

  const draw = (mode: "visible" | "hidden") =>
    root.render(
      createElement(TaskListCollectionsProvider, {
        collections: following.collections,
        children: createElement(Activity, { mode, children: createElement(Probe) }),
      }),
    );

  following.write(1, { tasks: [], taskAgents: [manager("chief", "first")] });
  const root = createRoot(document.createElement("div"));
  roots.push(root);
  act(() => draw("visible"));

  assert.equal(drawn.get("chief"), "first");

  act(() => draw("hidden"));
  act(() => following.write(2, { tasks: [], taskAgents: [manager("chief", "second")] }));
  act(() => draw("visible"));

  assert.equal(drawn.get("chief"), "second");
});

test("an archived agent and a settled task's agents opened during paging stay pending until main answers, then draw whole", () => {
  const wants: TaskListRowsWanted[] = [];

  const following = taskListFollowing({
    page: () => undefined,
    want: (_ask, wanted) => wants.push(wanted),
    afterPaint: () => () => undefined,
  });

  const done: TaskSummary = { ...task("parent"), status: TASK_STATUS.DONE };
  const archived: ListedAgent = { ...agent("archived", "archived"), archivedAt: 2 };
  const first: TaskListParts = { tasks: [done], taskAgents: [] };
  following.write(1, first, { more: true, answered: 0 });

  let drawn:
    | { readonly agent: boolean; readonly agents: boolean; readonly row: boolean }
    | undefined;

  function Probe() {
    drawn = {
      agent: useAgentPending(archived.id),
      agents: useTaskAgentsPending(done.id),
      row: useTaskListRows().agent(archived.id) !== undefined,
    };

    return null;
  }

  const root = createRoot(document.createElement("div"));
  roots.push(root);
  act(() =>
    root.render(
      createElement(TaskListCollectionsProvider, {
        collections: following.collections,
        children: createElement(Probe),
      }),
    ),
  );

  assert.deepEqual(drawn, { agent: true, agents: true, row: false });
  assert.deepEqual(
    wants.flatMap((wanted) => wanted.agentIds),
    [archived.id],
  );
  assert.deepEqual(
    wants.flatMap((wanted) => wanted.agentsOfTasks),
    [done.id],
  );

  const answered = { tasks: [done], taskAgents: [archived] };

  act(() => {
    const delivery = pagedTaskListDelivery(
      { parts: first, more: true, answered: 0 },
      { parts: answered, more: true, answered: wants.length },
      2,
    );

    if (delivery !== undefined) following.deliver(delivery);
  });

  assert.deepEqual(drawn, { agent: false, agents: false, row: true });
  assert.equal(following.collections.paging.complete(), false);
});

test("the tasks page, the palette, a person's page and the open menu list a workspace's tasks in one order", () => {
  const following = taskListFollowing();
  const typedNames = new Map([["b", "typed"]]);
  const assignee = { userId: "user", name: "Reader" };

  const assigned = (id: string, more: Partial<TaskSummary> = {}): TaskSummary => ({
    ...task(id),
    assignee,
    ...more,
  });

  const drawn = new Map<string, readonly TaskSummary[]>();

  function Probe() {
    const pinnedFirst = NAMED_ORDER.PINNED_FIRST;
    drawn.set("page", useNamedTasks(typedNames, pinnedFirst, "workspace"));
    drawn.set("palette", useNamedTasksAtRest(typedNames, pinnedFirst, "workspace"));
    drawn.set(
      "person",
      useTasksAbout(typedNames, "workspace", { userId: "user", taskIds: NO_TASK_IDS }),
    );
    drawn.set("menu", useWorkspaceTasksWhileOpen(typedNames, "workspace", true));

    return null;
  }

  following.write(1, {
    tasks: [
      assigned("B"),
      assigned("pinned", { createdAt: 0, pinnedAt: 1 }),
      assigned("elsewhere", { workspaceId: "elsewhere", createdAt: 3 }),
      assigned("b"),
      assigned("a"),
      assigned("newest", { createdAt: 2 }),
    ],
  });
  const root = createRoot(document.createElement("div"));
  roots.push(root);
  act(() =>
    root.render(
      createElement(TaskListCollectionsProvider, {
        collections: following.collections,
        children: createElement(Probe),
      }),
    ),
  );

  const names = ["pinned", "newest", "typed", "a", "B"];

  expect(
    Object.fromEntries([...drawn].map(([list, tasks]) => [list, tasks.map(({ name }) => name)])),
  ).toEqual({ page: names, palette: names, person: names, menu: names });
});
