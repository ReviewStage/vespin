import { MANAGER_CHAT_AUTHOR, type ManagerChatAuthor } from "@repo/features/manager-chat-live";
import { and, desc, eq, inArray, isNotNull, or, type SQL, sql } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import { TXID_RETURNING } from "../core/txid.js";
import { agentTable } from "../schemas/agent.js";
import { user } from "../schemas/auth.js";
import { inboxItem } from "../schemas/inbox.js";
import { inboxMessage } from "../schemas/inbox-message.js";
import { managerChatPin } from "../schemas/manager-chat-pin.js";
import type { AgentStoreEffect } from "./agent-store.js";
import {
  type HeldMessage,
  holdChatMessage,
  holdMessage,
  MESSAGE_AGENT,
  messageIdsOf,
  messageReachableBy,
  reachedManager,
} from "./manager-chat-reactions.js";

export const MANAGER_CHAT_PIN_OUTCOME = {
  DONE: "done",
  NO_MESSAGE: "no-message",
} as const;

export interface ManagerChatPinWrite {
  readonly agentId: string;
  readonly messageId: string;
  readonly by: ManagerChatAuthor;
  readonly pinned: boolean;
  readonly now: Date;
}

export interface MessagePinWrite {
  readonly agentId: string;
  readonly messageId: string;
  readonly by: ManagerChatAuthor;
  readonly pinned: boolean;
  readonly now: Date;
}

export type ManagerChatPinOutcome =
  | {
      readonly status: typeof MANAGER_CHAT_PIN_OUTCOME.DONE;
      readonly changed: boolean;
      readonly txid?: string;
    }
  | { readonly status: typeof MANAGER_CHAT_PIN_OUTCOME.NO_MESSAGE };

const ManagerChatPinGivenSchema = Schema.Struct({
  messageId: Schema.String,
  pinnedAt: Schema.Date,
  pinnedByKind: Schema.Literals(Object.values(MANAGER_CHAT_AUTHOR)),
  pinnedByUserId: Schema.NullOr(Schema.String),
  pinnedByName: Schema.NullOr(Schema.String),
});

export type ManagerChatPinGiven = typeof ManagerChatPinGivenSchema.Type;

const PinnedSchema = Schema.Struct({ id: Schema.String, txid: Schema.String });

function pinOfMessage(): SQL {
  return sql`(${managerChatPin.inboxMessageId} = ${inboxMessage.id} or (${managerChatPin.agentId} = ${inboxMessage.agentId} and ${managerChatPin.messageId} = ${inboxMessage.chatId}))`;
}

function insertPin(held: HeldMessage, by: ManagerChatAuthor, userId: string, now: Date) {
  return Database.use((db) =>
    db
      .insert(managerChatPin)
      .values({
        agentId: held.agentId,
        messageId: held.chatId,
        inboxMessageId: held.id,
        pinnedByKind: by,
        pinnedByUserId: by === MANAGER_CHAT_AUTHOR.PERSON ? userId : null,
        pinnedAt: now,
      })
      .onConflictDoNothing()
      .returning({ id: sql<string>`${managerChatPin.id}::text`, ...TXID_RETURNING }),
  );
}

function deletePin(held: HeldMessage) {
  return Database.use((db) =>
    db
      .delete(managerChatPin)
      .where(
        or(
          eq(managerChatPin.inboxMessageId, held.id),
          held.chatId === null
            ? undefined
            : and(
                eq(managerChatPin.agentId, held.agentId),
                eq(managerChatPin.messageId, held.chatId),
              ),
        ),
      )
      .returning({ id: sql<string>`${managerChatPin.id}::text`, ...TXID_RETURNING }),
  );
}

const writePin = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    held: Schema.Struct({
      id: Schema.String,
      agentId: Schema.String,
      chatId: Schema.NullOr(Schema.String),
    }),
    by: Schema.Literals(Object.values(MANAGER_CHAT_AUTHOR)),
    pinned: Schema.Boolean,
    now: Schema.Date,
  }),
  Result: PinnedSchema,
  execute: ({ userId, held, by, pinned, now }) =>
    pinned ? insertPin(held, by, userId, now) : deletePin(held),
});

const findPins = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, agentId: Schema.String }),
  Result: ManagerChatPinGivenSchema,
  execute: ({ userId, agentId }) =>
    pinsQuery(
      userId,
      sql<string>`${inboxMessage.chatId}`,
      and(
        reachedManager(userId, agentId),
        eq(managerChatPin.agentId, agentId),
        eq(inboxMessage.agentId, agentId),
        isNotNull(inboxMessage.chatId),
      ),
    ),
});

const findMessagePins = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, messageIds: Schema.Array(Schema.String) }),
  Result: ManagerChatPinGivenSchema,
  execute: ({ userId, messageIds }) =>
    pinsQuery(
      userId,
      sql<string>`${inboxMessage.id}::text`,
      inArray(inboxMessage.id, [...messageIds]),
    ),
});

function pinsQuery(userId: string, messageId: SQL<string>, where: SQL | undefined) {
  return Database.use((db) =>
    db
      .select({
        messageId,
        pinnedAt: managerChatPin.pinnedAt,
        pinnedByKind: managerChatPin.pinnedByKind,
        pinnedByUserId: managerChatPin.pinnedByUserId,
        pinnedByName: user.name,
      })
      .from(inboxMessage)
      .leftJoin(inboxItem, eq(inboxItem.id, inboxMessage.itemId))
      .innerJoin(agentTable, eq(agentTable.id, MESSAGE_AGENT))
      .innerJoin(managerChatPin, pinOfMessage())
      .leftJoin(user, eq(user.id, managerChatPin.pinnedByUserId))
      .where(and(where, messageReachableBy(userId)))
      .orderBy(desc(managerChatPin.pinnedAt), managerChatPin.id),
  );
}

function pinWritten(
  userId: string,
  held: HeldMessage | undefined,
  write: Omit<MessagePinWrite, "agentId" | "messageId">,
): AgentStoreEffect<ManagerChatPinOutcome> {
  if (held === undefined) {
    return Effect.succeed({ status: MANAGER_CHAT_PIN_OUTCOME.NO_MESSAGE } as const);
  }

  return Effect.map(writePin({ userId, held, ...write }), ([written]) =>
    written === undefined
      ? ({ status: MANAGER_CHAT_PIN_OUTCOME.DONE, changed: false } as const)
      : ({ status: MANAGER_CHAT_PIN_OUTCOME.DONE, changed: true, txid: written.txid } as const),
  );
}

export function pinManagerChat(
  userId: string,
  write: ManagerChatPinWrite,
): AgentStoreEffect<ManagerChatPinOutcome> {
  const { agentId, messageId, ...rest } = write;

  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.flatMap(holdChatMessage({ userId, agentId, messageId }), ([held]) =>
        pinWritten(userId, held, rest),
      ),
    ),
  );
}

export function pinMessage(
  userId: string,
  write: MessagePinWrite,
): AgentStoreEffect<ManagerChatPinOutcome> {
  const { agentId, messageId, ...rest } = write;

  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.flatMap(holdMessage({ userId, agentId, messageId }), ([held]) =>
        pinWritten(userId, held, rest),
      ),
    ),
  );
}

export function readManagerChatPins(
  userId: string,
  agentId: string,
): AgentStoreEffect<readonly ManagerChatPinGiven[]> {
  return findPins({ userId, agentId });
}

export function readMessagePins(
  userId: string,
  messageIds: readonly string[],
): AgentStoreEffect<readonly ManagerChatPinGiven[]> {
  const ids = messageIdsOf(messageIds);

  if (ids.length === 0) return Effect.succeed([]);

  return findMessagePins({ userId, messageIds: ids });
}
