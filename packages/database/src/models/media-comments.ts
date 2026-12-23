import type { AgentAttachment } from "@repo/features/agent-wire";
import {
  DESCRIPTION_COMMENT_SCOPE,
  DESCRIPTION_COMMENT_STATUS,
  type DescriptionCommentMediaCount,
  type DescriptionCommentMediaStart,
  type DescriptionCommentThread,
} from "@repo/features/description-comment-wire";
import { isUuid } from "@repo/wire";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseClient } from "../core/query.js";
import { attachment, descriptionCommentThread } from "../schemas/attachment.js";
import { commentThreadRead } from "../schemas/comment-thread-read.js";
import {
  type AttachmentBody,
  attachmentBodyFields,
  attachmentBodyOf,
  type WithStoredFiles,
} from "./attachment-body.js";
import {
  attachmentReadableBy,
  PICTURE_AGENT,
  PICTURE_TASK,
  PICTURE_WORKSPACE,
} from "./attachment-reach.js";
import { openUnreadFor, readerMarkOn } from "./comment-thread-reads.js";
import { type DescriptionCommentWriterRef, threadsOf } from "./comment-thread-rows.js";
import {
  DESCRIPTION_COMMENT_OUTCOME,
  type DescriptionCommentOutcome,
  inTransaction,
  type ThreadPlace,
  threadStarted,
} from "./comment-thread-writes.js";
import type { TaskStoreEffect } from "./task-store.js";

const PictureAskSchema = Schema.Struct({ userId: Schema.String, attachmentId: Schema.String });

const PictureSchema = Schema.Struct({
  id: Schema.String,
  workspaceId: Schema.NullOr(Schema.String),
  taskId: Schema.NullOr(Schema.String),
});

function pictureQuery(db: DatabaseClient, { userId, attachmentId }: typeof PictureAskSchema.Type) {
  return db
    .select({ id: attachment.id, workspaceId: PICTURE_WORKSPACE, taskId: PICTURE_TASK })
    .from(attachment)
    .where(and(eq(attachment.id, attachmentId), attachmentReadableBy(userId)));
}

export const findPicture = SqlSchema.findOneOption({
  Request: PictureAskSchema,
  Result: PictureSchema,
  execute: (ask) => Database.use((db) => pictureQuery(db, ask)),
});

export const lockPicture = SqlSchema.findOneOption({
  Request: PictureAskSchema,
  Result: PictureSchema,
  execute: (ask) => Database.use((db) => pictureQuery(db, ask).for("no key update")),
});

const copiedFrom = alias(attachment, "copied_from");

const findCommentedCopies = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    attachmentId: Schema.String,
    workspaceId: Schema.String,
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, attachmentId, workspaceId }) =>
    Database.use((db) =>
      db
        .selectDistinct({ id: attachment.id })
        .from(descriptionCommentThread)
        .innerJoin(attachment, eq(attachment.id, descriptionCommentThread.attachmentId))
        .innerJoin(copiedFrom, eq(copiedFrom.sha256, attachment.sha256))
        .where(
          and(
            eq(copiedFrom.id, attachmentId),
            ne(attachment.id, attachmentId),
            attachmentReadableBy(userId),
            eq(PICTURE_WORKSPACE, workspaceId),
          ),
        ),
    ),
});

const findPictureOwner = SqlSchema.findOneOption({
  Request: PictureAskSchema,
  Result: Schema.Struct({
    workspaceId: Schema.NullOr(Schema.String),
    taskId: Schema.NullOr(Schema.String),
    agentId: Schema.NullOr(Schema.String),
  }),
  execute: ({ userId, attachmentId }) =>
    Database.use((db) =>
      db
        .select({ workspaceId: PICTURE_WORKSPACE, taskId: PICTURE_TASK, agentId: PICTURE_AGENT })
        .from(attachment)
        .where(and(eq(attachment.id, attachmentId), attachmentReadableBy(userId))),
    ),
});

const findPictureCommentCounts = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    attachmentIds: Schema.Array(Schema.String),
    workspaceId: Schema.optional(Schema.String),
  }),
  Result: Schema.Struct({
    attachmentId: Schema.String,
    open: Schema.Number,
    total: Schema.Number,
    unread: Schema.Number,
  }),
  execute: ({ userId, attachmentIds, workspaceId }) =>
    Database.use((db) =>
      db
        .select({
          attachmentId: attachment.id,
          open: sql<number>`count(*) filter (where ${descriptionCommentThread.status} = ${DESCRIPTION_COMMENT_STATUS.OPEN})::int`,
          total: sql<number>`count(*)::int`,
          unread: sql<number>`count(*) filter (where ${openUnreadFor(userId)})::int`,
        })
        .from(descriptionCommentThread)
        .leftJoin(commentThreadRead, readerMarkOn(userId))
        .innerJoin(attachment, eq(attachment.id, descriptionCommentThread.attachmentId))
        .where(
          and(
            inArray(descriptionCommentThread.attachmentId, [...attachmentIds]),
            attachmentReadableBy(userId),
            workspaceId === undefined ? undefined : eq(PICTURE_WORKSPACE, workspaceId),
          ),
        )
        .groupBy(attachment.id),
    ),
});

export type StoredDescriptionCommentMediaStart = WithStoredFiles<
  DescriptionCommentMediaStart,
  AgentAttachment["mediaType"]
>;

export function placedOnMedia(
  request: Omit<DescriptionCommentMediaStart, "attachments">,
): ThreadPlace {
  return {
    scope: DESCRIPTION_COMMENT_SCOPE.MEDIA,
    quote: request.quote ?? "",
    section: "",
    mediaId: request.media.id,
    mediaRegion: request.media.region ?? null,
    mediaTimestampMs: request.media.timestampMs ?? null,
  };
}

export function pictureOnTask(
  userId: string,
  mediaId: string,
  taskId: string,
): TaskStoreEffect<string | null> {
  if (!isUuid(mediaId)) return Effect.succeed(null);

  return Effect.map(findPicture({ userId, attachmentId: mediaId }), (picture) =>
    Option.isSome(picture) && picture.value.taskId === taskId ? picture.value.id : null,
  );
}

export function pictureReached(
  picture: Option.Option<typeof PictureSchema.Type>,
  workspaceId: string | undefined,
): Option.Option<{
  readonly id: string;
  readonly workspaceId: string;
  readonly taskId: string | null;
}> {
  return Option.flatMap(picture, ({ id, workspaceId: of, taskId }) =>
    of === null || (workspaceId !== undefined && of !== workspaceId)
      ? Option.none()
      : Option.some({ id, workspaceId: of, taskId }),
  );
}

export function startMediaCommentThread(
  writer: DescriptionCommentWriterRef,
  request: StoredDescriptionCommentMediaStart,
  workspaceId?: string,
): TaskStoreEffect<DescriptionCommentOutcome> {
  return inTransaction(
    Effect.gen(function* () {
      const attachmentId = request.media.id;

      const picture = pictureReached(
        isUuid(attachmentId)
          ? yield* lockPicture({ userId: writer.userId, attachmentId })
          : Option.none(),
        workspaceId,
      );

      if (Option.isNone(picture)) return { status: DESCRIPTION_COMMENT_OUTCOME.NO_MEDIA } as const;
      const { id, taskId } = picture.value;
      const place = { home: { attachmentId: id }, taskId, workspaceId: picture.value.workspaceId };

      return yield* threadStarted(place, writer, request, {
        attachmentId: id,
        placing: Effect.succeed({ ...placedOnMedia(request), mediaId: id }),
      });
    }),
  );
}

export interface CommentPicture {
  readonly workspaceId: string;
  readonly taskId: string | null;
  readonly agentId: string | null;
}

export function readCommentPicture(
  userId: string,
  attachmentId: string,
): TaskStoreEffect<Option.Option<CommentPicture>> {
  if (!isUuid(attachmentId)) return Effect.succeed(Option.none());

  return Effect.map(
    findPictureOwner({ userId, attachmentId }),
    Option.flatMap(({ workspaceId, taskId, agentId }) =>
      workspaceId === null ? Option.none() : Option.some({ workspaceId, taskId, agentId }),
    ),
  );
}

export function readMediaCommentThreads(
  userId: string,
  attachmentId: string,
  workspaceId?: string,
): TaskStoreEffect<Option.Option<readonly DescriptionCommentThread[]>> {
  return Effect.gen(function* () {
    const picture = pictureReached(
      isUuid(attachmentId) ? yield* findPicture({ userId, attachmentId }) : Option.none(),
      workspaceId,
    );

    if (Option.isNone(picture)) return Option.none();

    return Option.some(yield* threadsOf({ attachmentId: picture.value.id }, { readerId: userId }));
  });
}

export function readMediaCopiesCommentThreads(
  userId: string,
  attachmentId: string,
  workspaceId?: string,
): TaskStoreEffect<Option.Option<readonly DescriptionCommentThread[]>> {
  return Effect.gen(function* () {
    const picture = pictureReached(
      isUuid(attachmentId) ? yield* findPicture({ userId, attachmentId }) : Option.none(),
      workspaceId,
    );

    if (Option.isNone(picture)) return Option.none();
    const { id } = picture.value;

    const copies = yield* findCommentedCopies({
      userId,
      attachmentId: id,
      workspaceId: picture.value.workspaceId,
    });

    const attachmentIds = [id, ...copies.map((copy) => copy.id)];

    return Option.some(yield* threadsOf({ attachmentIds }, { readerId: userId }));
  });
}

export function readMediaCommentCounts(
  userId: string,
  attachmentIds: readonly string[],
  workspaceId?: string,
): TaskStoreEffect<Readonly<Record<string, DescriptionCommentMediaCount>>> {
  const asked = [...new Set(attachmentIds.filter(isUuid))];

  if (asked.length === 0) return Effect.succeed({});

  return Effect.map(
    findPictureCommentCounts({
      userId,
      attachmentIds: asked,
      ...(workspaceId === undefined ? undefined : { workspaceId }),
    }),
    (rows) => {
      const counts: Record<string, DescriptionCommentMediaCount> = {};

      for (const row of rows) {
        counts[row.attachmentId] = { open: row.open, total: row.total, unread: row.unread };
      }

      return counts;
    },
  );
}

const findCommentedPicture = SqlSchema.findOneOption({
  Request: Schema.Struct({
    userId: Schema.String,
    attachmentId: Schema.String,
    workspaceId: Schema.String,
  }),
  Result: Schema.Struct({
    name: Schema.NullOr(Schema.String),
    contentType: Schema.String,
    byteCount: Schema.Number,
    ...attachmentBodyFields,
  }),
  execute: ({ userId, attachmentId, workspaceId }) =>
    Database.use((db) =>
      db
        .select({
          name: attachment.name,
          contentType: attachment.contentType,
          byteCount: attachment.byteCount,
          blobKey: attachment.blobKey,
        })
        .from(attachment)
        .where(
          and(
            eq(attachment.id, attachmentId),
            attachmentReadableBy(userId),
            eq(PICTURE_WORKSPACE, workspaceId),
          ),
        ),
    ),
});

export interface CommentedPicture {
  readonly name: string | null;
  readonly contentType: string;
  readonly byteCount: number;
  readonly body: AttachmentBody;
}

export function readCommentedPicture(
  userId: string,
  attachmentId: string,
  workspaceId: string,
): TaskStoreEffect<Option.Option<CommentedPicture>> {
  if (!isUuid(attachmentId)) return Effect.succeed(Option.none());

  return Effect.map(
    findCommentedPicture({ userId, attachmentId, workspaceId }),
    Option.map(({ blobKey, ...row }) => ({ ...row, body: attachmentBodyOf({ blobKey }) })),
  );
}
