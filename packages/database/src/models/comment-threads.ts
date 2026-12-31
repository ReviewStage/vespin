import { AGENT_ATTACHMENT_TYPE, type AgentAttachment } from "@repo/features/agent-wire";
import {
  DESCRIPTION_COMMENT_ENTRY,
  type DescriptionCommentThread,
} from "@repo/features/description-comment-wire";
import type { ReadMark } from "@repo/features/read-mark";
import { isUuid } from "@repo/wire";
import { and, eq } from "drizzle-orm";
import { DateTime, Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import { type MemberDatabase, memberDb } from "../core/scoped-db.js";
import { MESSAGE_THREAD_KIND } from "../message-vocabulary.js";
import { attachment, descriptionComment } from "../schemas/attachment.js";
import { message, thread } from "../schemas/message.js";
import { type AttachmentBody, attachmentBodyFields, attachmentBodyOf } from "./attachment-body.js";
import { REACH, type Reach, taskReached } from "./comment-task-reach.js";
import { type CommentThreadReadMark, commentThreadMarked } from "./comment-thread-reads.js";
import {
  type DescriptionCommentWriterRef,
  type ThreadHome,
  threadsOf,
} from "./comment-thread-rows.js";
import {
  actedOn,
  DESCRIPTION_COMMENT_OUTCOME,
  type DescriptionCommentOutcome,
  type EntryPlace,
  type HeldHome,
  movedOn,
  type StoredDescriptionCommentAction,
} from "./comment-thread-writes.js";
import { transactionArmingDueChecks } from "./due-checks.js";
import { findPicture, lockPicture, pictureReached, readCommentPicture } from "./media-comments.js";
import { findPage, pageReached } from "./page-comments.js";
import type { TaskStoreEffect } from "./task-store.js";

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
          workspaceId: thread.organizationId,
          taskId: thread.taskId,
          attachmentId: thread.attachmentId,
          pageId: thread.pageId,
        })
        .from(thread)
        .where(
          and(eq(thread.id, threadId), eq(thread.kind, MESSAGE_THREAD_KIND.DESCRIPTION_COMMENT)),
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
          threadId: message.threadId,
          contentType: attachment.contentType,
          blobKey: attachment.blobKey,
        })
        .from(attachment)
        .innerJoin(message, eq(message.id, attachment.descriptionCommentId))
        .where(eq(attachment.id, fileId)),
    ),
});

function homeReached(
  db: MemberDatabase,
  held: HeldHome & { readonly workspaceId: string },
  reach: Reach,
): TaskStoreEffect<Option.Option<ThreadHome>> {
  return Effect.gen(function* () {
    const { taskId, attachmentId, pageId } = held;

    if (taskId !== null) {
      const onTask = yield* taskReached(db, taskId, reach);

      if (Option.isSome(onTask)) return Option.some({ taskId });
    }

    if (attachmentId !== null) {
      const picture =
        reach === REACH.WRITE
          ? yield* lockPicture({ db, attachmentId })
          : yield* findPicture({ db, attachmentId });

      return Option.map(pictureReached(picture, undefined), () => ({ attachmentId }));
    }

    if (taskId !== null || pageId === null) return Option.none();

    return Option.map(
      Option.filter(
        yield* pageReached(db, pageId, reach, held.workspaceId),
        (reached) => "pageId" in reached.home,
      ),
      (reached) => reached.home,
    );
  });
}

function threadReached(
  db: MemberDatabase,
  threadId: string,
  reach: Reach,
  workspaceId: string | undefined,
): TaskStoreEffect<Option.Option<EntryPlace>> {
  return Effect.gen(function* () {
    if (!isUuid(threadId)) return Option.none();
    const found = yield* findThreadHome({ threadId });

    if (Option.isNone(found)) return Option.none();
    const { taskId } = found.value;
    const reached = yield* homeReached(db, found.value, reach);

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
  return transactionArmingDueChecks(
    Effect.gen(function* () {
      const db = yield* memberDb(writer.userId);
      const place = yield* threadReached(db, threadId, REACH.WRITE, workspaceId);

      if (Option.isNone(place)) return { status: DESCRIPTION_COMMENT_OUTCOME.NO_THREAD } as const;

      return yield* actedOn(place.value, writer, request);
    }),
  );
}

export function readCommentThread(
  db: MemberDatabase,
  threadId: string,
  workspaceId?: string,
): TaskStoreEffect<Option.Option<DescriptionCommentThread>> {
  return Effect.gen(function* () {
    const place = yield* threadReached(db, threadId, REACH.READ, workspaceId);

    if (Option.isNone(place)) return Option.none();
    const [thread] = yield* threadsOf(place.value.home, { ids: [threadId], readerId: db.userId });

    return Option.fromNullishOr(thread);
  });
}

export function readCommentThreadFile(
  db: MemberDatabase,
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
    const place = yield* threadReached(db, threadId, REACH.READ, workspaceId);

    return Option.map(place, () => ({ contentType, body: attachmentBodyOf(row) }));
  });
}

export function withdrawCommentThreadAsk(
  threadId: string,
  clientKey: string,
): TaskStoreEffect<void> {
  return transactionArmingDueChecks(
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
  db: MemberDatabase,
  threadId: string,
  workspaceId?: string,
): TaskStoreEffect<Option.Option<CommentThreadHome>> {
  return Effect.gen(function* () {
    const place = yield* threadReached(db, threadId, REACH.READ, workspaceId);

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
  db: MemberDatabase,
  threadId: string,
): TaskStoreEffect<Option.Option<CommentThreadHolder>> {
  return Effect.gen(function* () {
    const place = yield* threadReached(db, threadId, REACH.READ, undefined);

    if (Option.isNone(place)) return Option.none();
    const { home, taskId } = place.value;

    if (taskId !== null) return Option.some({ taskId, agentId: null });

    if ("attachmentId" in home) return yield* readCommentPicture(db, home.attachmentId);

    return "pageId" in home ? yield* findPage({ db, pageId: home.pageId }) : Option.none();
  });
}

const MAX_COMMENT_VERSIONS_READ = 100;

export interface CommentVersion {
  readonly words: string;
  readonly writtenAt: Date;
  readonly replacedAt: Date;
}

const findEditHistory = SqlSchema.findOneOption({
  Request: Schema.Struct({ threadId: Schema.String, entryId: Schema.String }),
  Result: Schema.Struct({
    edits: Schema.NullOr(
      Schema.Array(
        Schema.Struct({
          text: Schema.String,
          written_at: Schema.DateFromString,
          replaced_at: Schema.DateFromString,
        }),
      ),
    ),
  }),
  execute: ({ threadId, entryId }) =>
    Database.use((db) =>
      db
        .select({ edits: message.editHistory })
        .from(message)
        .where(and(eq(message.id, entryId), eq(message.threadId, threadId))),
    ),
});

export function readCommentVersions(
  db: MemberDatabase,
  threadId: string,
  entryId: string,
  workspaceId?: string,
): TaskStoreEffect<Option.Option<readonly CommentVersion[]>> {
  return Effect.gen(function* () {
    const home = yield* readCommentThreadHome(db, threadId, workspaceId);

    if (Option.isNone(home) || !isUuid(entryId)) return Option.map(home, () => []);
    const found = yield* findEditHistory({ threadId, entryId });
    const edits = Option.getOrNull(found)?.edits ?? [];

    return Option.some(
      edits
        .slice(-MAX_COMMENT_VERSIONS_READ)
        .map((edit) => ({
          words: edit.text,
          writtenAt: edit.written_at,
          replacedAt: edit.replaced_at,
        }))
        .reverse(),
    );
  });
}

export function markCommentThread(
  db: MemberDatabase,
  threadId: string,
  mark: ReadMark,
  workspaceId?: string,
): TaskStoreEffect<Option.Option<CommentThreadReadMark>> {
  return transactionArmingDueChecks(
    Effect.gen(function* () {
      const home = yield* readCommentThreadHome(db, threadId, workspaceId);

      if (Option.isNone(home)) return Option.none();
      const now = yield* DateTime.nowAsDate;

      return Option.some(yield* commentThreadMarked(db.userId, threadId, mark, now));
    }),
  );
}
