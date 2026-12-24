import { liveKeysIn } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { pageReadableBy } from "@repo/database/models/workspace-store";
import { taskPageVersion } from "@repo/database/schemas/task-page";
import { TOPIC } from "@repo/database/sync/notification";
import { taskPageVersionSync } from "@repo/database/sync/tables";
import { AGENT_PAGES_READ, TASK_PAGES_READ } from "@repo/features/task-pages-live";
import { and, desc, eq, isNull, type SQL, sql } from "drizzle-orm";
import type { SyncMoved } from "../../sync/live-query.js";
import { bindLiveRead, liveRowsStatement } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";

const NEWEST_COLUMNS = {
  pageId: taskPageVersion.pageId,
  title: taskPageVersion.title,
  version: taskPageVersion.version,
  at: taskPageVersion.at,
  shownBy: taskPageVersion.shownBy,
};

function taskPagesNewest(userId: string, taskId: string, reached: SQL, narrowed?: SQL) {
  return queryBuilder
    .selectDistinctOn([taskPageVersion.pageId], NEWEST_COLUMNS)
    .from(taskPageVersion)
    .where(and(eq(taskPageVersion.taskId, taskId), pageReadableBy(userId), reached, narrowed))
    .orderBy(taskPageVersion.pageId, desc(taskPageVersion.version))
    .as("newest");
}

function agentPagesNewest(userId: string, agentId: string, reached: SQL, narrowed?: SQL) {
  return queryBuilder
    .selectDistinctOn([taskPageVersion.pageId], NEWEST_COLUMNS)
    .from(taskPageVersion)
    .where(
      and(
        isNull(taskPageVersion.taskId),
        eq(taskPageVersion.agentId, agentId),
        pageReadableBy(userId),
        reached,
        narrowed,
      ),
    )
    .orderBy(taskPageVersion.pageId, desc(taskPageVersion.version))
    .as("newest");
}

function newestPages(newest: ReturnType<typeof taskPagesNewest>) {
  return liveRowsStatement(
    TASK_PAGES_READ.parts.pages,
    {
      ordered: false,
      columns: {
        id: newest.pageId,
        title: newest.title,
        version: newest.version,
        shownBy: newest.shownBy,
      },
      instants: { at: newest.at },
    },
    (selection) => queryBuilder.select(selection).from(newest),
  );
}

export function movedPages(moved: SyncMoved): SQL {
  const versions = queryBuilder
    .select({ pageId: taskPageVersion.pageId })
    .from(taskPageVersion)
    .where(liveKeysIn(taskPageVersion.id, moved.keys(taskPageVersionSync, taskPageVersion.id)));

  return sql`${taskPageVersion.pageId} in (${versions})`;
}

export const taskPagesRead = bindLiveRead(TASK_PAGES_READ, {
  scope: { of: LIVE_SCOPE.TASK, id: "id" },
  reads: [taskPageVersionSync],
  topics: ({ userId, id }) => [
    [TOPIC.TASK, id],
    [TOPIC.ACCOUNT, userId],
  ],
  statements: ({ userId, id }, reached) => ({
    pages: newestPages(taskPagesNewest(userId, id, reached)),
  }),
  delta: {
    anyTopic: [],
    own: {},
    statements: ({ userId, id }, moved, reached) => ({
      pages: newestPages(taskPagesNewest(userId, id, reached, movedPages(moved))),
    }),
  },
});

export const agentPagesRead = bindLiveRead(AGENT_PAGES_READ, {
  scope: { of: LIVE_SCOPE.AGENT, id: "id" },
  reads: [taskPageVersionSync],
  topics: ({ userId, id }) => [
    [TOPIC.AGENT, id],
    [TOPIC.ACCOUNT, userId],
  ],
  statements: ({ userId, id }, reached) => ({
    pages: newestPages(agentPagesNewest(userId, id, reached)),
  }),
  delta: {
    anyTopic: [],
    own: {},
    statements: ({ userId, id }, moved, reached) => ({
      pages: newestPages(agentPagesNewest(userId, id, reached, movedPages(moved))),
    }),
  },
});
