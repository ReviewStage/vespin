import { liveKeysIn, liveStatementOf } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { attachmentReadableBy } from "@repo/database/models/attachment-reach";
import {
  READER_MARKED_UNREAD,
  READER_READ_THROUGH,
  readerMarkOn,
} from "@repo/database/models/comment-thread-reads";
import { readCommentPicture } from "@repo/database/models/description-comments";
import {
  attachment,
  descriptionComment,
  descriptionCommentThread,
} from "@repo/database/schemas/attachment";
import { user } from "@repo/database/schemas/auth";
import { commentThreadRead } from "@repo/database/schemas/comment-thread-read";
import { type SyncTopic, TOPIC } from "@repo/database/sync/notification";
import {
  agentSync,
  attachmentSync,
  commentThreadReadSync,
  descriptionCommentSync,
  descriptionCommentThreadSync,
  githubPersonalTokenSync,
  githubRepositoryReadSync,
  inboxItemSync,
  memberSync,
  taskSync,
  userSync,
} from "@repo/database/sync/tables";
import { MEDIA_COMMENTS_READ } from "@repo/features/description-comment-live";
import { DESCRIPTION_COMMENT_ENTRY } from "@repo/features/description-comment-wire";
import { and, eq, exists, not, or, type SQL, sql } from "drizzle-orm";
import { Effect, Option } from "effect";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../../http/http-effect.js";
import type { SyncMoved } from "../../sync/live-query.js";
import { bindLiveRead, liveRowsStatement, outerJoined } from "../live-read-binding.js";
import { TASK_ADMISSION_TABLES } from "./task-reach.js";

interface MediaCommentsParams {
  readonly userId: string;
  readonly id: string;
}

function pictureReadable({ userId, id }: MediaCommentsParams): SQL {
  return exists(
    queryBuilder
      .select({ one: sql`1` })
      .from(attachment)
      .where(and(eq(attachment.id, id), attachmentReadableBy(userId))),
  );
}

function onPicture(params: MediaCommentsParams): SQL | undefined {
  return and(eq(descriptionCommentThread.attachmentId, params.id), pictureReadable(params));
}

function offPicture({ id }: MediaCommentsParams): SQL {
  return sql`${descriptionCommentThread.attachmentId} is distinct from ${id}::uuid`;
}

function threadsStatement(params: MediaCommentsParams, narrowed?: SQL) {
  return liveRowsStatement(
    MEDIA_COMMENTS_READ.parts.threads,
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
        .where(and(onPicture(params), narrowed)),
  );
}

function entriesStatement(params: MediaCommentsParams, narrowed?: SQL) {
  return liveRowsStatement(
    MEDIA_COMMENTS_READ.parts.entries,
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
        .where(and(onPicture(params), narrowed)),
  );
}

function filesStatement(params: MediaCommentsParams, narrowed?: SQL) {
  return liveRowsStatement(
    MEDIA_COMMENTS_READ.parts.files,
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
            onPicture(params),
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

function withheldOf(params: MediaCommentsParams, moved: SyncMoved) {
  const keys = movedOf(moved);

  return {
    threads: liveStatementOf(
      queryBuilder
        .select({ id: descriptionCommentThread.id })
        .from(descriptionCommentThread)
        .where(and(liveKeysIn(descriptionCommentThread.id, keys.threads), offPicture(params))),
    ),
    entries: liveStatementOf(
      queryBuilder
        .select({ id: descriptionComment.id })
        .from(descriptionComment)
        .innerJoin(
          descriptionCommentThread,
          eq(descriptionCommentThread.id, descriptionComment.threadId),
        )
        .where(and(liveKeysIn(descriptionComment.id, keys.entries), offPicture(params))),
    ),
  };
}

function lostPicture(params: MediaCommentsParams) {
  return liveStatementOf(
    queryBuilder
      .select({ id: sql<string>`${params.id}::text` })
      .from(sql`(select 1) as "one"`)
      .where(not(pictureReadable(params))),
  );
}

function mediaCommentsTopics({ userId, id }: MediaCommentsParams) {
  return Effect.map(readCommentPicture(userId, id), (picture): readonly SyncTopic[] => [
    [TOPIC.ATTACHMENT, id],
    [TOPIC.ACCOUNT, userId],
    ...Option.match(picture, {
      onNone: (): readonly SyncTopic[] => [],
      onSome: ({ taskId, agentId }): readonly SyncTopic[] => [
        ...(taskId === null ? [] : [[TOPIC.TASK, taskId] as const]),
        ...(agentId === null ? [] : [[TOPIC.AGENT, agentId] as const]),
      ],
    }),
  ]);
}

export const mediaCommentsRead = bindLiveRead(MEDIA_COMMENTS_READ, {
  reads: [
    descriptionCommentThreadSync,
    commentThreadReadSync,
    descriptionCommentSync,
    attachmentSync,
    userSync,
    taskSync,
    agentSync,
    inboxItemSync,
    memberSync,
    githubPersonalTokenSync,
    githubRepositoryReadSync,
  ],
  topics: mediaCommentsTopics,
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
    lost: lostPicture,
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
    Effect.flatMap(hostedStoreOrUnavailable(readCommentPicture(userId, id)), (picture) =>
      Option.isNone(picture) ? Effect.fail(HOSTED_REFUSAL.NOT_FOUND) : Effect.void,
    ),
});
