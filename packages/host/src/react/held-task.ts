import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "../acts.js";
import { liveReadQuery } from "./live-read-query.js";

export function heldTaskQuery(
  taskId: string | undefined,
  { rests }: { readonly rests?: true } = {},
) {
  return liveReadQuery(
    LIVE_READ.HELD_TASK,
    taskId === undefined
      ? undefined
      : {
          ids: [taskId],
          follow: {
            kind: ACT_KIND.TASKS_HELD_FOLLOW,
            retry: ACT_KIND.TASKS_HELD_RETRY,
            key: { taskId },
          },
          ...(rests && { rests }),
        },
  );
}
