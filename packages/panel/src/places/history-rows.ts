import { taskLinkStep } from "@repo/features/link-grammar";
import type { TaskSummary } from "@repo/features/task-wire";
import type { Collection } from "@tanstack/react-db";
import { useEffect, useMemo, useState } from "react";
import {
  type TaskListRows,
  useTaskListCollections,
  useTaskListRows,
} from "../task-list-collections.js";

export interface HistoryRows extends TaskListRows {
  readonly everListed: (taskId: string) => boolean;
  readonly everStepped: (workspaceId: string, step: string) => string | undefined;
}

interface EverListed {
  readonly ids: Set<string>;
  readonly steps: Map<string, Map<string, string>>;
}

function keepListed(ever: EverListed, task: TaskSummary): void {
  ever.ids.add(task.id);
  const stepped = ever.steps.get(task.workspaceId) ?? new Map<string, string>();
  stepped.set(taskLinkStep(task), task.id);
  ever.steps.set(task.workspaceId, stepped);
}

function everListedOf(tasks: Collection<TaskSummary, string>): EverListed {
  const ever: EverListed = { ids: new Set(), steps: new Map() };

  for (const task of tasks.values()) keepListed(ever, task);

  return ever;
}

export function useHistoryRows(): HistoryRows {
  const collections = useTaskListCollections();
  const rows = useTaskListRows();
  const [ever] = useState(() => everListedOf(collections.tasks));
  useEffect(() => {
    const subscription = collections.tasks.subscribeChanges(
      (changes) => {
        for (const change of changes) if (change.type !== "delete") keepListed(ever, change.value);
      },
      { includeInitialState: true },
    );

    return () => subscription.unsubscribe();
  }, [collections.tasks, ever]);

  return useMemo(
    () => ({
      ...rows,
      everListed: (taskId: string) => ever.ids.has(taskId),
      everStepped: (workspaceId: string, step: string) => ever.steps.get(workspaceId)?.get(step),
    }),
    [rows, ever],
  );
}
