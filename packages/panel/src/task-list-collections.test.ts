// @vitest-environment jsdom

import assert from "node:assert/strict";
import type { TaskSummary } from "@repo/features/task-wire";
import { taskListFollowing } from "@repo/host/task-list-following";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, test } from "vitest";
import {
  TASKS_BELOW,
  TaskListCollectionsProvider,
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
