import { and, eq, type SQL, type SQLWrapper, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Database } from "../core/query.js";
import type { MemberDatabase } from "../core/scoped-db.js";
import { TXID_RETURNING } from "../core/txid.js";
import { READ_STATE_TARGET, type ReadStateTargetKind } from "../read-state-vocabulary.js";
import { inboxItem } from "../schemas/inbox.js";
import { chatColumns, inboxMessage } from "../schemas/inbox-message.js";
import { readState } from "../schemas/read-state.js";
import type { AgentStoreEffect } from "./agent-store.js";

export const threadMark = alias(readState, "thread_mark");

export function threadMarkIs(
  mark: Record<"userId" | "targetKind" | "targetId" | "scopeId", SQLWrapper>,
  thread: {
    readonly userId: string;
    readonly agentId: SQLWrapper | string;
    readonly threadId: SQLWrapper;
  },
): SQL {
  return sql`(${mark.userId} = ${thread.userId} and ${mark.targetKind} = ${READ_STATE_TARGET.MANAGER_CHAT_THREAD} and ${mark.targetId} = ${thread.agentId}::text and ${mark.scopeId} = ${thread.threadId})`;
}

export const ASK_MARK = {
  READ: "read",
  SEEN: "seen",
  UNREAD: "unread",
  SETTLED: "settled",
} as const;

type AskMarkKind = (typeof ASK_MARK)[keyof typeof ASK_MARK];

const DONE_KEPT = sql`case when excluded.done_through is null then null else greatest(${readState.doneThrough}, excluded.done_through) end`;

const READ_KEPT = sql`greatest(${readState.readThrough}, excluded.read_through)`;

function askMarkMoves(mark: AskMarkKind, unreadThrough: Date | null) {
  const kept = {
    readThrough: sql`${readState.readThrough}`,
    markedUnread: sql`${readState.markedUnread}`,
    doneThrough: sql`${readState.doneThrough}`,
  };

  switch (mark) {
    case ASK_MARK.SEEN:
      return { ...kept, readThrough: READ_KEPT };
    case ASK_MARK.READ:
      return { ...kept, readThrough: READ_KEPT, markedUnread: sql`false` };
    case ASK_MARK.SETTLED:
      return { readThrough: READ_KEPT, markedUnread: sql`false`, doneThrough: DONE_KEPT };
    case ASK_MARK.UNREAD:
      return {
        ...kept,
        ...(unreadThrough === null ? undefined : { readThrough: sql`excluded.read_through` }),
        markedUnread: sql`true`,
      };
  }
}

export function markAsksInThreads(
  db: MemberDatabase,
  asks: SQL | undefined,
  mark: AskMarkKind,
  unreadThrough: Date | null = null,
): AgentStoreEffect<ReadonlyArray<{ readonly txid: string }>> {
  const askedAt = sql<Date>`max(${chatColumns.createdAt})`;
  const threadId = sql<string>`coalesce(${chatColumns.threadRoot}, ${chatColumns.id})`;
  const through = sql<Date>`${unreadThrough?.toISOString() ?? null}::timestamptz`;
  const unread = mark === ASK_MARK.UNREAD;
  const moves = askMarkMoves(mark, unreadThrough);

  return Database.use((store) =>
    store
      .insert(readState)
      .select(
        db
          .selectInboxItems(
            {
              userId: sql<string>`${db.userId}::text`.as(readState.userId.name),
              targetKind:
                sql<ReadStateTargetKind>`${READ_STATE_TARGET.MANAGER_CHAT_THREAD}::text`.as(
                  readState.targetKind.name,
                ),
              targetId: sql<string>`${inboxItem.agentId}::text`.as(readState.targetId.name),
              scopeId: threadId.as(readState.scopeId.name),
              readThrough: (unread ? through : askedAt).as(readState.readThrough.name),
              markedUnread: sql<boolean>`${unread}::boolean`.as(readState.markedUnread.name),
              doneThrough: (mark === ASK_MARK.SETTLED ? askedAt : sql<Date>`null::timestamptz`).as(
                readState.doneThrough.name,
              ),
            },
            asks,
          )
          .innerJoin(
            inboxMessage,
            and(
              eq(chatColumns.agentId, inboxItem.agentId),
              eq(chatColumns.id, inboxItem.key),
              eq(inboxMessage.itemId, inboxItem.id),
            ),
          )
          .groupBy(inboxItem.agentId, threadId),
      )
      .onConflictDoUpdate({
        target: [readState.userId, readState.targetKind, readState.targetId, readState.scopeId],
        set: moves,
        setWhere: sql`(${readState.readThrough}, ${readState.markedUnread}, ${readState.doneThrough}) is distinct from (${moves.readThrough}, ${moves.markedUnread}, ${moves.doneThrough})`,
      })
      .returning(TXID_RETURNING),
  );
}
