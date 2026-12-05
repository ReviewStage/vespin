import assert from "node:assert/strict";
import { TASK_STATUS, type TaskStatus, type TaskSummary } from "@repo/features/task-wire";
import { test } from "vitest";
import { taskListFollowing } from "./task-list-following.js";
import { askedRows, listenToGroups, rowKeysInGroup } from "./task-list-row-readers.js";
import { parentOfTask } from "./task-list-windows.js";

function task(id: string, parentTaskId?: string, status?: TaskStatus): TaskSummary {
  return {
    id,
    workspaceId: "workspace",
    name: id,
    createdAt: 1,
    updatedAt: 1,
    repository: null,
    ...(parentTaskId !== undefined && { parentTaskId }),
    ...(status !== undefined && { status }),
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

test("a reader of asked rows hears only a row it read arriving or moving", () => {
  const following = taskListFollowing();
  const { tasks } = following.collections;

  const marks = askedRows(
    tasks,
    (change) => change.type !== "update" || change.previousValue?.status !== change.value.status,
  );

  const old = task("old", undefined, TASK_STATUS.DONE);
  let told = false;

  marks.listen(() => {
    told = true;
  });
  marks.read("shown");

  const heard = [
    [old],
    [old, task("shown")],
    [old, { ...task("shown"), name: "renamed" }],
    [old, task("shown", undefined, TASK_STATUS.DONE)],
  ].map((rows, at) => {
    told = false;
    following.write(at + 1, { tasks: rows });

    return told;
  });

  assert.deepEqual(heard, [false, true, false, true]);
});

test("a reader of asked rows that listens after a row it read moved is told at once", () => {
  const following = taskListFollowing();
  const { tasks } = following.collections;
  const marks = askedRows(tasks, (change) => change.type !== "update");

  following.write(1, { tasks: [] });
  marks.read("shown");
  following.write(2, { tasks: [task("shown")] });

  let told = false;

  marks.listen(() => {
    told = true;
  });

  assert.equal(told, true);
});
