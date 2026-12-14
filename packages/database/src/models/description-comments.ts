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
import { and, asc, eq, inArray, isNotNull, isNull, type SQL, sql } from "drizzle-orm";
import { DateTime, Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import { CURRENT_TXID } from "../core/txid.js";
import { attachment } from "../schemas/attachment.js";
import { user } from "../schemas/auth.js";
import { descriptionComment, descriptionCommentThread } from "../schemas/description-comment.js";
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
import { InstantColumnSchema } from "./columns.js";
import { transactionArmingDueChecks } from "./due-checks.js";
import type { TaskStoreEffect } from "./task-store.js";
import { reachableTask, taskReachableBy } from "./workspace-store.js";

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
  | { readonly status: typeof DESCRIPTION_COMMENT_OUTCOME.ID_TAKEN };

export interface DescriptionCommentStamp {
  readonly id: string;
  readonly revision: number;
  readonly status: string;
  readonly updatedAt: number;
}

export type DescriptionCommentSubject = { readonly pageId: string } | { readonly mediaId: string };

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
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, taskId }) =>
    Database.use((db) =>
      db.select({ id: task.id }).from(task).where(reachableTask(userId, taskId)),
    ),
});

const findThreads = SqlSchema.findAll({
  Request: Schema.Struct({
    taskId: Schema.String,
    ids: Schema.optional(Schema.Array(Schema.String)),
    subject: Schema.optional(SubjectSchema),
  }),
  Result: ThreadRowSchema,
  execute: ({ taskId, ids, subject }) =>
    Database.use((db) =>
      db
        .select(THREAD_COLUMNS)
        .from(descriptionCommentThread)
        .where(
          and(
            eq(descriptionCommentThread.taskId, taskId),
            ids === undefined ? undefined : inArray(descriptionCommentThread.id, [...ids]),
            ...(subject === undefined ? [] : onSubject(subject)),
          ),
        )
        .orderBy(asc(descriptionCommentThread.createdAt), asc(descriptionCommentThread.id)),
    ),
});

const findEntries = SqlSchema.findAll({
  Request: Schema.Struct({ taskId: Schema.String, threadIds: Schema.Array(Schema.String) }),
  Result: EntryRowSchema,
  execute: ({ taskId, threadIds }) =>
    Database.use((db) =>
      db
        .select(ENTRY_COLUMNS)
        .from(descriptionComment)
        .leftJoin(user, eq(user.id, descriptionComment.userId))
        .where(
          and(
            eq(descriptionComment.taskId, taskId),
            inArray(descriptionComment.threadId, [...threadIds]),
          ),
        )
        .orderBy(asc(descriptionComment.threadId), asc(descriptionComment.seq)),
    ),
});

const findStamps = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    taskId: Schema.String,
    subject: SubjectSchema,
  }),
  Result: Schema.Struct({
    id: Schema.String,
    revision: Schema.Number,
    status: Schema.String,
    updatedAt: InstantColumnSchema,
  }),
  execute: ({ userId, taskId, subject }) =>
    Database.use((db) =>
      db
        .select({
          id: descriptionCommentThread.id,
          revision: descriptionCommentThread.revision,
          status: descriptionCommentThread.status,
          updatedAt: descriptionCommentThread.updatedAt,
        })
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

const countThreads = SqlSchema.findOne({
  Request: Schema.Struct({ taskId: Schema.String, subject: SubjectSchema }),
  Result: Schema.Struct({ count: Schema.Number }),
  execute: ({ taskId, subject }) =>
    Database.use((db) =>
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(descriptionCommentThread)
        .where(and(eq(descriptionCommentThread.taskId, taskId), ...onSubject(subject))),
    ),
});

const findMediaCommentCounts = SqlSchema.findAll({
  Request: Schema.Struct({ taskId: Schema.String }),
  Result: Schema.Struct({
    mediaId: Schema.String,
    open: Schema.Number,
    total: Schema.Number,
  }),
  execute: ({ taskId }) =>
    Database.use((db) =>
      db
        .select({
          mediaId: sql<string>`${descriptionCommentThread.mediaId}`,
          open: sql<number>`count(*) filter (where ${descriptionCommentThread.status} = ${DESCRIPTION_COMMENT_STATUS.OPEN})::int`,
          total: sql<number>`count(*)::int`,
        })
        .from(descriptionCommentThread)
        .where(
          and(
            eq(descriptionCommentThread.taskId, taskId),
            isNotNull(descriptionCommentThread.mediaId),
          ),
        )
        .groupBy(descriptionCommentThread.mediaId),
    ),
});

const findTaskPageVersion = SqlSchema.findOneOption({
  Request: Schema.Struct({ taskId: Schema.String, pageId: Schema.String, version: Schema.Number }),
  Result: Schema.Struct({ title: Schema.String }),
  execute: ({ taskId, pageId, version }) =>
    Database.use((db) =>
      db
        .select({ title: taskPageVersion.title })
        .from(taskPageVersion)
        .where(
          and(
            eq(taskPageVersion.taskId, taskId),
            eq(taskPageVersion.pageId, pageId),
            eq(taskPageVersion.version, version),
          ),
        ),
    ),
});

const findThreadOpener = SqlSchema.findOneOption({
  Request: Schema.Struct({ threadId: Schema.String }),
  Result: Schema.Struct({
    taskId: Schema.String,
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

const findKeyedThread = SqlSchema.findOneOption({
  Request: Schema.Struct({ taskId: Schema.String, clientKey: Schema.String }),
  Result: Schema.Struct({ threadId: Schema.String }),
  execute: ({ taskId, clientKey }) =>
    Database.use((db) =>
      db
        .select({ threadId: descriptionComment.threadId })
        .from(descriptionComment)
        .where(
          and(eq(descriptionComment.taskId, taskId), eq(descriptionComment.clientKey, clientKey)),
        ),
    ),
});

const findKeyedEntry = SqlSchema.findOneOption({
  Request: Schema.Struct({ taskId: Schema.String, clientKey: Schema.String }),
  Result: Schema.Struct({
    threadId: Schema.String,
    kind: Schema.String,
    askedActor: Schema.NullOr(descriptionCommentActorSchema),
    askedAgentId: Schema.NullOr(Schema.String),
  }),
  execute: ({ taskId, clientKey }) =>
    Database.use((db) =>
      db
        .select({
          threadId: descriptionComment.threadId,
          kind: descriptionComment.kind,
          askedActor: descriptionComment.askedActor,
          askedAgentId: descriptionComment.askedAgentId,
        })
        .from(descriptionComment)
        .where(
          and(eq(descriptionComment.taskId, taskId), eq(descriptionComment.clientKey, clientKey)),
        ),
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
  Request: Schema.Struct({ taskId: Schema.String, entryIds: Schema.Array(Schema.String) }),
  Result: FileRowSchema,
  execute: ({ taskId, entryIds }) =>
    Database.use((db) =>
      db
        .select({
          id: attachment.id,
          descriptionCommentId: sql<string>`${attachment.descriptionCommentId}`,
          name: sql<string>`${attachment.name}`,
          contentType: attachment.contentType,
        })
        .from(attachment)
        .where(
          and(
            eq(attachment.taskId, taskId),
            inArray(attachment.descriptionCommentId, [...entryIds]),
          ),
        )
        .orderBy(asc(attachment.descriptionCommentId), asc(attachment.position)),
    ),
});

const findCarriedFiles = SqlSchema.findAll({
  Request: Schema.Struct({ taskId: Schema.String, entryId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String, byteCount: Schema.Number }),
  execute: ({ taskId, entryId }) =>
    Database.use((db) =>
      db
        .select({ id: attachment.id, byteCount: attachment.byteCount })
        .from(attachment)
        .where(and(eq(attachment.taskId, taskId), eq(attachment.descriptionCommentId, entryId)))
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
  };
}

function threadsOf(
  taskId: string,
  of: { readonly ids: readonly string[] } | { readonly subject: SubjectFilter },
): TaskStoreEffect<DescriptionCommentThread[]> {
  return Effect.gen(function* () {
    const rows = yield* findThreads({ taskId, ...of });

    if (rows.length === 0) return [];
    const entries = yield* findEntries({ taskId, threadIds: rows.map((row) => row.id) });
    const comments = entries.filter((entry) => entry.kind === DESCRIPTION_COMMENT_ENTRY.COMMENT);

    const files =
      comments.length === 0
        ? []
        : yield* findFiles({ taskId, entryIds: comments.map((entry) => entry.id) });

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

interface EntryPlace {
  readonly taskId: string;
  readonly organizationId: string;
  readonly threadId: string;
}

export type StoredCommentFile = StoredNamedFile<AgentAttachment["mediaType"]>;

export type StoredDescriptionCommentStart = WithStoredFiles<
  DescriptionCommentStart,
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
    organizationId: place.organizationId,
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
    const { taskId, threadId } = place;
    const id = randomUUID();
    const files = fileRowsOf(place, id, writer.userId, entry.files ?? [], now);
    const { revision: seq, txid } = yield* movedOn(threadId, now);
    yield* Database.use((db) =>
      db.insert(descriptionComment).values({
        id,
        threadId,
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
    const carried = yield* findCarriedFiles({ taskId: place.taskId, entryId });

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
  taskId: string,
  threadId: string,
  txid?: string,
): TaskStoreEffect<DescriptionCommentOutcome> {
  return Effect.map(threadsOf(taskId, { ids: [threadId] }), ([thread]) =>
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
  taskId: string,
  threadId: string,
): TaskStoreEffect<DescriptionCommentOutcome> {
  return Effect.map(answered(taskId, threadId), (outcome) =>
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

    return Option.some(yield* threadsOf(taskId, { subject: subjectFilterOf(subject) }));
  });
}

export function readTaskMediaCommentCounts(
  userId: string,
  taskId: string,
): TaskStoreEffect<Option.Option<Readonly<Record<string, DescriptionCommentMediaCount>>>> {
  return Effect.gen(function* () {
    const reached = yield* findReachableTask({ userId, taskId });

    if (Option.isNone(reached)) return Option.none();
    const rows = yield* findMediaCommentCounts({ taskId });
    const counts: Record<string, DescriptionCommentMediaCount> = {};

    for (const row of rows) {
      counts[row.mediaId] = { open: row.open, total: row.total };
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
    const [thread] = yield* threadsOf(taskId, { ids: [threadId] });

    return Option.fromNullishOr(thread);
  });
}

export function descriptionCommentStamps(
  userId: string,
  taskId: string,
  subject?: DescriptionCommentSubject,
): TaskStoreEffect<readonly DescriptionCommentStamp[]> {
  return Effect.map(findStamps({ userId, taskId, subject: subjectFilterOf(subject) }), (rows) =>
    rows.map((row) => ({ ...row, updatedAt: row.updatedAt.getTime() })),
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
  taskId: string,
  request: Omit<DescriptionCommentPageStart, "attachments">,
): TaskStoreEffect<ThreadPlace | DescriptionCommentOutcome> {
  return Effect.map(
    findTaskPageVersion({ taskId, pageId: request.page.id, version: request.page.version }),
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

export function startDescriptionCommentThread(
  writer: DescriptionCommentWriterRef,
  taskId: string,
  request: StoredDescriptionCommentStart,
): TaskStoreEffect<DescriptionCommentOutcome> {
  return inTransaction(
    Effect.gen(function* () {
      const locked = yield* lockOpenDescriptionText({ userId: writer.userId, taskId });

      if (Option.isNone(locked)) return { status: DESCRIPTION_COMMENT_OUTCOME.NO_TASK } as const;
      const keyed = yield* findKeyedThread({ taskId, clientKey: request.clientKey });
      const threadId = Option.isSome(keyed) ? keyed.value.threadId : request.id;

      if (threadId !== undefined) {
        const held = yield* findThreadOpener({ threadId });

        if (Option.isSome(held)) {
          const own =
            held.value.taskId === taskId &&
            writtenBy(held.value, writer) &&
            (Option.isNone(keyed) || held.value.clientKey === request.clientKey) &&
            (request.id === undefined || request.id === threadId);

          return own
            ? yield* answeredAgain(taskId, threadId)
            : ({ status: DESCRIPTION_COMMENT_OUTCOME.ID_TAKEN } as const);
        }
      }

      const onPage = "page" in request;
      const onMedia = "media" in request;

      const subject: SubjectFilter = onPage
        ? { pageId: request.page.id, mediaId: null }
        : onMedia
          ? { pageId: null, mediaId: request.media.id }
          : { pageId: null, mediaId: null };

      const { count } = yield* countThreads({
        taskId,
        subject,
      }).pipe(Effect.catchTag("NoSuchElementError", Effect.die));

      if (count >= DESCRIPTION_COMMENT_BOUNDS.MAX_THREADS_PER_DESCRIPTION) {
        return refused(DESCRIPTION_COMMENT_REFUSAL.TOO_MANY);
      }

      const placed = onPage
        ? yield* placedOnPage(taskId, request)
        : onMedia
          ? placedOnMedia(request)
          : placedOnDescription(locked.value.text, request);

      if ("status" in placed) return placed;
      const id = request.id ?? randomUUID();
      const now = yield* DateTime.nowAsDate;

      const made = yield* Database.use((db) =>
        db
          .insert(descriptionCommentThread)
          .values({
            ...placed,
            id,
            taskId,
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

      const place = { taskId, organizationId: locked.value.organizationId, threadId: id };
      const txid = yield* writeEntry(place, writer, first, now);

      return yield* answered(taskId, id, txid);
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
    const { taskId } = place;

    if (reply.clientKey !== undefined) {
      const taken = yield* findKeyedThread({ taskId, clientKey: reply.clientKey });

      if (Option.isSome(taken) && taken.value.threadId !== thread.id) {
        return refused(DESCRIPTION_COMMENT_REFUSAL.KEY_TAKEN);
      }

      if (Option.isSome(taken)) return yield* answeredAgain(taskId, thread.id);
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

    return yield* answered(taskId, thread.id, txid);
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
    const { taskId } = place;
    const taken = yield* findKeyedEntry({ taskId, clientKey: ask.clientKey });

    if (Option.isSome(taken)) {
      const { threadId, kind, askedActor, askedAgentId } = taken.value;

      const same =
        threadId === thread.id &&
        kind === DESCRIPTION_COMMENT_ENTRY.ASKED &&
        askedActor === ask.to.actor &&
        askedAgentId === (ask.to.agentId ?? null);

      return same
        ? yield* answered(taskId, thread.id)
        : refused(DESCRIPTION_COMMENT_REFUSAL.KEY_TAKEN);
    }

    const entry = {
      kind: DESCRIPTION_COMMENT_ENTRY.ASKED,
      asked: ask.to,
      clientKey: ask.clientKey,
    };

    const txid = yield* writeEntry(place, writer, entry, now);

    return yield* answered(taskId, thread.id, txid);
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
    const { taskId } = place;

    if (thread.status === status) return yield* answered(taskId, thread.id);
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

    return yield* answered(taskId, thread.id, txid);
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
      const [row] = yield* findThreads({ taskId, ids: [threadId] });

      if (row === undefined) return { status: DESCRIPTION_COMMENT_OUTCOME.NO_THREAD } as const;
      const entries = yield* findEntries({ taskId, threadIds: [threadId] });
      const thread = threadOf(row, entries);
      const place = { taskId, organizationId: locked.value.organizationId, threadId };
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
            yield* Database.use((db) =>
              db
                .update(descriptionComment)
                .set({ words: request.words, editedAt: now })
                .where(eq(descriptionComment.id, entry.id)),
            );
            const { txid } = yield* movedOn(threadId, now);

            return yield* answered(taskId, threadId, txid);
          }

          const first = entries.find((each) => each.kind === DESCRIPTION_COMMENT_ENTRY.COMMENT);

          if (first?.id === entry.id) return yield* deletedThread(threadId);
          yield* deletingAttachments(
            Database.use((db) =>
              db.delete(descriptionComment).where(eq(descriptionComment.id, entry.id)),
            ),
          );
          const { txid } = yield* movedOn(threadId, now);

          return yield* answered(taskId, threadId, txid);
        }
      }
    }),
  );
}

export function withdrawDescriptionCommentAsk(
  taskId: string,
  clientKey: string,
): TaskStoreEffect<void> {
  return inTransaction(
    Effect.gen(function* () {
      const taken = yield* findKeyedThread({ taskId, clientKey });

      if (Option.isNone(taken)) return;
      yield* Database.use((db) =>
        db
          .delete(descriptionComment)
          .where(
            and(
              eq(descriptionComment.taskId, taskId),
              eq(descriptionComment.clientKey, clientKey),
              eq(descriptionComment.kind, DESCRIPTION_COMMENT_ENTRY.ASKED),
            ),
          ),
      );
      yield* movedOn(taken.value.threadId, yield* DateTime.nowAsDate);
    }),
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
    const rows = yield* findThreads({ taskId, subject: { pageId: null, mediaId: null } });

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
