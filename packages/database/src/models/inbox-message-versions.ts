import { AGENT_KIND } from "@repo/features/agent-wire";
import { and, desc, eq, ne, or, type SQL, sql } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type StoreFailure } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { inboxItem } from "../schemas/inbox.js";
import { inboxMessage } from "../schemas/inbox-message.js";
import { inboxMessageVersion } from "../schemas/inbox-message-version.js";
import { InstantColumnSchema } from "./columns.js";
import { agentReachableBy, itemVisibleTo } from "./workspace-store.js";

const MAX_VERSIONS_READ = 100;

const LAST_REPLACED = sql<Date | null>`(select max(${inboxMessageVersion.replacedAt}) from ${inboxMessageVersion} where ${inboxMessageVersion.messageId} = ${inboxMessage}.${sql.identifier(inboxMessage.id.name)})`;

const InboxMessageVersionSchema = Schema.Struct({
  text: Schema.String,
  writtenAt: InstantColumnSchema,
});

export type InboxMessageVersion = typeof InboxMessageVersionSchema.Type;

const lockedBy = (where: SQL) =>
  Database.use((db) =>
    db.select({ id: inboxMessage.id }).from(inboxMessage).where(where).for("update"),
  );

const keptBy = (where: SQL, text: string, now: Date) =>
  Database.use((db) =>
    db.insert(inboxMessageVersion).select(
      db
        .select({
          messageId: inboxMessage.id,
          text: inboxMessage.text,
          writtenAt: sql<Date>`coalesce(${LAST_REPLACED}, ${inboxMessage.createdAt})`.as(
            "written_at",
          ),
          replacedAt: sql<Date>`${now.toISOString()}::timestamptz`.as("replaced_at"),
        })
        .from(inboxMessage)
        .where(and(where, ne(inboxMessage.text, text))),
    ),
  );

export function keepInboxMessageVersions(
  where: SQL,
  text: string,
  now: Date,
): Effect.Effect<void, StoreFailure, Database> {
  return Effect.asVoid(Effect.andThen(lockedBy(where), keptBy(where, text, now)));
}

export const dropInboxMessageVersion = SqlSchema.void({
  Request: Schema.Struct({ messageId: Schema.String, replacedAt: Schema.Date }),
  execute: ({ messageId, replacedAt }) =>
    Database.use((db) =>
      db
        .delete(inboxMessageVersion)
        .where(
          and(
            eq(inboxMessageVersion.messageId, messageId),
            eq(inboxMessageVersion.replacedAt, replacedAt),
          ),
        ),
    ),
});

const VersionsKeySchema = Schema.Struct({
  userId: Schema.String,
  agentId: Schema.String,
  chatId: Schema.String,
  rowId: Schema.NullOr(Schema.String),
});

function ofChat(userId: string, agentId: string, chatId: string): SQL | undefined {
  return and(
    eq(inboxMessage.agentId, agentId),
    eq(inboxMessage.chatId, chatId),
    eq(agentTable.kind, AGENT_KIND.MANAGER),
    agentReachableBy(userId),
  );
}

function ofItemRow(userId: string, agentId: string, rowId: string): SQL | undefined {
  return and(eq(inboxMessage.id, rowId), eq(inboxItem.agentId, agentId), itemVisibleTo(userId));
}

const findVersions = SqlSchema.findAll({
  Request: VersionsKeySchema,
  Result: InboxMessageVersionSchema,
  execute: ({ userId, agentId, chatId, rowId }) =>
    Database.use((db) =>
      db
        .select({ text: inboxMessageVersion.text, writtenAt: inboxMessageVersion.writtenAt })
        .from(inboxMessageVersion)
        .innerJoin(inboxMessage, eq(inboxMessage.id, inboxMessageVersion.messageId))
        .leftJoin(agentTable, eq(agentTable.id, inboxMessage.agentId))
        .leftJoin(inboxItem, eq(inboxItem.id, inboxMessage.itemId))
        .where(
          or(
            ofChat(userId, agentId, chatId),
            rowId === null ? undefined : ofItemRow(userId, agentId, rowId),
          ),
        )
        .orderBy(desc(inboxMessageVersion.replacedAt))
        .limit(MAX_VERSIONS_READ),
    ),
});

export interface InboxMessageVersionsRead {
  readonly agentId: string;
  readonly messageId: string;
  readonly rowId: string | null;
}

export function readInboxMessageVersions(
  userId: string,
  read: InboxMessageVersionsRead,
): Effect.Effect<readonly InboxMessageVersion[], StoreFailure, Database> {
  const { agentId, messageId, rowId } = read;

  return findVersions({ userId, agentId, chatId: messageId, rowId });
}
