import { MANAGER_CHAT_AUTHOR, type ManagerChatAuthor } from "@repo/features/manager-chat-live";
import { and, eq, isNotNull, isNull, or } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, inTransaction } from "../core/query.js";
import { TXID_RETURNING } from "../core/txid.js";
import { managerChatPin } from "../schemas/manager-chat-pin.js";
import { message } from "../schemas/message.js";
import type { AgentStoreEffect } from "./agent-store.js";
import {
  type HeldMessage,
  HeldMessageSchema,
  holdChatMessage,
  holdMessage,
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

export type ManagerChatPinOutcome =
  | {
      readonly status: typeof MANAGER_CHAT_PIN_OUTCOME.DONE;
      readonly changed: boolean;
      readonly txid?: string;
    }
  | { readonly status: typeof MANAGER_CHAT_PIN_OUTCOME.NO_MESSAGE };

const PinnedSchema = Schema.Struct({ txid: Schema.String });

const PinWriteSchema = Schema.Struct({
  userId: Schema.String,
  held: HeldMessageSchema,
  by: Schema.Literals(Object.values(MANAGER_CHAT_AUTHOR)),
  now: Schema.Date,
});

const pinOnMessage = SqlSchema.findAll({
  Request: PinWriteSchema,
  Result: PinnedSchema,
  execute: ({ userId, held, by, now }) =>
    Database.use((db) =>
      db
        .update(message)
        .set({
          pinnedAt: now,
          pinnedByUserId: by === MANAGER_CHAT_AUTHOR.PERSON ? userId : null,
          pinnedByAgentId: by === MANAGER_CHAT_AUTHOR.AGENT ? held.agentId : null,
        })
        .where(and(eq(message.id, held.id), isNull(message.pinnedAt)))
        .returning(TXID_RETURNING),
    ),
});

const unpinOnMessage = SqlSchema.findAll({
  Request: HeldMessageSchema,
  Result: PinnedSchema,
  execute: ({ id }) =>
    Database.use((db) =>
      db
        .update(message)
        .set({ pinnedAt: null, pinnedByUserId: null, pinnedByAgentId: null })
        .where(and(eq(message.id, id), isNotNull(message.pinnedAt)))
        .returning(TXID_RETURNING),
    ),
});

const insertPinRow = SqlSchema.void({
  Request: PinWriteSchema,
  execute: ({ userId, held, by, now }) =>
    Database.use((db) =>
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
        .onConflictDoNothing(),
    ),
});

const deletePinRow = SqlSchema.void({
  Request: HeldMessageSchema,
  execute: ({ id, agentId, chatId }) =>
    Database.use((db) =>
      db
        .delete(managerChatPin)
        .where(
          or(
            eq(managerChatPin.inboxMessageId, id),
            chatId === null
              ? undefined
              : and(eq(managerChatPin.agentId, agentId), eq(managerChatPin.messageId, chatId)),
          ),
        ),
    ),
});

const writePin = Effect.fnUntraced(function* (write: typeof PinWriteSchema.Type) {
  const written = yield* pinOnMessage(write);

  if (written.length > 0) yield* insertPinRow(write);

  return written;
});

const removePin = Effect.fnUntraced(function* (held: HeldMessage) {
  const written = yield* unpinOnMessage(held);
  yield* deletePinRow(held);

  return written;
});

function pinWritten(
  userId: string,
  held: HeldMessage | undefined,
  { by, pinned, now }: Omit<ManagerChatPinWrite, "agentId" | "messageId">,
): AgentStoreEffect<ManagerChatPinOutcome> {
  if (held === undefined) {
    return Effect.succeed({ status: MANAGER_CHAT_PIN_OUTCOME.NO_MESSAGE } as const);
  }

  const writing = pinned ? writePin({ userId, held, by, now }) : removePin(held);

  return Effect.map(writing, ([written]) =>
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

  return inTransaction(
    Effect.flatMap(holdChatMessage({ userId, agentId, messageId }), ([held]) =>
      pinWritten(userId, held, rest),
    ),
  );
}

export function pinMessage(
  userId: string,
  write: ManagerChatPinWrite,
): AgentStoreEffect<ManagerChatPinOutcome> {
  const { agentId, messageId, ...rest } = write;

  return inTransaction(
    Effect.flatMap(holdMessage({ userId, agentId, messageId }), ([held]) =>
      pinWritten(userId, held, rest),
    ),
  );
}
