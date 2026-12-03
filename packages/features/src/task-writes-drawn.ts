/**
 * task-writes-drawn.ts -- a task's row as a window draws it while the reader's own writes to it are out: its priority, its assignee, its pin, and its read mark as each press set them, laid over the row the list holds until the service answers.
 *
 * The host draws these writes over its read at once, but a window reading
 * the list's copy sees them only on the host's next delivery. So a window
 * keeps the writes it sent, one of each kind for a task, the newest, and
 * lays them over the rows it reads (`tasksWithWrites`), letting each go once
 * the service answers it (`heldLetGo`), by when the list carries the host's
 * own draw, or has taken it back.
 */

import { pinStampsAfter } from "./pin-order.js";
import { markedAs, type ReadMark } from "./read-mark.js";
import type { TaskPriority, TaskSummary } from "./task-wire.js";

/** What a held write sets on a task's row. */
export const TASK_HELD = {
  PRIORITY: "priority",
  ASSIGNEE: "assignee",
  PIN: "pin",
  READ: "read",
} as const;

export type TaskHeldKind = (typeof TASK_HELD)[keyof typeof TASK_HELD];

/** A member a task is assigned to, by id and the name the row draws them by. */
interface HeldAssignee {
  readonly userId: string;
  readonly name: string;
}

/** One write a press sent on a task's row and the service has not answered, made at `at`. */
export type TaskHeldWrite =
  | { readonly kind: typeof TASK_HELD.PRIORITY; readonly priority: TaskPriority }
  | { readonly kind: typeof TASK_HELD.ASSIGNEE; readonly assignee: HeldAssignee | null }
  | { readonly kind: typeof TASK_HELD.PIN; readonly pinned: boolean; readonly at: number }
  | { readonly kind: typeof TASK_HELD.READ; readonly mark: ReadMark; readonly at: number };

/** The writes out, by task, then by what each sets, the newest of each kind. */
export type HeldTaskWrites = ReadonlyMap<string, ReadonlyMap<TaskHeldKind, TaskHeldWrite>>;

/** No write out. */
export const NO_HELD_TASK_WRITES: HeldTaskWrites = new Map();

/** `task` with `write` laid over it. */
function withWrite(task: TaskSummary, write: TaskHeldWrite): TaskSummary {
  switch (write.kind) {
    case TASK_HELD.PRIORITY:
      return { ...task, priority: write.priority };
    case TASK_HELD.ASSIGNEE: {
      if (write.assignee !== null) return { ...task, assignee: write.assignee };
      const { assignee: _gone, ...unassigned } = task;

      return unassigned;
    }

    case TASK_HELD.PIN: {
      const { pinnedAt, pinPosition } = pinStampsAfter(
        { pinnedAt: task.pinnedAt ?? null, pinPosition: task.pinPosition ?? null },
        write,
        write.at,
      );

      const { pinnedAt: _pinned, pinPosition: _place, ...unpinned } = task;

      return {
        ...unpinned,
        ...(pinnedAt === null ? undefined : { pinnedAt }),
        ...(pinPosition === null ? undefined : { pinPosition }),
      };
    }

    case TASK_HELD.READ:
      return { ...task, ...markedAs(write.mark, task, write.at) };
  }
}

/** `tasks` with each write out laid over its task; the same array where none is out. */
export function tasksWithWrites(
  tasks: readonly TaskSummary[],
  held: HeldTaskWrites,
): readonly TaskSummary[] {
  if (held.size === 0) return tasks;

  return tasks.map((task) => {
    const writes = held.get(task.id);

    return writes === undefined ? task : [...writes.values()].reduce(withWrite, task);
  });
}

/** `held` once `write` is sent on `taskId`, standing in place of an earlier write of its kind. */
export function heldWritten(
  held: HeldTaskWrites,
  taskId: string,
  write: TaskHeldWrite,
): HeldTaskWrites {
  return new Map(held).set(taskId, new Map(held.get(taskId)).set(write.kind, write));
}

/** `held` once the service answered `write` on `taskId`: let go where it is still the newest of its kind, and as it was where a newer one was sent since. */
export function heldLetGo(
  held: HeldTaskWrites,
  taskId: string,
  write: TaskHeldWrite,
): HeldTaskWrites {
  const writes = held.get(taskId);

  if (writes?.get(write.kind) !== write) return held;
  const left = new Map(writes);
  left.delete(write.kind);
  const rest = new Map(held);

  if (left.size === 0) rest.delete(taskId);
  else rest.set(taskId, left);

  return rest;
}
