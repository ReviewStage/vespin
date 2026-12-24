import { liveKeysIn, liveStatementOf } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { readPageCommentThreads } from "@repo/database/models/description-comments";
import { readPageById } from "@repo/database/models/task-pages";
import { pageReadableBy, taskReachableBy } from "@repo/database/models/workspace-store";
import { descriptionComment, descriptionCommentThread } from "@repo/database/schemas/attachment";
import { task } from "@repo/database/schemas/task";
import { taskPageVersion } from "@repo/database/schemas/task-page";
import { type SyncTopic, TOPIC } from "@repo/database/sync/notification";
import {
  agentSync,
  attachmentSync,
  commentThreadReadSync,
  descriptionCommentSync,
  descriptionCommentThreadSync,
  githubPersonalTokenSync,
  githubRepositoryReadSync,
  managerMemberSync,
  memberSync,
  taskPageVersionSync,
  taskSync,
  userSync,
} from "@repo/database/sync/tables";
import { PAGE_COMMENTS_READ } from "@repo/features/description-comment-live";
import { PAGE_OWNER } from "@repo/features/page-wire";
import { and, eq, exists, isNotNull, isNull, not, or, type SQL, sql } from "drizzle-orm";
import { Effect, Option } from "effect";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../../http/http-effect.js";
import type { SyncMoved } from "../../sync/live-query.js";
import { bindLiveRead } from "../live-read-binding.js";
import {
  commentEntriesStatement,
  commentFilesStatement,
  commentThreadsStatement,
  movedCommentFiles,
  movedCommentKeys,
} from "./comment-read-parts.js";
import { TASK_ADMISSION_TABLES } from "./task-reach.js";

interface PageCommentsParams {
  readonly userId: string;
  readonly id: string;
}

function pageReadable({ userId, id }: PageCommentsParams): SQL {
  return exists(
    queryBuilder
      .select({ one: sql`1` })
      .from(taskPageVersion)
      .where(and(eq(taskPageVersion.pageId, id), pageReadableBy(userId))),
  );
}

function tasklessThreadReadable(userId: string): SQL {
  const readable = exists(
    queryBuilder
      .select({ one: sql`1` })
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

function taskThreadReadable(userId: string): SQL {
  const reached = exists(
    queryBuilder
      .select({ one: sql`1` })
      .from(task)
      .where(and(eq(task.id, descriptionCommentThread.taskId), taskReachableBy(userId))),
  );

  return sql`(${isNotNull(descriptionCommentThread.taskId)} and ${reached})`;
}

function ofPage({ id }: PageCommentsParams): SQL {
  return (
    and(eq(descriptionCommentThread.pageId, id), isNull(descriptionCommentThread.mediaId)) ??
    sql`false`
  );
}

function onPage(params: PageCommentsParams): SQL | undefined {
  return and(
    ofPage(params),
    or(tasklessThreadReadable(params.userId), taskThreadReadable(params.userId)),
  );
}

function offPage(params: PageCommentsParams): SQL {
  return not(sql`coalesce(${ofPage(params)}, false)`);
}

function threadsStatement(params: PageCommentsParams, narrowed?: SQL) {
  return commentThreadsStatement(PAGE_COMMENTS_READ.parts.threads, params.userId, (rows) =>
    rows.where(and(onPage(params), narrowed)),
  );
}

function entriesStatement(params: PageCommentsParams, narrowed?: SQL) {
  return commentEntriesStatement(PAGE_COMMENTS_READ.parts.entries, (rows) =>
    rows.where(and(onPage(params), narrowed)),
  );
}

function filesStatement(params: PageCommentsParams, narrowed?: SQL) {
  return commentFilesStatement(PAGE_COMMENTS_READ.parts.files, (rows) =>
    rows.where(and(onPage(params), narrowed)),
  );
}

function withheldOf(params: PageCommentsParams, moved: SyncMoved) {
  const keys = movedCommentKeys(moved);

  return {
    threads: liveStatementOf(
      queryBuilder
        .select({ id: descriptionCommentThread.id })
        .from(descriptionCommentThread)
        .where(and(liveKeysIn(descriptionCommentThread.id, keys.threads), offPage(params))),
    ),
    entries: liveStatementOf(
      queryBuilder
        .select({ id: descriptionComment.id })
        .from(descriptionComment)
        .leftJoin(
          descriptionCommentThread,
          eq(descriptionCommentThread.id, descriptionComment.threadId),
        )
        .where(and(liveKeysIn(descriptionComment.id, keys.entries), offPage(params))),
    ),
  };
}

function lostTaskOfPage({ userId, id }: PageCommentsParams, moved: SyncMoved): SQL | undefined {
  const tasks = moved.keys(taskSync, task.id);

  if (tasks.length === 0) return undefined;

  return exists(
    queryBuilder
      .select({ one: sql`1` })
      .from(descriptionCommentThread)
      .innerJoin(task, eq(task.id, descriptionCommentThread.taskId))
      .where(
        and(
          eq(descriptionCommentThread.pageId, id),
          liveKeysIn(task.id, tasks),
          sql`${taskReachableBy(userId)} is not true`,
        ),
      ),
  );
}

function lostPage(params: PageCommentsParams, moved: SyncMoved) {
  return liveStatementOf(
    queryBuilder
      .select({ id: sql<string>`${params.id}::text` })
      .from(sql`(select 1) as "one"`)
      .where(or(not(pageReadable(params)), lostTaskOfPage(params, moved))),
  );
}

function pageCommentsTopics({ userId, id }: PageCommentsParams) {
  return Effect.map(readPageById(userId, id, undefined), (page): readonly SyncTopic[] => [
    [TOPIC.PAGE, id],
    [TOPIC.ACCOUNT, userId],
    ...Option.match(page, {
      onNone: (): readonly SyncTopic[] => [],
      onSome: ({ home }): readonly SyncTopic[] => {
        if (home === null) return [];

        return home.kind === PAGE_OWNER.TASK
          ? [[TOPIC.TASK, home.taskId]]
          : [[TOPIC.AGENT, home.agentId]];
      },
    }),
  ]);
}

export const pageCommentsRead = bindLiveRead(PAGE_COMMENTS_READ, {
  reads: [
    descriptionCommentThreadSync,
    commentThreadReadSync,
    descriptionCommentSync,
    attachmentSync,
    userSync,
    taskSync,
    taskPageVersionSync,
    agentSync,
    memberSync,
    githubPersonalTokenSync,
    githubRepositoryReadSync,
    managerMemberSync,
  ],
  topics: pageCommentsTopics,
  statements: (params) => ({
    threads: threadsStatement(params),
    entries: entriesStatement(params),
    files: filesStatement(params),
  }),
  delta: {
    whole: TASK_ADMISSION_TABLES,
    anyTopic: [],
    own: {
      threads: descriptionCommentThreadSync,
      entries: descriptionCommentSync,
    },
    withheld: withheldOf,
    lost: lostPage,
    statements: (params, moved) => {
      const keys = movedCommentKeys(moved);

      return {
        threads: threadsStatement(params, liveKeysIn(descriptionCommentThread.id, keys.threads)),
        entries: entriesStatement(params, liveKeysIn(descriptionComment.id, keys.entries)),
        files: filesStatement(params, movedCommentFiles(keys)),
      };
    },
  },
  admit: ({ userId, id }) =>
    Effect.flatMap(hostedStoreOrUnavailable(readPageCommentThreads(userId, id)), (threads) =>
      Option.isNone(threads) ? Effect.fail(HOSTED_REFUSAL.NOT_FOUND) : Effect.void,
    ),
});
