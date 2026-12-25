import { liveKeysIn, liveStatementOf } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import {
  attachment,
  descriptionComment,
  descriptionCommentThread,
} from "@repo/database/schemas/attachment";
import { TOPIC } from "@repo/database/sync/notification";
import {
  attachmentSync,
  commentThreadReadSync,
  descriptionCommentSync,
  descriptionCommentThreadSync,
  userSync,
} from "@repo/database/sync/tables";
import { TASK_COMMENTS_READ } from "@repo/features/description-comment-live";
import { and, eq, isNull, not, type SQL, sql } from "drizzle-orm";
import { Effect } from "effect";
import { HOSTED_REFUSAL } from "../../http/http-effect.js";
import type { SyncMoved } from "../../sync/live-query.js";
import { bindLiveRead } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";
import {
  commentEntriesStatement,
  commentFilesStatement,
  commentThreadsStatement,
  movedCommentFiles,
  movedCommentKeys,
} from "./comment-read-parts.js";

const EMPTY_SUBJECT_PARAM = "";

interface TaskCommentsSubject {
  readonly taskId: string;
  readonly pageId?: string;
  readonly mediaId?: string;
}

function ofSubject({ taskId, pageId, mediaId }: TaskCommentsSubject): SQL | undefined {
  return and(
    eq(descriptionCommentThread.taskId, taskId),
    pageId === undefined
      ? isNull(descriptionCommentThread.pageId)
      : eq(descriptionCommentThread.pageId, pageId),
    mediaId === undefined
      ? isNull(descriptionCommentThread.mediaId)
      : eq(descriptionCommentThread.mediaId, mediaId),
  );
}

function offSubject(subject: TaskCommentsSubject): SQL {
  return not(sql`coalesce(${ofSubject(subject)}, false)`);
}

function subjectOf({
  id,
  page,
  media,
}: {
  readonly id: string;
  readonly page: string;
  readonly media: string;
}): TaskCommentsSubject {
  return {
    taskId: id,
    ...(page === EMPTY_SUBJECT_PARAM ? undefined : { pageId: page }),
    ...(media === EMPTY_SUBJECT_PARAM ? undefined : { mediaId: media }),
  };
}

function threadsStatement(
  userId: string,
  subject: TaskCommentsSubject,
  reached: SQL,
  narrowed?: SQL,
) {
  return commentThreadsStatement(TASK_COMMENTS_READ.parts.threads, userId, (rows) =>
    rows.where(and(ofSubject(subject), reached, narrowed)),
  );
}

function entriesStatement(subject: TaskCommentsSubject, reached: SQL, narrowed?: SQL) {
  return commentEntriesStatement(TASK_COMMENTS_READ.parts.entries, (rows) =>
    rows.where(
      and(eq(descriptionComment.taskId, subject.taskId), ofSubject(subject), reached, narrowed),
    ),
  );
}

function filesStatement(subject: TaskCommentsSubject, reached: SQL, narrowed?: SQL) {
  return commentFilesStatement(TASK_COMMENTS_READ.parts.files, (rows) =>
    rows.where(and(eq(attachment.taskId, subject.taskId), ofSubject(subject), reached, narrowed)),
  );
}

function withheldOf(subject: TaskCommentsSubject, moved: SyncMoved) {
  const keys = movedCommentKeys(moved);

  return {
    threads: liveStatementOf(
      queryBuilder
        .select({ id: descriptionCommentThread.id })
        .from(descriptionCommentThread)
        .where(and(liveKeysIn(descriptionCommentThread.id, keys.threads), offSubject(subject))),
    ),
    entries: liveStatementOf(
      queryBuilder
        .select({ id: descriptionComment.id })
        .from(descriptionComment)
        .leftJoin(
          descriptionCommentThread,
          eq(descriptionCommentThread.id, descriptionComment.threadId),
        )
        .where(and(liveKeysIn(descriptionComment.id, keys.entries), offSubject(subject))),
    ),
  };
}

export const taskCommentsRead = bindLiveRead(TASK_COMMENTS_READ, {
  scope: { of: LIVE_SCOPE.TASK, id: "id" },
  reads: [
    descriptionCommentThreadSync,
    commentThreadReadSync,
    descriptionCommentSync,
    attachmentSync,
    userSync,
  ],
  topics: ({ userId, id }) => [
    [TOPIC.TASK, id],
    [TOPIC.ACCOUNT, userId],
  ],
  statements: (params, reached) => {
    const subject = subjectOf(params);

    return {
      threads: threadsStatement(params.userId, subject, reached),
      entries: entriesStatement(subject, reached),
      files: filesStatement(subject, reached),
    };
  },
  delta: {
    anyTopic: [],
    own: {
      threads: descriptionCommentThreadSync,
      entries: descriptionCommentSync,
    },
    withheld: (params, moved) => withheldOf(subjectOf(params), moved),
    statements: (params, moved, reached) => {
      const subject = subjectOf(params);
      const keys = movedCommentKeys(moved);

      return {
        threads: threadsStatement(
          params.userId,
          subject,
          reached,
          liveKeysIn(descriptionCommentThread.id, keys.threads),
        ),
        entries: entriesStatement(
          subject,
          reached,
          liveKeysIn(descriptionComment.id, keys.entries),
        ),
        files: filesStatement(subject, reached, movedCommentFiles(keys)),
      };
    },
  },
  serve: ({ page, media }) =>
    page !== EMPTY_SUBJECT_PARAM && media !== EMPTY_SUBJECT_PARAM
      ? Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST)
      : Effect.succeed({}),
});
