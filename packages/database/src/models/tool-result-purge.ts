import { keptPicturesOf } from "@repo/features/conversation-picture-wire";
import { isRecord, type WireValue, WireValueSchema } from "@repo/wire";
import { and, arrayOverlaps, eq, inArray, ne, or, sql } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { agentTable as agent } from "../schemas/agent.js";
import { attachment } from "../schemas/attachment.js";
import { claudeSessionSegment } from "../schemas/claude-session-segment.js";
import { conversations, messages } from "../schemas/storage.js";
import { deletingAttachments } from "./attachment-blob-tombstones.js";
import { deletingCommentThreads, threadsOnPictures } from "./comment-thread-delete.js";
import { holdsPart, partsOf } from "./message-parts.js";

export interface ToolResultPurge {
  readonly partTypes: readonly string[];
  readonly purgedPart: (part: WireValue) => WireValue | undefined;
  readonly sessionMarks: readonly string[];
  readonly workspaceId: string | undefined;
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
  holdsPart(messages, inArray(sql`held.part ->> 'type'`, [...partTypes]));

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
        .select({
          id: messages.id,
          conversationId: messages.conversationId,
          parts: partsOf(messages),
        })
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
        .selectDistinct({ conversationId: claudeSessionSegment.conversationId })
        .from(claudeSessionSegment)
        .innerJoin(conversations, eq(conversations.id, claudeSessionSegment.conversationId))
        .where(
          and(
            eq(conversations.userId, userId),
            outsideOtherWorkspaces(workspaceId),
            arrayOverlaps(claudeSessionSegment.mcpPrefixes, [...marks]),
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
        .delete(claudeSessionSegment)
        .where(
          and(
            inArray(claudeSessionSegment.conversationId, conversationIds),
            sql`exists (select 1 from ${conversations} where ${and(
              eq(conversations.id, claudeSessionSegment.conversationId),
              eq(conversations.userId, userId),
            )})`,
          ),
        )
        .returning({ conversationId: claudeSessionSegment.conversationId }),
    ),
});

const formerEntriesStand = Effect.flatMap(SqlClient.SqlClient, (client) =>
  Effect.map(
    client<{ readonly standing: boolean }>`
      select to_regclass('claude_session_entries') is not null as standing`,
    (rows) => rows[0]?.standing === true,
  ),
);

const findFormerConversations = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    workspaceId: Schema.UndefinedOr(Schema.String),
    marks: Schema.Array(Schema.String),
    conversationIds: Schema.Array(Schema.String),
  }),
  Result: Schema.Struct({ conversationId: Schema.String }),
  execute: ({ userId, workspaceId, marks, conversationIds }) =>
    Database.use((db) =>
      db
        .selectDistinct({ conversationId: conversations.id })
        .from(conversations)
        .innerJoin(
          sql`claude_session_entries former`,
          sql`former.conversation_id = ${conversations.id}`,
        )
        .where(
          and(
            eq(conversations.userId, userId),
            or(
              inArray(conversations.id, conversationIds),
              and(
                outsideOtherWorkspaces(workspaceId),
                or(
                  sql`false`,
                  ...marks.map((mark) => sql`strpos(former.entry::text, ${mark}) > 0`),
                ),
              ),
            ),
          ),
        ),
    ),
});

const deleteFormerEntries = (conversationIds: readonly string[]) =>
  Effect.flatMap(
    SqlClient.SqlClient,
    (client) => client`
      delete from claude_session_entries where conversation_id in ${client.in(conversationIds)}`,
  );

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
              holdsPart(messages, sql`strpos(held.part::text, ${attachment.id}::text) > 0`),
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
        : yield* deletingCommentThreads(
            threadsOnPictures([...pictureIds]),
            deletePictures({ userId, conversationId, ids: [...pictureIds] }),
          );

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

    const conversationIds = [...touched];

    const dropped = touched.size === 0 ? [] : yield* deleteSessions({ userId, conversationIds });

    const former = (yield* formerEntriesStand)
      ? yield* findFormerConversations({
          userId,
          workspaceId: purge.workspaceId,
          marks: purge.sessionMarks,
          conversationIds,
        })
      : [];

    if (former.length > 0) {
      yield* deleteFormerEntries(former.map((row) => row.conversationId));
    }

    const sessions = new Set([...dropped, ...former].map((row) => row.conversationId)).size;

    return { parts, pictures, sessions };
  });

  return deletingAttachments(run);
}
