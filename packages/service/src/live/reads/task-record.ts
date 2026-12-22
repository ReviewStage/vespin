import { liveKeysIn } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { readTaskHeader } from "@repo/database/models/task-store";
import { pageReadableBy, taskReachedByJoin } from "@repo/database/models/workspace-store";
import { member } from "@repo/database/schemas/auth";
import { task } from "@repo/database/schemas/task";
import { taskPageVersion } from "@repo/database/schemas/task-page";
import { TOPIC } from "@repo/database/sync/notification";
import {
  githubPersonalTokenSync,
  githubRepositoryReadSync,
  managerMemberSync,
  memberSync,
  taskPageVersionSync,
  taskSync,
} from "@repo/database/sync/tables";
import { TASK_RECORD_READ } from "@repo/features/task-record-live";
import { and, eq, type SQL, sql } from "drizzle-orm";
import { Effect, Option } from "effect";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../../http/http-effect.js";
import { bindLiveRead, liveRowsStatement } from "../live-read-binding.js";
import { movedPages } from "./pages.js";
import { lostTask, TASK_ADMISSION_TABLES, taskReached } from "./task-reach.js";

function descriptionStatement(userId: string, taskId: string, narrowed?: SQL) {
  return liveRowsStatement(
    TASK_RECORD_READ.parts.description,
    {
      ordered: false,
      columns: { taskId: task.id, body: task.description, edits: task.descriptionEdits },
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

function pagesStatement(userId: string, taskId: string, narrowed?: SQL) {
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
        .where(
          and(
            eq(taskPageVersion.taskId, taskId),
            pageReadableBy(userId),
            taskReached(userId, taskId),
            narrowed,
          ),
        )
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
  reads: [
    taskSync,
    taskPageVersionSync,
    memberSync,
    githubPersonalTokenSync,
    githubRepositoryReadSync,
    managerMemberSync,
  ],
  topics: ({ userId, id }) => [
    [TOPIC.TASK, id],
    [TOPIC.ACCOUNT, userId],
  ],
  statements: ({ userId, id }) => ({
    description: descriptionStatement(userId, id),
    pages: pagesStatement(userId, id),
    calls: noRowsStatement(),
    code: noRowsStatement(),
  }),
  delta: {
    whole: TASK_ADMISSION_TABLES,
    anyTopic: [],
    own: { description: { table: taskSync, column: task.id } },
    lost: ({ userId, id }, moved) => lostTask(userId, id, moved),
    statements: ({ userId, id }, moved) => ({
      description: descriptionStatement(
        userId,
        id,
        liveKeysIn(task.id, moved.keys(taskSync, task.id)),
      ),
      pages: pagesStatement(userId, id, movedPages(moved)),
      calls: noRowsStatement(),
      code: noRowsStatement(),
    }),
  },
  admit: ({ userId, id }) =>
    Effect.flatMap(hostedStoreOrUnavailable(readTaskHeader(userId, id)), (task) =>
      Option.isNone(task) ? Effect.fail(HOSTED_REFUSAL.NOT_FOUND) : Effect.void,
    ),
});
