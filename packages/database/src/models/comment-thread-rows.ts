import { commentThreadPlace } from "@repo/features/description-comment-model";
import {
  DESCRIPTION_COMMENT_ACTOR,
  DESCRIPTION_COMMENT_ENTRY,
  DESCRIPTION_COMMENT_SCOPE,
  DESCRIPTION_COMMENT_STATUS,
  type DescriptionCommentAsked,
  type DescriptionCommentEntry,
  type DescriptionCommentFile,
  type DescriptionCommentMediaCount,
  type DescriptionCommentReaction,
  type DescriptionCommentThread,
  descriptionCommentActorSchema,
  descriptionCommentReactionSchema,
  mediaRegionSchema,
} from "@repo/features/description-comment-wire";
import { and, asc, eq, inArray, isNull, type SQL, sql } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import { attachment, descriptionComment, descriptionCommentThread } from "../schemas/attachment.js";
import { user } from "../schemas/auth.js";
import { commentThreadRead } from "../schemas/comment-thread-read.js";
import { descriptionCommentReaction } from "../schemas/description-comment-reaction.js";
import { InstantColumnSchema } from "./columns.js";
import { READER_MARKED_UNREAD, READER_READ_THROUGH, readerMarkOn } from "./comment-thread-reads.js";
import type { TaskStoreEffect } from "./task-store.js";

export type DescriptionCommentWriterRef =
  | { readonly actor: typeof DESCRIPTION_COMMENT_ACTOR.MEMBER; readonly userId: string }
  | {
      readonly actor: typeof DESCRIPTION_COMMENT_ACTOR.AGENT;
      readonly userId: string;
      readonly agentId: string;
    };

export interface DescriptionCommentStamp {
  readonly id: string;
  readonly revision: number;
  readonly status: string;
  readonly updatedAt: number;
}

export const ThreadHomeSchema = Schema.Union([
  Schema.Struct({ taskId: Schema.String }),
  Schema.Struct({ attachmentId: Schema.String }),
  Schema.Struct({ attachmentIds: Schema.Array(Schema.String) }),
  Schema.Struct({ pageId: Schema.String }),
]);

export type ThreadHome = typeof ThreadHomeSchema.Type;

export function onHome(home: ThreadHome): SQL {
  if ("taskId" in home) return eq(descriptionCommentThread.taskId, home.taskId);

  if ("attachmentId" in home) return eq(descriptionCommentThread.attachmentId, home.attachmentId);

  if ("attachmentIds" in home)
    return inArray(descriptionCommentThread.attachmentId, [...home.attachmentIds]);

  return (
    and(
      isNull(descriptionCommentThread.taskId),
      eq(descriptionCommentThread.pageId, home.pageId),
    ) ?? sql`false`
  );
}

const ThreadRowSchema = Schema.Struct({
  id: Schema.String,
  scope: Schema.Literals(Object.values(DESCRIPTION_COMMENT_SCOPE)),
  quote: Schema.String,
  anchorFrom: Schema.NullOr(Schema.Number),
  anchorTo: Schema.NullOr(Schema.Number),
  section: Schema.String,
  pageId: Schema.NullOr(Schema.String),
  pageVersion: Schema.NullOr(Schema.Number),
  pageElement: Schema.NullOr(Schema.String),
  mediaId: Schema.NullOr(Schema.String),
  mediaRegion: Schema.NullOr(mediaRegionSchema),
  mediaTimestampMs: Schema.NullOr(Schema.Number),
  status: Schema.Literals(Object.values(DESCRIPTION_COMMENT_STATUS)),
  revision: Schema.Number,
  createdAt: InstantColumnSchema,
  updatedAt: InstantColumnSchema,
  readThrough: Schema.optionalKey(InstantColumnSchema),
  markedUnread: Schema.optionalKey(Schema.Boolean),
});

type ThreadRow = typeof ThreadRowSchema.Type;

const THREAD_COLUMNS = {
  id: descriptionCommentThread.id,
  scope: descriptionCommentThread.scope,
  quote: descriptionCommentThread.quote,
  anchorFrom: descriptionCommentThread.anchorFrom,
  anchorTo: descriptionCommentThread.anchorTo,
  section: descriptionCommentThread.section,
  pageId: descriptionCommentThread.pageId,
  pageVersion: descriptionCommentThread.pageVersion,
  pageElement: descriptionCommentThread.pageElement,
  mediaId: descriptionCommentThread.mediaId,
  mediaRegion: descriptionCommentThread.mediaRegion,
  mediaTimestampMs: descriptionCommentThread.mediaTimestampMs,
  status: descriptionCommentThread.status,
  revision: descriptionCommentThread.revision,
  createdAt: descriptionCommentThread.createdAt,
  updatedAt: descriptionCommentThread.updatedAt,
};

const READER_MARK_COLUMNS = {
  readThrough: READER_READ_THROUGH,
  markedUnread: READER_MARKED_UNREAD,
};

export const SubjectSchema = Schema.Union([
  Schema.Struct({ pageId: Schema.Null, mediaId: Schema.Null }),
  Schema.Struct({ pageId: Schema.String, mediaId: Schema.Null }),
  Schema.Struct({ pageId: Schema.Null, mediaId: Schema.String }),
]);

export type SubjectFilter = typeof SubjectSchema.Type;

export function onSubject(subject: SubjectFilter): readonly SQL[] {
  if (subject.pageId !== null) {
    return [
      eq(descriptionCommentThread.pageId, subject.pageId),
      isNull(descriptionCommentThread.mediaId),
    ];
  }

  if (subject.mediaId !== null) {
    return [
      isNull(descriptionCommentThread.pageId),
      eq(descriptionCommentThread.mediaId, subject.mediaId),
    ];
  }

  return [isNull(descriptionCommentThread.pageId), isNull(descriptionCommentThread.mediaId)];
}

const EntryRowSchema = Schema.Struct({
  id: Schema.String,
  threadId: Schema.String,
  kind: Schema.Literals(Object.values(DESCRIPTION_COMMENT_ENTRY)),
  actor: descriptionCommentActorSchema,
  userId: Schema.NullOr(Schema.String),
  userName: Schema.NullOr(Schema.String),
  agentId: Schema.NullOr(Schema.String),
  words: Schema.NullOr(Schema.String),
  askedActor: Schema.NullOr(descriptionCommentActorSchema),
  askedAgentId: Schema.NullOr(Schema.String),
  reactions: Schema.Array(descriptionCommentReactionSchema),
  createdAt: InstantColumnSchema,
  editedAt: Schema.NullOr(InstantColumnSchema),
});

export type EntryRow = typeof EntryRowSchema.Type;

export const COMMENT_REACTIONS = sql<readonly DescriptionCommentReaction[]>`(
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'kind', ${descriptionCommentReaction.kind},
        'emoji', ${descriptionCommentReaction.emoji},
        'by', jsonb_build_object('userId', reactor.id, 'name', reactor.name)
      )
      order by ${descriptionCommentReaction.createdAt}, ${descriptionCommentReaction.kind}, reactor.id
    ),
    '[]'::jsonb
  )
  from ${descriptionCommentReaction}
  inner join ${user} as reactor on reactor.id = ${descriptionCommentReaction.userId}
  where ${descriptionCommentReaction.commentId} = ${descriptionComment.id}
)`;

const ENTRY_COLUMNS = {
  id: descriptionComment.id,
  threadId: descriptionComment.threadId,
  kind: descriptionComment.kind,
  actor: descriptionComment.actor,
  userId: descriptionComment.userId,
  userName: user.name,
  agentId: descriptionComment.agentId,
  words: descriptionComment.words,
  askedActor: descriptionComment.askedActor,
  askedAgentId: descriptionComment.askedAgentId,
  reactions: COMMENT_REACTIONS,
  createdAt: descriptionComment.createdAt,
  editedAt: descriptionComment.editedAt,
};

export const findThreads = SqlSchema.findAll({
  Request: Schema.Struct({
    home: ThreadHomeSchema,
    ids: Schema.optional(Schema.Array(Schema.String)),
    subject: Schema.optional(SubjectSchema),
    readerId: Schema.optional(Schema.String),
  }),
  Result: ThreadRowSchema,
  execute: ({ home, ids, subject, readerId }) =>
    Database.use((db) => {
      const threads =
        readerId === undefined
          ? db.select(THREAD_COLUMNS).from(descriptionCommentThread)
          : db
              .select({ ...THREAD_COLUMNS, ...READER_MARK_COLUMNS })
              .from(descriptionCommentThread)
              .leftJoin(commentThreadRead, readerMarkOn(readerId));

      return threads
        .where(
          and(
            onHome(home),
            ids === undefined ? undefined : inArray(descriptionCommentThread.id, [...ids]),
            ...(subject === undefined ? [] : onSubject(subject)),
          ),
        )
        .orderBy(asc(descriptionCommentThread.createdAt), asc(descriptionCommentThread.id));
    }),
});

export const findEntries = SqlSchema.findAll({
  Request: Schema.Struct({ threadIds: Schema.Array(Schema.String) }),
  Result: EntryRowSchema,
  execute: ({ threadIds }) =>
    Database.use((db) =>
      db
        .select(ENTRY_COLUMNS)
        .from(descriptionComment)
        .leftJoin(user, eq(user.id, descriptionComment.userId))
        .where(inArray(descriptionComment.threadId, [...threadIds]))
        .orderBy(asc(descriptionComment.threadId), asc(descriptionComment.seq)),
    ),
});

export const StampRowSchema = Schema.Struct({
  id: Schema.String,
  revision: Schema.Number,
  status: Schema.String,
  updatedAt: InstantColumnSchema,
});

export const STAMP_COLUMNS = {
  id: descriptionCommentThread.id,
  revision: descriptionCommentThread.revision,
  status: descriptionCommentThread.status,
  updatedAt: descriptionCommentThread.updatedAt,
};

export function stampOf(row: typeof StampRowSchema.Type): DescriptionCommentStamp {
  return { ...row, updatedAt: row.updatedAt.getTime() };
}

export const findHomeStamps = SqlSchema.findAll({
  Request: Schema.Struct({ home: ThreadHomeSchema, subject: SubjectSchema }),
  Result: StampRowSchema,
  execute: ({ home, subject }) =>
    Database.use((db) =>
      db
        .select(STAMP_COLUMNS)
        .from(descriptionCommentThread)
        .where(and(onHome(home), ...onSubject(subject))),
    ),
});

const FileRowSchema = Schema.Struct({
  id: Schema.String,
  descriptionCommentId: Schema.String,
  name: Schema.String,
  contentType: Schema.String,
});

type FileRow = typeof FileRowSchema.Type;

const findFiles = SqlSchema.findAll({
  Request: Schema.Struct({ entryIds: Schema.Array(Schema.String) }),
  Result: FileRowSchema,
  execute: ({ entryIds }) =>
    Database.use((db) =>
      db
        .select({
          id: attachment.id,
          descriptionCommentId: sql<string>`${attachment.descriptionCommentId}`,
          name: sql<string>`${attachment.name}`,
          contentType: attachment.contentType,
        })
        .from(attachment)
        .where(inArray(attachment.descriptionCommentId, [...entryIds]))
        .orderBy(asc(attachment.descriptionCommentId), asc(attachment.position)),
    ),
});

function entryOf(row: EntryRow, files: readonly FileRow[]): DescriptionCommentEntry {
  const by =
    row.actor === DESCRIPTION_COMMENT_ACTOR.MEMBER && row.userId !== null && row.userName !== null
      ? { by: { userId: row.userId, name: row.userName } }
      : undefined;

  const agent = row.agentId === null ? undefined : { agentId: row.agentId };

  const asked: DescriptionCommentAsked | undefined =
    row.askedActor === DESCRIPTION_COMMENT_ACTOR.AGENT && row.askedAgentId !== null
      ? { actor: DESCRIPTION_COMMENT_ACTOR.AGENT, agentId: row.askedAgentId }
      : undefined;

  return {
    id: row.id,
    kind: row.kind,
    writer: { actor: row.actor, ...by, ...agent },
    ...(row.words === null ? undefined : { words: row.words }),
    ...filesOf(row.id, files),
    ...(asked === undefined ? undefined : { asked }),
    ...(row.reactions.length === 0 ? undefined : { reactions: row.reactions }),
    at: row.createdAt.getTime(),
    ...(row.editedAt === null ? undefined : { editedAt: row.editedAt.getTime() }),
  };
}

function filesOf(
  entryId: string,
  files: readonly FileRow[],
): { readonly files: readonly DescriptionCommentFile[] } | undefined {
  const carried = files.flatMap((file) =>
    file.descriptionCommentId === entryId
      ? [{ attachmentId: file.id, name: file.name, mediaType: file.contentType }]
      : [],
  );

  return carried.length === 0 ? undefined : { files: carried };
}

export function threadOf(
  row: ThreadRow,
  entries: readonly EntryRow[],
  files: readonly FileRow[] = [],
): DescriptionCommentThread {
  return {
    id: row.id,
    scope: row.scope,
    quote: row.quote,
    ...commentThreadPlace(row),
    section: row.section,
    status: row.status,
    entries: entries.flatMap((entry) => (entry.threadId === row.id ? [entryOf(entry, files)] : [])),
    createdAt: row.createdAt.getTime(),
    updatedAt: row.updatedAt.getTime(),
    revision: row.revision,
    ...(row.readThrough === undefined ? undefined : { readThrough: row.readThrough.getTime() }),
    ...(row.markedUnread === undefined ? undefined : { markedUnread: row.markedUnread }),
  };
}

export function threadsOf(
  home: ThreadHome,
  of: {
    readonly ids?: readonly string[];
    readonly subject?: SubjectFilter;
    readonly readerId?: string;
  },
): TaskStoreEffect<DescriptionCommentThread[]> {
  return Effect.gen(function* () {
    const rows = yield* findThreads({ home, ...of });

    if (rows.length === 0) return [];
    const entries = yield* findEntries({ threadIds: rows.map((row) => row.id) });
    const comments = entries.filter((entry) => entry.kind === DESCRIPTION_COMMENT_ENTRY.COMMENT);

    const files =
      comments.length === 0
        ? []
        : yield* findFiles({ entryIds: comments.map((entry) => entry.id) });

    return rows.map((row) => threadOf(row, entries, files));
  });
}

export function countsBy<Row extends Required<DescriptionCommentMediaCount>>(
  rows: readonly Row[],
  idOf: (row: Row) => string,
) {
  return Object.fromEntries(
    rows.map((row) => [idOf(row), { open: row.open, total: row.total, unread: row.unread }]),
  );
}
