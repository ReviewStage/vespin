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
import { MemberDatabaseSchema } from "../core/member-database.js";
import { Database, type DatabaseClient } from "../core/query.js";
import { type MemberDatabase, memberDb } from "../core/scoped-db.js";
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
import { countsBy, type DescriptionCommentWriterRef, threadsOf } from "./comment-thread-rows.js";
import {
  DESCRIPTION_COMMENT_OUTCOME,
  type DescriptionCommentOutcome,
  inTransaction,
  type ThreadPlace,
  threadStarted,
} from "./comment-thread-writes.js";
import type { TaskStoreEffect } from "./task-store.js";

const PictureAskSchema = Schema.Struct({ db: MemberDatabaseSchema, attachmentId: Schema.String });

const PictureSchema = Schema.Struct({
  id: Schema.String,
  workspaceId: Schema.NullOr(Schema.String),
  taskId: Schema.NullOr(Schema.String),
});

function pictureQuery(store: DatabaseClient, { db, attachmentId }: typeof PictureAskSchema.Type) {
  return store
    .select({ id: attachment.id, workspaceId: PICTURE_WORKSPACE, taskId: PICTURE_TASK })
    .from(attachment)
    .where(and(eq(attachment.id, attachmentId), attachmentReadableBy(db.userId)));
}

export const findPicture = SqlSchema.findOneOption({
  Request: PictureAskSchema,
  Result: PictureSchema,
  execute: (ask) => Database.use((store) => pictureQuery(store, ask)),
});

export const lockPicture = SqlSchema.findOneOption({
  Request: PictureAskSchema,
  Result: PictureSchema,
  execute: (ask) => Database.use((store) => pictureQuery(store, ask).for("no key update")),
});

const copiedFrom = alias(attachment, "copied_from");

const findCommentedCopies = SqlSchema.findAll({
  Request: Schema.Struct({
    db: MemberDatabaseSchema,
    attachmentId: Schema.String,
    workspaceId: Schema.String,
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ db, attachmentId, workspaceId }) =>
    Database.use((store) =>
      store
        .selectDistinct({ id: attachment.id })
        .from(descriptionCommentThread)
        .innerJoin(attachment, eq(attachment.id, descriptionCommentThread.attachmentId))
        .innerJoin(copiedFrom, eq(copiedFrom.sha256, attachment.sha256))
        .where(
          and(
            eq(copiedFrom.id, attachmentId),
            ne(attachment.id, attachmentId),
            attachmentReadableBy(db.userId),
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
  execute: ({ db, attachmentId }) =>
    Database.use((store) =>
      store
        .select({ workspaceId: PICTURE_WORKSPACE, taskId: PICTURE_TASK, agentId: PICTURE_AGENT })
        .from(attachment)
        .where(and(eq(attachment.id, attachmentId), attachmentReadableBy(db.userId))),
    ),
});

const findPictureCommentCounts = SqlSchema.findAll({
  Request: Schema.Struct({
    db: MemberDatabaseSchema,
    attachmentIds: Schema.Array(Schema.String),
    workspaceId: Schema.optional(Schema.String),
  }),
  Result: Schema.Struct({
    attachmentId: Schema.String,
    open: Schema.Number,
    total: Schema.Number,
    unread: Schema.Number,
  }),
  execute: ({ db, attachmentIds, workspaceId }) =>
    Database.use((store) =>
      store
        .select({
          attachmentId: attachment.id,
          open: sql<number>`count(*) filter (where ${descriptionCommentThread.status} = ${DESCRIPTION_COMMENT_STATUS.OPEN})::int`,
          total: sql<number>`count(*)::int`,
          unread: sql<number>`count(*) filter (where ${openUnreadFor(db.userId)})::int`,
        })
        .from(descriptionCommentThread)
        .leftJoin(commentThreadRead, readerMarkOn(db.userId))
        .innerJoin(attachment, eq(attachment.id, descriptionCommentThread.attachmentId))
        .where(
          and(
            inArray(descriptionCommentThread.attachmentId, [...attachmentIds]),
            attachmentReadableBy(db.userId),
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
  db: MemberDatabase,
  mediaId: string,
  taskId: string,
): TaskStoreEffect<string | null> {
  if (!isUuid(mediaId)) return Effect.succeed(null);

  return Effect.map(findPicture({ db, attachmentId: mediaId }), (picture) =>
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
          ? yield* lockPicture({ db: yield* memberDb(writer.userId), attachmentId })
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
  db: MemberDatabase,
  attachmentId: string,
): TaskStoreEffect<Option.Option<CommentPicture>> {
  if (!isUuid(attachmentId)) return Effect.succeed(Option.none());

  return Effect.map(
    findPictureOwner({ db, attachmentId }),
    Option.flatMap(({ workspaceId, taskId, agentId }) =>
      workspaceId === null ? Option.none() : Option.some({ workspaceId, taskId, agentId }),
    ),
  );
}

export function readMediaCommentThreads(
  db: MemberDatabase,
  attachmentId: string,
  workspaceId?: string,
): TaskStoreEffect<Option.Option<readonly DescriptionCommentThread[]>> {
  return Effect.gen(function* () {
    const picture = pictureReached(
      isUuid(attachmentId) ? yield* findPicture({ db, attachmentId }) : Option.none(),
      workspaceId,
    );

    if (Option.isNone(picture)) return Option.none();

    return Option.some(
      yield* threadsOf({ attachmentId: picture.value.id }, { readerId: db.userId }),
    );
  });
}

export function readMediaCopiesCommentThreads(
  db: MemberDatabase,
  attachmentId: string,
  workspaceId?: string,
): TaskStoreEffect<Option.Option<readonly DescriptionCommentThread[]>> {
  return Effect.gen(function* () {
    const picture = pictureReached(
      isUuid(attachmentId) ? yield* findPicture({ db, attachmentId }) : Option.none(),
      workspaceId,
    );

    if (Option.isNone(picture)) return Option.none();
    const { id } = picture.value;

    const copies = yield* findCommentedCopies({
      db,
      attachmentId: id,
      workspaceId: picture.value.workspaceId,
    });

    const attachmentIds = [id, ...copies.map((copy) => copy.id)];

    return Option.some(yield* threadsOf({ attachmentIds }, { readerId: db.userId }));
  });
}

export function readMediaCommentCounts(
  db: MemberDatabase,
  attachmentIds: readonly string[],
  workspaceId?: string,
): TaskStoreEffect<Readonly<Record<string, DescriptionCommentMediaCount>>> {
  const asked = [...new Set(attachmentIds.filter(isUuid))];

  if (asked.length === 0) return Effect.succeed({});

  return Effect.map(
    findPictureCommentCounts({
      db,
      attachmentIds: asked,
      ...(workspaceId === undefined ? undefined : { workspaceId }),
    }),
    (rows) => countsBy(rows, (row) => row.attachmentId),
  );
}

const findCommentedPicture = SqlSchema.findOneOption({
  Request: Schema.Struct({
    db: MemberDatabaseSchema,
    attachmentId: Schema.String,
    workspaceId: Schema.String,
  }),
  Result: Schema.Struct({
    name: Schema.NullOr(Schema.String),
    contentType: Schema.String,
    byteCount: Schema.Number,
    ...attachmentBodyFields,
  }),
  execute: ({ db, attachmentId, workspaceId }) =>
    Database.use((store) =>
      store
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
            attachmentReadableBy(db.userId),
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
  db: MemberDatabase,
  attachmentId: string,
  workspaceId: string,
): TaskStoreEffect<Option.Option<CommentedPicture>> {
  if (!isUuid(attachmentId)) return Effect.succeed(Option.none());

  return Effect.map(
    findCommentedPicture({ db, attachmentId, workspaceId }),
    Option.map(({ blobKey, ...row }) => ({ ...row, body: attachmentBodyOf({ blobKey }) })),
  );
}
