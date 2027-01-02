import { memberDb } from "@repo/database/core/scoped-db";
import { readPageById } from "@repo/database/models/task-pages";
import { descriptionCommentThread } from "@repo/database/schemas/attachment";
import { type SyncTopic, TOPIC } from "@repo/database/sync/notification";
import {
  attachmentSync,
  descriptionCommentReactionSync,
  descriptionCommentSync,
  descriptionCommentThreadSync,
  readStateSync,
  userSync,
} from "@repo/database/sync/tables";
import { PAGE_COMMENTS_READ } from "@repo/features/description-comment-live";
import { PAGE_OWNER } from "@repo/features/page-wire";
import { and, eq, isNull, not, type SQL, sql } from "drizzle-orm";
import { Effect, Option } from "effect";
import { bindLiveRead } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";
import { commentsOn } from "./comments-on.js";

interface PageCommentsParams {
  readonly userId: string;
  readonly id: string;
}

function onPage({ id }: PageCommentsParams): SQL {
  return (
    and(eq(descriptionCommentThread.pageId, id), isNull(descriptionCommentThread.mediaId)) ??
    sql`false`
  );
}

function offPage(params: PageCommentsParams): SQL {
  return not(sql`coalesce(${onPage(params)}, false)`);
}

function pageCommentsTopics({ userId, id }: PageCommentsParams) {
  return Effect.map(
    Effect.flatMap(memberDb(userId), (db) => readPageById(db, id, undefined)),
    (page): readonly SyncTopic[] => [
      [TOPIC.PAGE, id],
      [TOPIC.ACCOUNT, userId],
      [TOPIC.ACCOUNT_COMMENT_READ, userId],
      ...Option.match(page, {
        onNone: (): readonly SyncTopic[] => [],
        onSome: ({ home }): readonly SyncTopic[] => {
          if (home === null) return [];

          return home.kind === PAGE_OWNER.TASK
            ? [[TOPIC.TASK, home.taskId]]
            : [[TOPIC.AGENT, home.agentId]];
        },
      }),
    ],
  );
}

export const pageCommentsRead = bindLiveRead(PAGE_COMMENTS_READ, {
  scope: { of: LIVE_SCOPE.PAGE, id: "id" },
  reads: [
    descriptionCommentThreadSync,
    readStateSync,
    descriptionCommentSync,
    descriptionCommentReactionSync,
    attachmentSync,
    userSync,
  ],
  topics: pageCommentsTopics,
  ...commentsOn(PAGE_COMMENTS_READ.parts, onPage, offPage),
});
