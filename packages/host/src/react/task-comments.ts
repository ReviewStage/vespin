import { LIVE_READ } from "@repo/features/live-wire";
import { COMMENT_SUBJECT, type TasksCommentsFollow } from "@repo/features/tasks-view";
import { ACT_KIND } from "../acts.js";
import { liveReadQuery } from "./live-read-query.js";

function commentIds({ taskId, pageId, mediaId }: TasksCommentsFollow) {
  if (pageId !== undefined) return [COMMENT_SUBJECT.PAGE, pageId] as const;

  if (mediaId !== undefined) return [COMMENT_SUBJECT.MEDIA, mediaId] as const;

  return [COMMENT_SUBJECT.DESCRIPTION, taskId ?? ""] as const;
}

export function descriptionCommentsQuery(
  subject: TasksCommentsFollow | undefined,
  { rests }: { readonly rests?: true } = {},
) {
  return liveReadQuery(
    LIVE_READ.DESCRIPTION_COMMENTS,
    subject === undefined
      ? undefined
      : {
          ids: commentIds(subject),
          follow: {
            kind: ACT_KIND.TASKS_COMMENTS_FOLLOW,
            retry: ACT_KIND.TASKS_COMMENTS_RETRY,
            key: {
              ...(subject.taskId === undefined ? undefined : { taskId: subject.taskId }),
              ...(subject.pageId === undefined ? undefined : { pageId: subject.pageId }),
              ...(subject.mediaId === undefined ? undefined : { mediaId: subject.mediaId }),
            },
          },
          ...(rests && { rests }),
        },
  );
}

export function taskCommentsQuery(
  taskId: string | undefined,
  pageId?: string,
  options?: { readonly rests?: true },
) {
  return descriptionCommentsQuery(
    taskId === undefined
      ? undefined
      : { taskId, ...(pageId === undefined ? undefined : { pageId }) },
    options,
  );
}
