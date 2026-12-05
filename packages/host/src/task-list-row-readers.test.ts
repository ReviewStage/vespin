import assert from "node:assert/strict";
import type { TaskSummary } from "@repo/features/task-wire";
import { test } from "vitest";
import { taskListFollowing } from "./task-list-following.js";
import { listenToGroups, rowKeysInGroup } from "./task-list-row-readers.js";
import { parentOfTask } from "./task-list-windows.js";

function task(id: string, parentTaskId?: string): TaskSummary {
  return {
    id,
    workspaceId: "workspace",
    name: id,
    createdAt: 1,
    updatedAt: 1,
    repository: null,
    ...(parentTaskId !== undefined && { parentTaskId }),
  };
}

test("a group reader listening before the list is ready reads each move already filed", () => {
  const following = taskListFollowing();
  const { tasks } = following.collections;
  const told: { touched: string[]; underOne: string[]; underOther: string[] }[] = [];

  listenToGroups(tasks, parentOfTask, (touched) => {
    told.push({
      touched: [...touched].sort(),
      underOne: [...rowKeysInGroup(tasks, parentOfTask, "one")],
      underOther: [...rowKeysInGroup(tasks, parentOfTask, "other")],
    });
  });

  following.write(1, { tasks: [task("one"), task("other"), task("child", "one")] });
  following.write(2, { tasks: [task("one"), task("other"), task("child", "other")] });

  assert.deepEqual(told, [
    { touched: ["one"], underOne: ["child"], underOther: [] },
    { touched: ["one", "other"], underOne: [], underOther: ["child"] },
  ]);
});
