import {
  DESCRIPTION_ATTACHMENT_BOUNDS,
  type DescriptionFileType,
  descriptionFileTypeSchema,
} from "@repo/features/description-attachment-wire";
import {
  MP4_TYPE,
  PLAYABLE_VIDEO_TYPE,
  type PlayableVideoType,
  playableVideoTypeSchema,
} from "@repo/features/video-signature";
import { and, eq, sql } from "drizzle-orm";
import { DateTime, Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import { attachment, ownedByTaskAlone, servedColumns } from "../schemas/attachment.js";
import { task } from "../schemas/task.js";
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
import type { TaskStoreEffect } from "./task-store.js";
import { reachableTask, taskReachableBy } from "./workspace-store.js";

export const DESCRIPTION_ATTACHMENT_KEEP = {
  KEPT: "kept",
  TOO_MANY: "too-many",
  NO_TASK: "no-plan",
} as const;

export type DescriptionAttachmentKeep =
  | { readonly status: typeof DESCRIPTION_ATTACHMENT_KEEP.KEPT; readonly id: string }
  | { readonly status: typeof DESCRIPTION_ATTACHMENT_KEEP.TOO_MANY }
  | { readonly status: typeof DESCRIPTION_ATTACHMENT_KEEP.NO_TASK };

const descriptionPicture = ownedByTaskAlone(attachment);

const findFileTypes = SqlSchema.findAll({
  Request: Schema.Struct({ taskId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String, contentType: Schema.String }),
  execute: ({ taskId }) =>
    Database.use((db) =>
      db
        .select({ id: attachment.id, contentType: attachment.contentType })
        .from(attachment)
        .where(and(eq(attachment.taskId, taskId), descriptionPicture)),
    ),
});

const lockOpenTask = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, taskId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String, organizationId: Schema.String }),
  execute: ({ userId, taskId }) =>
    Database.use((db) =>
      db
        .select({ id: task.id, organizationId: task.organizationId })
        .from(task)
        .where(reachableTask(userId, taskId))
        .for("update"),
    ),
});

const countPictures = SqlSchema.findOne({
  Request: Schema.Struct({ taskId: Schema.String }),
  Result: Schema.Struct({ count: Schema.Number }),
  execute: ({ taskId }) =>
    Database.use((db) =>
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(attachment)
        .where(and(eq(attachment.taskId, taskId), descriptionPicture)),
    ),
});

const insertPicture = SqlSchema.void({
  Request: Schema.Struct({
    stored: StoredAttachmentSchema,
    taskId: Schema.String,
    organizationId: Schema.String,
    userId: Schema.String,
    contentType: descriptionFileTypeSchema,
    createdAt: Schema.Date,
  }),
  execute: ({ stored, ...row }) =>
    Database.use((db) =>
      db.insert(attachment).values({ ...row, ...storedAttachmentColumns(stored) }),
    ),
});

const PictureAskSchema = Schema.Struct({
  userId: Schema.String,
  taskId: Schema.String,
  attachmentId: Schema.String,
});

function pictureQuery(
  { userId, taskId, attachmentId }: typeof PictureAskSchema.Type,
  playable: PlayableVideoType,
) {
  return Database.use((db) =>
    db
      .select(servedColumns(playable))
      .from(attachment)
      .innerJoin(task, eq(task.id, attachment.taskId))
      .where(
        and(
          eq(attachment.taskId, taskId),
          eq(attachment.id, attachmentId),
          descriptionPicture,
          taskReachableBy(userId),
        ),
      ),
  );
}

const findPicture = SqlSchema.findOneOption({
  Request: PictureAskSchema,
  Result: Schema.Struct({ contentType: descriptionFileTypeSchema, ...attachmentBodyFields }),
  execute: (ask) => pictureQuery(ask, PLAYABLE_VIDEO_TYPE.WEBM),
});

const findServedPicture = SqlSchema.findOneOption({
  Request: Schema.Struct({ ...PictureAskSchema.fields, playable: playableVideoTypeSchema }),
  Result: Schema.Struct({
    contentType: Schema.Union([descriptionFileTypeSchema, Schema.Literal(MP4_TYPE)]),
    ...attachmentBodyFields,
  }),
  execute: ({ playable, ...ask }) => pictureQuery(ask, playable),
});

export interface CopiedDescriptionFile {
  readonly contentType: DescriptionFileType;
  readonly body: AttachmentBody;
  readonly phone: AttachmentBody | undefined;
}

const CopiedDescriptionFileSchema = Schema.Struct({
  contentType: descriptionFileTypeSchema,
  ...attachmentBodyFields,
  ...phoneBodyFields,
});

export interface StoredDescriptionFile {
  readonly contentType: DescriptionFileType;
  readonly body: AttachmentBody;
}

const findWorkspacePicture = SqlSchema.findOneOption({
  Request: Schema.Struct({ ...PictureAskSchema.fields, organizationId: Schema.String }),
  Result: CopiedDescriptionFileSchema,
  execute: ({ userId, taskId, attachmentId, organizationId }) =>
    Database.use((db) =>
      db
        .select({
          contentType: attachment.contentType,
          bytes: attachment.bytes,
          blobKey: attachment.blobKey,
          mp4Bytes: attachment.mp4Bytes,
          phoneBlobKey: attachment.phoneBlobKey,
        })
        .from(attachment)
        .innerJoin(task, eq(task.id, attachment.taskId))
        .where(
          and(
            eq(attachment.taskId, taskId),
            eq(attachment.id, attachmentId),
            eq(task.organizationId, organizationId),
            descriptionPicture,
            taskReachableBy(userId),
          ),
        ),
    ),
});

export interface DescriptionAttachmentToKeep {
  readonly contentType: DescriptionFileType;
  readonly stored: StoredAttachment;
}

export function keepDescriptionAttachment(
  userId: string,
  taskId: string,
  picture: DescriptionAttachmentToKeep,
): TaskStoreEffect<DescriptionAttachmentKeep> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const locked = yield* lockOpenTask({ userId, taskId });

        if (Option.isNone(locked)) return { status: DESCRIPTION_ATTACHMENT_KEEP.NO_TASK } as const;

        const { count } = yield* countPictures({ taskId }).pipe(
          Effect.catchTag("NoSuchElementError", Effect.die),
        );

        if (count >= DESCRIPTION_ATTACHMENT_BOUNDS.MAX_PER_DESCRIPTION) {
          return { status: DESCRIPTION_ATTACHMENT_KEEP.TOO_MANY } as const;
        }

        yield* insertPicture({
          stored: picture.stored,
          taskId,
          organizationId: locked.value.organizationId,
          userId,
          contentType: picture.contentType,
          createdAt: yield* DateTime.nowAsDate,
        });

        return { status: DESCRIPTION_ATTACHMENT_KEEP.KEPT, id: picture.stored.id } as const;
      }),
    ),
  );
}

export function readDescriptionFileTypes(
  taskId: string,
): TaskStoreEffect<Readonly<Record<string, string>>> {
  return Effect.map(findFileTypes({ taskId }), (rows) =>
    Object.fromEntries(rows.map((row) => [row.id, row.contentType])),
  );
}

export function readDescriptionAttachment(
  userId: string,
  taskId: string,
  attachmentId: string,
): TaskStoreEffect<Option.Option<StoredDescriptionFile>> {
  return Effect.map(
    findPicture({ userId, taskId, attachmentId }),
    Option.map(({ contentType, ...row }) => ({ contentType, body: attachmentBodyOf(row) })),
  );
}

export function readWorkspaceDescriptionAttachment(
  reader: { readonly userId: string; readonly organizationId: string },
  ref: { readonly taskId: string; readonly attachmentId: string },
): TaskStoreEffect<Option.Option<CopiedDescriptionFile>> {
  return Effect.map(
    findWorkspacePicture({ ...reader, ...ref }),
    Option.map((row) => ({
      contentType: row.contentType,
      body: attachmentBodyOf(row),
      phone: phoneBodyOf(row),
    })),
  );
}

export function readServedDescriptionAttachment(
  userId: string,
  taskId: string,
  attachmentId: string,
  playable: PlayableVideoType,
): TaskStoreEffect<Option.Option<{ readonly contentType: string; readonly body: AttachmentBody }>> {
  return Effect.map(
    findServedPicture({ userId, taskId, attachmentId, playable }),
    Option.map(({ contentType, ...row }) => ({ contentType, body: attachmentBodyOf(row) })),
  );
}
