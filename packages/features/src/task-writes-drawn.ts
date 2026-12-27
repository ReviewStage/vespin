import { pinStampsAfter } from "./pin-order.js";
import { markedAs, type ReadMark } from "./read-mark.js";
import type { TaskPriority, TaskStatus, TaskSummary } from "./task-wire.js";

export const TASK_HELD = {
  STATUS: "status",
  PRIORITY: "priority",
  ASSIGNEE: "assignee",
  PIN: "pin",
  READ: "read",
} as const;

type TaskHeldKind = (typeof TASK_HELD)[keyof typeof TASK_HELD];

interface HeldAssignee {
  readonly userId: string;
  readonly name: string;
}

export type TaskHeldWrite =
  | { readonly kind: typeof TASK_HELD.STATUS; readonly status: TaskStatus }
  | { readonly kind: typeof TASK_HELD.PRIORITY; readonly priority: TaskPriority }
  | { readonly kind: typeof TASK_HELD.ASSIGNEE; readonly assignee: HeldAssignee | null }
  | { readonly kind: typeof TASK_HELD.PIN; readonly pinned: boolean; readonly at: number }
  | { readonly kind: typeof TASK_HELD.READ; readonly mark: ReadMark; readonly at: number };

export type HeldTaskWrites = ReadonlyMap<string, ReadonlyMap<TaskHeldKind, TaskHeldWrite>>;

export const NO_HELD_TASK_WRITES: HeldTaskWrites = new Map();

function withWrite(task: TaskSummary, write: TaskHeldWrite): TaskSummary {
  switch (write.kind) {
    case TASK_HELD.STATUS:
      return { ...task, status: write.status };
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

export function heldWritten(
  held: HeldTaskWrites,
  taskId: string,
  write: TaskHeldWrite,
): HeldTaskWrites {
  return new Map(held).set(taskId, new Map(held.get(taskId)).set(write.kind, write));
}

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
