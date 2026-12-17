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

  let held: number | undefined;
  let listening = 0;

  return {
    read: () => {
      if (listening > 0 && held !== undefined) return held;
      held = scan();

      return held;
    },
    listen: (heard) => {
      listening += 1;
      held = scan();

      const subscription = tasks.subscribeChanges(
        (changes) => {
          const was = held ?? 0;
          let now = was;
          let unknown = false;

          for (const change of changes) {
            unknown ||= change.type === "update" && change.previousValue === undefined;
            now += counts(change.type === "delete" ? undefined : change.value);
            now -= counts(stoodBefore(change));
          }

          held = unknown ? scan() : now;

          if (held !== was) heard();
        },
        { includeInitialState: false },
      );

      return () => {
        listening -= 1;
        subscription.unsubscribe();
      };
    },
  };
}
