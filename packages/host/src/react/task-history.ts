import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "../acts.js";
import { liveReadQuery } from "./live-read-query.js";

export function taskHistoryQuery(
  taskId: string | undefined,
  { rests }: { readonly rests?: true } = {},
) {
  return liveReadQuery(
    LIVE_READ.HISTORY,
    taskId === undefined
      ? undefined
      : {
          ids: [taskId],
          follow: {
            kind: ACT_KIND.TASKS_HISTORY_FOLLOW,
            retry: ACT_KIND.TASKS_HISTORY_RETRY,
            key: { taskId },
          },
          ...(rests && { rests }),
        },
  );
}
