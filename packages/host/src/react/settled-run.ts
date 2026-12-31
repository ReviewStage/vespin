import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "../acts.js";
import { liveReadQuery } from "./live-read-query.js";

export function settledRunQuery(workspaceId: string | undefined) {
  return liveReadQuery(
    LIVE_READ.TASK_PAGE,
    workspaceId === undefined
      ? undefined
      : {
          ids: [workspaceId],
          follow: { kind: ACT_KIND.TASKS_SETTLED_FOLLOW, key: { workspaceId } },
        },
  );
}
