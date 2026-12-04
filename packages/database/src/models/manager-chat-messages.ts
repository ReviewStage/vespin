import { createHash } from "node:crypto";
import { AGENT_KIND } from "@repo/features/agent-wire";
import {
  MANAGER_CHAT_AUTHOR,
  type ManagerChatAttachment,
  managerChatAttachmentSchema,
} from "@repo/features/manager-chat-live";
import { agentName } from "@repo/features/model-label";
import { wellFormedSoFar, wellFormedText } from "@repo/wire/well-formed";
import { and, asc, desc, eq, exists, inArray, isNull, lt, or, type SQL, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, queryBuilder } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { user } from "../schemas/auth.js";
import { managerChatMessage } from "../schemas/manager-chat-message.js";
import { messages } from "../schemas/storage.js";
import { agentAutomationNameSql } from "./agent-name.js";
import { type AgentStoreEffect, containing } from "./agent-store.js";
import { InstantColumnSchema } from "./columns.js";
import { agentReachableBy } from "./workspace-store.js";

export const MANAGER_CHAT_OUTCOME = {
  DONE: "done",
  NO_CHAT: "no-chat",
  NO_THREAD: "no-thread",
  ID_TAKEN: "id-taken",
} as const;

const MESSAGE_ID_DIGITS = 8;

const ManagerChatMessageSchema = Schema.Struct({
  id: Schema.String,
  seq: Schema.Number,
  authorKind: Schema.Literals(Object.values(MANAGER_CHAT_AUTHOR)),
  authorUserId: Schema.NullOr(Schema.String),
  authorName: Schema.String,
  text: Schema.String,
  attachments: Schema.Array(managerChatAttachmentSchema),
  threadRoot: Schema.NullOr(Schema.String),
  broadcast: Schema.Boolean,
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
  readonly text: string;
  readonly attachments: readonly ManagerChatAttachment[];
  readonly inReplyTo: string | null;
  readonly broadcast: boolean;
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
  id: managerChatMessage.id,
  seq: managerChatMessage.seq,
  authorKind: managerChatMessage.authorKind,
  authorUserId: managerChatMessage.authorUserId,
  authorName: managerChatMessage.authorName,
  text: managerChatMessage.text,
  attachments: managerChatMessage.attachments,
  threadRoot: managerChatMessage.threadRoot,
  broadcast: managerChatMessage.broadcast,
  turnId: managerChatMessage.turnId,
  lineId: managerChatMessage.lineId,
  inboxMessageId: managerChatMessage.inboxMessageId,
  createdAt: managerChatMessage.createdAt,
  editedAt: managerChatMessage.editedAt,
};

const ChatKeySchema = Schema.Struct({ userId: Schema.String, agentId: Schema.String });

function ofReachedChat(userId: string, agentId: string, ...rest: (SQL | undefined)[]) {
  return and(
    eq(managerChatMessage.agentId, agentId),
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

const findUserName = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: Schema.Struct({ name: Schema.String }),
  execute: (userId) =>
    Database.use((db) =>
      db.select({ name: user.name }).from(user).where(eq(user.id, userId)).limit(1),
    ),
});

const findMessages = SqlSchema.findAll({
  Request: Schema.Struct({
    ...ChatKeySchema.fields,
    ids: Schema.optionalKey(Schema.Array(Schema.String)),
    clientKey: Schema.optionalKey(Schema.String),
    lineId: Schema.optionalKey(Schema.String),
    root: Schema.optionalKey(Schema.String),
    before: Schema.optional(Schema.Number),
    words: Schema.optionalKey(Schema.Array(Schema.String)),
    limit: Schema.optionalKey(Schema.Number),
  }),
  Result: ManagerChatMessageSchema,
  execute: ({ userId, agentId, ids, clientKey, lineId, root, before, words, limit }) =>
    Database.use((db) => {
      const query = db
        .select(MESSAGE_COLUMNS)
        .from(managerChatMessage)
        .innerJoin(agentTable, eq(agentTable.id, managerChatMessage.agentId))
        .where(
          ofReachedChat(
            userId,
            agentId,
            ids === undefined ? undefined : inArray(managerChatMessage.id, ids),
            clientKey === undefined ? undefined : eq(managerChatMessage.clientKey, clientKey),
            lineId === undefined ? undefined : eq(managerChatMessage.lineId, lineId),
            root === undefined
              ? undefined
              : or(
                  and(eq(managerChatMessage.id, root), isNull(managerChatMessage.threadRoot)),
                  eq(managerChatMessage.threadRoot, root),
                ),
            before === undefined ? undefined : lt(managerChatMessage.seq, before),
            ...(words ?? []).map(
              (word) => sql`${managerChatMessage.text} ilike ${containing(word)}`,
            ),
          ),
        )
        .orderBy(root === undefined ? desc(managerChatMessage.seq) : asc(managerChatMessage.seq));

      return limit === undefined ? query : query.limit(limit);
    }),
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
    text: Schema.String,
    attachments: Schema.Array(managerChatAttachmentSchema),
    threadRoot: Schema.NullOr(Schema.String),
    broadcast: Schema.Boolean,
    turnId: Schema.NullOr(Schema.String),
    lineId: Schema.NullOr(Schema.String),
    inboxMessageId: Schema.NullOr(Schema.String),
    now: Schema.Date,
  }),
  Result: ManagerChatMessageSchema,
  execute: ({ now, text, authorName, attachments, ...row }) =>
    Database.use((db) =>
      db
        .insert(managerChatMessage)
        .values({
          ...row,
          text: wellFormedText(text),
          authorName: wellFormedText(authorName),
          attachments: attachments.map(keptAttachment),
          createdAt: now,
        })
        .onConflictDoNothing()
        .returning(MESSAGE_COLUMNS),
    ),
});

const growMessageText = SqlSchema.findAll({
  Request: Schema.Struct({ agentId: Schema.String, id: Schema.String, text: Schema.String }),
  Result: ManagerChatMessageSchema,
  execute: ({ agentId, id, text }) =>
    Database.use((db) =>
      db
        .update(managerChatMessage)
        .set({ text })
        .where(and(eq(managerChatMessage.agentId, agentId), eq(managerChatMessage.id, id)))
        .returning(MESSAGE_COLUMNS),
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
  execute: ({ userId, agentId, id, text, now }) =>
    Database.use((db) =>
      db
        .update(managerChatMessage)
        .set({ text: wellFormedText(text), editedAt: now })
        .where(
          and(
            eq(managerChatMessage.agentId, agentId),
            eq(managerChatMessage.id, id),
            eq(managerChatMessage.authorKind, MANAGER_CHAT_AUTHOR.PERSON),
            eq(managerChatMessage.authorUserId, userId),
            exists(
              queryBuilder
                .select({ one: agentTable.id })
                .from(agentTable)
                .where(
                  and(
                    eq(agentTable.id, managerChatMessage.agentId),
                    eq(agentTable.kind, AGENT_KIND.MANAGER),
                    agentReachableBy(userId),
                  ),
                ),
            ),
          ),
        )
        .returning(MESSAGE_COLUMNS),
    ),
});

const deleteDropped = SqlSchema.void({
  Request: Schema.Struct({
    ...ChatKeySchema.fields,
    turnIds: Schema.Array(Schema.String),
    lineIds: Schema.Array(Schema.String),
    lineKeys: Schema.Array(Schema.String),
  }),
  execute: ({ userId, agentId, turnIds, lineIds, lineKeys }) =>
    Database.use((db) =>
      db.delete(managerChatMessage).where(
        and(
          eq(managerChatMessage.agentId, agentId),
          or(
            turnIds.length === 0 ? undefined : inArray(managerChatMessage.turnId, turnIds),
            lineIds.length === 0 ? undefined : inArray(managerChatMessage.lineId, lineIds),
            lineKeys.length === 0
              ? undefined
              : and(
                  isNull(managerChatMessage.lineId),
                  isNull(managerChatMessage.turnId),
                  inArray(managerChatMessage.clientKey, lineKeys),
                ),
          ),
          exists(
            queryBuilder
              .select({ one: agentTable.id })
              .from(agentTable)
              .where(
                and(
                  eq(agentTable.id, managerChatMessage.agentId),
                  eq(agentTable.kind, AGENT_KIND.MANAGER),
                  agentReachableBy(userId),
                ),
              ),
          ),
        ),
      ),
    ),
});

function repeatOf(standing: string, given: string): boolean {
  return standing.startsWith(given);
}

const insertedLine = Effect.fnUntraced(function* (
  manager: typeof ChatOfConversationSchema.Type,
  line: ManagerChatLineWrite,
) {
  const { clientKey, callerId, text, now } = line;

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
      threadRoot: null,
      broadcast: false,
      turnId: null,
      lineId: null,
      inboxMessageId: null,
      now,
    });

    if (inserted !== undefined) {
      return { status: MANAGER_CHAT_OUTCOME.DONE, message: inserted } as const;
    }
  }

  return { status: MANAGER_CHAT_OUTCOME.ID_TAKEN } as const;
});

export function writeManagerChatMessage(
  userId: string,
  write: ManagerChatWrite,
): AgentStoreEffect<ManagerChatOutcome> {
  const { agentId, inReplyTo, inboxMessageId = null, now, ...row } = write;

  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        if (Option.isNone(yield* lockChat({ userId, agentId }))) {
          return { status: MANAGER_CHAT_OUTCOME.NO_CHAT } as const;
        }

        const landed = yield* findMessages({ userId, agentId, clientKey: write.clientKey });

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
          threadRoot,
          inboxMessageId,
          now,
        });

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

export function growManagerChatLine(
  userId: string,
  line: ManagerChatLineWrite,
): AgentStoreEffect<ManagerChatOutcome> {
  const { conversationId, clientKey } = line;
  const text = wellFormedSoFar(line.text);

  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const chat = yield* lockChatOfConversation({ userId, conversationId });

        if (Option.isNone(chat)) return { status: MANAGER_CHAT_OUTCOME.NO_CHAT } as const;
        const manager = chat.value;
        const [standing] = yield* findMessages({ userId, agentId: manager.id, clientKey });

        if (standing !== undefined) {
          if (repeatOf(standing.text, text)) {
            return {
              status: MANAGER_CHAT_OUTCOME.DONE,
              message: standing,
              repeated: true,
            } as const;
          }

          const [grown] = yield* growMessageText({ agentId: manager.id, id: standing.id, text });

          return { status: MANAGER_CHAT_OUTCOME.DONE, message: grown ?? standing } as const;
        }

        return yield* insertedLine(manager, { ...line, text });
      }),
    ),
  );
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

  return Effect.map(editOwnText({ userId, agentId, id: messageId, text, now }), (rows) =>
    Option.fromNullishOr(rows[0]),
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
  readonly from?: { readonly manager: true } | { readonly manager: false; readonly name: string };
  readonly words?: readonly string[];
  readonly takenBy?: string;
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
    manager: Schema.optionalKey(Schema.Boolean),
    name: Schema.optionalKey(Schema.String),
    words: Schema.Array(Schema.String),
    takenBy: Schema.optionalKey(Schema.String),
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

      const atTop = isNull(managerChatMessage.threadRoot);

      return db
        .select(MESSAGE_COLUMNS)
        .from(managerChatMessage)
        .innerJoin(agentTable, eq(agentTable.id, managerChatMessage.agentId))
        .where(
          ofReachedChat(
            userId,
            agentId,
            query.top === undefined
              ? undefined
              : query.top
                ? atTop
                : sql`${managerChatMessage.threadRoot} is not null`,
            query.manager === undefined
              ? undefined
              : eq(
                  managerChatMessage.authorKind,
                  query.manager ? MANAGER_CHAT_AUTHOR.AGENT : MANAGER_CHAT_AUTHOR.PERSON,
                ),
            query.name === undefined
              ? undefined
              : sql`${managerChatMessage.authorName} ilike ${containing(query.name)}`,
            ...query.words.map((word) => sql`${managerChatMessage.text} ilike ${containing(word)}`),
            query.takenBy === undefined
              ? undefined
              : exists(
                  queryBuilder
                    .select({ one: messages.id })
                    .from(messages)
                    .where(
                      and(
                        eq(messages.id, managerChatMessage.lineId),
                        eq(messages.turnId, query.takenBy),
                      ),
                    ),
                ),
            query.sentAfter === undefined
              ? undefined
              : sql`${managerChatMessage.createdAt} >= ${query.sentAfter.toISOString()}::timestamptz`,
            query.sentBefore === undefined
              ? undefined
              : sql`${managerChatMessage.createdAt} <= ${query.sentBefore.toISOString()}::timestamptz`,
            query.beforeSeq === undefined ? undefined : lt(managerChatMessage.seq, query.beforeSeq),
            query.afterSeq === undefined
              ? undefined
              : sql`${managerChatMessage.seq} > ${query.afterSeq}`,
          ),
        )
        .orderBy(query.oldestFirst ? asc(managerChatMessage.seq) : desc(managerChatMessage.seq))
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
          root: sql<string>`${managerChatMessage.threadRoot}`,
          count: sql<number>`count(*)::int`,
          latestAt: sql<Date>`max(${managerChatMessage.createdAt})`,
        })
        .from(managerChatMessage)
        .innerJoin(agentTable, eq(agentTable.id, managerChatMessage.agentId))
        .where(ofReachedChat(userId, agentId, inArray(managerChatMessage.threadRoot, [...roots])))
        .groupBy(managerChatMessage.threadRoot),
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

export function searchManagerChat(
  userId: string,
  agentId: string,
  query: string,
  limit: number,
): AgentStoreEffect<readonly ManagerChatMessage[]> {
  const words = query.split(/\s+/u).filter(Boolean);

  if (words.length === 0) return Effect.succeed([]);

  return findMessages({ userId, agentId, words, limit });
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
