import { describe, expect, it } from "vitest";
import { orderTasks } from "./task-list-model.js";
import { TASK_ROW_FACE, taskReadsUnread, taskRowFace, visibleTaskRows } from "./task-tree-model.js";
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

describe("visible task rows", () => {
  function row(id: string, depth: number) {
    return { task: task(id, 100), depth, open: undefined };
  }

  it("ignores stale folds in empty and flat lists", () => {
    const first = row("first", 0);
    const second = row("second", 0);
    const opened = new Set(["first", "missing"]);

    expect(visibleTaskRows([], opened)).toEqual([]);
    expect(visibleTaskRows([first, second], opened)).toEqual([
      { row: first, hasChildren: false, open: false },
      { row: second, hasChildren: false, open: false },
    ]);
  });

  it("shows descendants in tree order at their original depths only while every ancestor is open", () => {
    const parent = row("parent", 0);
    const child = row("child", 1);
    const grandchild = row("grandchild", 2);
    const greatGrandchild = row("great-grandchild", 3);
    const sibling = row("sibling", 1);
    const nextRoot = row("next-root", 0);
    const rows = [parent, child, grandchild, greatGrandchild, sibling, nextRoot];

    expect(visibleTaskRows(rows, new Set(["child", "grandchild"]))).toEqual([
      { row: parent, hasChildren: true, open: false },
      { row: nextRoot, hasChildren: false, open: false },
    ]);
    expect(visibleTaskRows(rows, new Set(["parent", "grandchild"]))).toEqual([
      { row: parent, hasChildren: true, open: true },
      { row: child, hasChildren: true, open: false },
      { row: sibling, hasChildren: false, open: false },
      { row: nextRoot, hasChildren: false, open: false },
    ]);
    expect(visibleTaskRows(rows, new Set(["parent", "child", "grandchild"]))).toEqual([
      { row: parent, hasChildren: true, open: true },
      { row: child, hasChildren: true, open: true },
      { row: grandchild, hasChildren: true, open: true },
      { row: greatGrandchild, hasChildren: false, open: false },
      { row: sibling, hasChildren: false, open: false },
      { row: nextRoot, hasChildren: false, open: false },
    ]);
  });
});
