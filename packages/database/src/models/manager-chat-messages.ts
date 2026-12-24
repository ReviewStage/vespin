import { createHash } from "node:crypto";
import { AGENT_KIND } from "@repo/features/agent-wire";
import {
  MANAGER_CHAT_AUTHOR,
  type ManagerChatAttachment,
  type ManagerChatIntent,
  managerChatAttachmentSchema,
  managerChatIntentSchema,
} from "@repo/features/manager-chat-live";
import { agentName } from "@repo/features/model-label";
import { MESSAGE_CHANNEL, MESSAGE_ROLE } from "@repo/wire";
import { wellFormedSoFar, wellFormedText } from "@repo/wire/well-formed";
import {
  and,
  asc,
  desc,
  eq,
  exists,
  inArray,
  isNotNull,
  isNull,
  lt,
  not,
  notExists,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, inTransaction, queryBuilder } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { inboxItem } from "../schemas/inbox.js";
import { CHAT_AUTHOR_STORED, chatColumns, inboxMessage } from "../schemas/inbox-message.js";
import { managerChatPin } from "../schemas/manager-chat-pin.js";
import { managerChatReaction } from "../schemas/manager-chat-reaction.js";
import { messages, turns } from "../schemas/storage.js";
import { voiceCallTable } from "../schemas/voice-call.js";
import { findUserName } from "./account-store.js";
import { agentAutomationNameSql } from "./agent-name.js";
import { type AgentStoreEffect, containing } from "./agent-store.js";
import { InstantColumnSchema } from "./columns.js";
import { keepInboxMessageVersions } from "./inbox-message-versions.js";
import { deleteChatThreadsQuotes } from "./message-quotes.js";
import { startedTurn } from "./turn-standing.js";
import { agentReachableBy } from "./workspace-store.js";

export const MANAGER_SAID_EDIT = {
  EDITED: "edited",
  NO_MESSAGE: "no-message",
  NOT_OWN: "not-own",
  GROWING: "growing",
  SPOKEN: "spoken",
} as const;

export type ManagerSaidEdit =
  | { readonly status: typeof MANAGER_SAID_EDIT.EDITED; readonly message: ManagerChatMessage }
  | {
      readonly status: Exclude<
        (typeof MANAGER_SAID_EDIT)[keyof typeof MANAGER_SAID_EDIT],
        typeof MANAGER_SAID_EDIT.EDITED
      >;
    };

export const MANAGER_CHAT_OUTCOME = {
  DONE: "done",
  NO_CHAT: "no-chat",
  NO_THREAD: "no-thread",
  ID_TAKEN: "id-taken",
} as const;

const MESSAGE_ID_DIGITS = 8;

const NEXT_SEQ = sql<number>`nextval(pg_get_serial_sequence('inbox_message', 'seq'))`;

const ManagerChatMessageSchema = Schema.Struct({
  id: Schema.String,
  seq: Schema.Number,
  authorKind: Schema.Literals(Object.values(MANAGER_CHAT_AUTHOR)),
  authorUserId: Schema.NullOr(Schema.String),
  authorName: Schema.String,
  viaClientId: Schema.NullOr(Schema.String),
  viaName: Schema.NullOr(Schema.String),
  text: Schema.String,
  attachments: Schema.Array(managerChatAttachmentSchema),
  threadRoot: Schema.NullOr(Schema.String),
  broadcast: Schema.Boolean,
  intent: Schema.NullOr(managerChatIntentSchema),
  turnId: Schema.NullOr(Schema.String),
  lineId: Schema.NullOr(Schema.String),
  inboxMessageId: Schema.NullOr(Schema.String),
  createdAt: InstantColumnSchema,
  editedAt: Schema.NullOr(InstantColumnSchema),
});

export type ManagerChatMessage = typeof ManagerChatMessageSchema.Type;

export interface ManagerChatWrite {
  readonly agentId: string;
  readonly id: string;
  readonly clientKey: string;
  readonly authorKind: ManagerChatMessage["authorKind"];
  readonly authorUserId: string | null;
  readonly authorName: string;
  readonly viaClientId?: string | null;
  readonly text: string;
  readonly attachments: readonly ManagerChatAttachment[];
  readonly inReplyTo: string | null;
  readonly broadcast: boolean;
  readonly intent?: ManagerChatIntent | null | undefined;
  readonly turnId: string | null;
  readonly lineId: string | null;
  readonly inboxMessageId?: string | null | undefined;
  readonly now: Date;
}

export type ManagerChatOutcome =
  | {
      readonly status: typeof MANAGER_CHAT_OUTCOME.DONE;
      readonly message: ManagerChatMessage;
      readonly repeated?: true;
    }
  | { readonly status: typeof MANAGER_CHAT_OUTCOME.NO_CHAT }
  | { readonly status: typeof MANAGER_CHAT_OUTCOME.NO_THREAD }
  | { readonly status: typeof MANAGER_CHAT_OUTCOME.ID_TAKEN };

export interface ManagerChatLineWrite {
  readonly conversationId: string;
  readonly callId: string;
  readonly clientKey: string;
  readonly callerId: string | null;
  readonly text: string;
  readonly now: Date;
}

export interface ManagerChatPage {
  readonly before?: number;
  readonly limit: number;
}

export interface ManagerChatDropped {
  readonly turnIds: readonly string[];
  readonly lineIds: readonly string[];
  readonly lineKeys: readonly string[];
}

const MESSAGE_COLUMNS = {
  id: sql<string>`${chatColumns.id}`,
  seq: chatColumns.seq,
  authorKind: chatColumns.authorKind,
  authorUserId: chatColumns.authorUserId,
  authorName: sql<string>`${chatColumns.authorName}`,
  viaClientId: chatColumns.viaClientId,
  viaName: chatColumns.viaName,
  text: chatColumns.text,
  attachments: chatColumns.attachments,
  threadRoot: chatColumns.threadRoot,
  broadcast: chatColumns.broadcast,
  intent: chatColumns.intent,
  turnId: chatColumns.turnId,
  lineId: chatColumns.lineId,
  inboxMessageId: chatColumns.inboxMessageId,
  createdAt: chatColumns.createdAt,
  editedAt: chatColumns.editedAt,
};

const ChatKeySchema = Schema.Struct({ userId: Schema.String, agentId: Schema.String });

function ofReachedChat(userId: string, agentId: string, ...rest: (SQL | undefined)[]) {
  return and(
    eq(chatColumns.agentId, agentId),
    eq(agentTable.kind, AGENT_KIND.MANAGER),
    agentReachableBy(userId),
    ...rest,
  );
}

const lockChat = SqlSchema.findOneOption({
  Request: ChatKeySchema,
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, agentId }) =>
    Database.use((db) =>
      db
        .select({ id: agentTable.id })
        .from(agentTable)
        .where(
          and(
            eq(agentTable.id, agentId),
            eq(agentTable.kind, AGENT_KIND.MANAGER),
            agentReachableBy(userId),
          ),
        )
        .limit(1)
        .for("no key update", { of: agentTable }),
    ),
});

const ChatOfConversationSchema = Schema.Struct({
  id: Schema.String,
  title: Schema.NullOr(Schema.String),
  model: Schema.String,
  automationName: Schema.NullOr(Schema.String),
});

const lockChatOfConversation = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, conversationId: Schema.String }),
  Result: ChatOfConversationSchema,
  execute: ({ userId, conversationId }) =>
    Database.use((db) =>
      db
        .select({
          id: agentTable.id,
          title: agentTable.title,
          model: agentTable.model,
          automationName: agentAutomationNameSql(agentTable),
        })
        .from(agentTable)
        .where(
          and(
            eq(agentTable.conversationId, conversationId),
            eq(agentTable.kind, AGENT_KIND.MANAGER),
            agentReachableBy(userId),
          ),
        )
        .limit(1)
        .for("no key update", { of: agentTable }),
    ),
});

const findChatOfConversation = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, conversationId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, conversationId }) =>
    Database.use((db) =>
      db
        .select({ id: agentTable.id })
        .from(agentTable)
        .where(
          and(
            eq(agentTable.conversationId, conversationId),
            eq(agentTable.kind, AGENT_KIND.MANAGER),
            agentReachableBy(userId),
          ),
        )
        .limit(1),
    ),
});

const findMessages = SqlSchema.findAll({
  Request: Schema.Struct({
    ...ChatKeySchema.fields,
    ids: Schema.optionalKey(Schema.Array(Schema.String)),
    clientKey: Schema.optionalKey(Schema.String),
    inboxMessageId: Schema.optionalKey(Schema.String),
    lineId: Schema.optionalKey(Schema.String),
    root: Schema.optionalKey(Schema.String),
    before: Schema.optional(Schema.Number),
    limit: Schema.optionalKey(Schema.Number),
  }),
  Result: ManagerChatMessageSchema,
  execute: ({ userId, agentId, ids, clientKey, inboxMessageId, lineId, root, before, limit }) =>
    Database.use((db) => {
      const query = db
        .select(MESSAGE_COLUMNS)
        .from(inboxMessage)
        .innerJoin(agentTable, eq(agentTable.id, chatColumns.agentId))
        .where(
          ofReachedChat(
            userId,
            agentId,
            ids === undefined ? undefined : inArray(chatColumns.id, ids),
            clientKey === undefined ? undefined : eq(chatColumns.clientKey, clientKey),
            inboxMessageId === undefined ? undefined : eq(inboxMessage.id, inboxMessageId),
            lineId === undefined ? undefined : eq(chatColumns.lineId, lineId),
            root === undefined
              ? undefined
              : or(
                  and(eq(chatColumns.id, root), isNull(chatColumns.threadRoot)),
                  eq(chatColumns.threadRoot, root),
                ),
            before === undefined ? undefined : lt(chatColumns.seq, before),
          ),
        )
        .orderBy(root === undefined ? desc(chatColumns.seq) : asc(chatColumns.seq));

      return limit === undefined ? query : query.limit(limit);
    }),
});

const findPictureThread = SqlSchema.findOneOption({
  Request: Schema.Struct({ ...ChatKeySchema.fields, pictureId: Schema.String }),
  Result: Schema.Struct({ thread: Schema.String }),
  execute: ({ userId, agentId, pictureId }) =>
    Database.use((db) =>
      db
        .select({ thread: sql<string>`coalesce(${chatColumns.threadRoot}, ${chatColumns.id})` })
        .from(inboxMessage)
        .innerJoin(agentTable, eq(agentTable.id, chatColumns.agentId))
        .where(
          ofReachedChat(
            userId,
            agentId,
            sql`${chatColumns.attachments} @> ${JSON.stringify([{ id: pictureId }])}::jsonb`,
          ),
        )
        .orderBy(asc(chatColumns.seq))
        .limit(1),
    ),
});

function keptAttachment(attachment: ManagerChatAttachment): ManagerChatAttachment {
  if ("url" in attachment) return { ...attachment, name: wellFormedText(attachment.name) };
  const { name, caption, ...rest } = attachment;

  return {
    ...rest,
    ...(name === undefined ? undefined : { name: wellFormedText(name) }),
    ...(caption === undefined ? undefined : { caption: wellFormedText(caption) }),
  };
}

const insertMessage = SqlSchema.findAll({
  Request: Schema.Struct({
    agentId: Schema.String,
    id: Schema.String,
    clientKey: Schema.String,
    authorKind: Schema.Literals(Object.values(MANAGER_CHAT_AUTHOR)),
    authorUserId: Schema.NullOr(Schema.String),
    authorName: Schema.String,
    viaClientId: Schema.optionalKey(Schema.NullOr(Schema.String)),
    text: Schema.String,
    attachments: Schema.Array(managerChatAttachmentSchema),
    threadRoot: Schema.NullOr(Schema.String),
    broadcast: Schema.Boolean,
    intent: Schema.NullOr(managerChatIntentSchema),
    turnId: Schema.NullOr(Schema.String),
    lineId: Schema.NullOr(Schema.String),
    inboxMessageId: Schema.NullOr(Schema.String),
    growing: Schema.optionalKey(Schema.Boolean),
    now: Schema.Date,
  }),
  Result: ManagerChatMessageSchema,
  execute: ({
    now,
    id,
    text,
    authorKind,
    authorUserId,
    authorName,
    viaClientId = null,
    attachments,
    inboxMessageId,
    ...row
  }) =>
    Database.use((db) => {
      const { clientKey, ...placed } = row;

      const chat = {
        ...placed,
        chatId: id,
        authorName: wellFormedText(authorName),
        attachments: attachments.map(keptAttachment),
      };

      return inboxMessageId === null
        ? db
            .insert(inboxMessage)
            .values({
              ...chat,
              clientKey,
              author: CHAT_AUTHOR_STORED[authorKind],
              userId: authorUserId,
              viaClientId,
              text: wellFormedText(text),
              createdAt: now,
            })
            .onConflictDoNothing()
            .returning(MESSAGE_COLUMNS)
        : db
            .update(inboxMessage)
            .set({ ...chat, seq: NEXT_SEQ })
            .where(
              and(
                eq(inboxMessage.id, inboxMessageId),
                isNull(inboxMessage.chatId),
                notExists(
                  queryBuilder
                    .select({ one: inboxMessage.id })
                    .from(inboxMessage)
                    .where(and(eq(inboxMessage.agentId, row.agentId), eq(inboxMessage.chatId, id))),
                ),
              ),
            )
            .returning(MESSAGE_COLUMNS);
    }),
});

const growMessageText = SqlSchema.findAll({
  Request: Schema.Struct({ agentId: Schema.String, id: Schema.String, text: Schema.String }),
  Result: ManagerChatMessageSchema,
  execute: ({ agentId, id, text }) =>
    Database.use((db) =>
      db
        .update(inboxMessage)
        .set({ text, growing: true })
        .where(and(eq(chatColumns.agentId, agentId), eq(chatColumns.id, id)))
        .returning(MESSAGE_COLUMNS),
    ),
});

const SETTLE_WITHIN_ROWS = 200;

const settleGrowing = SqlSchema.void({
  Request: Schema.String,
  execute: (agentId) =>
    Database.use((db) => {
      const oldestRecent = db
        .select({ seq: sql<number>`${inboxMessage.seq}` })
        .from(inboxMessage)
        .where(eq(inboxMessage.agentId, agentId))
        .orderBy(desc(inboxMessage.seq))
        .offset(SETTLE_WITHIN_ROWS - 1)
        .limit(1);

      return db
        .update(inboxMessage)
        .set({ growing: false })
        .where(
          and(
            eq(inboxMessage.agentId, agentId),
            eq(inboxMessage.growing, true),
            sql`${inboxMessage.seq} >= coalesce((${oldestRecent}), 0)`,
          ),
        );
    }),
});

const findCallOn = SqlSchema.findAll({
  Request: Schema.String,
  Result: Schema.Struct({ id: Schema.String }),
  execute: (agentId) =>
    Database.use((db) =>
      db
        .select({ id: voiceCallTable.id })
        .from(voiceCallTable)
        .where(eq(voiceCallTable.agentId, agentId))
        .limit(1),
    ),
});

const findRunningTurnOpener = SqlSchema.findAll({
  Request: ChatKeySchema,
  Result: Schema.Struct({ callId: Schema.NullOr(Schema.String) }),
  execute: ({ userId, agentId }) =>
    Database.use((db) => {
      const running = db
        .select({ id: turns.id })
        .from(turns)
        .innerJoin(agentTable, eq(agentTable.conversationId, turns.conversationId))
        .where(
          and(
            eq(agentTable.id, agentId),
            eq(agentTable.kind, AGENT_KIND.MANAGER),
            agentReachableBy(userId),
            startedTurn(),
          ),
        )
        .orderBy(desc(turns.startedAt))
        .limit(1);

      return db
        .select({
          callId: sql<
            string | null
          >`case when ${messages.metadata}->>'channel' = ${MESSAGE_CHANNEL.VOICE} then ${messages.metadata}->>'voice_session_id' end`,
        })
        .from(messages)
        .where(
          and(
            eq(messages.role, MESSAGE_ROLE.USER),
            or(inArray(messages.turnId, running), inArray(messages.awaitsTurnId, running)),
          ),
        )
        .orderBy(asc(messages.seq))
        .limit(1);
    }),
});

const findCallRoot = SqlSchema.findAll({
  Request: Schema.Struct({ ...ChatKeySchema.fields, callId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, agentId, callId }) =>
    Database.use((db) =>
      db
        .select({ id: sql<string>`${chatColumns.id}` })
        .from(inboxMessage)
        .innerJoin(agentTable, eq(agentTable.id, chatColumns.agentId))
        .innerJoin(
          messages,
          and(
            eq(messages.conversationId, agentTable.conversationId),
            sql`${messages.metadata}->>'line_key' = ${chatColumns.clientKey}`,
          ),
        )
        .where(
          ofReachedChat(
            userId,
            agentId,
            isNull(chatColumns.threadRoot),
            sql`${messages.metadata}->>'voice_session_id' = ${callId}`,
            sql`${messages.metadata}->>'channel' = ${MESSAGE_CHANNEL.VOICE}`,
          ),
        )
        .orderBy(asc(chatColumns.seq))
        .limit(1),
    ),
});

const callRootOf = (userId: string, agentId: string, callId: string) =>
  Effect.map(findCallRoot({ userId, agentId, callId }), ([root]) => root?.id ?? null);

const saidSpokenSql = exists(
  queryBuilder
    .select({ one: messages.id })
    .from(messages)
    .innerJoin(agentTable, eq(agentTable.conversationId, messages.conversationId))
    .where(
      and(
        eq(agentTable.id, inboxMessage.agentId),
        sql`${messages.metadata}->>'line_key' = ${inboxMessage.clientKey}`,
        sql`${messages.metadata}->>'channel' = ${MESSAGE_CHANNEL.VOICE}`,
      ),
    ),
);

function suggestionsOfThreadDropped(edited: SQL) {
  const threads = queryBuilder
    .select({
      agentId: inboxMessage.agentId,
      root: sql`coalesce(${inboxMessage.threadRoot}, ${inboxMessage.chatId})`,
    })
    .from(inboxMessage)
    .where(edited);

  return Database.use((db) =>
    db
      .update(inboxMessage)
      .set({ suggestion: null })
      .where(
        and(
          isNotNull(inboxMessage.suggestion),
          sql`(${inboxMessage.agentId}, coalesce(${inboxMessage.threadRoot}, ${inboxMessage.chatId})) in (${threads})`,
        ),
      ),
  );
}

function keptThenEdited(where: SQL | undefined, text: string, now: Date) {
  const edited = where ?? sql`false`;

  return Effect.andThen(
    Effect.andThen(suggestionsOfThreadDropped(edited), keepInboxMessageVersions(edited, text, now)),
    Database.use((db) =>
      db
        .update(inboxMessage)
        .set({
          text,
          itemText: sql`case when ${inboxMessage.itemText} is null then null else ${text} end`,
          editedAt: now,
          attachments: sql`(select coalesce(jsonb_agg(placed - 'at'), '[]'::jsonb) from jsonb_array_elements(${inboxMessage.attachments}) as placed)`,
        })
        .where(edited)
        .returning(MESSAGE_COLUMNS),
    ),
  );
}

const editSaidText = SqlSchema.findAll({
  Request: Schema.Struct({
    agentId: Schema.String,
    id: Schema.String,
    text: Schema.String,
    now: Schema.Date,
  }),
  Result: ManagerChatMessageSchema,
  execute: ({ agentId, id, text, now }) => {
    const where = and(
      eq(chatColumns.agentId, agentId),
      eq(chatColumns.id, id),
      eq(inboxMessage.author, CHAT_AUTHOR_STORED[MANAGER_CHAT_AUTHOR.AGENT]),
      eq(inboxMessage.growing, false),
      not(saidSpokenSql),
    );

    return keptThenEdited(where, wellFormedText(text), now);
  },
});

const SaidStandingSchema = Schema.Struct({
  authorKind: Schema.Literals(Object.values(MANAGER_CHAT_AUTHOR)),
  growing: Schema.Boolean,
  spoken: Schema.Boolean,
});

const findSaidStanding = SqlSchema.findOneOption({
  Request: Schema.Struct({ agentId: Schema.String, id: Schema.String }),
  Result: SaidStandingSchema,
  execute: ({ agentId, id }) =>
    Database.use((db) =>
      db
        .select({
          authorKind: chatColumns.authorKind,
          growing: inboxMessage.growing,
          spoken: sql<boolean>`${saidSpokenSql}`,
        })
        .from(inboxMessage)
        .where(and(eq(chatColumns.agentId, agentId), eq(chatColumns.id, id)))
        .limit(1),
    ),
});

const lockManager = SqlSchema.void({
  Request: Schema.String,
  execute: (agentId) =>
    Database.use((db) =>
      db
        .select({ id: agentTable.id })
        .from(agentTable)
        .where(eq(agentTable.id, agentId))
        .for("no key update"),
    ),
});

const editOwnText = SqlSchema.findAll({
  Request: Schema.Struct({
    ...ChatKeySchema.fields,
    id: Schema.String,
    text: Schema.String,
    now: Schema.Date,
  }),
  Result: ManagerChatMessageSchema,
  execute: ({ userId, agentId, id, text, now }) => {
    const where = and(
      eq(chatColumns.agentId, agentId),
      eq(chatColumns.id, id),
      eq(chatColumns.authorKind, MANAGER_CHAT_AUTHOR.PERSON),
      eq(chatColumns.authorUserId, userId),
      exists(
        queryBuilder
          .select({ one: agentTable.id })
          .from(agentTable)
          .where(
            and(
              eq(agentTable.id, chatColumns.agentId),
              eq(agentTable.kind, AGENT_KIND.MANAGER),
              agentReachableBy(userId),
            ),
          ),
      ),
    );

    return keptThenEdited(where, wellFormedText(text), now);
  },
});

function droppedOf(
  userId: string,
  agentId: string,
  { turnIds, lineIds, lineKeys }: ManagerChatDropped,
) {
  return and(
    eq(chatColumns.agentId, agentId),
    or(
      turnIds.length === 0 ? undefined : inArray(chatColumns.turnId, turnIds),
      lineIds.length === 0 ? undefined : inArray(chatColumns.lineId, lineIds),
      lineKeys.length === 0
        ? undefined
        : and(
            isNull(chatColumns.lineId),
            isNull(chatColumns.turnId),
            inArray(chatColumns.clientKey, lineKeys),
          ),
    ),
    exists(
      queryBuilder
        .select({ one: agentTable.id })
        .from(agentTable)
        .where(
          and(
            eq(agentTable.id, chatColumns.agentId),
            eq(agentTable.kind, AGENT_KIND.MANAGER),
            agentReachableBy(userId),
          ),
        ),
    ),
  );
}

const DroppedSchema = Schema.Struct({
  ...ChatKeySchema.fields,
  turnIds: Schema.Array(Schema.String),
  lineIds: Schema.Array(Schema.String),
  lineKeys: Schema.Array(Schema.String),
});

const findDropped = SqlSchema.findAll({
  Request: DroppedSchema,
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, agentId, ...dropped }) =>
    Database.use((db) =>
      db
        .select({ id: sql<string>`${chatColumns.id}` })
        .from(inboxMessage)
        .where(droppedOf(userId, agentId, dropped)),
    ),
});

function keptInThreads(agentId: string, ids: readonly string[]) {
  return and(
    eq(inboxMessage.agentId, agentId),
    isNotNull(inboxMessage.itemId),
    or(inArray(inboxMessage.chatId, ids), inArray(inboxMessage.threadRoot, ids)),
  );
}

const ThreadsSchema = Schema.Struct({ agentId: Schema.String, ids: Schema.Array(Schema.String) });

const deleteKeptReactions = SqlSchema.void({
  Request: ThreadsSchema,
  execute: ({ agentId, ids }) =>
    Database.use((db) =>
      db.delete(managerChatReaction).where(
        and(
          eq(managerChatReaction.agentId, agentId),
          isNull(managerChatReaction.inboxMessageId),
          inArray(
            managerChatReaction.messageId,
            queryBuilder
              .select({ id: sql<string>`${inboxMessage.chatId}` })
              .from(inboxMessage)
              .where(keptInThreads(agentId, ids)),
          ),
        ),
      ),
    ),
});

const deleteKeptPins = SqlSchema.void({
  Request: ThreadsSchema,
  execute: ({ agentId, ids }) =>
    Database.use((db) =>
      db.delete(managerChatPin).where(
        and(
          eq(managerChatPin.agentId, agentId),
          isNull(managerChatPin.inboxMessageId),
          inArray(
            managerChatPin.messageId,
            queryBuilder
              .select({ id: sql<string>`${inboxMessage.chatId}` })
              .from(inboxMessage)
              .where(keptInThreads(agentId, ids)),
          ),
        ),
      ),
    ),
});

function keptChatIds(agentId: string, ids: readonly string[]) {
  return queryBuilder
    .select({ id: sql<string>`${inboxMessage.chatId}` })
    .from(inboxMessage)
    .where(keptInThreads(agentId, ids));
}

const unchainKeptReactions = SqlSchema.void({
  Request: ThreadsSchema,
  execute: ({ agentId, ids }) =>
    Database.use((db) =>
      db
        .update(managerChatReaction)
        .set({ messageId: null })
        .where(
          and(
            eq(managerChatReaction.agentId, agentId),
            isNotNull(managerChatReaction.inboxMessageId),
            inArray(managerChatReaction.messageId, keptChatIds(agentId, ids)),
          ),
        ),
    ),
});

const unchainKeptPins = SqlSchema.void({
  Request: ThreadsSchema,
  execute: ({ agentId, ids }) =>
    Database.use((db) =>
      db
        .update(managerChatPin)
        .set({ messageId: null })
        .where(
          and(
            eq(managerChatPin.agentId, agentId),
            isNotNull(managerChatPin.inboxMessageId),
            inArray(managerChatPin.messageId, keptChatIds(agentId, ids)),
          ),
        ),
    ),
});

const detachKept = SqlSchema.void({
  Request: ThreadsSchema,
  execute: ({ agentId, ids }) =>
    Database.use((db) =>
      db
        .update(inboxMessage)
        .set({
          agentId: null,
          chatId: null,
          threadRoot: null,
          broadcast: false,
          turnId: null,
          lineId: null,
        })
        .where(keptInThreads(agentId, ids)),
    ),
});

const deleteChatRows = SqlSchema.void({
  Request: ThreadsSchema,
  execute: ({ agentId, ids }) =>
    Database.use((db) =>
      db
        .delete(inboxMessage)
        .where(and(eq(inboxMessage.agentId, agentId), inArray(inboxMessage.chatId, ids))),
    ),
});

const deleteThreads = Effect.fnUntraced(function* (threads: typeof ThreadsSchema.Type) {
  yield* deleteChatThreadsQuotes(threads.agentId, threads.ids);
  yield* deleteKeptReactions(threads);
  yield* deleteKeptPins(threads);
  yield* unchainKeptReactions(threads);
  yield* unchainKeptPins(threads);
  yield* detachKept(threads);
  yield* deleteChatRows(threads);
});

const deleteDropped = Effect.fnUntraced(function* (request: typeof DroppedSchema.Type) {
  const ids = (yield* findDropped(request)).map((row) => row.id);

  if (ids.length === 0) return;
  yield* deleteThreads({ agentId: request.agentId, ids });
});

const findThreadItemKeys = SqlSchema.findAll({
  Request: ThreadsSchema,
  Result: Schema.Struct({ key: Schema.String }),
  execute: ({ agentId, ids }) =>
    Database.use((db) =>
      db
        .selectDistinct({ key: inboxItem.key })
        .from(inboxItem)
        .where(
          and(
            eq(inboxItem.agentId, agentId),
            or(
              inArray(inboxItem.key, ids),
              inArray(
                inboxItem.id,
                queryBuilder
                  .select({ id: sql<string>`${inboxMessage.itemId}` })
                  .from(inboxMessage)
                  .where(keptInThreads(agentId, ids)),
              ),
            ),
          ),
        ),
    ),
});

const findOwnThread = SqlSchema.findAll({
  Request: Schema.Struct({ ...ChatKeySchema.fields, root: Schema.String }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, agentId, root }) =>
    Database.use((db) =>
      db
        .select({ id: sql<string>`${chatColumns.id}` })
        .from(inboxMessage)
        .innerJoin(agentTable, eq(agentTable.id, chatColumns.agentId))
        .where(
          ofReachedChat(
            userId,
            agentId,
            eq(chatColumns.id, root),
            isNull(chatColumns.threadRoot),
            isNull(inboxMessage.itemId),
            eq(chatColumns.authorKind, MANAGER_CHAT_AUTHOR.PERSON),
            eq(chatColumns.authorUserId, userId),
          ),
        )
        .for("update", { of: inboxMessage }),
    ),
});

function repeatOf(standing: string, given: string): boolean {
  return standing.startsWith(given);
}

const insertedLine = Effect.fnUntraced(function* (
  userId: string,
  manager: typeof ChatOfConversationSchema.Type,
  line: ManagerChatLineWrite,
) {
  const { clientKey, callerId, text, now } = line;
  const threadRoot = yield* callRootOf(userId, manager.id, line.callId);

  const authorName =
    callerId === null
      ? agentName(manager)
      : Option.match(yield* findUserName(callerId), {
          onNone: () => "",
          onSome: (found) => found.name,
        });

  for (const id of managerChatIdsOf(clientKey)) {
    const [inserted] = yield* insertMessage({
      agentId: manager.id,
      id,
      clientKey,
      authorKind: callerId === null ? MANAGER_CHAT_AUTHOR.AGENT : MANAGER_CHAT_AUTHOR.PERSON,
      authorUserId: callerId,
      authorName,
      text,
      attachments: [],
      threadRoot,
      broadcast: false,
      intent: null,
      turnId: null,
      lineId: null,
      inboxMessageId: null,
      growing: true,
      now,
    });

    if (inserted !== undefined) {
      return { status: MANAGER_CHAT_OUTCOME.DONE, message: inserted } as const;
    }
  }

  return { status: MANAGER_CHAT_OUTCOME.ID_TAKEN } as const;
});

const TwinKeySchema = Schema.Struct({
  agentId: Schema.String,
  chatId: Schema.String,
  inboxMessageId: Schema.String,
});

const reactionsChatKeyed = SqlSchema.void({
  Request: TwinKeySchema,
  execute: ({ agentId, chatId, inboxMessageId }) =>
    Database.use((db) =>
      db
        .update(managerChatReaction)
        .set({ agentId, messageId: chatId })
        .where(
          and(
            eq(managerChatReaction.inboxMessageId, inboxMessageId),
            isNull(managerChatReaction.messageId),
          ),
        ),
    ),
});

const pinsChatKeyed = SqlSchema.void({
  Request: TwinKeySchema,
  execute: ({ agentId, chatId, inboxMessageId }) =>
    Database.use((db) =>
      db
        .update(managerChatPin)
        .set({ agentId, messageId: chatId })
        .where(
          and(eq(managerChatPin.inboxMessageId, inboxMessageId), isNull(managerChatPin.messageId)),
        ),
    ),
});

export function writeManagerChatMessage(
  userId: string,
  write: ManagerChatWrite,
): AgentStoreEffect<ManagerChatOutcome> {
  const { agentId, inReplyTo, inboxMessageId = null, intent = null, now, ...row } = write;

  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        if (Option.isNone(yield* lockChat({ userId, agentId }))) {
          return { status: MANAGER_CHAT_OUTCOME.NO_CHAT } as const;
        }

        const landed = yield* findMessages(
          inboxMessageId === null
            ? { userId, agentId, clientKey: write.clientKey }
            : { userId, agentId, inboxMessageId },
        );

        if (landed[0] !== undefined) {
          return { status: MANAGER_CHAT_OUTCOME.DONE, message: landed[0], repeated: true } as const;
        }

        let threadRoot: string | null = null;

        if (inReplyTo !== null) {
          const [parent] = yield* findMessages({ userId, agentId, ids: [inReplyTo] });

          if (parent === undefined) return { status: MANAGER_CHAT_OUTCOME.NO_THREAD } as const;
          threadRoot = parent.threadRoot ?? parent.id;
        }

        const [inserted] = yield* insertMessage({
          ...row,
          agentId,
          intent,
          threadRoot,
          inboxMessageId,
          now,
        });

        if (inserted !== undefined && inboxMessageId !== null) {
          const key = { agentId, chatId: inserted.id, inboxMessageId };
          yield* reactionsChatKeyed(key);
          yield* pinsChatKeyed(key);
        }

        return inserted === undefined
          ? ({ status: MANAGER_CHAT_OUTCOME.ID_TAKEN } as const)
          : ({ status: MANAGER_CHAT_OUTCOME.DONE, message: inserted } as const);
      }),
    ),
  );
}

export function managerChatIdsOf(clientKey: string): readonly string[] {
  const digest = createHash("sha256").update(clientKey).digest("hex");

  return Array.from({ length: digest.length / MESSAGE_ID_DIGITS }, (_, index) =>
    digest.slice(index * MESSAGE_ID_DIGITS, (index + 1) * MESSAGE_ID_DIGITS),
  );
}

const lineWritten = Effect.fnUntraced(function* (
  userId: string,
  manager: typeof ChatOfConversationSchema.Type,
  line: ManagerChatLineWrite,
) {
  const { clientKey, text } = line;
  const [standing] = yield* findMessages({ userId, agentId: manager.id, clientKey });

  if (standing !== undefined) {
    if (repeatOf(standing.text, text)) {
      return { status: MANAGER_CHAT_OUTCOME.DONE, message: standing, repeated: true } as const;
    }

    const [grown] = yield* growMessageText({ agentId: manager.id, id: standing.id, text });

    return { status: MANAGER_CHAT_OUTCOME.DONE, message: grown ?? standing } as const;
  }

  yield* settleGrowing(manager.id);

  return yield* insertedLine(userId, manager, line);
});

export function growManagerChatLine(
  userId: string,
  line: ManagerChatLineWrite,
): AgentStoreEffect<ManagerChatOutcome> {
  const { conversationId } = line;
  const text = wellFormedSoFar(line.text);

  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const chat = yield* lockChatOfConversation({ userId, conversationId });

        if (Option.isNone(chat)) return { status: MANAGER_CHAT_OUTCOME.NO_CHAT } as const;
        const manager = chat.value;
        const outcome = yield* lineWritten(userId, manager, { ...line, text });
        const calls = yield* findCallOn(manager.id);

        if (calls.length === 0) yield* settleGrowing(manager.id);

        return outcome;
      }),
    ),
  );
}

export function settleManagerChatLines(agentId: string): AgentStoreEffect<void> {
  return Effect.andThen(lockManager(agentId), settleGrowing(agentId));
}

export function readManagerChatMessage(
  userId: string,
  agentId: string,
  id: string,
): AgentStoreEffect<Option.Option<ManagerChatMessage>> {
  return Effect.map(findMessages({ userId, agentId, ids: [id] }), (rows) =>
    Option.fromNullishOr(rows[0]),
  );
}

export interface ManagerChatEdit {
  readonly agentId: string;
  readonly messageId: string;
  readonly text: string;
  readonly now: Date;
}

export function editManagerChatMessage(
  userId: string,
  edit: ManagerChatEdit,
): AgentStoreEffect<Option.Option<ManagerChatMessage>> {
  const { agentId, messageId, text, now } = edit;

  return inTransaction(
    Effect.map(editOwnText({ userId, agentId, id: messageId, text, now }), (rows) =>
      Option.fromNullishOr(rows[0]),
    ),
  );
}

function saidRefusalOf(standing: Option.Option<typeof SaidStandingSchema.Type>): ManagerSaidEdit {
  if (Option.isNone(standing)) return { status: MANAGER_SAID_EDIT.NO_MESSAGE };
  const { authorKind, growing, spoken } = standing.value;

  if (authorKind !== MANAGER_CHAT_AUTHOR.AGENT) return { status: MANAGER_SAID_EDIT.NOT_OWN };

  if (spoken) return { status: MANAGER_SAID_EDIT.SPOKEN };

  if (growing) return { status: MANAGER_SAID_EDIT.GROWING };

  return { status: MANAGER_SAID_EDIT.NO_MESSAGE };
}

export interface ManagerSaidEditWrite {
  readonly userId: string;
  readonly managerId: string;
  readonly messageId: string;
  readonly text: string;
  readonly now: Date;
}

export function editManagerSaid(edit: ManagerSaidEditWrite): AgentStoreEffect<ManagerSaidEdit> {
  const { userId, managerId, messageId, text, now } = edit;

  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        if (Option.isNone(yield* lockChat({ userId, agentId: managerId }))) {
          return { status: MANAGER_SAID_EDIT.NO_MESSAGE } as const;
        }

        const [edited] = yield* editSaidText({ agentId: managerId, id: messageId, text, now });

        if (edited !== undefined) {
          return { status: MANAGER_SAID_EDIT.EDITED, message: edited } as const;
        }

        return saidRefusalOf(yield* findSaidStanding({ agentId: managerId, id: messageId }));
      }),
    ),
  );
}

export function readPictureChatThread(
  userId: string,
  agentId: string,
  pictureId: string,
): AgentStoreEffect<Option.Option<string>> {
  return Effect.map(
    findPictureThread({ userId, agentId, pictureId }),
    Option.map(({ thread }) => thread),
  );
}

export function readManagerChatMessageByKey(
  userId: string,
  agentId: string,
  clientKey: string,
): AgentStoreEffect<Option.Option<ManagerChatMessage>> {
  return Effect.map(findMessages({ userId, agentId, clientKey }), (rows) =>
    Option.fromNullishOr(rows[0]),
  );
}

export function readRunningTurnCallThread(
  userId: string,
  agentId: string,
): AgentStoreEffect<Option.Option<string>> {
  return Effect.gen(function* () {
    const [opener] = yield* findRunningTurnOpener({ userId, agentId });

    if (opener === undefined || opener.callId === null) return Option.none();

    return Option.fromNullishOr(yield* callRootOf(userId, agentId, opener.callId));
  });
}

export function readManagerChatMessageOfLine(
  userId: string,
  agentId: string,
  lineId: string,
): AgentStoreEffect<Option.Option<ManagerChatMessage>> {
  return Effect.map(findMessages({ userId, agentId, lineId }), (rows) =>
    Option.fromNullishOr(rows[0]),
  );
}

export function readManagerChatPage(
  userId: string,
  agentId: string,
  page: ManagerChatPage,
): AgentStoreEffect<readonly ManagerChatMessage[]> {
  return findMessages({ userId, agentId, limit: page.limit, before: page.before });
}

export interface ManagerChatQuery {
  readonly top?: boolean;
  readonly threadRoot?: string;
  readonly from?: { readonly manager: true } | { readonly manager: false; readonly name: string };
  readonly words?: readonly string[];
  readonly takenBy?: string;
  readonly writtenIn?: string;
  readonly sentAfter?: Date;
  readonly sentBefore?: Date;
  readonly beforeSeq?: number;
  readonly afterSeq?: number;
  readonly oldestFirst?: boolean;
  readonly offset?: number;
  readonly limit: number;
}

const findQueried = SqlSchema.findAll({
  Request: Schema.Struct({
    ...ChatKeySchema.fields,
    top: Schema.optionalKey(Schema.Boolean),
    threadRoot: Schema.optionalKey(Schema.String),
    manager: Schema.optionalKey(Schema.Boolean),
    name: Schema.optionalKey(Schema.String),
    words: Schema.Array(Schema.String),
    takenBy: Schema.optionalKey(Schema.String),
    writtenIn: Schema.optionalKey(Schema.String),
    sentAfter: Schema.optionalKey(Schema.Date),
    sentBefore: Schema.optionalKey(Schema.Date),
    beforeSeq: Schema.optionalKey(Schema.Number),
    afterSeq: Schema.optionalKey(Schema.Number),
    oldestFirst: Schema.Boolean,
    offset: Schema.optionalKey(Schema.Number),
    limit: Schema.Number,
  }),
  Result: ManagerChatMessageSchema,
  execute: (query) =>
    Database.use((db) => {
      const { userId, agentId } = query;

      const atTop = isNull(chatColumns.threadRoot);

      return db
        .select(MESSAGE_COLUMNS)
        .from(inboxMessage)
        .innerJoin(agentTable, eq(agentTable.id, chatColumns.agentId))
        .where(
          ofReachedChat(
            userId,
            agentId,
            query.top === undefined
              ? undefined
              : query.top
                ? atTop
                : sql`${chatColumns.threadRoot} is not null`,
            query.threadRoot === undefined
              ? undefined
              : eq(chatColumns.threadRoot, query.threadRoot),
            query.manager === undefined
              ? undefined
              : eq(
                  chatColumns.authorKind,
                  query.manager ? MANAGER_CHAT_AUTHOR.AGENT : MANAGER_CHAT_AUTHOR.PERSON,
                ),
            query.name === undefined
              ? undefined
              : sql`${chatColumns.authorName} ilike ${containing(query.name)}`,
            ...query.words.map((word) => sql`${chatColumns.text} ilike ${containing(word)}`),
            query.takenBy === undefined
              ? undefined
              : exists(
                  queryBuilder
                    .select({ one: messages.id })
                    .from(messages)
                    .where(
                      and(eq(messages.id, chatColumns.lineId), eq(messages.turnId, query.takenBy)),
                    ),
                ),
            query.writtenIn === undefined ? undefined : eq(chatColumns.turnId, query.writtenIn),
            query.sentAfter === undefined
              ? undefined
              : sql`${chatColumns.createdAt} >= ${query.sentAfter.toISOString()}::timestamptz`,
            query.sentBefore === undefined
              ? undefined
              : sql`${chatColumns.createdAt} <= ${query.sentBefore.toISOString()}::timestamptz`,
            query.beforeSeq === undefined ? undefined : lt(chatColumns.seq, query.beforeSeq),
            query.afterSeq === undefined ? undefined : sql`${chatColumns.seq} > ${query.afterSeq}`,
          ),
        )
        .orderBy(query.oldestFirst ? asc(chatColumns.seq) : desc(chatColumns.seq))
        .limit(query.limit)
        .offset(query.offset ?? 0);
    }),
});

export function queryManagerChat(
  userId: string,
  agentId: string,
  query: ManagerChatQuery,
): AgentStoreEffect<readonly ManagerChatMessage[]> {
  const { from, words, oldestFirst, ...rest } = query;

  return findQueried({
    userId,
    agentId,
    ...rest,
    ...(from === undefined
      ? undefined
      : from.manager
        ? { manager: true }
        : { manager: false, name: from.name }),
    words: [...(words ?? [])],
    oldestFirst: oldestFirst === true,
  });
}

export interface ManagerChatReplies {
  readonly count: number;
  readonly latestAt: Date;
}

const findReplyCounts = SqlSchema.findAll({
  Request: Schema.Struct({ ...ChatKeySchema.fields, roots: Schema.Array(Schema.String) }),
  Result: Schema.Struct({
    root: Schema.String,
    count: Schema.Number,
    latestAt: InstantColumnSchema,
  }),
  execute: ({ userId, agentId, roots }) =>
    Database.use((db) =>
      db
        .select({
          root: sql<string>`${chatColumns.threadRoot}`,
          count: sql<number>`count(*)::int`,
          latestAt: sql<Date>`max(${chatColumns.createdAt})`,
        })
        .from(inboxMessage)
        .innerJoin(agentTable, eq(agentTable.id, chatColumns.agentId))
        .where(ofReachedChat(userId, agentId, inArray(chatColumns.threadRoot, [...roots])))
        .groupBy(chatColumns.threadRoot),
    ),
});

export function readManagerChatReplies(
  userId: string,
  agentId: string,
  roots: readonly string[],
): AgentStoreEffect<ReadonlyMap<string, ManagerChatReplies>> {
  if (roots.length === 0) return Effect.succeed(new Map());

  return Effect.map(
    findReplyCounts({ userId, agentId, roots }),
    (rows) => new Map(rows.map((row) => [row.root, { count: row.count, latestAt: row.latestAt }])),
  );
}

export function readManagerChatThread(
  userId: string,
  agentId: string,
  root: string,
): AgentStoreEffect<readonly ManagerChatMessage[]> {
  return findMessages({ userId, agentId, root });
}

export function deleteDroppedManagerChat(
  userId: string,
  agentId: string,
  dropped: ManagerChatDropped,
): AgentStoreEffect<void> {
  const { turnIds, lineIds, lineKeys } = dropped;

  if (turnIds.length === 0 && lineIds.length === 0 && lineKeys.length === 0) return Effect.void;

  return deleteDropped({ userId, agentId, ...dropped });
}

export function deleteRewoundManagerChat(
  userId: string,
  conversationId: string,
  dropped: ManagerChatDropped,
): AgentStoreEffect<void> {
  return Effect.flatMap(findChatOfConversation({ userId, conversationId }), (chat) =>
    Option.match(chat, {
      onNone: () => Effect.void,
      onSome: ({ id }) => deleteDroppedManagerChat(userId, id, dropped),
    }),
  );
}

export interface ManagerChatThreadDeleted {
  readonly itemKeys: readonly string[];
}

export function deleteOwnManagerChatThread(
  userId: string,
  agentId: string,
  root: string,
): AgentStoreEffect<Option.Option<ManagerChatThreadDeleted>> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const ids = (yield* findOwnThread({ userId, agentId, root })).map((row) => row.id);

        if (ids.length === 0) return Option.none();
        const items = yield* findThreadItemKeys({ agentId, ids });
        yield* deleteThreads({ agentId, ids });

        return Option.some({ itemKeys: items.map((row) => row.key) });
      }),
    ),
  );
}

const LATER_IN_THREAD = alias(inboxMessage, "later_in_thread");

const NEWEST_IN_THREAD = alias(inboxMessage, "newest_in_thread");

const SUGGESTION_CLAIMED = "";

const threadRootOf = sql`coalesce(${inboxMessage.threadRoot}, ${inboxMessage.chatId})`;

const claimThreadSuggestion = SqlSchema.findAll({
  Request: Schema.Struct({ agentId: Schema.String, root: Schema.String }),
  Result: Schema.Struct({ messageId: Schema.String, text: Schema.String }),
  execute: ({ agentId, root }) =>
    Database.use((db) =>
      db
        .update(inboxMessage)
        .set({ suggestion: SUGGESTION_CLAIMED })
        .where(
          and(
            eq(inboxMessage.agentId, agentId),
            eq(
              inboxMessage.id,
              db
                .select({ id: NEWEST_IN_THREAD.id })
                .from(NEWEST_IN_THREAD)
                .where(
                  and(
                    eq(NEWEST_IN_THREAD.agentId, agentId),
                    sql`coalesce(${NEWEST_IN_THREAD.threadRoot}, ${NEWEST_IN_THREAD.chatId}) = ${root}`,
                  ),
                )
                .orderBy(desc(NEWEST_IN_THREAD.seq))
                .limit(1),
            ),
            eq(inboxMessage.growing, false),
            isNull(inboxMessage.suggestion),
          ),
        )
        .returning({ messageId: sql<string>`${inboxMessage.chatId}`, text: inboxMessage.text }),
    ),
});

function claimedRow(agentId: string, root: string, messageId: string) {
  return and(
    eq(inboxMessage.agentId, agentId),
    eq(inboxMessage.chatId, messageId),
    sql`${threadRootOf} = ${root}`,
    eq(inboxMessage.suggestion, SUGGESTION_CLAIMED),
  );
}

const writeThreadSuggestion = SqlSchema.void({
  Request: Schema.Struct({
    agentId: Schema.String,
    root: Schema.String,
    messageId: Schema.String,
    readAt: Schema.Date,
    readText: Schema.String,
    suggestion: Schema.String,
  }),
  execute: ({ agentId, root, messageId, readAt, readText, suggestion }) =>
    Database.use((db) =>
      db
        .update(inboxMessage)
        .set({ suggestion })
        .where(
          and(
            claimedRow(agentId, root, messageId),
            eq(inboxMessage.growing, false),
            eq(inboxMessage.text, readText),
            notExists(
              db
                .select({ id: LATER_IN_THREAD.id })
                .from(LATER_IN_THREAD)
                .where(
                  and(
                    eq(LATER_IN_THREAD.agentId, agentId),
                    or(eq(LATER_IN_THREAD.threadRoot, root), eq(LATER_IN_THREAD.chatId, root)),
                    or(
                      sql`${LATER_IN_THREAD.seq} > ${inboxMessage.seq}`,
                      sql`${LATER_IN_THREAD.editedAt} >= ${readAt.toISOString()}::timestamptz`,
                    ),
                  ),
                ),
            ),
          ),
        ),
    ),
});

const releaseThreadSuggestion = SqlSchema.void({
  Request: Schema.Struct({ agentId: Schema.String, root: Schema.String, messageId: Schema.String }),
  execute: ({ agentId, root, messageId }) =>
    Database.use((db) =>
      db
        .update(inboxMessage)
        .set({ suggestion: null })
        .where(claimedRow(agentId, root, messageId)),
    ),
});

export interface ClaimedThreadReply {
  readonly messageId: string;
  readonly text: string;
}

export function claimThreadReplySuggestion(
  agentId: string,
  root: string,
): AgentStoreEffect<Option.Option<ClaimedThreadReply>> {
  return Effect.map(claimThreadSuggestion({ agentId, root }), (rows) =>
    Option.fromNullishOr(rows[0]),
  );
}

export function keepThreadReplySuggestion(write: {
  readonly agentId: string;
  readonly root: string;
  readonly messageId: string;
  readonly readAt: Date;
  readonly readText: string;
  readonly suggestion: string;
}): AgentStoreEffect<void> {
  return writeThreadSuggestion(write);
}

export function releaseThreadReplySuggestion(release: {
  readonly agentId: string;
  readonly root: string;
  readonly messageId: string;
}): AgentStoreEffect<void> {
  return releaseThreadSuggestion(release);
}
