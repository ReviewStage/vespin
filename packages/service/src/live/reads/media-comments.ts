import { liveKeysIn, liveStatementOf } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { readCommentPicture } from "@repo/database/models/media-comments";
import { descriptionComment, descriptionCommentThread } from "@repo/database/schemas/attachment";
import { type SyncTopic, TOPIC } from "@repo/database/sync/notification";
import {
  commentThreadReadSync,
  descriptionCommentSync,
  descriptionCommentThreadSync,
  userSync,
} from "@repo/database/sync/tables";
import { MEDIA_COMMENTS_READ } from "@repo/features/description-comment-live";
import { and, eq, type SQL, sql } from "drizzle-orm";
import { Effect, Option } from "effect";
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

interface MediaCommentsParams {
  readonly userId: string;
  readonly id: string;
}

function onPicture({ id }: MediaCommentsParams): SQL {
  return eq(descriptionCommentThread.attachmentId, id);
}

function offPicture({ id }: MediaCommentsParams): SQL {
  return sql`${descriptionCommentThread.attachmentId} is distinct from ${id}::uuid`;
}

function threadsStatement(params: MediaCommentsParams, reached: SQL, narrowed?: SQL) {
  return commentThreadsStatement(MEDIA_COMMENTS_READ.parts.threads, params.userId, (rows) =>
    rows.where(and(onPicture(params), reached, narrowed)),
  );
}

function entriesStatement(params: MediaCommentsParams, reached: SQL, narrowed?: SQL) {
  return commentEntriesStatement(MEDIA_COMMENTS_READ.parts.entries, (rows) =>
    rows.where(and(onPicture(params), reached, narrowed)),
  );
}

function filesStatement(params: MediaCommentsParams, reached: SQL, narrowed?: SQL) {
  return commentFilesStatement(MEDIA_COMMENTS_READ.parts.files, (rows) =>
    rows.where(and(onPicture(params), reached, narrowed)),
  );
}

function withheldOf(params: MediaCommentsParams, moved: SyncMoved) {
  const keys = movedCommentKeys(moved);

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

function mediaCommentsTopics({ userId, id }: MediaCommentsParams) {
  return Effect.map(
    Effect.flatMap(memberDb(userId), (db) => readCommentPicture(db, id)),
    (picture): readonly SyncTopic[] => [
      [TOPIC.ATTACHMENT, id],
      [TOPIC.ACCOUNT, userId],
      ...Option.match(picture, {
        onNone: (): readonly SyncTopic[] => [],
        onSome: ({ taskId, agentId }): readonly SyncTopic[] => [
          ...(taskId === null ? [] : [[TOPIC.TASK, taskId] as const]),
          ...(agentId === null ? [] : [[TOPIC.AGENT, agentId] as const]),
        ],
      }),
    ],
  );
}

export const mediaCommentsRead = bindLiveRead(MEDIA_COMMENTS_READ, {
  scope: { of: LIVE_SCOPE.ATTACHMENT, id: "id" },
  reads: [descriptionCommentThreadSync, commentThreadReadSync, descriptionCommentSync, userSync],
  topics: mediaCommentsTopics,
  statements: (params, reached) => ({
    threads: threadsStatement(params, reached),
    entries: entriesStatement(params, reached),
    files: filesStatement(params, reached),
  }),
  delta: {
    anyTopic: [],
    own: {
      threads: descriptionCommentThreadSync,
      entries: descriptionCommentSync,
    },
    withheld: withheldOf,
    statements: (params, moved, reached) => {
      const keys = movedCommentKeys(moved);

      return {
        threads: threadsStatement(
          params,
          reached,
          liveKeysIn(descriptionCommentThread.id, keys.threads),
        ),
        entries: entriesStatement(params, reached, liveKeysIn(descriptionComment.id, keys.entries)),
        files: filesStatement(params, reached, movedCommentFiles(keys)),
      };
    },
  },
});
