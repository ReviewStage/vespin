/**
 * sub-task-reads.ts -- the Tasks tab showing completed sub-tasks, asking the host for those a parent's count names that the list does not hold, as the panel's sidebar asks (`useSubTaskReads`).
 *
 * The host keeps only some of the account's tasks live, so a parent's
 * finished sub-tasks may stand outside the list while its row's count, the
 * service's, names them (`unheldSubTaskParents`). While the sidebar's view
 * shows completed sub-tasks, each such parent's children are asked of the
 * host once through its relations (`TASKS_RELATIONS_READ`), which draws each
 * the list holds not into it, under its parent as any. Nothing is read back
 * here: the answer arrives as the list's, and a parent whose children the
 * list then holds is asked no more.
 */

import { unheldSubTaskParents } from "@repo/features/task-list-model";
import type { TaskSummary } from "@repo/features/task-wire";
import { ACT_KIND } from "@repo/host/acts";
import { useEffect, useMemo, useRef } from "react";
import { useHostActs } from "../host/host-provider.js";

/** No parent to ask for, one list for every draw. */
const NONE: readonly string[] = [];

/** Asks the host once for the children of each parent of `tasks` whose count names more than the list holds, while `asked`; see the module's head. */
export function useSubTaskReads(tasks: readonly TaskSummary[], asked: boolean): void {
  const acts = useHostActs();
  const parents = useMemo(() => (asked ? unheldSubTaskParents(tasks) : NONE), [tasks, asked]);
  // The parents asked for already, which a later delivery naming them again asks nothing of.
  const askedFor = useRef(new Set<string>());

  useEffect(() => {
    for (const taskId of parents) {
      if (askedFor.current.has(taskId)) continue;
      askedFor.current.add(taskId);
      void acts[ACT_KIND.TASKS_RELATIONS_READ]({ taskId }).catch(() => undefined);
    }
  }, [parents, acts]);
}
