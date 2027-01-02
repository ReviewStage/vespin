import { randomUUID } from "node:crypto";
import { AGENT_BOUNDS, type AgentAttachment } from "@repo/features/agent-wire";
import {
  DESCRIPTION_COMMENT_ACTION,
  DESCRIPTION_COMMENT_ACTOR,
  DESCRIPTION_COMMENT_BOUNDS,
  DESCRIPTION_COMMENT_ENTRY,
  DESCRIPTION_COMMENT_REFUSAL,
  DESCRIPTION_COMMENT_STATUS,
  type DescriptionCommentActionRequest,
  type DescriptionCommentAsked,
  type DescriptionCommentAskRequest,
  type DescriptionCommentEntryKind,
  type DescriptionCommentRefusal,
  type DescriptionCommentStart,
  type DescriptionCommentThread,
  type DescriptionCommentThreadAnswer,
  descriptionCommentActorSchema,
} from "@repo/features/description-comment-wire";
import { and, asc, eq, inArray, type SQL, sql } from "drizzle-orm";
import { DateTime, Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import { memberDb } from "../core/scoped-db.js";
import { CURRENT_TXID } from "../core/txid.js";
import { READ_STATE_TARGET } from "../read-state-vocabulary.js";
import { attachment, descriptionComment, descriptionCommentThread } from "../schemas/attachment.js";
import { descriptionCommentReaction } from "../schemas/description-comment-reaction.js";
import { descriptionCommentVersion } from "../schemas/description-comment-version.js";
import { deletingAttachments } from "./attachment-blob-tombstones.js";
import {
  type StoredNamedFile,
  storedAttachmentColumns,
  type WithStoredFiles,
} from "./attachment-body.js";
import { commentThreadWritten } from "./comment-thread-reads.js";
import {
  type DescriptionCommentWriterRef,
  type EntryRow,
  findEntries,
  findThreads,
  onHome,
  onSubject,
  type SubjectFilter,
  SubjectSchema,
  type ThreadHome,
  ThreadHomeSchema,
  threadOf,
  threadsOf,
} from "./comment-thread-rows.js";
import { deleteReadStateForTargets } from "./read-state.js";
import type { TaskStoreEffect } from "./task-store.js";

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

function readerOf(writer: DescriptionCommentWriterRef): { readonly readerId?: string } {
  return writer.actor === DESCRIPTION_COMMENT_ACTOR.MEMBER ? { readerId: writer.userId } : {};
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

export interface EntryPlace extends CommentPlace {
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

type DescriptionCommentReactRequest = Extract<
  DescriptionCommentActionRequest,
  { readonly action: typeof DESCRIPTION_COMMENT_ACTION.REACT }
>;

type DescriptionCommentReactWrite = DescriptionCommentReactRequest & {
  readonly emoji: string;
};

export type DescriptionCommentActionWrite =
  | Exclude<DescriptionCommentActionRequest, DescriptionCommentReactRequest>
  | DescriptionCommentReactWrite
  | DescriptionCommentAskRequest;

export type StoredDescriptionCommentAction = WithStoredFiles<
  DescriptionCommentActionWrite,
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
      yield* commentThreadWritten(yield* memberDb(writer.userId), threadId, now);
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

export function movedOn(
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

export function refused(refusal: DescriptionCommentRefusal): DescriptionCommentOutcome {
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

export type ThreadPlace = Pick<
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

export interface HeldHome {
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

export function threadStarted(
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
    const keyed = yield* findKeyedEntry(keyAskOf(place, request.clientKey));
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
      const taken = yield* findKeyedEntry(keyAskOf(place, reply.clientKey));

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
      Effect.tap(
        Database.use((db) =>
          db
            .delete(descriptionCommentThread)
            .where(eq(descriptionCommentThread.id, threadId))
            .returning({ txid: CURRENT_TXID }),
        ),
        () => deleteReadStateForTargets(READ_STATE_TARGET.COMMENT_THREAD, [threadId]),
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

function reacted(
  threadId: string,
  userId: string,
  { entry: commentId, kind, emoji, reacted: gives }: DescriptionCommentReactWrite,
  now: Date,
): TaskStoreEffect<string | undefined> {
  return Effect.map(
    Database.use((db) =>
      gives
        ? db
            .insert(descriptionCommentReaction)
            .values({ commentId, threadId, userId, kind, emoji, createdAt: now })
            .onConflictDoNothing()
            .returning({ txid: CURRENT_TXID })
        : db
            .delete(descriptionCommentReaction)
            .where(
              and(
                eq(descriptionCommentReaction.commentId, commentId),
                eq(descriptionCommentReaction.userId, userId),
                eq(descriptionCommentReaction.kind, kind),
              ),
            )
            .returning({ txid: CURRENT_TXID }),
    ),
    ([row]) => row?.txid,
  );
}

export function actedOn(
  place: EntryPlace,
  writer: DescriptionCommentWriterRef,
  request: StoredDescriptionCommentAction,
): TaskStoreEffect<DescriptionCommentOutcome> {
  return Effect.gen(function* () {
    const { home, threadId } = place;

    const [row] = yield* findThreads({ home, ids: [threadId] });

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
      case DESCRIPTION_COMMENT_ACTION.REACT: {
        const entry = entries.find((each) => each.id === request.entry);

        if (entry === undefined || entry.kind !== DESCRIPTION_COMMENT_ENTRY.COMMENT) {
          return refused(DESCRIPTION_COMMENT_REFUSAL.NO_ENTRY);
        }

        const txid = yield* reacted(threadId, writer.userId, request, now);

        return yield* answered(writer, home, threadId, txid);
      }

      case DESCRIPTION_COMMENT_ACTION.EDIT:
      case DESCRIPTION_COMMENT_ACTION.DELETE: {
        const entry = entries.find((each) => each.id === request.entry);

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
