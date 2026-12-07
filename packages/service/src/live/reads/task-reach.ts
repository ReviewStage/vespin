import { liveStatementOf } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { taskReachableBy } from "@repo/database/models/workspace-store";
import { task } from "@repo/database/schemas/task";
import {
  githubPersonalTokenSync,
  githubRepositoryReadSync,
  memberSync,
  taskSync,
} from "@repo/database/sync/tables";
import { and, eq, not } from "drizzle-orm";
import type { SyncMoved } from "../../sync/live-query.js";

export const TASK_ADMISSION_TABLES = [
  memberSync,
  githubPersonalTokenSync,
  githubRepositoryReadSync,
];

export function lostTask(userId: string, taskId: string, moved: SyncMoved) {
  if (!moved.keys(taskSync, task.id).includes(taskId)) return undefined;

  return liveStatementOf(
    queryBuilder
      .select({ id: task.id })
      .from(task)
      .where(and(eq(task.id, taskId), not(taskReachableBy(userId)))),
  );
}
