import { isTaskSettled, type TaskSummary } from "@repo/features/task-wire";
import type { ChangeMessage, Collection } from "@tanstack/db";

export interface OpenTaskCount {
  readonly read: () => number;
  readonly listen: (heard: () => void) => () => void;
}

function stoodBefore(change: ChangeMessage<TaskSummary, string>): TaskSummary | undefined {
  switch (change.type) {
    case "insert":
      return undefined;
    case "delete":
      return change.value;
    case "update":
      return change.previousValue;
  }
}

export function openTaskCount(
  tasks: Collection<TaskSummary, string>,
  workspaceId: string,
): OpenTaskCount {
  const counts = (task: TaskSummary | undefined): number =>
    task !== undefined && task.workspaceId === workspaceId && !isTaskSettled(task.status) ? 1 : 0;

  const scan = (): number => {
    let open = 0;

    for (const task of tasks.values()) open += counts(task);

    return open;
  };

  const listeners = new Set<() => void>();
  let held: number | undefined;
  let stop: (() => void) | undefined;

  const apply = (changes: readonly ChangeMessage<TaskSummary, string>[]) => {
    const was = held ?? 0;
    let now = was;
    let unknown = false;

    for (const change of changes) {
      unknown ||= change.type === "update" && change.previousValue === undefined;
      now += counts(change.type === "delete" ? undefined : change.value);
      now -= counts(stoodBefore(change));
    }

    held = unknown ? scan() : now;

    if (held !== was) for (const heard of listeners) heard();
  };

  return {
    read: () => {
      if (stop !== undefined && held !== undefined) return held;
      held = scan();

      return held;
    },
    listen: (heard) => {
      listeners.add(heard);

      if (stop === undefined) {
        held = scan();
        const subscription = tasks.subscribeChanges(apply, { includeInitialState: false });
        stop = () => subscription.unsubscribe();
      }

      return () => {
        listeners.delete(heard);

        if (listeners.size > 0) return;
        stop?.();
        stop = undefined;
      };
    },
  };
}
