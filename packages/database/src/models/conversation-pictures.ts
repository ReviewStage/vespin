import { AGENT_TOOL } from "@repo/features/agent-tools";
import {
  type ConversationMediaType,
  conversationMediaTypeSchema,
  type KeptPicture,
} from "@repo/features/conversation-picture-wire";
import { PICTURE_TYPE, type PictureType, pictureTypeSchema } from "@repo/features/picture-wire";
import {
  type RecordingComparisonWire,
  type RecordingMark,
  recordingComparisonSchema,
  recordingMarksReadSchema,
  recordingMarksSchema,
} from "@repo/features/recording-wire";
import {
  MP4_TYPE,
  PLAYABLE_VIDEO_TYPE,
  type PlayableVideoType,
  playableVideoTypeSchema,
} from "@repo/features/video-signature";
import { MESSAGE_ROLE, readingUnknownAs } from "@repo/wire";
import {
  and,
  desc,
  eq,
  exists,
  getTableName,
  inArray,
  isNotNull,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { DateTime, Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, queryBuilder } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { attachment, servedColumns } from "../schemas/attachment.js";
import { AGENT_CONVERSATION, conversations, messages } from "../schemas/storage.js";
import {
  type AttachmentBody,
  attachmentBodyFields,
  attachmentBodyOf,
  phoneBodyFields,
  phoneBodyOf,
  type StoredAttachment,
  StoredAttachmentSchema,
  storedAttachmentColumns,
} from "./attachment-body.js";
import { transactionArmingDueChecks } from "./due-checks.js";
import type { TaskStoreEffect } from "./task-store.js";
import { agentVisibleTo } from "./workspace-store.js";
import type { ConversationTarget } from "./writer.js";

export interface PictureToKeep {
  readonly stored: StoredAttachment;
  readonly sha256: string;
  readonly contentType: ConversationMediaType;
  readonly width: number;
  readonly height: number;
  readonly marks?: readonly RecordingMark[] | undefined;
}

export interface StoredPicture {
  readonly contentType: ConversationMediaType;
  readonly body: AttachmentBody;
  readonly marks?: readonly RecordingMark[] | undefined;
}

const PICTURE_LOCK_SEED = 61;

const KeptRowSchema = Schema.Struct({
  id: Schema.String,
  contentType: conversationMediaTypeSchema,
  width: Schema.Int,
  height: Schema.Int,
  byteCount: Schema.Int,
  marks: Schema.NullOr(recordingMarksReadSchema),
});

const KEPT_COLUMNS = {
  id: attachment.id,
  contentType: attachment.contentType,
  width: attachment.width,
  height: attachment.height,
  byteCount: attachment.byteCount,
  marks: attachment.marks,
};

const KeptHashRowSchema = Schema.Struct({ ...KeptRowSchema.fields, sha256: Schema.String });

const KEPT_HASH_COLUMNS = { ...KEPT_COLUMNS, sha256: attachment.sha256 };

const findByHashes = SqlSchema.findAll({
  Request: Schema.Struct({ conversationId: Schema.String, sha256s: Schema.Array(Schema.String) }),
  Result: KeptHashRowSchema,
  execute: ({ conversationId, sha256s }) =>
    Database.use((db) =>
      db
        .select(KEPT_HASH_COLUMNS)
        .from(attachment)
        .where(
          and(eq(attachment.conversationId, conversationId), inArray(attachment.sha256, sha256s)),
        ),
    ),
});

const touchPictures = SqlSchema.void({
  Request: Schema.Struct({ ids: Schema.Array(Schema.String), now: Schema.Date }),
  execute: ({ ids, now }) =>
    Database.use((db) =>
      db
        .update(attachment)
        .set({ createdAt: now })
        .where(inArray(attachment.id, [...ids])),
    ),
});

const PictureRowSchema = Schema.Struct({
  stored: StoredAttachmentSchema,
  sha256: Schema.String,
  contentType: conversationMediaTypeSchema,
  width: Schema.Int,
  height: Schema.Int,
  marks: Schema.optionalKey(recordingMarksSchema),
});

const findConversationWorkspace = SqlSchema.findOneOption({
  Request: Schema.Struct({ conversationId: Schema.String }),
  Result: Schema.Struct({ organizationId: Schema.String }),
  execute: ({ conversationId }) =>
    Database.use((db) =>
      db
        .select({ organizationId: agentTable.organizationId })
        .from(conversations)
        .innerJoin(agentTable, eq(agentTable.conversationId, AGENT_CONVERSATION))
        .where(eq(conversations.id, conversationId)),
    ),
});

const insertPictures = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    organizationId: Schema.String,
    conversationId: Schema.String,
    pictures: Schema.Array(PictureRowSchema),
    now: Schema.Date,
  }),
  Result: KeptHashRowSchema,
  execute: ({ userId, organizationId, conversationId, pictures, now }) =>
    Database.use((db) =>
      db
        .insert(attachment)
        .values(
          pictures.map(({ stored, marks, ...row }) => ({
            ...row,
            ...storedAttachmentColumns(stored),
            marks: marks !== undefined && marks.length > 0 ? marks : null,
            userId,
            organizationId,
            conversationId,
            createdAt: now,
          })),
        )
        .onConflictDoNothing({
          target: [attachment.conversationId, attachment.sha256],
        })
        .returning(KEPT_HASH_COLUMNS),
    ),
});

const StoredPictureSchema = Schema.Struct({
  contentType: conversationMediaTypeSchema,
  marks: Schema.NullOr(recordingMarksReadSchema),
  ...attachmentBodyFields,
});

export interface ServedPicture {
  readonly contentType: ConversationMediaType | typeof MP4_TYPE;
  readonly body: AttachmentBody;
}

const ServedPictureSchema = Schema.Struct({
  contentType: Schema.Union([conversationMediaTypeSchema, Schema.Literal(MP4_TYPE)]),
  ...attachmentBodyFields,
});

function pictureQuery(conversationId: string, id: string, playable: PlayableVideoType) {
  return Database.use((db) =>
    db
      .select(servedColumns(playable))
      .from(attachment)
      .where(and(eq(attachment.conversationId, conversationId), eq(attachment.id, id))),
  );
}

const findPicture = SqlSchema.findOneOption({
  Request: Schema.Struct({ conversationId: Schema.String, id: Schema.String }),
  Result: StoredPictureSchema,
  execute: ({ conversationId, id }) =>
    Database.use((db) =>
      db
        .select({
          ...servedColumns(PLAYABLE_VIDEO_TYPE.WEBM),
          marks: attachment.marks,
        })
        .from(attachment)
        .where(and(eq(attachment.conversationId, conversationId), eq(attachment.id, id))),
    ),
});

const findServedPicture = SqlSchema.findOneOption({
  Request: Schema.Struct({
    conversationId: Schema.String,
    id: Schema.String,
    playable: playableVideoTypeSchema,
  }),
  Result: ServedPictureSchema,
  execute: ({ conversationId, id, playable }) => pictureQuery(conversationId, id, playable),
});

function marksOf(
  marks: readonly RecordingMark[] | null,
): { readonly marks: readonly RecordingMark[] } | undefined {
  return marks !== null && marks.length > 0 ? { marks } : undefined;
}

function keptPicture(row: typeof KeptRowSchema.Type): KeptPicture {
  return {
    id: row.id,
    mediaType: row.contentType,
    width: row.width,
    height: row.height,
    byteCount: row.byteCount,
    ...marksOf(row.marks),
  };
}

function byHash(
  found: readonly (typeof KeptHashRowSchema.Type)[],
): ReadonlyMap<string, KeptPicture> {
  return new Map(found.map((row) => [row.sha256, keptPicture(row)]));
}

function lockPictures(conversationId: string): TaskStoreEffect<void> {
  return Effect.asVoid(
    Effect.flatMap(
      SqlClient.SqlClient,
      (client) =>
        client`select pg_advisory_xact_lock(hashtextextended(${conversationId}, ${PICTURE_LOCK_SEED}))`,
    ),
  );
}

export function keepConversationPictures(
  target: ConversationTarget,
  pictures: readonly PictureToKeep[],
): TaskStoreEffect<Option.Option<readonly KeptPicture[]>> {
  const { conversationId } = target;

  return transactionArmingDueChecks(
    Effect.gen(function* () {
      yield* lockPictures(conversationId);
      const sha256s = [...new Set(pictures.map((picture) => picture.sha256))];
      const held = byHash(yield* findByHashes({ conversationId, sha256s }));

      const fresh = [
        ...new Map(
          pictures.flatMap((picture) => {
            if (held.has(picture.sha256)) return [];
            const { marks, ...rest } = picture;

            return [
              [
                picture.sha256,
                marks !== undefined && marks.length > 0 ? { ...rest, marks } : rest,
              ] as const,
            ];
          }),
        ).values(),
      ];

      let kept = held;
      const now = yield* DateTime.nowAsDate;

      if (held.size > 0) {
        yield* touchPictures({ ids: [...held.values()].map(({ id }) => id), now });
      }

      if (fresh.length > 0) {
        const workspace = yield* findConversationWorkspace({ conversationId });

        if (Option.isNone(workspace)) return Option.none();

        const inserted = byHash(
          yield* insertPictures({
            userId: target.userId,
            organizationId: workspace.value.organizationId,
            conversationId,
            pictures: fresh,
            now,
          }),
        );

        kept = new Map([...held, ...inserted]);
      }

      const answered: KeptPicture[] = [];

      for (const { sha256 } of pictures) {
        const one = kept.get(sha256);

        if (one === undefined) return Option.none();
        answered.push(one);
      }

      return Option.some(answered);
    }),
  );
}

export function keepConversationPicture(
  target: ConversationTarget,
  picture: PictureToKeep,
): TaskStoreEffect<Option.Option<KeptPicture>> {
  return Effect.map(
    keepConversationPictures(target, [picture]),
    Option.flatMap(([one]) => Option.fromNullishOr(one)),
  );
}

const findMarksByHash = SqlSchema.findOneOption({
  Request: Schema.Struct({ conversationId: Schema.String, sha256: Schema.String }),
  Result: Schema.Struct({ marks: Schema.NullOr(recordingMarksReadSchema) }),
  execute: ({ conversationId, sha256 }) =>
    Database.use((db) =>
      db
        .select({ marks: attachment.marks })
        .from(attachment)
        .where(and(eq(attachment.conversationId, conversationId), eq(attachment.sha256, sha256))),
    ),
});

export function readConversationPictureMarks(
  conversationId: string,
  sha256: string,
): TaskStoreEffect<readonly RecordingMark[]> {
  return Effect.map(findMarksByHash({ conversationId, sha256 }), (found) =>
    Option.isSome(found) && found.value.marks !== null ? found.value.marks : [],
  );
}

const findHashesOf = SqlSchema.findAll({
  Request: Schema.Struct({ conversationId: Schema.String, ids: Schema.Array(Schema.String) }),
  Result: Schema.Struct({ sha256: Schema.String }),
  execute: ({ conversationId, ids }) =>
    Database.use((db) =>
      db
        .select({ sha256: attachment.sha256 })
        .from(attachment)
        .where(
          and(
            eq(attachment.conversationId, conversationId),
            inArray(attachment.id, ids),
            isNotNull(attachment.sha256),
          ),
        ),
    ),
});

export function readConversationPictureHashes(
  conversationId: string,
  ids: readonly string[],
): TaskStoreEffect<ReadonlySet<string>> {
  if (ids.length === 0) return Effect.succeed(new Set());

  return Effect.map(
    findHashesOf({ conversationId, ids }),
    (rows) => new Set(rows.map((row) => row.sha256)),
  );
}

export function readConversationPicture(
  conversationId: string,
  id: string,
): TaskStoreEffect<Option.Option<StoredPicture>> {
  return Effect.map(
    findPicture({ conversationId, id }),
    Option.map(({ contentType, marks, ...row }) => ({
      contentType,
      body: attachmentBodyOf(row),
      ...marksOf(marks),
    })),
  );
}

const StoredFileRowSchema = Schema.Struct({
  id: Schema.String,
  blobKey: Schema.String,
  byteCount: Schema.Int,
});

const findStoredFile = SqlSchema.findOneOption({
  Request: Schema.Struct({ conversationId: Schema.String, id: Schema.String }),
  Result: StoredFileRowSchema,
  execute: ({ conversationId, id }) =>
    Database.use((db) =>
      db
        .select({ id: attachment.id, blobKey: attachment.blobKey, byteCount: attachment.byteCount })
        .from(attachment)
        .where(and(eq(attachment.conversationId, conversationId), eq(attachment.id, id))),
    ),
});

export function readConversationStoredFile(
  conversationId: string,
  id: string,
): TaskStoreEffect<Option.Option<StoredAttachment>> {
  return findStoredFile({ conversationId, id });
}

export function readServedConversationPicture(
  conversationId: string,
  id: string,
  playable: PlayableVideoType,
): TaskStoreEffect<Option.Option<ServedPicture>> {
  return Effect.map(
    findServedPicture({ conversationId, id, playable }),
    Option.map(({ contentType, ...row }) => ({ contentType, body: attachmentBodyOf(row) })),
  );
}

export interface ShownAgentPicture {
  readonly contentType: ConversationMediaType;
  readonly body: AttachmentBody;
  readonly phone: AttachmentBody | undefined;
  readonly marks?: readonly RecordingMark[] | undefined;
  readonly comparison?: RecordingComparisonWire | undefined;
}

const ShownAgentPictureSchema = Schema.Struct({
  contentType: conversationMediaTypeSchema,
  marks: Schema.NullOr(recordingMarksReadSchema),
  comparison: readingUnknownAs(Schema.NullOr(recordingComparisonSchema), null),
  ...attachmentBodyFields,
  ...phoneBodyFields,
});

function comparisonOf(
  comparison: RecordingComparisonWire | null,
): { readonly comparison: RecordingComparisonWire } | undefined {
  return comparison === null ? undefined : { comparison };
}

function shownPictureOf(row: typeof ShownAgentPictureSchema.Type): ShownAgentPicture {
  return {
    contentType: row.contentType,
    body: attachmentBodyOf(row),
    phone: phoneBodyOf(row),
    ...marksOf(row.marks),
    ...comparisonOf(row.comparison),
  };
}

function showMediaPart(pictureId: string): string {
  return JSON.stringify([
    { type: `tool-${AGENT_TOOL.SHOW_MEDIA}`, output: { pictures: [{ id: pictureId }] } },
  ]);
}

function shownByShowMedia(pictureId: string) {
  const part = showMediaPart(pictureId);

  return exists(
    queryBuilder
      .select({ one: messages.id })
      .from(messages)
      .where(
        and(
          eq(messages.conversationId, attachment.conversationId),
          sql`${messages.parts} @> ${part}::jsonb`,
        ),
      ),
  );
}

const SHOWN_COMPARISON_PATH =
  '$[*] ? (@."type" == $tool)."output"."pictures"[*] ? (@."id" == $picture)."comparison"';

const SHOWN_MESSAGE = sql.identifier("shown_message");

function outerAttachment(column: AnyPgColumn): SQL {
  return sql`${sql.identifier(getTableName(attachment))}.${sql.identifier(column.name)}`;
}

function shownMessage(column: AnyPgColumn): SQL {
  return sql`${SHOWN_MESSAGE}.${sql.identifier(column.name)}`;
}

const SHOWN_PICTURE_VARS = sql`jsonb_build_object('tool', ${`tool-${AGENT_TOOL.SHOW_MEDIA}`}::text, 'picture', ${outerAttachment(attachment.id)}::text)`;

const PLAYABLE_VIDEO_TYPES = Object.values(PLAYABLE_VIDEO_TYPE);

const IS_VIDEO_ATTACHMENT = sql`${outerAttachment(attachment.contentType)} in (${sql.join(
  PLAYABLE_VIDEO_TYPES.map((type) => sql`${type}`),
  sql`, `,
)})`;

const SHOWN_COMPARISON = sql<unknown>`coalesce(${outerAttachment(attachment.comparison)}, case when ${IS_VIDEO_ATTACHMENT} then (
  select jsonb_path_query_first(${shownMessage(messages.parts)}, ${SHOWN_COMPARISON_PATH}::jsonpath, ${SHOWN_PICTURE_VARS})
  from ${messages} as ${SHOWN_MESSAGE}
  where ${shownMessage(messages.conversationId)} = ${outerAttachment(attachment.conversationId)}
    and ${shownMessage(messages.role)} = ${MESSAGE_ROLE.ASSISTANT}
    and jsonb_path_exists(${shownMessage(messages.parts)}, ${SHOWN_COMPARISON_PATH}::jsonpath, ${SHOWN_PICTURE_VARS})
  order by ${shownMessage(messages.seq)} desc
  limit 1
) end)`;

const copiedColumns = {
  contentType: attachment.contentType,
  blobKey: attachment.blobKey,
  phoneBlobKey: attachment.phoneBlobKey,
  marks: attachment.marks,
  comparison: SHOWN_COMPARISON,
};

const findShownAgentPicture = SqlSchema.findOneOption({
  Request: Schema.Struct({
    userId: Schema.String,
    organizationId: Schema.String,
    pictureId: Schema.String,
  }),
  Result: ShownAgentPictureSchema,
  execute: ({ userId, organizationId, pictureId }) =>
    Database.use((db) =>
      db
        .select(copiedColumns)
        .from(attachment)
        .innerJoin(agentTable, eq(agentTable.conversationId, attachment.conversationId))
        .where(
          and(
            eq(attachment.id, pictureId),
            eq(agentTable.organizationId, organizationId),
            agentVisibleTo(userId),
            shownByShowMedia(pictureId),
          ),
        ),
    ),
});

export function readShownAgentPicture(
  reader: { readonly userId: string; readonly organizationId: string },
  pictureId: string,
): TaskStoreEffect<Option.Option<ShownAgentPicture>> {
  return Effect.map(findShownAgentPicture({ ...reader, pictureId }), Option.map(shownPictureOf));
}

export interface WorkspaceShownPicture {
  readonly picture: PictureToKeep;
  readonly agentId: string;
  readonly taskId: string | null;
  readonly comparison?: RecordingComparisonWire | undefined;
}

const WorkspaceShownPictureSchema = Schema.Struct({
  id: Schema.String,
  contentType: conversationMediaTypeSchema,
  marks: Schema.NullOr(recordingMarksReadSchema),
  sha256: Schema.String,
  width: Schema.Int,
  height: Schema.Int,
  byteCount: Schema.Int,
  blobKey: Schema.String,
  phoneBlobKey: Schema.NullOr(Schema.String),
  phoneByteCount: Schema.NullOr(Schema.Int),
  agentId: Schema.String,
  taskId: Schema.NullOr(Schema.String),
  comparison: Schema.NullOr(Schema.Unknown),
});

function shownComparison(pictureId: string) {
  const shown = `tool-${AGENT_TOOL.SHOW_MEDIA}`;
  const part = [{ type: shown, output: { pictures: [{ id: pictureId }] } }];
  const pictures = sql`(part.value -> 'output' -> 'pictures')`;

  return sql<unknown>`case when ${IS_VIDEO_ATTACHMENT} then (
    select listed.picture -> 'comparison'
    from ${messages}
    cross join lateral jsonb_array_elements(${messages.parts}) with ordinality as part(value, at)
    cross join lateral jsonb_array_elements(
      case when jsonb_typeof(${pictures}) = 'array' then ${pictures} else '[]'::jsonb end
    ) as listed(picture)
    where ${messages.conversationId} = ${attachment.conversationId}
      and ${messages.role} = ${MESSAGE_ROLE.ASSISTANT}
      and ${messages.parts} @> ${JSON.stringify(part)}::jsonb
      and part.value ->> 'type' = ${shown}
      and listed.picture ->> 'id' = ${pictureId}
      and listed.picture -> 'comparison' is not null
    order by ${messages.seq} desc, part.at desc
    limit 1
  ) end`;
}

const findWorkspaceShownPicture = SqlSchema.findOneOption({
  Request: Schema.Struct({
    userId: Schema.String,
    organizationId: Schema.String,
    pictureId: Schema.String,
  }),
  Result: WorkspaceShownPictureSchema,
  execute: ({ userId, organizationId, pictureId }) =>
    Database.use((db) =>
      db
        .select({
          id: attachment.id,
          contentType: attachment.contentType,
          marks: attachment.marks,
          sha256: attachment.sha256,
          width: attachment.width,
          height: attachment.height,
          byteCount: attachment.byteCount,
          blobKey: attachment.blobKey,
          phoneBlobKey: attachment.phoneBlobKey,
          phoneByteCount: attachment.phoneByteCount,
          agentId: agentTable.id,
          taskId: agentTable.taskId,
          comparison: shownComparison(pictureId),
        })
        .from(attachment)
        .innerJoin(agentTable, eq(agentTable.conversationId, attachment.conversationId))
        .where(
          and(
            eq(attachment.id, pictureId),
            eq(agentTable.organizationId, organizationId),
            agentVisibleTo(userId),
            shownByShowMedia(pictureId),
          ),
        ),
    ),
});

const readComparison = Schema.decodeUnknownOption(recordingComparisonSchema);

export function readWorkspaceShownPicture(
  reader: { readonly userId: string; readonly organizationId: string },
  pictureId: string,
): TaskStoreEffect<Option.Option<WorkspaceShownPicture>> {
  return Effect.map(
    findWorkspaceShownPicture({ ...reader, pictureId }),
    Option.map((row) => {
      const comparison = Option.getOrUndefined(readComparison(row.comparison));

      return {
        picture: {
          stored: {
            id: row.id,
            blobKey: row.blobKey,
            byteCount: row.byteCount,
            ...(row.phoneBlobKey === null || row.phoneByteCount === null
              ? undefined
              : { phone: { blobKey: row.phoneBlobKey, byteCount: row.phoneByteCount } }),
          },
          sha256: row.sha256,
          contentType: row.contentType,
          width: row.width,
          height: row.height,
          ...marksOf(row.marks),
        },
        agentId: row.agentId,
        taskId: row.taskId,
        ...(comparison === undefined ? undefined : { comparison }),
      };
    }),
  );
}

export interface ShownWorkspacePicture extends ShownAgentPicture {
  readonly shownBy: { readonly id: string; readonly taskId: string | null };
  readonly messageId: string | undefined;
}

function showingMessageId(pictureId: string) {
  const part = showMediaPart(pictureId);

  return sql<string | null>`(
    select ${messages.id}::text from ${messages}
    where ${messages.conversationId} = ${attachment.conversationId}
      and ${messages.parts} @> ${part}::jsonb
    order by ${messages.seq} desc
    limit 1
  )`.as("message_id");
}

const findShownWorkspacePicture = SqlSchema.findOneOption({
  Request: Schema.Struct({
    userId: Schema.String,
    organizationId: Schema.String,
    pictureId: Schema.String,
  }),
  Result: Schema.Struct({
    ...ShownAgentPictureSchema.fields,
    agentId: Schema.String,
    taskId: Schema.NullOr(Schema.String),
    messageId: Schema.NullOr(Schema.String),
  }),
  execute: ({ userId, organizationId, pictureId }) =>
    Database.use((db) =>
      db
        .select({
          ...copiedColumns,
          agentId: agentTable.id,
          taskId: agentTable.taskId,
          messageId: showingMessageId(pictureId),
        })
        .from(attachment)
        .innerJoin(agentTable, eq(agentTable.conversationId, attachment.conversationId))
        .where(
          and(
            eq(attachment.id, pictureId),
            eq(agentTable.organizationId, organizationId),
            agentVisibleTo(userId),
            shownByShowMedia(pictureId),
          ),
        ),
    ),
});

const findOwnConversationPicture = SqlSchema.findOneOption({
  Request: Schema.Struct({ conversationId: Schema.String, pictureId: Schema.String }),
  Result: ShownAgentPictureSchema,
  execute: ({ conversationId, pictureId }) =>
    Database.use((db) =>
      db
        .select(copiedColumns)
        .from(attachment)
        .where(and(eq(attachment.id, pictureId), eq(attachment.conversationId, conversationId))),
    ),
});

export function readShownWorkspacePicture(
  reader: { readonly userId: string; readonly organizationId: string },
  pictureId: string,
): TaskStoreEffect<Option.Option<ShownWorkspacePicture>> {
  return Effect.map(
    findShownWorkspacePicture({ ...reader, pictureId }),
    Option.map((row) => ({
      ...shownPictureOf(row),
      shownBy: { id: row.agentId, taskId: row.taskId },
      messageId: row.messageId ?? undefined,
    })),
  );
}

export function readOwnConversationPicture(
  conversationId: string,
  pictureId: string,
): TaskStoreEffect<Option.Option<ShownAgentPicture>> {
  return Effect.map(
    findOwnConversationPicture({ conversationId, pictureId }),
    Option.map(shownPictureOf),
  );
}

export interface ShownPictureLine {
  readonly id: string;
  readonly contentType: PictureType;
  readonly byteCount: number;
  readonly body: AttachmentBody;
}

const ShownCallSchema = Schema.Struct({ messageId: Schema.String, callId: Schema.String });

const ShownPicturesAskedSchema = Schema.Struct({
  userId: Schema.String,
  organizationId: Schema.String,
  agentId: Schema.String,
  calls: Schema.optionalKey(Schema.Array(ShownCallSchema)),
  limit: Schema.Int,
});

export type ShownPicturesAsked = typeof ShownPicturesAskedSchema.Type;

const ShownPictureLineSchema = Schema.Struct({
  id: Schema.String,
  contentType: pictureTypeSchema,
  byteCount: Schema.Int,
  ...attachmentBodyFields,
});

const SHOW_MEDIA_PART_TYPE = `tool-${AGENT_TOOL.SHOW_MEDIA}`;

const UUID_PATTERN =
  "^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$";

function showingCall(calls: ShownPicturesAsked["calls"]): SQL | undefined {
  if (calls === undefined) return undefined;

  return (
    or(
      ...calls.map(
        (call) =>
          sql`(${messages.id} = ${call.messageId} and part.value ->> 'toolCallId' = ${call.callId})`,
      ),
    ) ?? sql`false`
  );
}

function shownPictureIds(asked: ShownPicturesAsked) {
  const pictures = sql`(part.value -> 'output' -> 'pictures')`;
  const listedId = sql`(listed.picture ->> 'id')`;

  return queryBuilder
    .select({
      pictureId: sql<string>`case when ${listedId} ~ ${UUID_PATTERN} then ${listedId}::uuid end`.as(
        "picture_id",
      ),
    })
    .from(
      sql`jsonb_array_elements(${messages.parts}) as part(value) cross join lateral jsonb_array_elements(case when jsonb_typeof(${pictures}) = 'array' then ${pictures} else '[]'::jsonb end) as listed(picture)`,
    )
    .where(and(sql`part.value ->> 'type' = ${SHOW_MEDIA_PART_TYPE}`, showingCall(asked.calls)))
    .as("shown");
}

function agentConversation(asked: ShownPicturesAsked) {
  return queryBuilder
    .select({ conversationId: agentTable.conversationId })
    .from(agentTable)
    .where(
      and(
        eq(agentTable.id, asked.agentId),
        eq(agentTable.organizationId, asked.organizationId),
        agentVisibleTo(asked.userId),
      ),
    );
}

const SHOWING_MESSAGE = JSON.stringify([{ type: SHOW_MEDIA_PART_TYPE }]);

const findShownPictureLines = SqlSchema.findAll({
  Request: ShownPicturesAskedSchema,
  Result: ShownPictureLineSchema,
  execute: (asked) => {
    const shown = shownPictureIds(asked);

    return Database.use((db) =>
      db
        .select({
          id: attachment.id,
          contentType: attachment.contentType,
          byteCount: attachment.byteCount,
          blobKey: attachment.blobKey,
        })
        .from(messages)
        .innerJoinLateral(shown, sql`true`)
        .innerJoin(
          attachment,
          and(
            eq(attachment.id, shown.pictureId),
            eq(attachment.conversationId, messages.conversationId),
          ),
        )
        .where(
          and(
            sql`${messages.conversationId} = (${agentConversation(asked)})`,
            sql`${messages.parts} @> ${SHOWING_MESSAGE}::jsonb`,
            asked.calls === undefined
              ? undefined
              : inArray(
                  messages.id,
                  asked.calls.map((call) => call.messageId),
                ),
            inArray(attachment.contentType, Object.values(PICTURE_TYPE)),
            isNotNull(attachment.blobKey),
          ),
        )
        .groupBy(attachment.id)
        .orderBy(desc(sql`max(${messages.seq})`), attachment.id)
        .limit(asked.limit),
    );
  },
});

export function listShownAgentPictures(
  asked: ShownPicturesAsked,
): TaskStoreEffect<readonly ShownPictureLine[]> {
  if (asked.calls?.length === 0 || asked.limit < 1) return Effect.succeed([]);

  return Effect.map(findShownPictureLines(asked), (rows) =>
    rows.map(({ id, contentType, byteCount, ...row }) => ({
      id,
      contentType,
      byteCount,
      body: attachmentBodyOf(row),
    })),
  );
}
