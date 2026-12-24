import { liveKeysIn, liveStatementOf } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { attachmentReadableBy } from "@repo/database/models/attachment-reach";
import { readCommentPicture } from "@repo/database/models/description-comments";
import {
  attachment,
  descriptionComment,
  descriptionCommentThread,
} from "@repo/database/schemas/attachment";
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
  managerMemberSync,
  memberSync,
  taskSync,
  userSync,
} from "@repo/database/sync/tables";
import { MEDIA_COMMENTS_READ } from "@repo/features/description-comment-live";
import { and, eq, exists, not, type SQL, sql } from "drizzle-orm";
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
  return commentThreadsStatement(MEDIA_COMMENTS_READ.parts.threads, params.userId, (rows) =>
    rows.where(and(onPicture(params), narrowed)),
  );
}

function entriesStatement(params: MediaCommentsParams, narrowed?: SQL) {
  return commentEntriesStatement(MEDIA_COMMENTS_READ.parts.entries, (rows) =>
    rows.where(and(onPicture(params), narrowed)),
  );
}

function filesStatement(params: MediaCommentsParams, narrowed?: SQL) {
  return commentFilesStatement(MEDIA_COMMENTS_READ.parts.files, (rows) =>
    rows.where(and(onPicture(params), narrowed)),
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
    managerMemberSync,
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
      const keys = movedCommentKeys(moved);

      return {
        threads: threadsStatement(params, liveKeysIn(descriptionCommentThread.id, keys.threads)),
        entries: entriesStatement(params, liveKeysIn(descriptionComment.id, keys.entries)),
        files: filesStatement(params, movedCommentFiles(keys)),
      };
    },
  },
  admit: ({ userId, id }) =>
    Effect.flatMap(hostedStoreOrUnavailable(readCommentPicture(userId, id)), (picture) =>
      Option.isNone(picture) ? Effect.fail(HOSTED_REFUSAL.NOT_FOUND) : Effect.void,
    ),
});
