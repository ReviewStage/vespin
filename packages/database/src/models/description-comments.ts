import { AGENT_ATTACHMENT_TYPE, type AgentAttachment } from "@repo/features/agent-wire";
import {
  type CommentSpan,
  spanWithin,
  textChange,
} from "@repo/features/description-comment-anchor";
import {
  DESCRIPTION_COMMENT_ENTRY,
  DESCRIPTION_COMMENT_REFUSAL,
  DESCRIPTION_COMMENT_STATUS,
  type DescriptionCommentAnchors,
  type DescriptionCommentMediaCount,
  type DescriptionCommentStartRequest,
  type DescriptionCommentThread,
} from "@repo/features/description-comment-wire";
import { sectionAt } from "@repo/features/description-sections";
import { and, eq, isNotNull, sql } from "drizzle-orm";
import { DateTime, Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import { attachment, descriptionComment, descriptionCommentThread } from "../schemas/attachment.js";
import { commentThreadRead } from "../schemas/comment-thread-read.js";
import { task } from "../schemas/task.js";
import { type AttachmentBody, attachmentBodyFields, attachmentBodyOf } from "./attachment-body.js";
import { findReachableTask, lockOpenDescriptionText } from "./comment-task-reach.js";
import { openUnreadFor, readerMarkOn } from "./comment-thread-reads.js";
import {
  type DescriptionCommentStamp,
  type DescriptionCommentWriterRef,
  findThreads,
  onSubject,
  STAMP_COLUMNS,
  StampRowSchema,
  type SubjectFilter,
  SubjectSchema,
  stampOf,
  threadsOf,
} from "./comment-thread-rows.js";
import {
  actedOn,
  DESCRIPTION_COMMENT_OUTCOME,
  type DescriptionCommentOutcome,
  inTransaction,
  movedOn,
  refused,
  type StoredDescriptionCommentAction,
  type StoredDescriptionCommentStart,
  type ThreadPlace,
  threadStarted,
} from "./comment-thread-writes.js";
import { pictureOnTask, placedOnMedia } from "./media-comments.js";
import { placedOnPage } from "./page-comments.js";
import type { TaskStoreEffect } from "./task-store.js";
import { taskReachableBy } from "./workspace-store.js";

export type {
  DescriptionCommentStamp,
  DescriptionCommentWriterRef,
} from "./comment-thread-rows.js";

export {
  DESCRIPTION_COMMENT_OUTCOME,
  type DescriptionCommentOutcome,
  type StoredCommentFile,
  type StoredDescriptionCommentAction,
  type StoredDescriptionCommentStart,
} from "./comment-thread-writes.js";

export {
  actOnCommentThread,
  type CommentThreadHolder,
  type CommentThreadHome,
  markCommentThread,
  readCommentThread,
  readCommentThreadFile,
  readCommentThreadHolder,
  readCommentThreadHome,
  readCommentVersions,
  withdrawCommentThreadAsk,
} from "./comment-threads.js";

export {
  readCommentedPicture,
  readCommentPicture,
  readMediaCommentCounts,
  readMediaCommentThreads,
  readMediaCopiesCommentThreads,
  startMediaCommentThread,
} from "./media-comments.js";

export {
  actOnPageCommentThread,
  pageCommentStamps,
  readPageCommentCounts,
  readPageCommentThread,
  readPageCommentThreads,
  startPageCommentThread,
} from "./page-comments.js";

export type DescriptionCommentSubject = { readonly pageId: string } | { readonly mediaId: string };

function subjectFilterOf(subject?: DescriptionCommentSubject): SubjectFilter {
  if (subject === undefined) return { pageId: null, mediaId: null };

  return "pageId" in subject
    ? { pageId: subject.pageId, mediaId: null }
    : { pageId: null, mediaId: subject.mediaId };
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
