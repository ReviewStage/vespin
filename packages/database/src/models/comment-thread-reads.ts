import {
  DESCRIPTION_COMMENT_ACTOR,
  DESCRIPTION_COMMENT_ENTRY,
  DESCRIPTION_COMMENT_STATUS,
} from "@repo/features/description-comment-wire";
import { READ_MARK, type ReadMark } from "@repo/features/read-mark";
import { and, eq, type SQL, sql } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import type { AccountDatabase } from "../core/scoped-db.js";
import { TxidRowSchema } from "../core/txid.js";
import { READ_STATE_TARGET } from "../read-state-vocabulary.js";
import { descriptionComment, descriptionCommentThread } from "../schemas/attachment.js";
import { readState } from "../schemas/read-state.js";
import {
  markTargetRead,
  markTargetSeen,
  markTargetUnread,
  type ReadStateMarked,
} from "./read-state.js";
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
      eq(readState.userId, readerId),
      eq(readState.targetKind, READ_STATE_TARGET.COMMENT_THREAD),
      eq(readState.targetId, sql`${descriptionCommentThread.id}::text`),
      eq(readState.scopeId, ""),
    ) ?? sql`false`
  );
}

export const READER_READ_THROUGH = sql<Date>`coalesce(${readState.readThrough}, ${COMMENT_READS_SINCE.toISOString()}::timestamptz)`;

export const READER_MARKED_UNREAD = sql<boolean>`coalesce(${readState.markedUnread}, false)`;

export function openUnreadFor(readerId: string): SQL {
  return sql`(${descriptionCommentThread.status} = ${DESCRIPTION_COMMENT_STATUS.OPEN} and (${READER_MARKED_UNREAD} or exists (select 1 from ${descriptionComment} where ${descriptionComment.threadId} = ${descriptionCommentThread.id} and ${descriptionComment.kind} = ${DESCRIPTION_COMMENT_ENTRY.COMMENT} and ${descriptionComment.createdAt} > ${READER_READ_THROUGH} and not (${descriptionComment.actor} = ${DESCRIPTION_COMMENT_ACTOR.MEMBER} and ${descriptionComment.userId} is not distinct from ${readerId}))))`;
}

const currentTxid = SqlSchema.findOne({
  Request: Schema.Void,
  Result: TxidRowSchema,
  execute: () =>
    Effect.flatMap(
      SqlClient.SqlClient,
      (client) => client`select pg_current_xact_id()::text as txid`,
    ),
});

function targetOf(threadId: string) {
  return { kind: READ_STATE_TARGET.COMMENT_THREAD, id: threadId } as const;
}

export function commentThreadWritten(
  db: AccountDatabase,
  threadId: string,
  now: Date,
): TaskStoreEffect<void> {
  return Effect.asVoid(markTargetSeen(db, targetOf(threadId), now));
}

function markedAs(
  db: AccountDatabase,
  threadId: string,
  mark: ReadMark,
  now: Date,
): TaskStoreEffect<ReadStateMarked> {
  const target = targetOf(threadId);

  switch (mark) {
    case READ_MARK.READ:
      return markTargetRead(db, target, now);
    case READ_MARK.SEEN:
      return markTargetSeen(db, target, now);
    case READ_MARK.UNREAD:
      return markTargetUnread(db, target);
  }
}

export function commentThreadMarked(
  db: AccountDatabase,
  threadId: string,
  mark: ReadMark,
  now: Date,
): TaskStoreEffect<CommentThreadReadMark> {
  return Effect.gen(function* () {
    const { readThrough, markedUnread, txid } = yield* markedAs(db, threadId, mark, now);

    return {
      id: threadId,
      ...(readThrough === null ? undefined : { readThrough: readThrough.getTime() }),
      markedUnread,
      txid: txid ?? (yield* currentTxid(undefined)).txid,
    };
  }).pipe(Effect.catchTag("NoSuchElementError", (missing) => Effect.die(missing)));
}
