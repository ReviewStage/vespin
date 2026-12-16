import { liveKeysIn, liveStatementOf } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import {
  READER_MARKED_UNREAD,
  READER_READ_THROUGH,
  readerMarkOn,
} from "@repo/database/models/comment-thread-reads";
import { readPageCommentThreads } from "@repo/database/models/description-comments";
import { readPageById } from "@repo/database/models/task-pages";
import { pageReadableBy, taskReachableBy } from "@repo/database/models/workspace-store";
import {
  attachment,
  descriptionComment,
  descriptionCommentThread,
} from "@repo/database/schemas/attachment";
import { user } from "@repo/database/schemas/auth";
import { commentThreadRead } from "@repo/database/schemas/comment-thread-read";
import { task } from "@repo/database/schemas/task";
import { taskPageVersion } from "@repo/database/schemas/task-page";
import { type SyncTopic, TOPIC } from "@repo/database/sync/notification";
import {
  attachmentSync,
  commentThreadReadSync,
  descriptionCommentSync,
  descriptionCommentThreadSync,
  githubPersonalTokenSync,
  githubRepositoryReadSync,
  memberSync,
  taskSync,
  userSync,
} from "@repo/database/sync/tables";
import { PAGE_COMMENTS_READ } from "@repo/features/description-comment-live";
import { DESCRIPTION_COMMENT_ENTRY } from "@repo/features/description-comment-wire";
import { and, eq, exists, isNotNull, isNull, not, or, type SQL, sql } from "drizzle-orm";
import { Effect, Option } from "effect";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../../http/http-effect.js";
import type { SyncMoved } from "../../sync/live-query.js";
import { bindLiveRead, liveRowsStatement, outerJoined } from "../live-read-binding.js";
import { TASK_ADMISSION_TABLES } from "./task-reach.js";

interface PageCommentsParams {
  readonly userId: string;
  readonly id: string;
}

function pageReadable({ userId, id }: PageCommentsParams): SQL {
  return exists(
    queryBuilder
      .select({ one: sql`1` })
      .from(taskPageVersion)
      .where(and(eq(taskPageVersion.pageId, id), pageReadableBy(userId))),
  );
}

function tasklessThreadReadable(userId: string): SQL {
  const readable = exists(
    queryBuilder
      .select({ one: sql`1` })
      .from(taskPageVersion)
      .where(
        and(
          eq(taskPageVersion.pageId, descriptionCommentThread.pageId),
          eq(taskPageVersion.workspaceId, descriptionCommentThread.workspaceId),
          isNull(taskPageVersion.taskId),
          pageReadableBy(userId),
        ),
      ),
  );

  return sql`(${isNull(descriptionCommentThread.taskId)} and ${readable})`;
}

function taskThreadReadable(userId: string): SQL {
  const reached = exists(
    queryBuilder
      .select({ one: sql`1` })
      .from(task)
      .where(and(eq(task.id, descriptionCommentThread.taskId), taskReachableBy(userId))),
  );

  return sql`(${isNotNull(descriptionCommentThread.taskId)} and ${reached})`;
}

function ofPage({ id }: PageCommentsParams): SQL {
  return (
    and(eq(descriptionCommentThread.pageId, id), isNull(descriptionCommentThread.mediaId)) ??
    sql`false`
  );
}

function onPage(params: PageCommentsParams): SQL | undefined {
  return and(
    ofPage(params),
    or(tasklessThreadReadable(params.userId), taskThreadReadable(params.userId)),
  );
}

function offPage(params: PageCommentsParams): SQL {
  return not(sql`coalesce(${ofPage(params)}, false)`);
}

function threadsStatement(params: PageCommentsParams, narrowed?: SQL) {
  return liveRowsStatement(
    PAGE_COMMENTS_READ.parts.threads,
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
        mediaId: descriptionCommentThread.mediaId,
        mediaRegion: descriptionCommentThread.mediaRegion,
        mediaTimestampMs: descriptionCommentThread.mediaTimestampMs,
        status: descriptionCommentThread.status,
        revision: descriptionCommentThread.revision,
        markedUnread: READER_MARKED_UNREAD,
      },
      instants: {
        createdAt: descriptionCommentThread.createdAt,
        updatedAt: descriptionCommentThread.updatedAt,
        readThrough: READER_READ_THROUGH,
      },
    },
    (selection) =>
      queryBuilder
        .select(selection)
        .from(descriptionCommentThread)
        .leftJoin(commentThreadRead, readerMarkOn(params.userId))
        .where(and(onPage(params), narrowed)),
  );
}

function entriesStatement(params: PageCommentsParams, narrowed?: SQL) {
  return liveRowsStatement(
    PAGE_COMMENTS_READ.parts.entries,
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
        .leftJoin(user, eq(user.id, descriptionComment.userId))
        .where(and(onPage(params), narrowed)),
  );
}

function filesStatement(params: PageCommentsParams, narrowed?: SQL) {
  return liveRowsStatement(
    PAGE_COMMENTS_READ.parts.files,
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
        .where(
          and(
            eq(descriptionComment.kind, DESCRIPTION_COMMENT_ENTRY.COMMENT),
            onPage(params),
            narrowed,
          ),
        ),
  );
}

function movedOf(moved: SyncMoved) {
  return {
    threads: [
      ...moved.keys(descriptionCommentThreadSync, descriptionCommentThread.id),
      ...moved.keys(commentThreadReadSync, commentThreadRead.threadId),
    ],
    entries: moved.keys(descriptionCommentSync, descriptionComment.id),
    files: moved.keys(attachmentSync, attachment.id),
  };
}

function withheldOf(params: PageCommentsParams, moved: SyncMoved) {
  const keys = movedOf(moved);

  return {
    threads: liveStatementOf(
      queryBuilder
        .select({ id: descriptionCommentThread.id })
        .from(descriptionCommentThread)
        .where(and(liveKeysIn(descriptionCommentThread.id, keys.threads), offPage(params))),
    ),
    entries: liveStatementOf(
      queryBuilder
        .select({ id: descriptionComment.id })
        .from(descriptionComment)
        .leftJoin(
          descriptionCommentThread,
          eq(descriptionCommentThread.id, descriptionComment.threadId),
        )
        .where(and(liveKeysIn(descriptionComment.id, keys.entries), offPage(params))),
    ),
  };
}

function lostTaskOfPage({ userId, id }: PageCommentsParams, moved: SyncMoved): SQL | undefined {
  const tasks = moved.keys(taskSync, task.id);

  if (tasks.length === 0) return undefined;

  return exists(
    queryBuilder
      .select({ one: sql`1` })
      .from(descriptionCommentThread)
      .innerJoin(task, eq(task.id, descriptionCommentThread.taskId))
      .where(
        and(
          eq(descriptionCommentThread.pageId, id),
          liveKeysIn(task.id, tasks),
          sql`${taskReachableBy(userId)} is not true`,
        ),
      ),
  );
}

function lostPage(params: PageCommentsParams, moved: SyncMoved) {
  return liveStatementOf(
    queryBuilder
      .select({ id: sql<string>`${params.id}::text` })
      .from(sql`(select 1) as "one"`)
      .where(or(not(pageReadable(params)), lostTaskOfPage(params, moved))),
  );
}

function pageCommentsTopics({ userId, id }: PageCommentsParams) {
  return Effect.map(readPageById(userId, id, undefined), (page): readonly SyncTopic[] => [
    [TOPIC.PAGE, id],
    [TOPIC.ACCOUNT, userId],
    ...Option.match(page, {
      onNone: (): readonly SyncTopic[] => [],
      onSome: ({ taskId }): readonly SyncTopic[] =>
        taskId === null ? [] : [[TOPIC.TASK, taskId] as const],
    }),
  ]);
}

export const pageCommentsRead = bindLiveRead(PAGE_COMMENTS_READ, {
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
  ],
  topics: pageCommentsTopics,
  statements: (params) => ({
    threads: threadsStatement(params),
    entries: entriesStatement(params),
    files: filesStatement(params),
  }),
  delta: {
    whole: TASK_ADMISSION_TABLES,
    anyTopic: [],
    own: {
      threads: descriptionCommentThreadSync,
      entries: descriptionCommentSync,
    },
    withheld: withheldOf,
    lost: lostPage,
    statements: (params, moved) => {
      const keys = movedOf(moved);

      return {
        threads: threadsStatement(params, liveKeysIn(descriptionCommentThread.id, keys.threads)),
        entries: entriesStatement(params, liveKeysIn(descriptionComment.id, keys.entries)),
        files: filesStatement(
          params,
          or(
            liveKeysIn(attachment.id, keys.files),
            liveKeysIn(descriptionComment.id, keys.entries),
          ) ?? sql`false`,
        ),
      };
    },
  },
  admit: ({ userId, id }) =>
    Effect.flatMap(hostedStoreOrUnavailable(readPageCommentThreads(userId, id)), (threads) =>
      Option.isNone(threads) ? Effect.fail(HOSTED_REFUSAL.NOT_FOUND) : Effect.void,
    ),
});
