import { AGENT_TOOL } from "@repo/features/agent-tools";
import {
  CONVERSATION_PICTURE_BOUNDS,
  type ConversationMediaType,
  conversationMediaTypeSchema,
  type KeptPicture,
} from "@repo/features/conversation-picture-wire";
import {
  MP4_TYPE,
  PLAYABLE_VIDEO_TYPE,
  type PlayableVideoType,
  playableVideoTypeSchema,
} from "@repo/features/video-signature";
import { and, eq, exists, inArray, lt, notInArray, sql, sum } from "drizzle-orm";
import { DateTime, Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, queryBuilder } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { attachment, servedColumns } from "../schemas/attachment.js";
import { messages } from "../schemas/storage.js";
import { attachmentBlobPurgeNudged } from "./attachment-blob-tombstones.js";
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
}

export interface StoredPicture {
  readonly contentType: ConversationMediaType;
  readonly body: AttachmentBody;
}

const PICTURE_LOCK_SEED = 61;

const KeptRowSchema = Schema.Struct({
  id: Schema.String,
  contentType: conversationMediaTypeSchema,
  width: Schema.Int,
  height: Schema.Int,
  byteCount: Schema.Int,
});

const KEPT_COLUMNS = {
  id: attachment.id,
  contentType: attachment.contentType,
  width: attachment.width,
  height: attachment.height,
  byteCount: attachment.byteCount,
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

const sumKept = SqlSchema.findAll({
  Request: Schema.Struct({ conversationId: Schema.String }),
  Result: Schema.Struct({ kept: Schema.NullOr(Schema.Number) }),
  execute: ({ conversationId }) =>
    Database.use((db) =>
      db
        .select({ kept: sum(attachment.byteCount).mapWith(Number) })
        .from(attachment)
        .where(eq(attachment.conversationId, conversationId)),
    ),
});

const rollOffOldest = SqlSchema.void({
  Request: Schema.Struct({
    conversationId: Schema.String,
    held: Schema.Array(Schema.String),
    over: Schema.Number,
  }),
  execute: ({ conversationId, held, over }) =>
    Database.use((db) => {
      const oldest = db
        .select({
          id: attachment.id,
          before:
            sql<number>`sum(${attachment.byteCount}) over (order by ${attachment.createdAt}, ${attachment.id}) - ${attachment.byteCount}`.as(
              "before",
            ),
        })
        .from(attachment)
        .where(
          and(
            eq(attachment.conversationId, conversationId),
            held.length === 0 ? undefined : notInArray(attachment.id, [...held]),
          ),
        )
        .as("oldest");

      return db
        .delete(attachment)
        .where(
          inArray(
            attachment.id,
            db.select({ id: oldest.id }).from(oldest).where(lt(oldest.before, over)),
          ),
        );
    }),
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
});

const insertPictures = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    conversationId: Schema.String,
    pictures: Schema.Array(PictureRowSchema),
    now: Schema.Date,
  }),
  Result: KeptHashRowSchema,
  execute: ({ userId, conversationId, pictures, now }) =>
    Database.use((db) =>
      db
        .insert(attachment)
        .values(
          pictures.map(({ stored, ...row }) => ({
            ...row,
            ...storedAttachmentColumns(stored),
            userId,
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
  execute: ({ conversationId, id }) => pictureQuery(conversationId, id, PLAYABLE_VIDEO_TYPE.WEBM),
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

function keptPicture(row: typeof KeptRowSchema.Type): KeptPicture {
  return {
    id: row.id,
    mediaType: row.contentType,
    width: row.width,
    height: row.height,
    byteCount: row.byteCount,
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

function madeRoom(
  conversationId: string,
  held: ReadonlyMap<string, KeptPicture>,
  freshBytes: number,
): TaskStoreEffect<boolean> {
  return Effect.gen(function* () {
    const [summed] = yield* sumKept({ conversationId });
    const keptBytes = summed?.kept ?? 0;
    const over = keptBytes + freshBytes - CONVERSATION_PICTURE_BOUNDS.MAX_BYTES_PER_CONVERSATION;

    if (over <= 0) return true;
    const heldBytes = [...held.values()].reduce((total, picture) => total + picture.byteCount, 0);

    if (keptBytes - heldBytes < over) return false;
    yield* rollOffOldest({ conversationId, held: [...held.values()].map(({ id }) => id), over });
    yield* attachmentBlobPurgeNudged;

    return true;
  });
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
          pictures.flatMap((picture) =>
            held.has(picture.sha256) ? [] : [[picture.sha256, picture] as const],
          ),
        ).values(),
      ];

      let kept = held;
      const now = yield* DateTime.nowAsDate;

      if (held.size > 0) {
        yield* touchPictures({ ids: [...held.values()].map(({ id }) => id), now });
      }

      if (fresh.length > 0) {
        const freshBytes = fresh.reduce((total, picture) => total + picture.stored.byteCount, 0);

        if (!(yield* madeRoom(conversationId, held, freshBytes))) return Option.none();

        const inserted = byHash(
          yield* insertPictures({ userId: target.userId, conversationId, pictures: fresh, now }),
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

export function readConversationPicture(
  conversationId: string,
  id: string,
): TaskStoreEffect<Option.Option<StoredPicture>> {
  return Effect.map(
    findPicture({ conversationId, id }),
    Option.map(({ contentType, ...row }) => ({ contentType, body: attachmentBodyOf(row) })),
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
}

const ShownAgentPictureSchema = Schema.Struct({
  contentType: conversationMediaTypeSchema,
  ...attachmentBodyFields,
  ...phoneBodyFields,
});

function shownByShowMedia(pictureId: string) {
  const part = [
    { type: `tool-${AGENT_TOOL.SHOW_MEDIA}`, output: { pictures: [{ id: pictureId }] } },
  ];

  return exists(
    queryBuilder
      .select({ one: messages.id })
      .from(messages)
      .where(
        and(
          eq(messages.conversationId, attachment.conversationId),
          sql`${messages.parts} @> ${JSON.stringify(part)}::jsonb`,
        ),
      ),
  );
}

const copiedColumns = {
  contentType: attachment.contentType,
  blobKey: attachment.blobKey,
  phoneBlobKey: attachment.phoneBlobKey,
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
  return Effect.map(
    findShownAgentPicture({ ...reader, pictureId }),
    Option.map((row) => ({
      contentType: row.contentType,
      body: attachmentBodyOf(row),
      phone: phoneBodyOf(row),
    })),
  );
}

const findShownConversationPicture = SqlSchema.findOneOption({
  Request: Schema.Struct({ conversationId: Schema.String, pictureId: Schema.String }),
  Result: ShownAgentPictureSchema,
  execute: ({ conversationId, pictureId }) =>
    Database.use((db) =>
      db
        .select(copiedColumns)
        .from(attachment)
        .where(
          and(
            eq(attachment.id, pictureId),
            eq(attachment.conversationId, conversationId),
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

export function readShownConversationPicture(
  conversationId: string,
  pictureId: string,
): TaskStoreEffect<Option.Option<ShownAgentPicture>> {
  return Effect.map(
    findShownConversationPicture({ conversationId, pictureId }),
    Option.map((row) => ({
      contentType: row.contentType,
      body: attachmentBodyOf(row),
      phone: phoneBodyOf(row),
    })),
  );
}

export function readOwnConversationPicture(
  conversationId: string,
  pictureId: string,
): TaskStoreEffect<Option.Option<ShownAgentPicture>> {
  return Effect.map(
    findOwnConversationPicture({ conversationId, pictureId }),
    Option.map((row) => ({
      contentType: row.contentType,
      body: attachmentBodyOf(row),
      phone: phoneBodyOf(row),
    })),
  );
}
