import type { TaskSummary } from "@repo/features/task-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { Collection } from "@tanstack/react-db";
import { useEffect, useRef } from "react";
import { tellAct } from "../act.js";
import type { PinHolder } from "./use-side-panel.js";

function load(id: string): void {
  tellAct(ACT_KIND.TASKS_LOAD, { taskId: id });
}

export function usePinnedTabTasks(
  pins: readonly PinHolder[],
  tasks: Collection<TaskSummary, string>,
): void {
  const pinned = useRef<ReadonlySet<string>>(new Set());

  useEffect(() => {
    pinned.current = new Set(pins.map((pin) => pin.task));

    for (const id of pinned.current) if (!tasks.has(id)) load(id);
  }, [pins, tasks]);

  useEffect(() => {
    const subscription = tasks.subscribeChanges(
      (changes) => {
        for (const change of changes) {
          if (change.type === "delete" && pinned.current.has(change.key)) load(change.key);
        }
      },
      { includeInitialState: false },
    );

    return () => subscription.unsubscribe();
  }, [tasks]);
}
