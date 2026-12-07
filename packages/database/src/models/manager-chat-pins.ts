import { AGENT_KIND } from "@repo/features/agent-wire";
import { MANAGER_CHAT_AUTHOR, type ManagerChatAuthor } from "@repo/features/manager-chat-live";
import { and, desc, eq, type SQL, sql } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { user } from "../schemas/auth.js";
import { inboxMessage } from "../schemas/inbox-message.js";
import { managerChatPin } from "../schemas/manager-chat-pin.js";
import type { AgentStoreEffect } from "./agent-store.js";
import { agentReachableBy } from "./workspace-store.js";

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
  | { readonly status: typeof MANAGER_CHAT_PIN_OUTCOME.DONE; readonly changed: boolean }
  | { readonly status: typeof MANAGER_CHAT_PIN_OUTCOME.NO_MESSAGE };

const ManagerChatPinGivenSchema = Schema.Struct({
  messageId: Schema.String,
  pinnedAt: Schema.Date,
  pinnedByKind: Schema.Literals(Object.values(MANAGER_CHAT_AUTHOR)),
  pinnedByUserId: Schema.NullOr(Schema.String),
  pinnedByName: Schema.NullOr(Schema.String),
});

export type ManagerChatPinGiven = typeof ManagerChatPinGivenSchema.Type;

const MessageKeySchema = Schema.Struct({
  userId: Schema.String,
  agentId: Schema.String,
  messageId: Schema.String,
});

const PinKeySchema = Schema.Struct({
  agentId: Schema.String,
  messageId: Schema.String,
});

function reachedManager(userId: string, agentId: string, ...rest: (SQL | undefined)[]) {
  return and(
    eq(agentTable.id, agentId),
    eq(agentTable.kind, AGENT_KIND.MANAGER),
    agentReachableBy(userId),
    ...rest,
  );
}

const holdMessage = SqlSchema.findAll({
  Request: MessageKeySchema,
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, agentId, messageId }) =>
    Database.use((db) =>
      db
        .select({ id: sql<string>`${inboxMessage.chatId}` })
        .from(inboxMessage)
        .innerJoin(agentTable, eq(agentTable.id, inboxMessage.agentId))
        .where(
          reachedManager(
            userId,
            agentId,
            eq(inboxMessage.agentId, agentId),
            eq(inboxMessage.chatId, messageId),
          ),
        )
        .limit(1)
        .for("key share", { of: inboxMessage }),
    ),
});

const insertPin = SqlSchema.findAll({
  Request: Schema.Struct({
    ...PinKeySchema.fields,
    pinnedByKind: Schema.Literals(Object.values(MANAGER_CHAT_AUTHOR)),
    pinnedByUserId: Schema.NullOr(Schema.String),
    now: Schema.Date,
  }),
  Result: Schema.Struct({ messageId: Schema.String }),
  execute: ({ now, ...row }) =>
    Database.use((db) =>
      db
        .insert(managerChatPin)
        .values({ ...row, pinnedAt: now })
        .onConflictDoNothing()
        .returning({ messageId: managerChatPin.messageId }),
    ),
});

const deletePin = SqlSchema.findAll({
  Request: PinKeySchema,
  Result: Schema.Struct({ messageId: Schema.String }),
  execute: ({ agentId, messageId }) =>
    Database.use((db) =>
      db
        .delete(managerChatPin)
        .where(and(eq(managerChatPin.agentId, agentId), eq(managerChatPin.messageId, messageId)))
        .returning({ messageId: managerChatPin.messageId }),
    ),
});

const findPins = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, agentId: Schema.String }),
  Result: ManagerChatPinGivenSchema,
  execute: ({ userId, agentId }) =>
    Database.use((db) =>
      db
        .select({
          messageId: managerChatPin.messageId,
          pinnedAt: managerChatPin.pinnedAt,
          pinnedByKind: managerChatPin.pinnedByKind,
          pinnedByUserId: managerChatPin.pinnedByUserId,
          pinnedByName: user.name,
        })
        .from(managerChatPin)
        .innerJoin(agentTable, eq(agentTable.id, managerChatPin.agentId))
        .leftJoin(user, eq(user.id, managerChatPin.pinnedByUserId))
        .where(reachedManager(userId, agentId, eq(managerChatPin.agentId, agentId)))
        .orderBy(desc(managerChatPin.pinnedAt), managerChatPin.messageId),
    ),
});

export function pinManagerChat(
  userId: string,
  write: ManagerChatPinWrite,
): AgentStoreEffect<ManagerChatPinOutcome> {
  const { agentId, messageId, by, pinned, now } = write;

  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const [held] = yield* holdMessage({ userId, agentId, messageId });

        if (held === undefined) return { status: MANAGER_CHAT_PIN_OUTCOME.NO_MESSAGE } as const;

        const written = pinned
          ? yield* insertPin({
              agentId,
              messageId,
              pinnedByKind: by,
              pinnedByUserId: by === MANAGER_CHAT_AUTHOR.PERSON ? userId : null,
              now,
            })
          : yield* deletePin({ agentId, messageId });

        return { status: MANAGER_CHAT_PIN_OUTCOME.DONE, changed: written.length > 0 } as const;
      }),
    ),
  );
}

export function readManagerChatPins(
  userId: string,
  agentId: string,
): AgentStoreEffect<readonly ManagerChatPinGiven[]> {
  return findPins({ userId, agentId });
}
