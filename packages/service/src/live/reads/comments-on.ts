import { liveKeysIn, liveStatementOf } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { descriptionComment, descriptionCommentThread } from "@repo/database/schemas/attachment";
import { descriptionCommentSync, descriptionCommentThreadSync } from "@repo/database/sync/tables";
import type { TASK_COMMENTS_READ } from "@repo/features/description-comment-live";
import { and, eq, type SQL } from "drizzle-orm";
import type { SyncMoved } from "../../sync/live-query.js";
import {
  commentEntriesStatement,
  commentFilesStatement,
  commentThreadsStatement,
  movedCommentFiles,
  movedCommentKeys,
} from "./comment-read-parts.js";

type CommentParts = (typeof TASK_COMMENTS_READ)["parts"];

export function withheldComments(off: SQL, moved: SyncMoved) {
  const keys = movedCommentKeys(moved);

  return {
    threads: liveStatementOf(
      queryBuilder
        .select({ id: descriptionCommentThread.id })
        .from(descriptionCommentThread)
        .where(and(liveKeysIn(descriptionCommentThread.id, keys.threads), off)),
    ),
    entries: liveStatementOf(
      queryBuilder
        .select({ id: descriptionComment.id })
        .from(descriptionComment)
        .leftJoin(
          descriptionCommentThread,
          eq(descriptionCommentThread.id, descriptionComment.threadId),
        )
        .where(and(liveKeysIn(descriptionComment.id, keys.entries), off)),
    ),
  };
}

interface CommentsOnParams {
  readonly userId: string;
  readonly id: string;
}

export function commentsOn(
  parts: CommentParts,
  on: (params: CommentsOnParams) => SQL,
  off: (params: CommentsOnParams) => SQL,
) {
  const statements = (
    params: CommentsOnParams,
    reached: SQL,
    narrowed?: Readonly<Record<keyof CommentParts, SQL>>,
  ) => ({
    threads: commentThreadsStatement(parts.threads, params.userId, (rows) =>
      rows.where(and(on(params), reached, narrowed?.threads)),
    ),
    entries: commentEntriesStatement(parts.entries, (rows) =>
      rows.where(and(on(params), reached, narrowed?.entries)),
    ),
    files: commentFilesStatement(parts.files, (rows) =>
      rows.where(and(on(params), reached, narrowed?.files)),
    ),
  });

  return {
    statements: (params: CommentsOnParams, reached: SQL) => statements(params, reached),
    delta: {
      anyTopic: [],
      own: { threads: descriptionCommentThreadSync, entries: descriptionCommentSync },
      withheld: (params: CommentsOnParams, moved: SyncMoved) =>
        withheldComments(off(params), moved),
      statements: (params: CommentsOnParams, moved: SyncMoved, reached: SQL) => {
        const keys = movedCommentKeys(moved);

        return statements(params, reached, {
          threads: liveKeysIn(descriptionCommentThread.id, keys.threads),
          entries: liveKeysIn(descriptionComment.id, keys.entries),
          files: movedCommentFiles(keys),
        });
      },
    },
  };
}
