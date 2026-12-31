import { MANAGER_CHAT_AUTHOR, type ManagerChatAuthor } from "@repo/features/manager-chat-live";
import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, inTransaction } from "../core/query.js";
import { TXID_RETURNING } from "../core/txid.js";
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

function pinWritten(
  userId: string,
  held: HeldMessage | undefined,
  { by, pinned, now }: Omit<ManagerChatPinWrite, "agentId" | "messageId">,
): AgentStoreEffect<ManagerChatPinOutcome> {
  if (held === undefined) {
    return Effect.succeed({ status: MANAGER_CHAT_PIN_OUTCOME.NO_MESSAGE } as const);
  }

  const writing = pinned ? pinOnMessage({ userId, held, by, now }) : unpinOnMessage(held);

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
