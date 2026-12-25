import type { AgentAttachment } from "@repo/features/agent-wire";
import {
  DESCRIPTION_COMMENT_SCOPE,
  DESCRIPTION_COMMENT_STATUS,
  type DescriptionCommentMediaCount,
  type DescriptionCommentPageStart,
  type DescriptionCommentThread,
} from "@repo/features/description-comment-wire";
import { isUuid } from "@repo/wire";
import { and, asc, desc, eq, exists, inArray, isNotNull, isNull, type SQL, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { MemberDatabaseSchema } from "../core/member-database.js";
import { Database, queryBuilder } from "../core/query.js";
import { type MemberDatabase, memberDb } from "../core/scoped-db.js";
import { descriptionCommentThread } from "../schemas/attachment.js";
import { commentThreadRead } from "../schemas/comment-thread-read.js";
import { task } from "../schemas/task.js";
import { taskPageVersion } from "../schemas/task-page.js";
import type { WithStoredFiles } from "./attachment-body.js";
import { REACH, type Reach, taskReached } from "./comment-task-reach.js";
import { openUnreadFor, readerMarkOn } from "./comment-thread-reads.js";
import {
  countsBy,
  type DescriptionCommentStamp,
  type DescriptionCommentWriterRef,
  findHomeStamps,
  type SubjectFilter,
  stampOf,
  type ThreadHome,
  threadsOf,
} from "./comment-thread-rows.js";
import {
  actedOn,
  DESCRIPTION_COMMENT_OUTCOME,
  type DescriptionCommentOutcome,
  inTransaction,
  type StoredDescriptionCommentAction,
  type ThreadPlace,
  threadStarted,
} from "./comment-thread-writes.js";
import type { TaskStoreEffect } from "./task-store.js";
import { pageReadableBy, taskReachableBy } from "./workspace-store.js";

const PageAskSchema = Schema.Struct({ db: MemberDatabaseSchema, pageId: Schema.String });

export const findPage = SqlSchema.findOneOption({
  Request: PageAskSchema,
  Result: Schema.Struct({
    workspaceId: Schema.String,
    taskId: Schema.NullOr(Schema.String),
    agentId: Schema.NullOr(Schema.String),
  }),
  execute: ({ db, pageId }) =>
    Database.use((store) =>
      store
        .select({
          workspaceId: taskPageVersion.workspaceId,
          taskId: taskPageVersion.taskId,
          agentId: taskPageVersion.agentId,
        })
        .from(taskPageVersion)
        .where(and(eq(taskPageVersion.pageId, pageId), pageReadableBy(db.userId)))
        .orderBy(desc(taskPageVersion.version))
        .limit(1),
    ),
});

const lockTasklessPage = SqlSchema.findAll({
  Request: PageAskSchema,
  Result: Schema.Struct({ workspaceId: Schema.String }),
  execute: ({ db, pageId }) =>
    Database.use((store) =>
      store
        .select({ workspaceId: taskPageVersion.workspaceId })
        .from(taskPageVersion)
        .where(
          and(
            eq(taskPageVersion.pageId, pageId),
            isNull(taskPageVersion.taskId),
            pageReadableBy(db.userId),
          ),
        )
        .orderBy(asc(taskPageVersion.version))
        .for("no key update"),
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
    db: MemberDatabaseSchema,
    pageIds: Schema.Array(Schema.String),
    workspaceId: Schema.optional(Schema.String),
  }),
  Result: Schema.Struct({
    pageId: Schema.String,
    open: Schema.Number,
    total: Schema.Number,
    unread: Schema.Number,
  }),
  execute: ({ db, pageIds, workspaceId }) =>
    Database.use((store) =>
      store
        .select({
          pageId: sql<string>`${descriptionCommentThread.pageId}`,
          open: sql<number>`count(*) filter (where ${descriptionCommentThread.status} = ${DESCRIPTION_COMMENT_STATUS.OPEN})::int`,
          total: sql<number>`count(*)::int`,
          unread: sql<number>`count(*) filter (where ${openUnreadFor(db.userId)})::int`,
        })
        .from(descriptionCommentThread)
        .leftJoin(commentThreadRead, readerMarkOn(db.userId))
        .leftJoin(task, eq(task.id, descriptionCommentThread.taskId))
        .where(
          and(
            inArray(descriptionCommentThread.pageId, [...pageIds]),
            isNull(descriptionCommentThread.mediaId),
            sql`((${isNotNull(descriptionCommentThread.taskId)} and ${taskReachableBy(db.userId)}) or ${tasklessPageReadableBy(db.userId)})`,
            workspaceId === undefined
              ? undefined
              : eq(descriptionCommentThread.workspaceId, workspaceId),
          ),
        )
        .groupBy(descriptionCommentThread.pageId),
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

export type StoredDescriptionCommentPageStart = WithStoredFiles<
  DescriptionCommentPageStart,
  AgentAttachment["mediaType"]
>;

export function placedOnPage(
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

interface PageReached {
  readonly home: ThreadHome;
  readonly taskId: string | null;
  readonly workspaceId: string;
}

function tasklessPageReached(
  db: MemberDatabase,
  pageId: string,
  workspaceId: string,
  reach: Reach,
): TaskStoreEffect<Option.Option<PageReached>> {
  return Effect.gen(function* () {
    if (reach === REACH.WRITE && (yield* lockTasklessPage({ db, pageId })).length === 0) {
      return Option.none();
    }

    return Option.some({ home: { pageId }, taskId: null, workspaceId });
  });
}

export function pageReached(
  db: MemberDatabase,
  pageId: string,
  reach: Reach,
  workspaceId: string | undefined,
): TaskStoreEffect<Option.Option<PageReached>> {
  return Effect.gen(function* () {
    const page = isUuid(pageId) ? yield* findPage({ db, pageId }) : Option.none();

    if (Option.isNone(page)) return Option.none();
    const { taskId } = page.value;

    const reached =
      taskId === null
        ? yield* tasklessPageReached(db, pageId, page.value.workspaceId, reach)
        : Option.map(yield* taskReached(db, taskId, reach), (of) => ({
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

function onPage(pageId: string): SubjectFilter {
  return { pageId, mediaId: null };
}

export function readPageCommentThreads(
  db: MemberDatabase,
  pageId: string,
  workspaceId?: string,
): TaskStoreEffect<Option.Option<readonly DescriptionCommentThread[]>> {
  return Effect.gen(function* () {
    const reached = yield* pageReached(db, pageId, REACH.READ, workspaceId);

    if (Option.isNone(reached)) return Option.none();

    return Option.some(
      yield* threadsOf(reached.value.home, { subject: onPage(pageId), readerId: db.userId }),
    );
  });
}

export function readPageCommentThread(
  db: MemberDatabase,
  pageId: string,
  threadId: string,
  workspaceId?: string,
): TaskStoreEffect<Option.Option<DescriptionCommentThread>> {
  return Effect.gen(function* () {
    const reached = isUuid(threadId)
      ? yield* pageReached(db, pageId, REACH.READ, workspaceId)
      : Option.none();

    if (Option.isNone(reached)) return Option.none();

    const [thread] = yield* threadsOf(reached.value.home, {
      ids: [threadId],
      subject: onPage(pageId),
      readerId: db.userId,
    });

    return Option.fromNullishOr(thread);
  });
}

export function pageCommentStamps(
  db: MemberDatabase,
  pageId: string,
  workspaceId?: string,
): TaskStoreEffect<readonly DescriptionCommentStamp[]> {
  return Effect.gen(function* () {
    const reached = yield* pageReached(db, pageId, REACH.READ, workspaceId);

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

      const reached = yield* pageReached(
        yield* memberDb(writer.userId),
        pageId,
        REACH.WRITE,
        workspaceId,
      );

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
      const reached = yield* pageReached(
        yield* memberDb(writer.userId),
        pageId,
        REACH.WRITE,
        workspaceId,
      );

      if (Option.isNone(reached)) return { status: DESCRIPTION_COMMENT_OUTCOME.NO_PAGE } as const;

      if (!isUuid(threadId)) return { status: DESCRIPTION_COMMENT_OUTCOME.NO_THREAD } as const;

      return yield* actedOn({ ...reached.value, threadId }, writer, request, onPage(pageId));
    }),
  );
}

export function readPageCommentCounts(
  db: MemberDatabase,
  pageIds: readonly string[],
  workspaceId?: string,
): TaskStoreEffect<Readonly<Record<string, DescriptionCommentMediaCount>>> {
  const asked = [...new Set(pageIds.filter(isUuid))];

  if (asked.length === 0) return Effect.succeed({});

  return Effect.map(
    findPageCommentCounts({
      db,
      pageIds: asked,
      ...(workspaceId === undefined ? undefined : { workspaceId }),
    }),
    (rows) => countsBy(rows, (row) => row.pageId),
  );
}
