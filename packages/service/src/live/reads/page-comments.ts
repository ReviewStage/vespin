import { liveKeysIn, liveStatementOf } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { readPageById } from "@repo/database/models/task-pages";
import { descriptionComment, descriptionCommentThread } from "@repo/database/schemas/attachment";
import { type SyncTopic, TOPIC } from "@repo/database/sync/notification";
import {
  attachmentSync,
  commentThreadReadSync,
  descriptionCommentSync,
  descriptionCommentThreadSync,
  userSync,
} from "@repo/database/sync/tables";
import { PAGE_COMMENTS_READ } from "@repo/features/description-comment-live";
import { PAGE_OWNER } from "@repo/features/page-wire";
import { and, eq, isNull, not, type SQL, sql } from "drizzle-orm";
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

function threadsStatement(params: PageCommentsParams, reached: SQL, narrowed?: SQL) {
  return commentThreadsStatement(PAGE_COMMENTS_READ.parts.threads, params.userId, (rows) =>
    rows.where(and(onPage(params), reached, narrowed)),
  );
}

function entriesStatement(params: PageCommentsParams, reached: SQL, narrowed?: SQL) {
  return commentEntriesStatement(PAGE_COMMENTS_READ.parts.entries, (rows) =>
    rows.where(and(onPage(params), reached, narrowed)),
  );
}

function filesStatement(params: PageCommentsParams, reached: SQL, narrowed?: SQL) {
  return commentFilesStatement(PAGE_COMMENTS_READ.parts.files, (rows) =>
    rows.where(and(onPage(params), reached, narrowed)),
  );
}

function withheldOf(params: PageCommentsParams, moved: SyncMoved) {
  const keys = movedCommentKeys(moved);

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

function pageCommentsTopics({ userId, id }: PageCommentsParams) {
  return Effect.map(
    Effect.flatMap(memberDb(userId), (db) => readPageById(db, id, undefined)),
    (page): readonly SyncTopic[] => [
      [TOPIC.PAGE, id],
      [TOPIC.ACCOUNT, userId],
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
    commentThreadReadSync,
    descriptionCommentSync,
    attachmentSync,
    userSync,
  ],
  topics: pageCommentsTopics,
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
