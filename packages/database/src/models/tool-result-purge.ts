import { keptPicturesOf } from "@repo/features/conversation-picture-wire";
import { isRecord, type WireValue, WireValueSchema } from "@repo/wire";
import { and, eq, inArray, ne, or, sql } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { agentTable as agent } from "../schemas/agent.js";
import { attachment } from "../schemas/attachment.js";
import { claudeSessionEntries } from "../schemas/claude-session-entry.js";
import { conversations, messages } from "../schemas/storage.js";
import { deletingAttachments } from "./attachment-blob-tombstones.js";

export interface ToolResultPurge {
  readonly partTypes: readonly string[];
  readonly purgedPart: (part: WireValue) => WireValue | undefined;
  readonly sessionMarks: readonly string[];
  readonly workspaceId: string | undefined;
}

export interface ToolPartHolder {
  readonly userId: string;
  readonly type: string;
  readonly connection: string | null;
}

export interface ToolResultsPurged {
  readonly parts: number;
  readonly pictures: number;
  readonly sessions: number;
}

const HoldingRow = Schema.Struct({
  id: Schema.String,
  conversationId: Schema.String,
  parts: Schema.Array(WireValueSchema),
});

const outsideOtherWorkspaces = (workspaceId: string | undefined) =>
  workspaceId === undefined
    ? undefined
    : sql`not exists (select 1 from ${agent} where ${and(
        or(
          eq(agent.conversationId, conversations.id),
          eq(agent.conversationId, conversations.parentConversationId),
        ),
        ne(agent.organizationId, workspaceId),
      )})`;

const ownedInWorkspace = (userId: string, workspaceId: string | undefined) =>
  sql`exists (select 1 from ${conversations} where ${and(
    eq(conversations.id, messages.conversationId),
    eq(conversations.userId, userId),
    outsideOtherWorkspaces(workspaceId),
  )})`;

const holdingParts = (partTypes: readonly string[]) =>
  or(...partTypes.map((type) => sql`${messages.parts} @> ${JSON.stringify([{ type }])}::jsonb`));

const findHoldingConversations = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    workspaceId: Schema.UndefinedOr(Schema.String),
    partTypes: Schema.Array(Schema.String),
  }),
  Result: Schema.Struct({ conversationId: Schema.String }),
  execute: ({ userId, workspaceId, partTypes }) =>
    Database.use((db) =>
      db
        .selectDistinct({ conversationId: messages.conversationId })
        .from(messages)
        .where(
          and(
            eq(messages.userId, userId),
            ownedInWorkspace(userId, workspaceId),
            holdingParts(partTypes),
          ),
        )
        .orderBy(messages.conversationId),
    ),
});

const lockOwnedConversation = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, conversationId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, conversationId }) =>
    Database.use((db) =>
      db
        .select({ id: conversations.id })
        .from(conversations)
        .where(and(eq(conversations.id, conversationId), eq(conversations.userId, userId)))
        .for("update"),
    ),
});

const findHoldingMessages = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    conversationId: Schema.String,
    partTypes: Schema.Array(Schema.String),
  }),
  Result: HoldingRow,
  execute: ({ userId, conversationId, partTypes }) =>
    Database.use((db) =>
      db
        .select({ id: messages.id, conversationId: messages.conversationId, parts: messages.parts })
        .from(messages)
        .where(
          and(
            eq(messages.userId, userId),
            eq(messages.conversationId, conversationId),
            holdingParts(partTypes),
          ),
        ),
    ),
});

const replaceParts = SqlSchema.void({
  Request: Schema.Struct({
    userId: Schema.String,
    id: Schema.String,
    conversationId: Schema.String,
    parts: Schema.String,
  }),
  execute: ({ userId, id, conversationId, parts }) =>
    Effect.flatMap(
      SqlClient.SqlClient,
      (client) => client`
        with bumped as (
          update conversations set journal_revision = journal_revision + 1
            where id = ${conversationId} and user_id = ${userId}
            returning journal_revision
        )
        update messages
          set parts = ${parts}::jsonb, revision = (select journal_revision from bumped)
          where id = ${id} and conversation_id = ${conversationId} and user_id = ${userId}
            and exists (select 1 from bumped)`,
    ),
});

const findMarkedConversations = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    workspaceId: Schema.UndefinedOr(Schema.String),
    marks: Schema.Array(Schema.String),
  }),
  Result: Schema.Struct({ conversationId: Schema.String }),
  execute: ({ userId, workspaceId, marks }) =>
    Database.use((db) =>
      db
        .selectDistinct({ conversationId: claudeSessionEntries.conversationId })
        .from(claudeSessionEntries)
        .innerJoin(conversations, eq(conversations.id, claudeSessionEntries.conversationId))
        .where(
          and(
            eq(conversations.userId, userId),
            outsideOtherWorkspaces(workspaceId),
            or(
              ...marks.map((mark) => sql`strpos(${claudeSessionEntries.entry}::text, ${mark}) > 0`),
            ),
          ),
        ),
    ),
});

const deleteSessions = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, conversationIds: Schema.Array(Schema.String) }),
  Result: Schema.Struct({ conversationId: Schema.String }),
  execute: ({ userId, conversationIds }) =>
    Database.use((db) =>
      db
        .delete(claudeSessionEntries)
        .where(
          and(
            inArray(claudeSessionEntries.conversationId, conversationIds),
            sql`exists (select 1 from ${conversations} where ${and(
              eq(conversations.id, claudeSessionEntries.conversationId),
              eq(conversations.userId, userId),
            )})`,
          ),
        )
        .returning({ conversationId: claudeSessionEntries.conversationId }),
    ),
});

const deletePictures = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    conversationId: Schema.String,
    ids: Schema.Array(Schema.String),
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, conversationId, ids }) =>
    Database.use((db) =>
      db
        .delete(attachment)
        .where(
          and(
            eq(attachment.conversationId, conversationId),
            inArray(sql`${attachment.id}::text`, ids),
            sql`not exists (select 1 from ${messages} where ${and(
              eq(messages.conversationId, attachment.conversationId),
              sql`strpos(${messages.parts}::text, ${attachment.id}::text) > 0`,
            )})`,
            sql`exists (select 1 from ${conversations} where ${and(
              eq(conversations.id, attachment.conversationId),
              eq(conversations.userId, userId),
            )})`,
          ),
        )
        .returning({ id: attachment.id }),
    ),
});

const findToolPartHolders = SqlSchema.findAll({
  Request: Schema.Struct({ partTypes: Schema.Array(Schema.String) }),
  Result: Schema.Struct({
    userId: Schema.String,
    type: Schema.String,
    connection: Schema.NullOr(Schema.String),
  }),
  execute: ({ partTypes }) =>
    Effect.flatMap(
      SqlClient.SqlClient,
      (client) => client`
        select distinct messages.user_id as "userId", part ->> 'type' as "type",
            part -> 'input' ->> 'connection' as "connection"
          from messages cross join lateral jsonb_array_elements(messages.parts) part
          where (${client.or(
            partTypes.map((type) => client`messages.parts @> ${JSON.stringify([{ type }])}::jsonb`),
          )})
            and part ->> 'type' in ${client.in(partTypes)}`,
    ),
});

export function listToolPartHolders(
  partTypes: readonly string[],
): Effect.Effect<readonly ToolPartHolder[], StoreFailure, DatabaseServices> {
  return partTypes.length === 0 ? Effect.succeed([]) : findToolPartHolders({ partTypes });
}

interface RewrittenParts {
  readonly parts: readonly WireValue[];
  readonly purged: number;
  readonly pictureIds: readonly string[];
}

function pictureIdsOf(part: WireValue): readonly string[] {
  const pictures = isRecord(part) ? keptPicturesOf(part.resultProviderMetadata) : undefined;

  return (pictures ?? []).map((picture) => picture.id);
}

function purgedParts(
  parts: readonly WireValue[],
  purgedPart: ToolResultPurge["purgedPart"],
): RewrittenParts {
  let purged = 0;
  const pictureIds: string[] = [];

  const kept = parts.map((part) => {
    const replaced = purgedPart(part);

    if (replaced === undefined) return part;
    purged += 1;
    pictureIds.push(...pictureIdsOf(part));

    return replaced;
  });

  return { parts: kept, purged, pictureIds };
}

function purgeConversation(userId: string, purge: ToolResultPurge, conversationId: string) {
  return Effect.gen(function* () {
    const asked = { userId, conversationId, partTypes: purge.partTypes };
    const unlocked = yield* findHoldingMessages(asked);

    if (!unlocked.some((row) => purgedParts(row.parts, purge.purgedPart).purged > 0)) {
      return { parts: 0, pictures: 0 };
    }

    const locked = yield* lockOwnedConversation({ userId, conversationId });

    if (locked.length === 0) return { parts: 0, pictures: 0 };
    const holding = yield* findHoldingMessages(asked);

    let parts = 0;
    const pictureIds = new Set<string>();

    for (const row of holding) {
      const rewritten = purgedParts(row.parts, purge.purgedPart);

      if (rewritten.purged === 0) continue;
      yield* replaceParts({
        userId,
        id: row.id,
        conversationId,
        parts: JSON.stringify(rewritten.parts),
      });
      parts += rewritten.purged;

      for (const id of rewritten.pictureIds) pictureIds.add(id);
    }

    const deleted =
      pictureIds.size === 0
        ? []
        : yield* deletePictures({ userId, conversationId, ids: [...pictureIds] });

    return { parts, pictures: deleted.length };
  });
}

export function purgeToolResults(
  userId: string,
  purge: ToolResultPurge,
): Effect.Effect<ToolResultsPurged, StoreFailure, DatabaseServices> {
  const run = Effect.gen(function* () {
    const holding =
      purge.partTypes.length === 0
        ? []
        : yield* findHoldingConversations({
            userId,
            workspaceId: purge.workspaceId,
            partTypes: purge.partTypes,
          });

    const touched = new Set<string>();
    let parts = 0;
    let pictures = 0;

    for (const { conversationId } of holding) {
      const purged = yield* purgeConversation(userId, purge, conversationId);

      if (purged.parts === 0) continue;
      parts += purged.parts;
      pictures += purged.pictures;
      touched.add(conversationId);
    }

    const marked =
      purge.sessionMarks.length === 0
        ? []
        : yield* findMarkedConversations({
            userId,
            workspaceId: purge.workspaceId,
            marks: purge.sessionMarks,
          });

    for (const row of marked) touched.add(row.conversationId);

    const dropped =
      touched.size === 0 ? [] : yield* deleteSessions({ userId, conversationIds: [...touched] });

    return { parts, pictures, sessions: new Set(dropped.map((row) => row.conversationId)).size };
  });

  return deletingAttachments(run);
}
