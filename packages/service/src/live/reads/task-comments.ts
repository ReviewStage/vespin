import { liveKeysIn, liveStatementOf } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { readTaskHeader } from "@repo/database/models/task-store";
import { taskReachableBy, taskReachedByJoin } from "@repo/database/models/workspace-store";
import { attachment } from "@repo/database/schemas/attachment";
import { member, user } from "@repo/database/schemas/auth";
import {
  descriptionComment,
  descriptionCommentThread,
} from "@repo/database/schemas/description-comment";
import { task } from "@repo/database/schemas/task";
import { TOPIC } from "@repo/database/sync/notification";
import {
  attachmentSync,
  descriptionCommentSync,
  descriptionCommentThreadSync,
  githubPersonalTokenSync,
  githubRepositoryReadSync,
  memberSync,
  taskSync,
  userSync,
} from "@repo/database/sync/tables";
import { TASK_COMMENTS_READ } from "@repo/features/description-comment-live";
import { DESCRIPTION_COMMENT_ENTRY } from "@repo/features/description-comment-wire";
import { and, eq, isNull, not, or, type SQL, sql } from "drizzle-orm";
import { Effect, Option } from "effect";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../../http/http-effect.js";
import type { SyncMoved } from "../../sync/live-query.js";
import { bindLiveRead, liveRowsStatement, outerJoined } from "../live-read-binding.js";

const DESCRIPTION_THREADS = "";

interface TaskCommentsSubject {
  readonly taskId: string;
  readonly pageId?: string;
}

function ofSubject({ taskId, pageId }: TaskCommentsSubject): SQL | undefined {
  return and(
    eq(descriptionCommentThread.taskId, taskId),
    pageId === undefined
      ? isNull(descriptionCommentThread.pageId)
      : eq(descriptionCommentThread.pageId, pageId),
  );
}

function offSubject(subject: TaskCommentsSubject): SQL {
  return not(sql`coalesce(${ofSubject(subject)}, false)`);
}

function subjectOf({
  id,
  page,
}: {
  readonly id: string;
  readonly page: string;
}): TaskCommentsSubject {
  return page === DESCRIPTION_THREADS ? { taskId: id } : { taskId: id, pageId: page };
}

function threadsStatement(userId: string, subject: TaskCommentsSubject, narrowed?: SQL) {
  return liveRowsStatement(
    TASK_COMMENTS_READ.parts.threads,
    {
      ordered: false,
      columns: {
        id: descriptionCommentThread.id,
        scope: descriptionCommentThread.scope,
        quote: descriptionCommentThread.quote,
        anchorFrom: descriptionCommentThread.anchorFrom,
        anchorTo: descriptionCommentThread.anchorTo,
        section: descriptionCommentThread.section,
        pageId: descriptionCommentThread.pageId,
        pageVersion: descriptionCommentThread.pageVersion,
        pageElement: descriptionCommentThread.pageElement,
        status: descriptionCommentThread.status,
        revision: descriptionCommentThread.revision,
      },
      instants: {
        createdAt: descriptionCommentThread.createdAt,
        updatedAt: descriptionCommentThread.updatedAt,
      },
    },
    (selection) =>
      queryBuilder
        .select(selection)
        .from(descriptionCommentThread)
        .innerJoin(task, eq(task.id, descriptionCommentThread.taskId))
        .innerJoin(member, taskReachedByJoin(userId))
        .where(and(ofSubject(subject), narrowed)),
  );
}

function entriesStatement(userId: string, subject: TaskCommentsSubject, narrowed?: SQL) {
  return liveRowsStatement(
    TASK_COMMENTS_READ.parts.entries,
    {
      ordered: false,
      columns: {
        id: descriptionComment.id,
        threadId: descriptionComment.threadId,
        seq: descriptionComment.seq,
        kind: descriptionComment.kind,
        actor: descriptionComment.actor,
        userId: descriptionComment.userId,
        userName: outerJoined(user.name),
        agentId: descriptionComment.agentId,
        words: descriptionComment.words,
        askedActor: descriptionComment.askedActor,
        askedAgentId: descriptionComment.askedAgentId,
      },
      instants: { createdAt: descriptionComment.createdAt, editedAt: descriptionComment.editedAt },
    },
    (selection) =>
      queryBuilder
        .select(selection)
        .from(descriptionComment)
        .innerJoin(
          descriptionCommentThread,
          eq(descriptionCommentThread.id, descriptionComment.threadId),
        )
        .innerJoin(task, eq(task.id, descriptionCommentThread.taskId))
        .innerJoin(member, taskReachedByJoin(userId))
        .leftJoin(user, eq(user.id, descriptionComment.userId))
        .where(and(eq(descriptionComment.taskId, subject.taskId), ofSubject(subject), narrowed)),
  );
}

function filesStatement(userId: string, subject: TaskCommentsSubject, narrowed?: SQL) {
  return liveRowsStatement(
    TASK_COMMENTS_READ.parts.files,
    {
      ordered: false,
      columns: {
        attachmentId: attachment.id,
        entryId: sql<string>`${attachment.descriptionCommentId}`,
        name: sql<string>`${attachment.name}`,
        mediaType: attachment.contentType,
        position: attachment.position,
      },
    },
    (selection) =>
      queryBuilder
        .select(selection)
        .from(attachment)
        .innerJoin(descriptionComment, eq(descriptionComment.id, attachment.descriptionCommentId))
        .innerJoin(
          descriptionCommentThread,
          eq(descriptionCommentThread.id, descriptionComment.threadId),
        )
        .innerJoin(task, eq(task.id, descriptionCommentThread.taskId))
        .innerJoin(member, taskReachedByJoin(userId))
        .where(
          and(
            eq(attachment.taskId, subject.taskId),
            eq(descriptionComment.kind, DESCRIPTION_COMMENT_ENTRY.COMMENT),
            ofSubject(subject),
            narrowed,
          ),
        ),
  );
}

function movedOf(moved: SyncMoved) {
  return {
    threads: moved.keys(descriptionCommentThreadSync, descriptionCommentThread.id),
    entries: moved.keys(descriptionCommentSync, descriptionComment.id),
    files: moved.keys(attachmentSync, attachment.id),
  };
}

function withheldOf(subject: TaskCommentsSubject, moved: SyncMoved) {
  const keys = movedOf(moved);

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

function lostTask(userId: string, taskId: string, moved: SyncMoved) {
  if (!moved.keys(taskSync, task.id).includes(taskId)) return undefined;

  return liveStatementOf(
    queryBuilder
      .select({ id: task.id })
      .from(task)
      .where(and(eq(task.id, taskId), not(taskReachableBy(userId)))),
  );
}

export const taskCommentsRead = bindLiveRead(TASK_COMMENTS_READ, {
  reads: [
    descriptionCommentThreadSync,
    descriptionCommentSync,
    attachmentSync,
    userSync,
    taskSync,
    memberSync,
    githubPersonalTokenSync,
    githubRepositoryReadSync,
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
    whole: [memberSync, githubPersonalTokenSync, githubRepositoryReadSync],
    anyTopic: [],
    own: {
      threads: descriptionCommentThreadSync,
      entries: descriptionCommentSync,
    },
    withheld: (params, moved) => withheldOf(subjectOf(params), moved),
    lost: ({ userId, id }, moved) => lostTask(userId, id, moved),
    statements: (params, moved) => {
      const subject = subjectOf(params);
      const keys = movedOf(moved);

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
        files: filesStatement(
          params.userId,
          subject,
          or(
            liveKeysIn(attachment.id, keys.files),
            liveKeysIn(descriptionComment.id, keys.entries),
          ) ?? sql`false`,
        ),
      };
    },
  },
  admit: ({ userId, id }) =>
    Effect.flatMap(hostedStoreOrUnavailable(readTaskHeader(userId, id)), (task) =>
      Option.isNone(task) ? Effect.fail(HOSTED_REFUSAL.NOT_FOUND) : Effect.void,
    ),
});
