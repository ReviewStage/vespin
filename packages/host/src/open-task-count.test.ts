import { TASK_STATUS, type TaskStatus, type TaskSummary } from "@repo/features/task-wire";
import { expect, test } from "vitest";
import { openTaskCount } from "./open-task-count.js";
import { taskListFollowing } from "./task-list-following.js";

function task(id: string, status?: TaskStatus, workspaceId = "workspace"): TaskSummary {
  return {
    id,
    workspaceId,
    name: id,
    createdAt: 1,
    updatedAt: 1,
    repository: null,
    ...(status !== undefined && { status }),
  };
}

test("every listener reads the open count as it follows tasks landing, settling, reopening, moving workspace, and leaving", () => {
  const following = taskListFollowing();
  const count = openTaskCount(following.collections.tasks, "workspace");
  const seen: number[] = [];
  const otherSeen: number[] = [];
  const stop = count.listen(() => seen.push(count.read()));
  const stopOther = count.listen(() => otherSeen.push(count.read()));

  following.write(1, {
    tasks: [
      task("one"),
      task("two", TASK_STATUS.IN_PROGRESS),
      task("done", TASK_STATUS.DONE),
      task("elsewhere", undefined, "other"),
    ],
  });
  following.write(2, {
    tasks: [
      task("one", TASK_STATUS.CANCELED),
      task("two", TASK_STATUS.IN_PROGRESS),
      task("done", TASK_STATUS.TODO),
      task("elsewhere"),
    ],
  });
  following.write(3, { tasks: [task("two", TASK_STATUS.IN_PROGRESS)] });
  stop();
  stopOther();

  expect(seen).toEqual([2, 3, 1]);
  expect(otherSeen).toEqual([2, 3, 1]);
  expect(count.read()).toBe(1);
});
