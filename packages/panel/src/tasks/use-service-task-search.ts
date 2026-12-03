import { serviceTaskSearchQuery, TASK_SEARCH_PAUSE_MILLIS } from "@repo/features/tasks-view";
import { ACT_KIND } from "@repo/host/acts";
import { useEffect } from "react";
import { tellAct } from "../act.js";

export function useServiceTaskSearch(query: string, asked: boolean): void {
  const words = serviceTaskSearchQuery(query);

  useEffect(() => {
    if (!asked || words === undefined) return;

    const pause = setTimeout(
      () => tellAct(ACT_KIND.TASKS_SEARCH, { query: words }),
      TASK_SEARCH_PAUSE_MILLIS,
    );

    return () => clearTimeout(pause);
  }, [asked, words]);
}
