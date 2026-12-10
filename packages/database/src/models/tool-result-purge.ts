import { keptPicturesOf } from "@repo/features/conversation-picture-wire";
import { isRecord, type WireValue, WireValueSchema } from "@repo/wire";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { attachment } from "../schemas/attachment.js";
import { claudeSessionEntries } from "../schemas/claude-session-entry.js";
import { conversations, messages } from "../schemas/storage.js";
import { deletingAttachments } from "./attachment-blob-tombstones.js";

export interface ToolResultPurge {
  readonly partTypes: readonly string[];
  readonly purgedPart: (part: WireValue) => WireValue | undefined;
  readonly sessionMarks: readonly string[];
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

const ownedBy = (userId: string) =>
  sql`exists (select 1 from ${conversations} where ${and(
    eq(conversations.id, messages.conversationId),
    eq(conversations.userId, userId),
  )})`;

const findHoldingMessages = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, partTypes: Schema.Array(Schema.String) }),
  Result: HoldingRow,
  execute: ({ userId, partTypes }) =>
    Database.use((db) =>
      db
        .select({ id: messages.id, conversationId: messages.conversationId, parts: messages.parts })
        .from(messages)
        .where(
          and(
            eq(messages.userId, userId),
            ownedBy(userId),
            or(
              ...partTypes.map(
                (type) => sql`${messages.parts} @> ${JSON.stringify([{ type }])}::jsonb`,
              ),
            ),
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
  Request: Schema.Struct({ userId: Schema.String, marks: Schema.Array(Schema.String) }),
  Result: Schema.Struct({ conversationId: Schema.String }),
  execute: ({ userId, marks }) =>
    Database.use((db) =>
      db
        .selectDistinct({ conversationId: claudeSessionEntries.conversationId })
        .from(claudeSessionEntries)
        .innerJoin(conversations, eq(conversations.id, claudeSessionEntries.conversationId))
        .where(
          and(
            eq(conversations.userId, userId),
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
            sql`exists (select 1 from ${conversations} where ${and(
              eq(conversations.id, attachment.conversationId),
              eq(conversations.userId, userId),
            )})`,
          ),
        )
        .returning({ id: attachment.id }),
    ),
});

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

export function purgeToolResults(
  userId: string,
  purge: ToolResultPurge,
): Effect.Effect<ToolResultsPurged, StoreFailure, DatabaseServices> {
  const run = Effect.gen(function* () {
    const holding =
      purge.partTypes.length === 0
        ? []
        : yield* findHoldingMessages({ userId, partTypes: purge.partTypes });

    const touched = new Set<string>();
    let parts = 0;
    let pictures = 0;

    for (const row of holding) {
      const rewritten = purgedParts(row.parts, purge.purgedPart);

      if (rewritten.purged === 0) continue;
      yield* replaceParts({
        userId,
        id: row.id,
        conversationId: row.conversationId,
        parts: JSON.stringify(rewritten.parts),
      });
      parts += rewritten.purged;
      touched.add(row.conversationId);

      if (rewritten.pictureIds.length > 0) {
        const deleted = yield* deletePictures({
          userId,
          conversationId: row.conversationId,
          ids: rewritten.pictureIds,
        });

        pictures += deleted.length;
      }
    }

    const marked =
      purge.sessionMarks.length === 0
        ? []
        : yield* findMarkedConversations({ userId, marks: purge.sessionMarks });

    for (const row of marked) touched.add(row.conversationId);

    const dropped =
      touched.size === 0 ? [] : yield* deleteSessions({ userId, conversationIds: [...touched] });

    return { parts, pictures, sessions: new Set(dropped.map((row) => row.conversationId)).size };
  });

  return deletingAttachments(run);
}
