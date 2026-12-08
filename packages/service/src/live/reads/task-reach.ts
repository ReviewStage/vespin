import { liveStatementOf } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { reachableTask } from "@repo/database/models/workspace-store";
import { task } from "@repo/database/schemas/task";
import {
  githubPersonalTokenSync,
  githubRepositoryReadSync,
  memberSync,
  taskSync,
} from "@repo/database/sync/tables";
import { exists, not, type SQL, sql } from "drizzle-orm";
import type { SyncMoved } from "../../sync/live-query.js";

export const TASK_ADMISSION_TABLES = [
  memberSync,
  githubPersonalTokenSync,
  githubRepositoryReadSync,
];

export function taskReached(userId: string, taskId: string): SQL {
  return exists(
    queryBuilder.select({ one: sql`1` }).from(task).where(reachableTask(userId, taskId)),
  );
}

export function lostTask(userId: string, taskId: string, moved: SyncMoved) {
  if (!moved.keys(taskSync, task.id).includes(taskId)) return undefined;

  return liveStatementOf(
    queryBuilder
      .select({ id: sql<string>`${taskId}::text` })
      .from(sql`(select 1) as "one"`)
      .where(not(taskReached(userId, taskId))),
  );
}
