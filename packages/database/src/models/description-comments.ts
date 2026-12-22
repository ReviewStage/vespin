import { randomUUID } from "node:crypto";
import {
  AGENT_ATTACHMENT_TYPE,
  AGENT_BOUNDS,
  type AgentAttachment,
} from "@repo/features/agent-wire";
import {
  type CommentSpan,
  spanWithin,
  textChange,
} from "@repo/features/description-comment-anchor";
import {
  DESCRIPTION_COMMENT_ACTION,
  DESCRIPTION_COMMENT_ACTOR,
  DESCRIPTION_COMMENT_BOUNDS,
  DESCRIPTION_COMMENT_ENTRY,
  DESCRIPTION_COMMENT_REFUSAL,
  DESCRIPTION_COMMENT_SCOPE,
  DESCRIPTION_COMMENT_STATUS,
  type DescriptionCommentActionRequest,
  type DescriptionCommentAnchors,
  type DescriptionCommentAsked,
  type DescriptionCommentAskRequest,
  type DescriptionCommentEntry,
  type DescriptionCommentEntryKind,
  type DescriptionCommentFile,
  type DescriptionCommentMediaCount,
  type DescriptionCommentMediaStart,
  type DescriptionCommentPageStart,
  type DescriptionCommentRefusal,
  type DescriptionCommentStart,
  type DescriptionCommentStartRequest,
  type DescriptionCommentThread,
  type DescriptionCommentThreadAnswer,
  descriptionCommentActorSchema,
  mediaRegionSchema,
} from "@repo/features/description-comment-wire";
import { sectionAt } from "@repo/features/description-sections";
import type { ReadMark } from "@repo/features/read-mark";
import { isUuid } from "@repo/wire";
import {
  and,
  asc,
  desc,
  eq,
  exists,
  inArray,
  isNotNull,
  isNull,
  ne,
  type SQL,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { DateTime, Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseClient, queryBuilder } from "../core/query.js";
import { CURRENT_TXID } from "../core/txid.js";
import { attachment, descriptionComment, descriptionCommentThread } from "../schemas/attachment.js";
import { user } from "../schemas/auth.js";
import { commentThreadRead } from "../schemas/comment-thread-read.js";
import { descriptionCommentVersion } from "../schemas/description-comment-version.js";
import { task } from "../schemas/task.js";
import { taskPageVersion } from "../schemas/task-page.js";
import { deletingAttachments } from "./attachment-blob-tombstones.js";
import {
  type AttachmentBody,
  attachmentBodyFields,
  attachmentBodyOf,
  type StoredNamedFile,
  storedAttachmentColumns,
  type WithStoredFiles,
} from "./attachment-body.js";
import {
  attachmentReadableBy,
  PICTURE_AGENT,
  PICTURE_TASK,
  PICTURE_WORKSPACE,
} from "./attachment-reach.js";
import { InstantColumnSchema } from "./columns.js";
import {
  type CommentThreadReadMark,
  commentThreadMarked,
  commentThreadWritten,
  openUnreadFor,
  READER_MARKED_UNREAD,
  READER_READ_THROUGH,
  readerMarkOn,
} from "./comment-thread-reads.js";
import { transactionArmingDueChecks } from "./due-checks.js";
import type { TaskStoreEffect } from "./task-store.js";
import { pageReadableBy, reachableTask, taskReachableBy } from "./workspace-store.js";

export type DescriptionCommentWriterRef =
  | { readonly actor: typeof DESCRIPTION_COMMENT_ACTOR.MEMBER; readonly userId: string }
  | {
      readonly actor: typeof DESCRIPTION_COMMENT_ACTOR.AGENT;
      readonly userId: string;
      readonly agentId: string;
    };

export const DESCRIPTION_COMMENT_OUTCOME = {
  DONE: "done",
  NO_TASK: "no-plan",
  NO_THREAD: "no-thread",
  NO_PAGE: "no-page",
  NO_MEDIA: "no-media",
  ID_TAKEN: "id-taken",
} as const;

export type DescriptionCommentOutcome =
  | {
      readonly status: typeof DESCRIPTION_COMMENT_OUTCOME.DONE;
      readonly answer: DescriptionCommentThreadAnswer;
      readonly repeated?: true;
      readonly txid?: string;
    }
  | { readonly status: typeof DESCRIPTION_COMMENT_OUTCOME.NO_TASK }
  | { readonly status: typeof DESCRIPTION_COMMENT_OUTCOME.NO_THREAD }
  | { readonly status: typeof DESCRIPTION_COMMENT_OUTCOME.NO_PAGE }
  | { readonly status: typeof DESCRIPTION_COMMENT_OUTCOME.NO_MEDIA }
  | { readonly status: typeof DESCRIPTION_COMMENT_OUTCOME.ID_TAKEN };

export interface DescriptionCommentStamp {
  readonly id: string;
  readonly revision: number;
  readonly status: string;
  readonly updatedAt: number;
}

export type DescriptionCommentSubject = { readonly pageId: string } | { readonly mediaId: string };

const ThreadHomeSchema = Schema.Union([
  Schema.Struct({ taskId: Schema.String }),
  Schema.Struct({ attachmentId: Schema.String }),
  Schema.Struct({ attachmentIds: Schema.Array(Schema.String) }),
  Schema.Struct({ pageId: Schema.String }),
]);

type ThreadHome = typeof ThreadHomeSchema.Type;

function onHome(home: ThreadHome): SQL {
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

const SubjectSchema = Schema.Union([
  Schema.Struct({ pageId: Schema.Null, mediaId: Schema.Null }),
  Schema.Struct({ pageId: Schema.String, mediaId: Schema.Null }),
  Schema.Struct({ pageId: Schema.Null, mediaId: Schema.String }),
]);

type SubjectFilter = typeof SubjectSchema.Type;

function subjectFilterOf(subject?: DescriptionCommentSubject): SubjectFilter {
  if (subject === undefined) return { pageId: null, mediaId: null };

  return "pageId" in subject
    ? { pageId: subject.pageId, mediaId: null }
    : { pageId: null, mediaId: subject.mediaId };
}

function onSubject(subject: SubjectFilter): readonly SQL[] {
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
  createdAt: InstantColumnSchema,
  editedAt: Schema.NullOr(InstantColumnSchema),
});

type EntryRow = typeof EntryRowSchema.Type;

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
  createdAt: descriptionComment.createdAt,
  editedAt: descriptionComment.editedAt,
};

const lockOpenDescriptionText = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, taskId: Schema.String }),
  Result: Schema.Struct({ text: Schema.String, organizationId: Schema.String }),
  execute: ({ userId, taskId }) =>
    Database.use((db) =>
      db
        .select({ text: task.description, organizationId: task.organizationId })
        .from(task)
        .where(reachableTask(userId, taskId))
        .for("update"),
    ),
});

const findReachableTask = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, taskId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String, organizationId: Schema.String }),
  execute: ({ userId, taskId }) =>
    Database.use((db) =>
      db
        .select({ id: task.id, organizationId: task.organizationId })
        .from(task)
        .where(reachableTask(userId, taskId)),
    ),
});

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

const findPicture = SqlSchema.findOneOption({
  Request: PictureAskSchema,
  Result: PictureSchema,
  execute: (ask) => Database.use((db) => pictureQuery(db, ask)),
});

const lockPicture = SqlSchema.findOneOption({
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

const PageAskSchema = Schema.Struct({ userId: Schema.String, pageId: Schema.String });

const findPage = SqlSchema.findOneOption({
  Request: PageAskSchema,
  Result: Schema.Struct({
    workspaceId: Schema.String,
    taskId: Schema.NullOr(Schema.String),
    agentId: Schema.NullOr(Schema.String),
  }),
  execute: ({ userId, pageId }) =>
    Database.use((db) =>
      db
        .select({
          workspaceId: taskPageVersion.workspaceId,
          taskId: taskPageVersion.taskId,
          agentId: taskPageVersion.agentId,
        })
        .from(taskPageVersion)
        .where(and(eq(taskPageVersion.pageId, pageId), pageReadableBy(userId)))
        .orderBy(desc(taskPageVersion.version))
        .limit(1),
    ),
});

const lockTasklessPage = SqlSchema.findAll({
  Request: PageAskSchema,
  Result: Schema.Struct({ workspaceId: Schema.String }),
  execute: ({ userId, pageId }) =>
    Database.use((db) =>
      db
        .select({ workspaceId: taskPageVersion.workspaceId })
        .from(taskPageVersion)
        .where(
          and(
            eq(taskPageVersion.pageId, pageId),
            isNull(taskPageVersion.taskId),
            pageReadableBy(userId),
          ),
        )
        .orderBy(asc(taskPageVersion.version))
        .for("no key update"),
    ),
});

const findThreads = SqlSchema.findAll({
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

const findEntries = SqlSchema.findAll({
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

const StampRowSchema = Schema.Struct({
  id: Schema.String,
  revision: Schema.Number,
  status: Schema.String,
  updatedAt: InstantColumnSchema,
});

const STAMP_COLUMNS = {
  id: descriptionCommentThread.id,
  revision: descriptionCommentThread.revision,
  status: descriptionCommentThread.status,
  updatedAt: descriptionCommentThread.updatedAt,
};

function stampOf(row: typeof StampRowSchema.Type): DescriptionCommentStamp {
  return { ...row, updatedAt: row.updatedAt.getTime() };
}

const findStamps = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    taskId: Schema.String,
    subject: SubjectSchema,
  }),
  Result: StampRowSchema,
  execute: ({ userId, taskId, subject }) =>
    Database.use((db) =>
      db
        .select(STAMP_COLUMNS)
        .from(descriptionCommentThread)
        .innerJoin(task, eq(task.id, descriptionCommentThread.taskId))
        .where(
          and(
            eq(descriptionCommentThread.taskId, taskId),
            ...onSubject(subject),
            taskReachableBy(userId),
          ),
        ),
    ),
});

const findHomeStamps = SqlSchema.findAll({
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

const countThreads = SqlSchema.findOne({
  Request: Schema.Struct({ home: ThreadHomeSchema, subject: Schema.optional(SubjectSchema) }),
  Result: Schema.Struct({ count: Schema.Number }),
  execute: ({ home, subject }) =>
    Database.use((db) =>
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(descriptionCommentThread)
        .where(and(onHome(home), ...(subject === undefined ? [] : onSubject(subject)))),
    ),
});

const findMediaCommentCounts = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, taskId: Schema.String }),
  Result: Schema.Struct({
    mediaId: Schema.String,
    open: Schema.Number,
    total: Schema.Number,
    unread: Schema.Number,
  }),
  execute: ({ userId, taskId }) =>
    Database.use((db) =>
      db
        .select({
          mediaId: sql<string>`${descriptionCommentThread.mediaId}`,
          open: sql<number>`count(*) filter (where ${descriptionCommentThread.status} = ${DESCRIPTION_COMMENT_STATUS.OPEN})::int`,
          total: sql<number>`count(*)::int`,
          unread: sql<number>`count(*) filter (where ${openUnreadFor(userId)})::int`,
        })
        .from(descriptionCommentThread)
        .leftJoin(commentThreadRead, readerMarkOn(userId))
        .where(
          and(
            eq(descriptionCommentThread.taskId, taskId),
            isNotNull(descriptionCommentThread.mediaId),
          ),
        )
        .groupBy(descriptionCommentThread.mediaId),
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

function tasklessPageReadableBy(userId: string): SQL {
  const readable = exists(
    queryBuilder
      .select({ one: taskPageVersion.id })
      .from(taskPageVersion)
      .where(
        and(
          eq(taskPageVersion.pageId, descriptionCommentThread.pageId),
          eq(taskPageVersion.workspaceId, descriptionCommentThread.workspaceId),
          isNull(taskPageVersion.taskId),
          pageReadableBy(userId),
        ),
      ),
  );

  return sql`(${isNull(descriptionCommentThread.taskId)} and ${readable})`;
}

const findPageCommentCounts = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    pageIds: Schema.Array(Schema.String),
    workspaceId: Schema.optional(Schema.String),
  }),
  Result: Schema.Struct({
    pageId: Schema.String,
    open: Schema.Number,
    total: Schema.Number,
    unread: Schema.Number,
  }),
  execute: ({ userId, pageIds, workspaceId }) =>
    Database.use((db) =>
      db
        .select({
          pageId: sql<string>`${descriptionCommentThread.pageId}`,
          open: sql<number>`count(*) filter (where ${descriptionCommentThread.status} = ${DESCRIPTION_COMMENT_STATUS.OPEN})::int`,
          total: sql<number>`count(*)::int`,
          unread: sql<number>`count(*) filter (where ${openUnreadFor(userId)})::int`,
        })
        .from(descriptionCommentThread)
        .leftJoin(commentThreadRead, readerMarkOn(userId))
        .leftJoin(task, eq(task.id, descriptionCommentThread.taskId))
        .where(
          and(
            inArray(descriptionCommentThread.pageId, [...pageIds]),
            isNull(descriptionCommentThread.mediaId),
            sql`((${isNotNull(descriptionCommentThread.taskId)} and ${taskReachableBy(userId)}) or ${tasklessPageReadableBy(userId)})`,
            workspaceId === undefined
              ? undefined
              : eq(descriptionCommentThread.workspaceId, workspaceId),
          ),
        )
        .groupBy(descriptionCommentThread.pageId),
    ),
});

const findThreadHome = SqlSchema.findOneOption({
  Request: Schema.Struct({ threadId: Schema.String }),
  Result: Schema.Struct({
    workspaceId: Schema.String,
    taskId: Schema.NullOr(Schema.String),
    attachmentId: Schema.NullOr(Schema.String),
    pageId: Schema.NullOr(Schema.String),
  }),
  execute: ({ threadId }) =>
    Database.use((db) =>
      db
        .select({
          workspaceId: descriptionCommentThread.workspaceId,
          taskId: descriptionCommentThread.taskId,
          attachmentId: descriptionCommentThread.attachmentId,
          pageId: descriptionCommentThread.pageId,
        })
        .from(descriptionCommentThread)
        .where(eq(descriptionCommentThread.id, threadId)),
    ),
});

const findPageVersion = SqlSchema.findOneOption({
  Request: Schema.Struct({
    taskId: Schema.NullOr(Schema.String),
    pageId: Schema.String,
    version: Schema.Number,
  }),
  Result: Schema.Struct({ title: Schema.String }),
  execute: ({ taskId, pageId, version }) =>
    Database.use((db) =>
      db
        .select({ title: taskPageVersion.title })
        .from(taskPageVersion)
        .where(
          and(
            taskId === null ? isNull(taskPageVersion.taskId) : eq(taskPageVersion.taskId, taskId),
            eq(taskPageVersion.pageId, pageId),
            eq(taskPageVersion.version, version),
          ),
        ),
    ),
});

const findThreadOpener = SqlSchema.findOneOption({
  Request: Schema.Struct({ threadId: Schema.String }),
  Result: Schema.Struct({
    taskId: Schema.NullOr(Schema.String),
    attachmentId: Schema.NullOr(Schema.String),
    pageId: Schema.NullOr(Schema.String),
    clientKey: Schema.NullOr(Schema.String),
    actor: descriptionCommentActorSchema,
    userId: Schema.NullOr(Schema.String),
    agentId: Schema.NullOr(Schema.String),
  }),
  execute: ({ threadId }) =>
    Database.use((db) =>
      db
        .select({
          taskId: descriptionCommentThread.taskId,
          attachmentId: descriptionCommentThread.attachmentId,
          pageId: descriptionCommentThread.pageId,
          clientKey: descriptionComment.clientKey,
          actor: descriptionComment.actor,
          userId: descriptionComment.userId,
          agentId: descriptionComment.agentId,
        })
        .from(descriptionCommentThread)
        .innerJoin(descriptionComment, eq(descriptionComment.threadId, descriptionCommentThread.id))
        .where(eq(descriptionCommentThread.id, threadId))
        .orderBy(asc(descriptionComment.seq))
        .limit(1),
    ),
});

const KeyAskSchema = Schema.Struct({
  workspaceId: Schema.String,
  clientKey: Schema.String,
});

type KeyAsk = typeof KeyAskSchema.Type;

function keyedIn({ workspaceId, clientKey }: KeyAsk): SQL | undefined {
  return and(
    eq(descriptionComment.clientKey, clientKey),
    eq(descriptionComment.workspaceId, workspaceId),
  );
}

const findKeyedThread = SqlSchema.findOneOption({
  Request: KeyAskSchema,
  Result: Schema.Struct({ threadId: Schema.String }),
  execute: (ask) =>
    Database.use((db) =>
      db
        .select({ threadId: descriptionComment.threadId })
        .from(descriptionComment)
        .where(keyedIn(ask))
        .limit(1),
    ),
});

const findKeyedEntry = SqlSchema.findOneOption({
  Request: KeyAskSchema,
  Result: Schema.Struct({
    threadId: Schema.String,
    kind: Schema.String,
    askedActor: Schema.NullOr(descriptionCommentActorSchema),
    askedAgentId: Schema.NullOr(Schema.String),
  }),
  execute: (ask) =>
    Database.use((db) =>
      db
        .select({
          threadId: descriptionComment.threadId,
          kind: descriptionComment.kind,
          askedActor: descriptionComment.askedActor,
          askedAgentId: descriptionComment.askedAgentId,
        })
        .from(descriptionComment)
        .where(keyedIn(ask))
        .limit(1),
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

const findCarriedFiles = SqlSchema.findAll({
  Request: Schema.Struct({ entryId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String, byteCount: Schema.Number }),
  execute: ({ entryId }) =>
    Database.use((db) =>
      db
        .select({ id: attachment.id, byteCount: attachment.byteCount })
        .from(attachment)
        .where(eq(attachment.descriptionCommentId, entryId))
        .orderBy(asc(attachment.position)),
    ),
});

const findCommentFile = SqlSchema.findOneOption({
  Request: Schema.Struct({
    userId: Schema.String,
    taskId: Schema.String,
    attachmentId: Schema.String,
  }),
  Result: Schema.Struct({
    contentType: Schema.Literals(Object.values(AGENT_ATTACHMENT_TYPE)),
    ...attachmentBodyFields,
  }),
  execute: ({ userId, taskId, attachmentId }) =>
    Database.use((db) =>
      db
        .select({
          contentType: attachment.contentType,
          blobKey: attachment.blobKey,
        })
        .from(attachment)
        .innerJoin(task, eq(task.id, attachment.taskId))
        .where(
          and(
            eq(attachment.taskId, taskId),
            eq(attachment.id, attachmentId),
            isNotNull(attachment.descriptionCommentId),
            taskReachableBy(userId),
          ),
        ),
    ),
});

const findCommentFileThread = SqlSchema.findOneOption({
  Request: Schema.Struct({ fileId: Schema.String }),
  Result: Schema.Struct({
    threadId: Schema.String,
    contentType: Schema.Literals(Object.values(AGENT_ATTACHMENT_TYPE)),
    ...attachmentBodyFields,
  }),
  execute: ({ fileId }) =>
    Database.use((db) =>
      db
        .select({
          threadId: descriptionComment.threadId,
          contentType: attachment.contentType,
          blobKey: attachment.blobKey,
        })
        .from(attachment)
        .innerJoin(descriptionComment, eq(descriptionComment.id, attachment.descriptionCommentId))
        .where(eq(attachment.id, fileId)),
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

function threadOf(
  row: ThreadRow,
  entries: readonly EntryRow[],
  files: readonly FileRow[] = [],
): DescriptionCommentThread {
  const anchor =
    row.anchorFrom === null || row.anchorTo === null
      ? undefined
      : { anchor: { from: row.anchorFrom, to: row.anchorTo } };

  const element = row.pageElement === null ? undefined : { element: row.pageElement };

  const page =
    row.pageId === null || row.pageVersion === null
      ? undefined
      : { page: { id: row.pageId, version: row.pageVersion, ...element } };

  const media =
    row.mediaId === null
      ? undefined
      : {
          media: {
            id: row.mediaId,
            ...(row.mediaRegion === null ? undefined : { region: row.mediaRegion }),
            ...(row.mediaTimestampMs === null ? undefined : { timestampMs: row.mediaTimestampMs }),
          },
        };

  return {
    id: row.id,
    scope: row.scope,
    quote: row.quote,
    ...anchor,
    ...page,
    ...media,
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

function readerOf(writer: DescriptionCommentWriterRef): { readonly readerId?: string } {
  return writer.actor === DESCRIPTION_COMMENT_ACTOR.MEMBER ? { readerId: writer.userId } : {};
}

function threadsOf(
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

function writerColumns(writer: DescriptionCommentWriterRef) {
  return {
    actor: writer.actor,
    userId: writer.userId,
    agentId: writer.actor === DESCRIPTION_COMMENT_ACTOR.AGENT ? writer.agentId : null,
  };
}

interface CommentPlace {
  readonly home: ThreadHome;
  readonly taskId: string | null;
  readonly workspaceId: string;
}

interface EntryPlace extends CommentPlace {
  readonly threadId: string;
}

function keyAskOf(place: CommentPlace, clientKey: string): KeyAsk {
  return { workspaceId: place.workspaceId, clientKey };
}

export type StoredCommentFile = StoredNamedFile<AgentAttachment["mediaType"]>;

export type StoredDescriptionCommentStart = WithStoredFiles<
  DescriptionCommentStart,
  AgentAttachment["mediaType"]
>;

export type StoredDescriptionCommentMediaStart = WithStoredFiles<
  DescriptionCommentMediaStart,
  AgentAttachment["mediaType"]
>;

export type StoredDescriptionCommentPageStart = WithStoredFiles<
  DescriptionCommentPageStart,
  AgentAttachment["mediaType"]
>;

export type StoredDescriptionCommentAction = WithStoredFiles<
  DescriptionCommentActionRequest | DescriptionCommentAskRequest,
  AgentAttachment["mediaType"]
>;

function fileRowsOf(
  place: EntryPlace,
  entryId: string,
  userId: string,
  files: readonly StoredCommentFile[],
  now: Date,
  first = 0,
): (typeof attachment.$inferInsert)[] {
  return files.map((file, index) => ({
    ...storedAttachmentColumns(file.stored),
    organizationId: place.workspaceId,
    userId,
    taskId: place.taskId,
    descriptionCommentId: entryId,
    name: file.name,
    position: first + index,
    contentType: file.mediaType,
    createdAt: now,
  }));
}

function writeEntry(
  place: EntryPlace,
  writer: DescriptionCommentWriterRef,
  entry: {
    readonly kind: DescriptionCommentEntryKind;
    readonly words?: string;
    readonly clientKey?: string;
    readonly asked?: DescriptionCommentAsked;
    readonly files?: readonly StoredCommentFile[];
  },
  now: Date,
): TaskStoreEffect<string> {
  return Effect.gen(function* () {
    const { taskId, workspaceId, threadId } = place;
    const id = randomUUID();
    const files = fileRowsOf(place, id, writer.userId, entry.files ?? [], now);
    const { revision: seq, txid } = yield* movedOn(threadId, now);
    yield* Database.use((db) =>
      db.insert(descriptionComment).values({
        id,
        threadId,
        workspaceId,
        taskId,
        seq,
        kind: entry.kind,
        ...writerColumns(writer),
        words: entry.words ?? null,
        askedActor: entry.asked?.actor ?? null,
        askedAgentId: entry.asked?.agentId ?? null,
        clientKey: entry.clientKey ?? null,
        createdAt: now,
      }),
    );

    if (files.length > 0) yield* Database.use((db) => db.insert(attachment).values(files));

    if (writer.actor === DESCRIPTION_COMMENT_ACTOR.MEMBER) {
      yield* commentThreadWritten(writer.userId, threadId, now);
    }

    return txid;
  });
}

function filesEdited(
  place: EntryPlace,
  entryId: string,
  userId: string,
  edit: {
    readonly keep?: readonly string[];
    readonly attachments?: readonly StoredCommentFile[];
  },
  now: Date,
): TaskStoreEffect<DescriptionCommentRefusal | undefined> {
  return Effect.gen(function* () {
    if (edit.keep === undefined && edit.attachments === undefined) return undefined;
    const carried = yield* findCarriedFiles({ entryId });

    const kept =
      edit.keep === undefined
        ? carried
        : [...new Set(edit.keep)].flatMap((id) => carried.filter((file) => file.id === id));

    const named = new Set(kept.map((file) => file.id));

    const added = fileRowsOf(place, entryId, userId, edit.attachments ?? [], now, kept.length);

    const bytes = [...kept, ...added].reduce((sum, file) => sum + file.byteCount, 0);

    if (
      kept.length + added.length > AGENT_BOUNDS.MAX_ATTACHMENTS ||
      bytes > AGENT_BOUNDS.MAX_ATTACHMENTS_BYTES
    ) {
      return DESCRIPTION_COMMENT_REFUSAL.TOO_MANY_FILES;
    }

    const gone = carried.filter((file) => !named.has(file.id)).map((file) => file.id);

    if (gone.length > 0) {
      yield* deletingAttachments(
        Database.use((db) => db.delete(attachment).where(inArray(attachment.id, gone))),
      );
    }

    yield* Effect.forEach(kept, (file, position) =>
      Database.use((db) =>
        db.update(attachment).set({ position }).where(eq(attachment.id, file.id)),
      ),
    );

    if (added.length > 0) yield* Database.use((db) => db.insert(attachment).values(added));

    return undefined;
  });
}

function movedOn(
  threadId: string,
  now: Date,
  set: Partial<typeof descriptionCommentThread.$inferInsert> = {},
): TaskStoreEffect<{ readonly revision: number; readonly txid: string }> {
  return Effect.flatMap(
    Database.use((db) =>
      db
        .update(descriptionCommentThread)
        .set({ ...set, revision: sql`${descriptionCommentThread.revision} + 1`, updatedAt: now })
        .where(eq(descriptionCommentThread.id, threadId))
        .returning({ revision: descriptionCommentThread.revision, txid: CURRENT_TXID }),
    ),
    ([row]) =>
      row === undefined
        ? Effect.die(new Error("description comment thread vanished"))
        : Effect.succeed(row),
  );
}

function answered(
  writer: DescriptionCommentWriterRef,
  home: ThreadHome,
  threadId: string,
  txid?: string,
): TaskStoreEffect<DescriptionCommentOutcome> {
  return Effect.map(threadsOf(home, { ids: [threadId], ...readerOf(writer) }), ([thread]) =>
    thread === undefined
      ? { status: DESCRIPTION_COMMENT_OUTCOME.NO_THREAD }
      : {
          status: DESCRIPTION_COMMENT_OUTCOME.DONE,
          answer: { thread },
          ...(txid === undefined ? undefined : { txid }),
        },
  );
}

function answeredAgain(
  writer: DescriptionCommentWriterRef,
  home: ThreadHome,
  threadId: string,
): TaskStoreEffect<DescriptionCommentOutcome> {
  return Effect.map(answered(writer, home, threadId), (outcome) =>
    outcome.status === DESCRIPTION_COMMENT_OUTCOME.DONE ? { ...outcome, repeated: true } : outcome,
  );
}

function refused(refusal: DescriptionCommentRefusal): DescriptionCommentOutcome {
  return { status: DESCRIPTION_COMMENT_OUTCOME.DONE, answer: { refused: refusal } };
}

function writtenBy(
  row: Pick<EntryRow, "actor" | "userId" | "agentId">,
  writer: DescriptionCommentWriterRef,
): boolean {
  if (row.actor !== writer.actor) return false;

  if (writer.actor === DESCRIPTION_COMMENT_ACTOR.AGENT) return row.agentId === writer.agentId;

  return row.userId === writer.userId;
}

function mayDeleteThread(starter: EntryRow, writer: DescriptionCommentWriterRef): boolean {
  if (writtenBy(starter, writer)) return true;

  return (
    starter.actor !== DESCRIPTION_COMMENT_ACTOR.MEMBER &&
    writer.actor === DESCRIPTION_COMMENT_ACTOR.MEMBER
  );
}

export function readDescriptionCommentThreads(
  userId: string,
  taskId: string,
  subject?: DescriptionCommentSubject,
): TaskStoreEffect<Option.Option<readonly DescriptionCommentThread[]>> {
  return Effect.gen(function* () {
    const reached = yield* findReachableTask({ userId, taskId });

    if (Option.isNone(reached)) return Option.none();

    return Option.some(
      yield* threadsOf({ taskId }, { subject: subjectFilterOf(subject), readerId: userId }),
    );
  });
}

export function readTaskMediaCommentCounts(
  userId: string,
  taskId: string,
): TaskStoreEffect<Option.Option<Readonly<Record<string, DescriptionCommentMediaCount>>>> {
  return Effect.gen(function* () {
    const reached = yield* findReachableTask({ userId, taskId });

    if (Option.isNone(reached)) return Option.none();
    const rows = yield* findMediaCommentCounts({ userId, taskId });
    const counts: Record<string, DescriptionCommentMediaCount> = {};

    for (const row of rows) {
      counts[row.mediaId] = { open: row.open, total: row.total, unread: row.unread };
    }

    return Option.some(counts);
  });
}

export function readDescriptionCommentThread(
  userId: string,
  taskId: string,
  threadId: string,
): TaskStoreEffect<Option.Option<DescriptionCommentThread>> {
  return Effect.gen(function* () {
    const reached = yield* findReachableTask({ userId, taskId });

    if (Option.isNone(reached)) return Option.none();
    const [thread] = yield* threadsOf({ taskId }, { ids: [threadId], readerId: userId });

    return Option.fromNullishOr(thread);
  });
}

export function descriptionCommentStamps(
  userId: string,
  taskId: string,
  subject?: DescriptionCommentSubject,
): TaskStoreEffect<readonly DescriptionCommentStamp[]> {
  return Effect.map(findStamps({ userId, taskId, subject: subjectFilterOf(subject) }), (rows) =>
    rows.map(stampOf),
  );
}

type ThreadPlace = Pick<
  typeof descriptionCommentThread.$inferInsert,
  | "scope"
  | "quote"
  | "anchorFrom"
  | "anchorTo"
  | "section"
  | "pageId"
  | "pageVersion"
  | "pageElement"
  | "mediaId"
  | "mediaRegion"
  | "mediaTimestampMs"
>;

function placedOnDescription(
  text: string,
  request: Omit<DescriptionCommentStartRequest, "attachments">,
): ThreadPlace | DescriptionCommentOutcome {
  const anchor = spanWithin(request.anchor, request.text.length)
    ? textChange(request.text, text)(request.anchor)
    : undefined;

  if (anchor === undefined) return refused(DESCRIPTION_COMMENT_REFUSAL.NO_WORDS);

  return {
    scope: request.scope,
    quote: request.quote,
    anchorFrom: anchor.from,
    anchorTo: anchor.to,
    section: sectionAt(text, anchor.from),
  };
}

function placedOnPage(
  taskId: string | null,
  request: Omit<DescriptionCommentPageStart, "attachments">,
): TaskStoreEffect<ThreadPlace | DescriptionCommentOutcome> {
  return Effect.map(
    findPageVersion({ taskId, pageId: request.page.id, version: request.page.version }),
    Option.match({
      onNone: () => ({ status: DESCRIPTION_COMMENT_OUTCOME.NO_PAGE }) as const,
      onSome: ({ title }) => {
        const on = { pageId: request.page.id, pageVersion: request.page.version };
        const { element } = request;

        if (element === undefined) {
          return { ...on, scope: DESCRIPTION_COMMENT_SCOPE.PAGE, quote: title, section: "" };
        }

        return {
          ...on,
          scope:
            element.words === true
              ? DESCRIPTION_COMMENT_SCOPE.WORDS
              : DESCRIPTION_COMMENT_SCOPE.ELEMENT,
          quote: element.quote,
          section: element.section,
          pageElement: element.path,
        };
      },
    }),
  );
}

function placedOnMedia(request: Omit<DescriptionCommentMediaStart, "attachments">): ThreadPlace {
  return {
    scope: DESCRIPTION_COMMENT_SCOPE.MEDIA,
    quote: request.quote ?? "",
    section: "",
    mediaId: request.media.id,
    mediaRegion: request.media.region ?? null,
    mediaTimestampMs: request.media.timestampMs ?? null,
  };
}

interface HeldHome {
  readonly taskId: string | null;
  readonly attachmentId: string | null;
  readonly pageId: string | null;
}

function homedOn(held: HeldHome, home: ThreadHome): boolean {
  if ("taskId" in home) return held.taskId === home.taskId;

  if ("attachmentId" in home) return held.attachmentId === home.attachmentId;

  if ("attachmentIds" in home)
    return held.attachmentId !== null && home.attachmentIds.includes(held.attachmentId);

  return held.taskId === null && held.pageId === home.pageId;
}

function threadStarted(
  place: CommentPlace,
  writer: DescriptionCommentWriterRef,
  request: Pick<StoredDescriptionCommentStart, "id" | "clientKey" | "words" | "attachments">,
  on: {
    readonly subject?: SubjectFilter;
    readonly attachmentId: string | null;
    readonly placing: TaskStoreEffect<ThreadPlace | DescriptionCommentOutcome>;
  },
): TaskStoreEffect<DescriptionCommentOutcome> {
  return Effect.gen(function* () {
    const keyed = yield* findKeyedThread(keyAskOf(place, request.clientKey));
    const threadId = Option.isSome(keyed) ? keyed.value.threadId : request.id;

    if (threadId !== undefined) {
      const held = yield* findThreadOpener({ threadId });

      if (Option.isSome(held)) {
        const own =
          homedOn(held.value, place.home) &&
          writtenBy(held.value, writer) &&
          (Option.isNone(keyed) || held.value.clientKey === request.clientKey) &&
          (request.id === undefined || request.id === threadId);

        return own
          ? yield* answeredAgain(writer, place.home, threadId)
          : ({ status: DESCRIPTION_COMMENT_OUTCOME.ID_TAKEN } as const);
      }
    }

    const { count } = yield* countThreads({
      home: place.home,
      ...(on.subject === undefined ? undefined : { subject: on.subject }),
    }).pipe(Effect.catchTag("NoSuchElementError", Effect.die));

    if (count >= DESCRIPTION_COMMENT_BOUNDS.MAX_THREADS_PER_DESCRIPTION) {
      return refused(DESCRIPTION_COMMENT_REFUSAL.TOO_MANY);
    }

    const placed = yield* on.placing;

    if ("status" in placed) return placed;
    const id = request.id ?? randomUUID();
    const now = yield* DateTime.nowAsDate;

    const made = yield* Database.use((db) =>
      db
        .insert(descriptionCommentThread)
        .values({
          ...placed,
          id,
          workspaceId: place.workspaceId,
          taskId: place.taskId,
          attachmentId: on.attachmentId,
          status: DESCRIPTION_COMMENT_STATUS.OPEN,
          revision: 0,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing({ target: descriptionCommentThread.id })
        .returning({ id: descriptionCommentThread.id }),
    );

    if (made.length === 0) return { status: DESCRIPTION_COMMENT_OUTCOME.ID_TAKEN } as const;

    const first = {
      kind: DESCRIPTION_COMMENT_ENTRY.COMMENT,
      words: request.words,
      clientKey: request.clientKey,
      ...(request.attachments === undefined ? undefined : { files: request.attachments }),
    };

    const txid = yield* writeEntry({ ...place, threadId: id }, writer, first, now);

    return yield* answered(writer, place.home, id, txid);
  });
}

function pictureOnTask(
  userId: string,
  mediaId: string,
  taskId: string,
): TaskStoreEffect<string | null> {
  if (!isUuid(mediaId)) return Effect.succeed(null);

  return Effect.map(findPicture({ userId, attachmentId: mediaId }), (picture) =>
    Option.isSome(picture) && picture.value.taskId === taskId ? picture.value.id : null,
  );
}

export function startDescriptionCommentThread(
  writer: DescriptionCommentWriterRef,
  taskId: string,
  request: StoredDescriptionCommentStart,
): TaskStoreEffect<DescriptionCommentOutcome> {
  return inTransaction(
    Effect.gen(function* () {
      const locked = yield* lockOpenDescriptionText({ userId: writer.userId, taskId });

      if (Option.isNone(locked)) return { status: DESCRIPTION_COMMENT_OUTCOME.NO_TASK } as const;
      const { text, organizationId: workspaceId } = locked.value;
      const place = { home: { taskId }, taskId, workspaceId };

      if ("page" in request) {
        return yield* threadStarted(place, writer, request, {
          subject: { pageId: request.page.id, mediaId: null },
          attachmentId: null,
          placing: placedOnPage(taskId, request),
        });
      }

      if ("media" in request) {
        return yield* threadStarted(place, writer, request, {
          subject: { pageId: null, mediaId: request.media.id },
          attachmentId: yield* pictureOnTask(writer.userId, request.media.id, taskId),
          placing: Effect.succeed(placedOnMedia(request)),
        });
      }

      return yield* threadStarted(place, writer, request, {
        subject: { pageId: null, mediaId: null },
        attachmentId: null,
        placing: Effect.succeed(placedOnDescription(text, request)),
      });
    }),
  );
}

function pictureReached(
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

function entryIn(
  thread: DescriptionCommentThread,
  entries: readonly EntryRow[],
  id: string,
): EntryRow | undefined {
  return entries.find((entry) => entry.threadId === thread.id && entry.id === id);
}

function replied(
  place: EntryPlace,
  thread: DescriptionCommentThread,
  writer: DescriptionCommentWriterRef,
  reply: {
    readonly words: string;
    readonly clientKey?: string;
    readonly attachments?: readonly StoredCommentFile[];
  },
  now: Date,
): TaskStoreEffect<DescriptionCommentOutcome> {
  return Effect.gen(function* () {
    if (reply.clientKey !== undefined) {
      const taken = yield* findKeyedThread(keyAskOf(place, reply.clientKey));

      if (Option.isSome(taken) && taken.value.threadId !== thread.id) {
        return refused(DESCRIPTION_COMMENT_REFUSAL.KEY_TAKEN);
      }

      if (Option.isSome(taken)) return yield* answeredAgain(writer, place.home, thread.id);
    }

    const comments = thread.entries.filter(
      (entry) => entry.kind === DESCRIPTION_COMMENT_ENTRY.COMMENT,
    );

    if (comments.length >= DESCRIPTION_COMMENT_BOUNDS.MAX_ENTRIES_PER_THREAD) {
      return refused(DESCRIPTION_COMMENT_REFUSAL.TOO_MANY);
    }

    const entry = {
      kind: DESCRIPTION_COMMENT_ENTRY.COMMENT,
      words: reply.words,
      ...(reply.clientKey === undefined ? undefined : { clientKey: reply.clientKey }),
      ...(reply.attachments === undefined ? undefined : { files: reply.attachments }),
    };

    const txid = yield* writeEntry(place, writer, entry, now);

    return yield* answered(writer, place.home, thread.id, txid);
  });
}

function askedOf(
  place: EntryPlace,
  thread: DescriptionCommentThread,
  writer: DescriptionCommentWriterRef,
  ask: { readonly clientKey: string; readonly to: DescriptionCommentAsked },
  now: Date,
): TaskStoreEffect<DescriptionCommentOutcome> {
  return Effect.gen(function* () {
    const taken = yield* findKeyedEntry(keyAskOf(place, ask.clientKey));

    if (Option.isSome(taken)) {
      const { threadId, kind, askedActor, askedAgentId } = taken.value;

      const same =
        threadId === thread.id &&
        kind === DESCRIPTION_COMMENT_ENTRY.ASKED &&
        askedActor === ask.to.actor &&
        askedAgentId === (ask.to.agentId ?? null);

      return same
        ? yield* answered(writer, place.home, thread.id)
        : refused(DESCRIPTION_COMMENT_REFUSAL.KEY_TAKEN);
    }

    const entry = {
      kind: DESCRIPTION_COMMENT_ENTRY.ASKED,
      asked: ask.to,
      clientKey: ask.clientKey,
    };

    const txid = yield* writeEntry(place, writer, entry, now);

    return yield* answered(writer, place.home, thread.id, txid);
  });
}

function deletedThread(threadId: string): TaskStoreEffect<DescriptionCommentOutcome> {
  return Effect.map(
    deletingAttachments(
      Database.use((db) =>
        db
          .delete(descriptionCommentThread)
          .where(eq(descriptionCommentThread.id, threadId))
          .returning({ txid: CURRENT_TXID }),
      ),
    ),
    ([row]) => ({
      status: DESCRIPTION_COMMENT_OUTCOME.DONE,
      answer: { deleted: threadId },
      ...(row === undefined ? undefined : { txid: row.txid }),
    }),
  );
}

function settled(
  place: EntryPlace,
  thread: DescriptionCommentThread,
  writer: DescriptionCommentWriterRef,
  status: typeof DESCRIPTION_COMMENT_STATUS.OPEN | typeof DESCRIPTION_COMMENT_STATUS.RESOLVED,
  now: Date,
): TaskStoreEffect<DescriptionCommentOutcome> {
  return Effect.gen(function* () {
    if (thread.status === status) return yield* answered(writer, place.home, thread.id);
    const { txid } = yield* movedOn(thread.id, now, { status });

    const lines = thread.entries.filter(
      (entry) => entry.kind !== DESCRIPTION_COMMENT_ENTRY.COMMENT,
    );

    if (lines.length < DESCRIPTION_COMMENT_BOUNDS.MAX_ENTRIES_PER_THREAD) {
      const kind =
        status === DESCRIPTION_COMMENT_STATUS.RESOLVED
          ? DESCRIPTION_COMMENT_ENTRY.RESOLVED
          : DESCRIPTION_COMMENT_ENTRY.REOPENED;

      yield* writeEntry(place, writer, { kind }, now);
    }

    return yield* answered(writer, place.home, thread.id, txid);
  });
}

const LAST_REPLACED = sql<Date | null>`(select max(${descriptionCommentVersion.replacedAt}) from ${descriptionCommentVersion} where ${descriptionCommentVersion.commentId} = ${descriptionComment}.${sql.identifier(descriptionComment.id.name)})`;

function commentVersionKept(entry: EntryRow, words: string, now: Date): TaskStoreEffect<void> {
  if (entry.words === null || entry.words === words) return Effect.void;
  const previous = entry.words;

  return Effect.asVoid(
    Database.use((db) =>
      db.insert(descriptionCommentVersion).select(
        db
          .select({
            commentId: descriptionComment.id,
            words: sql<string>`${previous}::text`.as("words"),
            writtenAt:
              sql<Date>`coalesce(${LAST_REPLACED}, ${descriptionComment.editedAt}, ${descriptionComment.createdAt})`.as(
                "written_at",
              ),
            replacedAt: sql<Date>`${now.toISOString()}::timestamptz`.as("replaced_at"),
          })
          .from(descriptionComment)
          .where(eq(descriptionComment.id, entry.id)),
      ),
    ),
  );
}

function actedOn(
  place: EntryPlace,
  writer: DescriptionCommentWriterRef,
  request: StoredDescriptionCommentAction,
  subject?: SubjectFilter,
): TaskStoreEffect<DescriptionCommentOutcome> {
  return Effect.gen(function* () {
    const { home, threadId } = place;

    const [row] = yield* findThreads({
      home,
      ids: [threadId],
      ...(subject === undefined ? undefined : { subject }),
    });

    if (row === undefined) return { status: DESCRIPTION_COMMENT_OUTCOME.NO_THREAD } as const;
    const entries = yield* findEntries({ threadIds: [threadId] });
    const thread = threadOf(row, entries);
    const now = yield* DateTime.nowAsDate;

    switch (request.action) {
      case DESCRIPTION_COMMENT_ACTION.REPLY:
        return yield* replied(place, thread, writer, request, now);
      case DESCRIPTION_COMMENT_ACTION.RESOLVE:
        return yield* settled(place, thread, writer, DESCRIPTION_COMMENT_STATUS.RESOLVED, now);
      case DESCRIPTION_COMMENT_ACTION.REOPEN:
        return yield* settled(place, thread, writer, DESCRIPTION_COMMENT_STATUS.OPEN, now);
      case DESCRIPTION_COMMENT_ACTION.DELETE_THREAD: {
        const starter = entries.find((each) => each.kind === DESCRIPTION_COMMENT_ENTRY.COMMENT);

        if (starter !== undefined && !mayDeleteThread(starter, writer)) {
          return refused(DESCRIPTION_COMMENT_REFUSAL.NOT_YOURS);
        }

        return yield* deletedThread(threadId);
      }

      case DESCRIPTION_COMMENT_ACTION.ASK:
        return yield* askedOf(place, thread, writer, request, now);
      case DESCRIPTION_COMMENT_ACTION.EDIT:
      case DESCRIPTION_COMMENT_ACTION.DELETE: {
        const entry = entryIn(thread, entries, request.entry);

        if (entry === undefined || entry.kind !== DESCRIPTION_COMMENT_ENTRY.COMMENT) {
          return refused(DESCRIPTION_COMMENT_REFUSAL.NO_ENTRY);
        }

        if (!writtenBy(entry, writer)) return refused(DESCRIPTION_COMMENT_REFUSAL.NOT_YOURS);

        if (request.action === DESCRIPTION_COMMENT_ACTION.EDIT) {
          const tooMany = yield* filesEdited(place, entry.id, writer.userId, request, now);

          if (tooMany !== undefined) return refused(tooMany);
          yield* commentVersionKept(entry, request.words, now);
          yield* Database.use((db) =>
            db
              .update(descriptionComment)
              .set({ words: request.words, editedAt: now })
              .where(eq(descriptionComment.id, entry.id)),
          );
          const { txid } = yield* movedOn(threadId, now);

          return yield* answered(writer, home, threadId, txid);
        }

        const first = entries.find((each) => each.kind === DESCRIPTION_COMMENT_ENTRY.COMMENT);

        if (first?.id === entry.id) return yield* deletedThread(threadId);
        yield* deletingAttachments(
          Database.use((db) =>
            db.delete(descriptionComment).where(eq(descriptionComment.id, entry.id)),
          ),
        );
        const { txid } = yield* movedOn(threadId, now);

        return yield* answered(writer, home, threadId, txid);
      }
    }
  });
}

export function actOnDescriptionCommentThread(
  writer: DescriptionCommentWriterRef,
  taskId: string,
  threadId: string,
  request: StoredDescriptionCommentAction,
): TaskStoreEffect<DescriptionCommentOutcome> {
  return inTransaction(
    Effect.gen(function* () {
      const locked = yield* lockOpenDescriptionText({ userId: writer.userId, taskId });

      if (Option.isNone(locked)) return { status: DESCRIPTION_COMMENT_OUTCOME.NO_TASK } as const;
      const { organizationId: workspaceId } = locked.value;
      const place = { home: { taskId }, taskId, workspaceId, threadId };

      return yield* actedOn(place, writer, request);
    }),
  );
}

const REACH = {
  READ: "read",
  WRITE: "write",
} as const;

type Reach = (typeof REACH)[keyof typeof REACH];

function taskReached(
  userId: string,
  taskId: string,
  reach: Reach,
): TaskStoreEffect<Option.Option<string>> {
  if (reach === REACH.WRITE) {
    return Effect.map(
      lockOpenDescriptionText({ userId, taskId }),
      Option.map((row) => row.organizationId),
    );
  }

  return Effect.map(
    findReachableTask({ userId, taskId }),
    Option.map((row) => row.organizationId),
  );
}

interface PageReached {
  readonly home: ThreadHome;
  readonly taskId: string | null;
  readonly workspaceId: string;
}

function tasklessPageReached(
  userId: string,
  pageId: string,
  workspaceId: string,
  reach: Reach,
): TaskStoreEffect<Option.Option<PageReached>> {
  return Effect.gen(function* () {
    if (reach === REACH.WRITE && (yield* lockTasklessPage({ userId, pageId })).length === 0) {
      return Option.none();
    }

    return Option.some({ home: { pageId }, taskId: null, workspaceId });
  });
}

function pageReached(
  userId: string,
  pageId: string,
  reach: Reach,
  workspaceId: string | undefined,
): TaskStoreEffect<Option.Option<PageReached>> {
  return Effect.gen(function* () {
    const page = isUuid(pageId) ? yield* findPage({ userId, pageId }) : Option.none();

    if (Option.isNone(page)) return Option.none();
    const { taskId } = page.value;

    const reached =
      taskId === null
        ? yield* tasklessPageReached(userId, pageId, page.value.workspaceId, reach)
        : Option.map(yield* taskReached(userId, taskId, reach), (of) => ({
            home: { taskId },
            taskId,
            workspaceId: of,
          }));

    return Option.filter(
      reached,
      (each) => workspaceId === undefined || each.workspaceId === workspaceId,
    );
  });
}

function homeReached(
  userId: string,
  held: HeldHome & { readonly workspaceId: string },
  reach: Reach,
): TaskStoreEffect<Option.Option<ThreadHome>> {
  return Effect.gen(function* () {
    const { taskId, attachmentId, pageId } = held;

    if (taskId !== null) {
      const onTask = yield* taskReached(userId, taskId, reach);

      if (Option.isSome(onTask)) return Option.some({ taskId });
    }

    if (attachmentId !== null) {
      const picture =
        reach === REACH.WRITE
          ? yield* lockPicture({ userId, attachmentId })
          : yield* findPicture({ userId, attachmentId });

      return Option.map(pictureReached(picture, undefined), () => ({ attachmentId }));
    }

    if (taskId !== null || pageId === null) return Option.none();

    return Option.map(
      Option.filter(
        yield* pageReached(userId, pageId, reach, held.workspaceId),
        (reached) => "pageId" in reached.home,
      ),
      (reached) => reached.home,
    );
  });
}

function threadReached(
  userId: string,
  threadId: string,
  reach: Reach,
  workspaceId: string | undefined,
): TaskStoreEffect<Option.Option<EntryPlace>> {
  return Effect.gen(function* () {
    const found = yield* findThreadHome({ threadId });

    if (Option.isNone(found)) return Option.none();
    const { taskId } = found.value;
    const reached = yield* homeReached(userId, found.value, reach);

    return Option.flatMap(reached, (home) =>
      workspaceId === undefined || found.value.workspaceId === workspaceId
        ? Option.some({ home, taskId, workspaceId: found.value.workspaceId, threadId })
        : Option.none(),
    );
  });
}

export function actOnCommentThread(
  writer: DescriptionCommentWriterRef,
  threadId: string,
  request: StoredDescriptionCommentAction,
  workspaceId?: string,
): TaskStoreEffect<DescriptionCommentOutcome> {
  return inTransaction(
    Effect.gen(function* () {
      const place = isUuid(threadId)
        ? yield* threadReached(writer.userId, threadId, REACH.WRITE, workspaceId)
        : Option.none();

      if (Option.isNone(place)) return { status: DESCRIPTION_COMMENT_OUTCOME.NO_THREAD } as const;

      return yield* actedOn(place.value, writer, request);
    }),
  );
}

export function readCommentThread(
  userId: string,
  threadId: string,
  workspaceId?: string,
): TaskStoreEffect<Option.Option<DescriptionCommentThread>> {
  return Effect.gen(function* () {
    const place = isUuid(threadId)
      ? yield* threadReached(userId, threadId, REACH.READ, workspaceId)
      : Option.none();

    if (Option.isNone(place)) return Option.none();
    const [thread] = yield* threadsOf(place.value.home, { ids: [threadId], readerId: userId });

    return Option.fromNullishOr(thread);
  });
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

export function readCommentThreadFile(
  userId: string,
  fileId: string,
  workspaceId?: string,
): TaskStoreEffect<
  Option.Option<{
    readonly contentType: AgentAttachment["mediaType"];
    readonly body: AttachmentBody;
  }>
> {
  return Effect.gen(function* () {
    const file = isUuid(fileId) ? yield* findCommentFileThread({ fileId }) : Option.none();

    if (Option.isNone(file)) return Option.none();
    const { threadId, contentType, ...row } = file.value;
    const place = yield* threadReached(userId, threadId, REACH.READ, workspaceId);

    return Option.map(place, () => ({ contentType, body: attachmentBodyOf(row) }));
  });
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

function onPage(pageId: string): SubjectFilter {
  return { pageId, mediaId: null };
}

export function readPageCommentThreads(
  userId: string,
  pageId: string,
  workspaceId?: string,
): TaskStoreEffect<Option.Option<readonly DescriptionCommentThread[]>> {
  return Effect.gen(function* () {
    const reached = yield* pageReached(userId, pageId, REACH.READ, workspaceId);

    if (Option.isNone(reached)) return Option.none();

    return Option.some(
      yield* threadsOf(reached.value.home, { subject: onPage(pageId), readerId: userId }),
    );
  });
}

export function readPageCommentThread(
  userId: string,
  pageId: string,
  threadId: string,
  workspaceId?: string,
): TaskStoreEffect<Option.Option<DescriptionCommentThread>> {
  return Effect.gen(function* () {
    const reached = isUuid(threadId)
      ? yield* pageReached(userId, pageId, REACH.READ, workspaceId)
      : Option.none();

    if (Option.isNone(reached)) return Option.none();

    const [thread] = yield* threadsOf(reached.value.home, {
      ids: [threadId],
      subject: onPage(pageId),
      readerId: userId,
    });

    return Option.fromNullishOr(thread);
  });
}

export function pageCommentStamps(
  userId: string,
  pageId: string,
  workspaceId?: string,
): TaskStoreEffect<readonly DescriptionCommentStamp[]> {
  return Effect.gen(function* () {
    const reached = yield* pageReached(userId, pageId, REACH.READ, workspaceId);

    if (Option.isNone(reached)) return [];
    const rows = yield* findHomeStamps({ home: reached.value.home, subject: onPage(pageId) });

    return rows.map(stampOf);
  });
}

export function startPageCommentThread(
  writer: DescriptionCommentWriterRef,
  request: StoredDescriptionCommentPageStart,
  workspaceId?: string,
): TaskStoreEffect<DescriptionCommentOutcome> {
  return inTransaction(
    Effect.gen(function* () {
      const pageId = request.page.id;
      const reached = yield* pageReached(writer.userId, pageId, REACH.WRITE, workspaceId);

      if (Option.isNone(reached)) return { status: DESCRIPTION_COMMENT_OUTCOME.NO_PAGE } as const;

      return yield* threadStarted(reached.value, writer, request, {
        subject: onPage(pageId),
        attachmentId: null,
        placing: placedOnPage(reached.value.taskId, request),
      });
    }),
  );
}

export function actOnPageCommentThread(
  writer: DescriptionCommentWriterRef,
  pageId: string,
  threadId: string,
  request: StoredDescriptionCommentAction,
  workspaceId?: string,
): TaskStoreEffect<DescriptionCommentOutcome> {
  return inTransaction(
    Effect.gen(function* () {
      const reached = yield* pageReached(writer.userId, pageId, REACH.WRITE, workspaceId);

      if (Option.isNone(reached)) return { status: DESCRIPTION_COMMENT_OUTCOME.NO_PAGE } as const;

      if (!isUuid(threadId)) return { status: DESCRIPTION_COMMENT_OUTCOME.NO_THREAD } as const;

      return yield* actedOn({ ...reached.value, threadId }, writer, request, onPage(pageId));
    }),
  );
}

export function readPageCommentCounts(
  userId: string,
  pageIds: readonly string[],
  workspaceId?: string,
): TaskStoreEffect<Readonly<Record<string, DescriptionCommentMediaCount>>> {
  const asked = [...new Set(pageIds.filter(isUuid))];

  if (asked.length === 0) return Effect.succeed({});

  return Effect.map(
    findPageCommentCounts({
      userId,
      pageIds: asked,
      ...(workspaceId === undefined ? undefined : { workspaceId }),
    }),
    (rows) => {
      const counts: Record<string, DescriptionCommentMediaCount> = {};

      for (const row of rows) {
        counts[row.pageId] = { open: row.open, total: row.total, unread: row.unread };
      }

      return counts;
    },
  );
}

export function withdrawDescriptionCommentAsk(
  taskId: string,
  clientKey: string,
): TaskStoreEffect<void> {
  return inTransaction(
    Effect.gen(function* () {
      const removed = yield* Database.use((db) =>
        db
          .delete(descriptionComment)
          .where(
            and(
              eq(descriptionComment.taskId, taskId),
              eq(descriptionComment.clientKey, clientKey),
              eq(descriptionComment.kind, DESCRIPTION_COMMENT_ENTRY.ASKED),
            ),
          )
          .returning({ threadId: descriptionComment.threadId }),
      );

      const now = yield* DateTime.nowAsDate;

      for (const threadId of new Set(removed.map((row) => row.threadId))) {
        yield* movedOn(threadId, now);
      }
    }),
  );
}

export function withdrawCommentThreadAsk(
  threadId: string,
  clientKey: string,
): TaskStoreEffect<void> {
  return inTransaction(
    Effect.gen(function* () {
      const withdrawn = yield* Database.use((db) =>
        db
          .delete(descriptionComment)
          .where(
            and(
              eq(descriptionComment.threadId, threadId),
              eq(descriptionComment.clientKey, clientKey),
              eq(descriptionComment.kind, DESCRIPTION_COMMENT_ENTRY.ASKED),
            ),
          )
          .returning({ id: descriptionComment.id }),
      );

      if (withdrawn.length === 0) return;
      yield* movedOn(threadId, yield* DateTime.nowAsDate);
    }),
  );
}

export interface CommentThreadHome {
  readonly taskId: string | null;
  readonly workspaceId: string;
}

export function readCommentThreadHome(
  userId: string,
  threadId: string,
  workspaceId?: string,
): TaskStoreEffect<Option.Option<CommentThreadHome>> {
  return Effect.gen(function* () {
    const place = isUuid(threadId)
      ? yield* threadReached(userId, threadId, REACH.READ, workspaceId)
      : Option.none();

    return Option.map(place, ({ taskId, workspaceId: homedIn }) => ({
      taskId,
      workspaceId: homedIn,
    }));
  });
}

export interface CommentThreadHolder {
  readonly taskId: string | null;
  readonly agentId: string | null;
}

export function readCommentThreadHolder(
  userId: string,
  threadId: string,
): TaskStoreEffect<Option.Option<CommentThreadHolder>> {
  return Effect.gen(function* () {
    const place = isUuid(threadId)
      ? yield* threadReached(userId, threadId, REACH.READ, undefined)
      : Option.none();

    if (Option.isNone(place)) return Option.none();
    const { home, taskId } = place.value;

    if (taskId !== null) return Option.some({ taskId, agentId: null });

    if ("attachmentId" in home) return yield* readCommentPicture(userId, home.attachmentId);

    return "pageId" in home ? yield* findPage({ userId, pageId: home.pageId }) : Option.none();
  });
}

const MAX_COMMENT_VERSIONS_READ = 100;

const CommentVersionSchema = Schema.Struct({
  words: Schema.String,
  writtenAt: InstantColumnSchema,
  replacedAt: InstantColumnSchema,
});

export type CommentVersion = typeof CommentVersionSchema.Type;

const findCommentVersions = SqlSchema.findAll({
  Request: Schema.Struct({ threadId: Schema.String, entryId: Schema.String }),
  Result: CommentVersionSchema,
  execute: ({ threadId, entryId }) =>
    Database.use((db) =>
      db
        .select({
          words: descriptionCommentVersion.words,
          writtenAt: descriptionCommentVersion.writtenAt,
          replacedAt: descriptionCommentVersion.replacedAt,
        })
        .from(descriptionCommentVersion)
        .innerJoin(
          descriptionComment,
          eq(descriptionComment.id, descriptionCommentVersion.commentId),
        )
        .where(
          and(
            eq(descriptionCommentVersion.commentId, entryId),
            eq(descriptionComment.threadId, threadId),
          ),
        )
        .orderBy(desc(descriptionCommentVersion.replacedAt))
        .limit(MAX_COMMENT_VERSIONS_READ),
    ),
});

export function readCommentVersions(
  userId: string,
  threadId: string,
  entryId: string,
  workspaceId?: string,
): TaskStoreEffect<Option.Option<readonly CommentVersion[]>> {
  return Effect.gen(function* () {
    const home = yield* readCommentThreadHome(userId, threadId, workspaceId);

    if (Option.isNone(home) || !isUuid(entryId)) return Option.map(home, () => []);
    const versions = yield* findCommentVersions({ threadId, entryId });

    return Option.some(versions);
  });
}

export function markCommentThread(
  userId: string,
  threadId: string,
  mark: ReadMark,
  workspaceId?: string,
): TaskStoreEffect<Option.Option<CommentThreadReadMark>> {
  return inTransaction(
    Effect.gen(function* () {
      const home = yield* readCommentThreadHome(userId, threadId, workspaceId);

      if (Option.isNone(home)) return Option.none();
      const now = yield* DateTime.nowAsDate;

      return Option.some(yield* commentThreadMarked(userId, threadId, mark, now));
    }),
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

export function readDescriptionCommentFile(
  userId: string,
  taskId: string,
  attachmentId: string,
): TaskStoreEffect<
  Option.Option<{
    readonly contentType: AgentAttachment["mediaType"];
    readonly body: AttachmentBody;
  }>
> {
  return Effect.map(
    findCommentFile({ userId, taskId, attachmentId }),
    Option.map(({ contentType, ...row }) => ({ contentType, body: attachmentBodyOf(row) })),
  );
}

export interface ReportedAnchors {
  readonly text: string;
  readonly anchors: DescriptionCommentAnchors;
}

export function moveDescriptionCommentAnchors(
  taskId: string,
  before: string,
  after: string,
  reported?: ReportedAnchors,
): TaskStoreEffect<void> {
  return Effect.gen(function* () {
    const rows = yield* findThreads({
      home: { taskId },
      subject: { pageId: null, mediaId: null },
    });

    if (rows.length === 0) return;
    const change = textChange(before, after);
    const fromReport = reported === undefined ? undefined : textChange(reported.text, after);
    const carried = new Set(reported?.anchors.carried ?? []);
    const now = yield* DateTime.nowAsDate;

    for (const row of rows) {
      const was: CommentSpan | undefined =
        row.anchorFrom === null || row.anchorTo === null
          ? undefined
          : { from: row.anchorFrom, to: row.anchorTo };

      let moved: CommentSpan | undefined;

      if (reported !== undefined && fromReport !== undefined && carried.has(row.id)) {
        const report = reported.anchors.anchors.find((anchor) => anchor.thread === row.id);
        moved =
          report !== undefined && spanWithin(report, reported.text.length)
            ? fromReport(report)
            : undefined;
      } else if (was !== undefined) {
        moved = change(was);
      } else continue;
      const section = moved === undefined ? row.section : sectionAt(after, moved.from);

      if (moved?.from === was?.from && moved?.to === was?.to && section === row.section) continue;
      yield* movedOn(row.id, now, {
        anchorFrom: moved?.from ?? null,
        anchorTo: moved?.to ?? null,
        section,
      });
    }
  });
}

function inTransaction<A>(write: TaskStoreEffect<A>): TaskStoreEffect<A> {
  return transactionArmingDueChecks(write);
}
