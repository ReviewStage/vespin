import { READ_MARK, type ReadMark } from "@repo/features/read-mark";
import { sql } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import { CURRENT_TXID } from "../core/txid.js";
import { commentThreadRead } from "../schemas/comment-thread-read.js";
import { InstantColumnSchema } from "./columns.js";
import type { TaskStoreEffect } from "./task-store.js";

export interface CommentThreadReadMark {
  readonly id: string;
  readonly readThrough?: number;
  readonly markedUnread: boolean;
  readonly txid: string;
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
