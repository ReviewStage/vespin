import { expect, it } from "vitest";
import { TASK_STATUS, type TaskSummary } from "./task-wire.js";
import {
  heldLetGo,
  heldWritten,
  NO_HELD_TASK_WRITES,
  TASK_HELD,
  type TaskHeldWrite,
  tasksWithWrites,
} from "./task-writes-drawn.js";

const TASK: TaskSummary = {
  id: "5ebf7192-3a6c-4d84-8fac-6b7c8d9eafb5",
  name: "Teammate invitations",
  workspaceId: "acme",
  status: TASK_STATUS.TODO,
  repository: null,
  createdAt: 1,
  updatedAt: 1,
};

it("draws the member's own status until its write settles, then the one someone else set meanwhile", () => {
  const write: TaskHeldWrite = { kind: TASK_HELD.STATUS, status: TASK_STATUS.DONE };
  const held = heldWritten(NO_HELD_TASK_WRITES, TASK.id, write);
  const theirs = [{ ...TASK, status: TASK_STATUS.CANCELED }];

  expect(tasksWithWrites(theirs, held)[0]?.status).toBe(TASK_STATUS.DONE);

  const settled = heldLetGo(held, TASK.id, write);

  expect(tasksWithWrites(theirs, settled)[0]?.status).toBe(TASK_STATUS.CANCELED);
});
