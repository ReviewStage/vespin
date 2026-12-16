import {
  DESCRIPTION_COMMENT_ACTOR,
  DESCRIPTION_COMMENT_ENTRY,
  DESCRIPTION_COMMENT_STATUS,
} from "@repo/features/description-comment-wire";
import { READ_MARK, type ReadMark } from "@repo/features/read-mark";
import { and, eq, type SQL, sql } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import { CURRENT_TXID } from "../core/txid.js";
import { descriptionComment, descriptionCommentThread } from "../schemas/attachment.js";
import { commentThreadRead } from "../schemas/comment-thread-read.js";
import { InstantColumnSchema } from "./columns.js";
import type { TaskStoreEffect } from "./task-store.js";

export interface CommentThreadReadMark {
  readonly id: string;
  readonly readThrough?: number;
  readonly markedUnread: boolean;
  readonly txid: string;
}

export const COMMENT_READS_SINCE = new Date("2026-12-16T20:00:00.000Z");

export function readerMarkOn(readerId: string): SQL {
  return (
    and(
      eq(commentThreadRead.threadId, descriptionCommentThread.id),
      eq(commentThreadRead.userId, readerId),
    ) ?? sql`false`
  );
}

export const READER_READ_THROUGH = sql<Date>`coalesce(${commentThreadRead.readThrough}, ${COMMENT_READS_SINCE.toISOString()}::timestamptz)`;

export const READER_MARKED_UNREAD = sql<boolean>`coalesce(${commentThreadRead.markedUnread}, false)`;

export function openUnreadFor(readerId: string): SQL {
  return sql`(${descriptionCommentThread.status} = ${DESCRIPTION_COMMENT_STATUS.OPEN} and (${READER_MARKED_UNREAD} or exists (select 1 from ${descriptionComment} where ${descriptionComment.threadId} = ${descriptionCommentThread.id} and ${descriptionComment.kind} = ${DESCRIPTION_COMMENT_ENTRY.COMMENT} and ${descriptionComment.createdAt} > ${READER_READ_THROUGH} and not (${descriptionComment.actor} = ${DESCRIPTION_COMMENT_ACTOR.MEMBER} and ${descriptionComment.userId} is not distinct from ${readerId}))))`;
}

const MarkRowSchema = Schema.Struct({
  readThrough: Schema.NullOr(InstantColumnSchema),
  markedUnread: Schema.Boolean,
  txid: Schema.String,
});

const MarkRequestSchema = Schema.Struct({
  userId: Schema.String,
  threadId: Schema.String,
  now: Schema.Date,
});

const THREAD_KEY = [commentThreadRead.userId, commentThreadRead.threadId];

const MARK_RETURNING = {
  readThrough: commentThreadRead.readThrough,
  markedUnread: commentThreadRead.markedUnread,
  txid: CURRENT_TXID,
};

const READ_THROUGH_KEPT = sql`greatest(${commentThreadRead.readThrough}, excluded.read_through)`;

const markLooked = SqlSchema.findOne({
  Request: Schema.Struct({ ...MarkRequestSchema.fields, opened: Schema.Boolean }),
  Result: MarkRowSchema,
  execute: ({ userId, threadId, now, opened }) =>
    Database.use((db) =>
      db
        .insert(commentThreadRead)
        .values({ userId, threadId, readThrough: now })
        .onConflictDoUpdate({
          target: THREAD_KEY,
          set: {
            readThrough: READ_THROUGH_KEPT,
            ...(opened ? { markedUnread: false } : undefined),
          },
        })
        .returning(MARK_RETURNING),
    ),
});

const markUnread = SqlSchema.findOne({
  Request: MarkRequestSchema,
  Result: MarkRowSchema,
  execute: ({ userId, threadId }) =>
    Database.use((db) =>
      db
        .insert(commentThreadRead)
        .values({ userId, threadId, markedUnread: true })
        .onConflictDoUpdate({ target: THREAD_KEY, set: { markedUnread: true } })
        .returning(MARK_RETURNING),
    ),
});

const markWritten = SqlSchema.void({
  Request: MarkRequestSchema,
  execute: ({ userId, threadId, now }) =>
    Database.use((db) =>
      db
        .insert(commentThreadRead)
        .values({ userId, threadId, readThrough: now })
        .onConflictDoUpdate({ target: THREAD_KEY, set: { readThrough: READ_THROUGH_KEPT } }),
    ),
});

export function commentThreadWritten(
  userId: string,
  threadId: string,
  now: Date,
): TaskStoreEffect<void> {
  return markWritten({ userId, threadId, now });
}

export function commentThreadMarked(
  userId: string,
  threadId: string,
  mark: ReadMark,
  now: Date,
): TaskStoreEffect<CommentThreadReadMark> {
  const request = { userId, threadId, now };

  const written =
    mark === READ_MARK.UNREAD
      ? markUnread(request)
      : markLooked({ ...request, opened: mark === READ_MARK.READ });

  return written.pipe(
    Effect.catchTag("NoSuchElementError", (missing) => Effect.die(missing)),
    Effect.map(({ readThrough, markedUnread, txid }) => ({
      id: threadId,
      ...(readThrough === null ? undefined : { readThrough: readThrough.getTime() }),
      markedUnread,
      txid,
    })),
  );
}
