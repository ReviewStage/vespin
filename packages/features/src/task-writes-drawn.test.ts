// task-writes-drawn.test.ts -- a task's pin, read mark, priority and assignee stand as pressed while the list still holds the row before, and an older write's answer never lets go of a newer one.

import { describe, expect, it } from "vitest";
import { READ_MARK } from "./read-mark.js";
import { TASK_PRIORITY, type TaskSummary } from "./task-wire.js";
import {
  heldLetGo,
  heldWritten,
  NO_HELD_TASK_WRITES,
  TASK_HELD,
  tasksWithWrites,
} from "./task-writes-drawn.js";

/** A task the list holds unpinned, marked unread, assigned to Ada, at no priority. */
const ROW: TaskSummary = {
  id: "task-release",
  workspaceId: "workspace-acme",
  name: "Ship the release",
  repository: null,
  createdAt: 1_000,
  updatedAt: 2_000,
  markedUnread: true,
  readThrough: 1_500,
  assignee: { userId: "user-ada", name: "Ada" },
};

describe("a task's writes still out", () => {
  it("stand on the row the list still holds as it was, each as pressed", () => {
    const held = [
      { kind: TASK_HELD.PIN, pinned: true, at: 3_000 },
      { kind: TASK_HELD.READ, mark: READ_MARK.READ, at: 3_000 },
      { kind: TASK_HELD.PRIORITY, priority: TASK_PRIORITY.HIGH },
      { kind: TASK_HELD.ASSIGNEE, assignee: null },
    ] as const;

    const writes = held.reduce(
      (book, write) => heldWritten(book, ROW.id, write),
      NO_HELD_TASK_WRITES,
    );

    const [drawn] = tasksWithWrites([ROW], writes);

    expect(drawn?.pinnedAt).toBe(3_000);
    expect(drawn?.markedUnread).toBe(false);
    expect(drawn?.priority).toBe(TASK_PRIORITY.HIGH);
    expect(drawn?.assignee).toBeUndefined();
  });

  it("keep a newer pin when an older one is answered", () => {
    const pinned = { kind: TASK_HELD.PIN, pinned: true, at: 3_000 } as const;
    const unpinned = { kind: TASK_HELD.PIN, pinned: false, at: 3_100 } as const;
    const both = heldWritten(heldWritten(NO_HELD_TASK_WRITES, ROW.id, pinned), ROW.id, unpinned);
    const [drawn] = tasksWithWrites([ROW], heldLetGo(both, ROW.id, pinned));

    expect(drawn?.pinnedAt).toBeUndefined();
    expect(heldLetGo(heldLetGo(both, ROW.id, pinned), ROW.id, unpinned).size).toBe(0);
  });
});
