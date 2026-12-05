// @vitest-environment jsdom

import assert from "node:assert/strict";
import { AGENT_KIND, AGENT_STATUS, type ListedAgent } from "@repo/features/agent-wire";
import type { TaskSummary } from "@repo/features/task-wire";
import { taskListFollowing } from "@repo/host/task-list-following";
import { Activity, act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, test } from "vitest";
import {
  TASKS_BELOW,
  TaskListCollectionsProvider,
  useManagerWorkspaces,
  useTaskListRows,
  useTasksBelow,
} from "./task-list-collections.js";

const ROOT_IDS = ["parent"];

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
