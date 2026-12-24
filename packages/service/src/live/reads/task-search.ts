import { queryBuilder } from "@repo/database/core/query";
import { memberQueries } from "@repo/database/core/scoped-db";
import { agentTable } from "@repo/database/schemas/agent";
import { task } from "@repo/database/schemas/task";
import { TASK_SEARCH_LIMIT, TASK_SEARCH_READ } from "@repo/features/task-list-live";
import { typedTaskKeyOf } from "@repo/features/workspace-key";
import { and, desc, eq, ilike, or, type SQL, sql } from "drizzle-orm";
import { readerAndWorkspaceTopics } from "../../sync/reader-topics.js";
import { bindLiveRead } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";
import { agentsStatement, TASK_LIST_READS, tasksStatement } from "./task-list-statements.js";

function containing(word: string): string {
  return `%${word.replace(/[\\%_]/gu, (special) => `\\${special}`)}%`;
}

function wordsOf(query: string): readonly string[] {
  return query.trim().split(/\s+/u).filter(Boolean);
}

function taskNamedWith(query: string): SQL {
  const words = wordsOf(query);

  return and(...words.map((word) => ilike(task.name, containing(word)))) ?? sql`false`;
}

function taskNumberedBy(query: string): SQL {
  const words = wordsOf(query);
  const [only] = words;

  const number =
    words.length === 1 && only !== undefined ? typedTaskKeyOf(only)?.number : undefined;

  return number === undefined ? sql`false` : eq(task.number, number);
}

export const taskSearchRead = bindLiveRead(TASK_SEARCH_READ, {
  scope: { of: LIVE_SCOPE.TASKS },
  reads: TASK_LIST_READS,
  topics: ({ userId }) => readerAndWorkspaceTopics(userId),
  statements: ({ userId, query }, reached) => {
    const db = memberQueries(userId);
    const numbered = taskNumberedBy(query);

    const found = queryBuilder
      .select({ id: task.id })
      .from(task)
      .where(and(reached, or(numbered, taskNamedWith(query))))
      .orderBy(desc(sql`(${numbered}) is true`), desc(task.updatedAt), desc(task.id))
      .limit(TASK_SEARCH_LIMIT);

    return {
      tasks: tasksStatement(db, userId, sql`${task.id} in (${found})`),
      agents: agentsStatement(db, userId, sql`${agentTable.taskId} in (${found})`),
    };
  },
});
