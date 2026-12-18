import { describe, expect, it } from "vitest";
import { orderTasks } from "./task-list-model.js";
import { TASK_ROW_FACE, taskReadsUnread, taskRowFace } from "./task-tree-model.js";
import type { TaskSummary } from "./task-wire.js";

function task(name: string, createdAt: number): TaskSummary {
  return {
    id: name,
    workspaceId: "workspace",
    name,
    createdAt,
    updatedAt: createdAt,
    repository: null,
    readThrough: 1_000,
  };
}

describe("task activity", () => {
  it("orders by agent activity, completion and creation, reads unread on agent activity and creation, and never counts a description save", () => {
    const edited = { ...task("Edited", 100), updatedAt: 5_000 };

    const worked = {
      ...task("Worked", 200),
      agents: { total: 1, working: 0, pullRequestTotal: 0, activityAt: 3_000 },
    };

    const finished = { ...task("Finished", 300), completedAt: 2_000 };
    const created = task("Created", 1_500);

    expect(orderTasks([edited, created, finished, worked]).map((each) => each.name)).toEqual([
      "Worked",
      "Finished",
      "Created",
      "Edited",
    ]);

    expect([edited, worked, finished, created].map(taskReadsUnread)).toEqual([
      false,
      true,
      false,
      true,
    ]);
  });
});

describe("task row face", () => {
  it("marks an unassigned task only once the workspace is known to have other members", () => {
    const unassigned = task("Unassigned", 100);
    const theirs = { ...unassigned, assignee: { userId: "ada", name: "Ada" } };

    expect([undefined, 1, 3].map((count) => taskRowFace(unassigned, "reader", count))).toEqual([
      undefined,
      undefined,
      { kind: TASK_ROW_FACE.NOBODY },
    ]);

    expect(taskRowFace(theirs, "reader", undefined)).toEqual({
      kind: TASK_ROW_FACE.PERSON,
      userId: "ada",
      name: "Ada",
    });
  });
});
