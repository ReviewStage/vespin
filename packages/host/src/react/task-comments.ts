import { LIVE_READ } from "@repo/features/live-wire";
import { COMMENT_SUBJECT } from "@repo/features/tasks-view";
import { ACT_KIND } from "../acts.js";
import { liveReadQuery } from "./live-read-query.js";

export function taskCommentsQuery(
  taskId: string | undefined,
  pageId?: string,
  { rests }: { readonly rests?: true } = {},
) {
  return liveReadQuery(
    LIVE_READ.DESCRIPTION_COMMENTS,
    taskId === undefined
      ? undefined
      : {
          ids:
            pageId === undefined
              ? [COMMENT_SUBJECT.DESCRIPTION, taskId]
              : [COMMENT_SUBJECT.PAGE, pageId],
          follow: {
            kind: ACT_KIND.TASKS_COMMENTS_FOLLOW,
            retry: ACT_KIND.TASKS_COMMENTS_RETRY,
            key: { taskId, ...(pageId === undefined ? undefined : { pageId }) },
          },
          ...(rests && { rests }),
        },
  );
}
