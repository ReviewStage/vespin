import { liveKeysIn } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { pageReadableBy, taskReachedByJoin } from "@repo/database/models/workspace-store";
import { member } from "@repo/database/schemas/auth";
import { task } from "@repo/database/schemas/task";
import { taskPageVersion } from "@repo/database/schemas/task-page";
import { TOPIC } from "@repo/database/sync/notification";
import { taskPageVersionSync, taskSync } from "@repo/database/sync/tables";
import { TASK_RECORD_READ } from "@repo/features/task-record-live";
import { and, eq, type SQL, sql } from "drizzle-orm";
import { bindLiveRead, liveRowsStatement } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";
import { keptDescriptionEditsSeenBy } from "./description-edits.js";
import { movedPages } from "./pages.js";

function descriptionStatement(userId: string, taskId: string, narrowed?: SQL) {
  return liveRowsStatement(
    TASK_RECORD_READ.parts.description,
    {
      ordered: false,
      columns: {
        taskId: task.id,
        body: task.description,
        edits: keptDescriptionEditsSeenBy(userId),
      },
      instants: { savedAt: task.updatedAt },
    },
    (selection) =>
      queryBuilder
        .select(selection)
        .from(task)
        .innerJoin(member, taskReachedByJoin(userId))
        .where(and(eq(task.id, taskId), narrowed)),
  );
}

function pagesStatement(userId: string, taskId: string, reached: SQL, narrowed?: SQL) {
  return liveRowsStatement(
    TASK_RECORD_READ.parts.pages,
    {
      ordered: false,
      columns: {
        pageId: taskPageVersion.pageId,
        version: sql<number>`max(${taskPageVersion.version})`,
      },
    },
    (selection) =>
      queryBuilder
        .select(selection)
        .from(taskPageVersion)
        .where(and(eq(taskPageVersion.taskId, taskId), pageReadableBy(userId), reached, narrowed))
        .groupBy(taskPageVersion.pageId),
  );
}

function noRowsStatement() {
  return liveRowsStatement(
    TASK_RECORD_READ.parts.calls,
    { ordered: false, columns: { id: task.id } },
    (selection) => queryBuilder.select(selection).from(task).where(sql`false`),
  );
}

export const taskRecordRead = bindLiveRead(TASK_RECORD_READ, {
  scope: { of: LIVE_SCOPE.TASK, id: "id" },
  reads: [taskPageVersionSync],
  topics: ({ userId, id }) => [
    [TOPIC.TASK, id],
    [TOPIC.ACCOUNT, userId],
  ],
  statements: ({ userId, id }, reached) => ({
    description: descriptionStatement(userId, id),
    pages: pagesStatement(userId, id, reached),
    calls: noRowsStatement(),
    code: noRowsStatement(),
  }),
  delta: {
    anyTopic: [],
    own: { description: { table: taskSync, column: task.id } },
    statements: ({ userId, id }, moved, reached) => ({
      description: descriptionStatement(
        userId,
        id,
        liveKeysIn(task.id, moved.keys(taskSync, task.id)),
      ),
      pages: pagesStatement(userId, id, reached, movedPages(moved)),
      calls: noRowsStatement(),
      code: noRowsStatement(),
    }),
  },
});
