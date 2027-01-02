import { memberDb } from "@repo/database/core/scoped-db";
import { readCommentPicture } from "@repo/database/models/media-comments";
import { descriptionCommentThread } from "@repo/database/schemas/attachment";
import { type SyncTopic, TOPIC } from "@repo/database/sync/notification";
import {
  descriptionCommentReactionSync,
  descriptionCommentSync,
  descriptionCommentThreadSync,
  readStateSync,
  userSync,
} from "@repo/database/sync/tables";
import { MEDIA_COMMENTS_READ } from "@repo/features/description-comment-live";
import { eq, type SQL, sql } from "drizzle-orm";
import { Effect, Option } from "effect";
import { bindLiveRead } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";
import { commentsOn } from "./comments-on.js";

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

function mediaCommentsTopics({ userId, id }: MediaCommentsParams) {
  return Effect.map(
    Effect.flatMap(memberDb(userId), (db) => readCommentPicture(db, id)),
    (picture): readonly SyncTopic[] => [
      [TOPIC.ATTACHMENT, id],
      [TOPIC.ACCOUNT, userId],
      [TOPIC.ACCOUNT_COMMENT_READ, userId],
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
  reads: [
    descriptionCommentThreadSync,
    readStateSync,
    descriptionCommentSync,
    descriptionCommentReactionSync,
    userSync,
  ],
  topics: mediaCommentsTopics,
  ...commentsOn(MEDIA_COMMENTS_READ.parts, onPicture, offPicture),
});
