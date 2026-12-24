import { liveKeysIn, liveStatementOf } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { readTaskHeader } from "@repo/database/models/task-store";
import { taskReachedByJoin } from "@repo/database/models/workspace-store";
import {
  attachment,
  descriptionComment,
  descriptionCommentThread,
} from "@repo/database/schemas/attachment";
import { member } from "@repo/database/schemas/auth";
import { task } from "@repo/database/schemas/task";
import { TOPIC } from "@repo/database/sync/notification";
import {
  attachmentSync,
  commentThreadReadSync,
  descriptionCommentSync,
  descriptionCommentThreadSync,
  githubPersonalTokenSync,
  githubRepositoryReadSync,
  managerMemberSync,
  memberSync,
  taskSync,
  userSync,
} from "@repo/database/sync/tables";
import { TASK_COMMENTS_READ } from "@repo/features/description-comment-live";
import { and, eq, isNull, not, type SQL, sql } from "drizzle-orm";
import { Effect, Option } from "effect";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../../http/http-effect.js";
import type { SyncMoved } from "../../sync/live-query.js";
import { bindLiveRead } from "../live-read-binding.js";
import {
  commentEntriesStatement,
  commentFilesStatement,
  commentThreadsStatement,
  movedCommentFiles,
  movedCommentKeys,
} from "./comment-read-parts.js";
import { lostTask, TASK_ADMISSION_TABLES } from "./task-reach.js";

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

function threadsStatement(userId: string, subject: TaskCommentsSubject, narrowed?: SQL) {
  return commentThreadsStatement(TASK_COMMENTS_READ.parts.threads, userId, (rows) =>
    rows
      .innerJoin(task, eq(task.id, descriptionCommentThread.taskId))
      .innerJoin(member, taskReachedByJoin(userId))
      .where(and(ofSubject(subject), narrowed)),
  );
}

function entriesStatement(userId: string, subject: TaskCommentsSubject, narrowed?: SQL) {
  return commentEntriesStatement(TASK_COMMENTS_READ.parts.entries, (rows) =>
    rows
      .innerJoin(task, eq(task.id, descriptionCommentThread.taskId))
      .innerJoin(member, taskReachedByJoin(userId))
      .where(and(eq(descriptionComment.taskId, subject.taskId), ofSubject(subject), narrowed)),
  );
}

function filesStatement(userId: string, subject: TaskCommentsSubject, narrowed?: SQL) {
  return commentFilesStatement(TASK_COMMENTS_READ.parts.files, (rows) =>
    rows
      .innerJoin(task, eq(task.id, descriptionCommentThread.taskId))
      .innerJoin(member, taskReachedByJoin(userId))
      .where(and(eq(attachment.taskId, subject.taskId), ofSubject(subject), narrowed)),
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
  reads: [
    descriptionCommentThreadSync,
    commentThreadReadSync,
    descriptionCommentSync,
    attachmentSync,
    userSync,
    taskSync,
    memberSync,
    githubPersonalTokenSync,
    githubRepositoryReadSync,
    managerMemberSync,
  ],
  topics: ({ userId, id }) => [
    [TOPIC.TASK, id],
    [TOPIC.ACCOUNT, userId],
  ],
  statements: (params) => {
    const subject = subjectOf(params);

    return {
      threads: threadsStatement(params.userId, subject),
      entries: entriesStatement(params.userId, subject),
      files: filesStatement(params.userId, subject),
    };
  },
  delta: {
    whole: TASK_ADMISSION_TABLES,
    anyTopic: [],
    own: {
      threads: descriptionCommentThreadSync,
      entries: descriptionCommentSync,
    },
    withheld: (params, moved) => withheldOf(subjectOf(params), moved),
    lost: ({ userId, id }, moved) => lostTask(userId, id, moved),
    statements: (params, moved) => {
      const subject = subjectOf(params);
      const keys = movedCommentKeys(moved);

      return {
        threads: threadsStatement(
          params.userId,
          subject,
          liveKeysIn(descriptionCommentThread.id, keys.threads),
        ),
        entries: entriesStatement(
          params.userId,
          subject,
          liveKeysIn(descriptionComment.id, keys.entries),
        ),
        files: filesStatement(params.userId, subject, movedCommentFiles(keys)),
      };
    },
  },
  admit: ({ userId, id, page, media }) =>
    page !== EMPTY_SUBJECT_PARAM && media !== EMPTY_SUBJECT_PARAM
      ? Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST)
      : Effect.flatMap(hostedStoreOrUnavailable(readTaskHeader(userId, id)), (task) =>
          Option.isNone(task) ? Effect.fail(HOSTED_REFUSAL.NOT_FOUND) : Effect.void,
        ),
});
