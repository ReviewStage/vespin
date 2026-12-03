import { unheldSubTaskParents } from "@repo/features/task-list-model";
import type { TaskSummary } from "@repo/features/task-wire";
import { ACT_KIND } from "@repo/host/acts";
import { useEffect, useMemo, useRef } from "react";
import { useHostActs } from "../host/host-provider.js";

const NONE: readonly string[] = [];

export function useSubTaskReads(tasks: readonly TaskSummary[], asked: boolean): void {
  const acts = useHostActs();
  const parents = useMemo(() => (asked ? unheldSubTaskParents(tasks) : NONE), [tasks, asked]);
  const askedFor = useRef(new Set<string>());

  useEffect(() => {
    for (const taskId of parents) {
      if (askedFor.current.has(taskId)) continue;
      askedFor.current.add(taskId);
      void acts[ACT_KIND.TASKS_RELATIONS_READ]({ taskId }).catch(() => undefined);
    }
  }, [parents, acts]);
}
