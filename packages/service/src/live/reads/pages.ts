import { liveKeysIn } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { readPagesAgentWorkspace } from "@repo/database/models/task-pages";
import { readTaskHeader } from "@repo/database/models/task-store";
import { pageReadableBy } from "@repo/database/models/workspace-store";
import { taskPageVersion } from "@repo/database/schemas/task-page";
import { TOPIC } from "@repo/database/sync/notification";
import {
  agentSync,
  githubPersonalTokenSync,
  githubRepositoryReadSync,
  managerMemberSync,
  memberSync,
  taskPageVersionSync,
  taskSync,
} from "@repo/database/sync/tables";
import { AGENT_PAGES_READ, TASK_PAGES_READ } from "@repo/features/task-pages-live";
import { and, desc, eq, isNull, type SQL, sql } from "drizzle-orm";
import { Effect, Option } from "effect";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../../http/http-effect.js";
import type { SyncMoved } from "../../sync/live-query.js";
import { bindLiveRead, liveRowsStatement } from "../live-read-binding.js";
import { lostAgent, lostTask, TASK_ADMISSION_TABLES, taskReached } from "./task-reach.js";

const NEWEST_COLUMNS = {
  pageId: taskPageVersion.pageId,
  title: taskPageVersion.title,
  version: taskPageVersion.version,
  at: taskPageVersion.at,
  shownBy: taskPageVersion.shownBy,
};

function taskPagesNewest(userId: string, taskId: string, narrowed?: SQL) {
  return queryBuilder
    .selectDistinctOn([taskPageVersion.pageId], NEWEST_COLUMNS)
    .from(taskPageVersion)
    .where(
      and(
        eq(taskPageVersion.taskId, taskId),
        pageReadableBy(userId),
        taskReached(userId, taskId),
        narrowed,
      ),
    )
    .orderBy(taskPageVersion.pageId, desc(taskPageVersion.version))
    .as("newest");
}

function agentPagesNewest(userId: string, agentId: string, narrowed?: SQL) {
  return queryBuilder
    .selectDistinctOn([taskPageVersion.pageId], NEWEST_COLUMNS)
    .from(taskPageVersion)
    .where(
      and(
        isNull(taskPageVersion.taskId),
        eq(taskPageVersion.agentId, agentId),
        pageReadableBy(userId),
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

const READS_ON_TASK = [
  taskSync,
  taskPageVersionSync,
  memberSync,
  githubPersonalTokenSync,
  githubRepositoryReadSync,
  managerMemberSync,
];

export function movedPages(moved: SyncMoved): SQL {
  const versions = queryBuilder
    .select({ pageId: taskPageVersion.pageId })
    .from(taskPageVersion)
    .where(liveKeysIn(taskPageVersion.id, moved.keys(taskPageVersionSync, taskPageVersion.id)));

  return sql`${taskPageVersion.pageId} in (${versions})`;
}

export const taskPagesRead = bindLiveRead(TASK_PAGES_READ, {
  reads: READS_ON_TASK,
  topics: ({ userId, id }) => [
    [TOPIC.TASK, id],
    [TOPIC.ACCOUNT, userId],
  ],
  statements: ({ userId, id }) => ({ pages: newestPages(taskPagesNewest(userId, id)) }),
  delta: {
    whole: TASK_ADMISSION_TABLES,
    anyTopic: [],
    own: {},
    lost: ({ userId, id }, moved) => lostTask(userId, id, moved),
    statements: ({ userId, id }, moved) => ({
      pages: newestPages(taskPagesNewest(userId, id, movedPages(moved))),
    }),
  },
  admit: ({ userId, id }) =>
    Effect.flatMap(hostedStoreOrUnavailable(readTaskHeader(userId, id)), (task) =>
      Option.isNone(task) ? Effect.fail(HOSTED_REFUSAL.NOT_FOUND) : Effect.void,
    ),
});

export const agentPagesRead = bindLiveRead(AGENT_PAGES_READ, {
  reads: [agentSync, ...READS_ON_TASK],
  topics: ({ userId, id }) => [
    [TOPIC.AGENT, id],
    [TOPIC.ACCOUNT, userId],
  ],
  statements: ({ userId, id }) => ({ pages: newestPages(agentPagesNewest(userId, id)) }),
  delta: {
    whole: TASK_ADMISSION_TABLES,
    anyTopic: [],
    own: {},
    lost: ({ id }) => lostAgent(id, sql`true`),
    statements: ({ userId, id }, moved) => ({
      pages: newestPages(agentPagesNewest(userId, id, movedPages(moved))),
    }),
  },
  admit: ({ userId, id }) =>
    Effect.flatMap(hostedStoreOrUnavailable(readPagesAgentWorkspace(userId, id)), (workspace) =>
      Option.isNone(workspace) ? Effect.fail(HOSTED_REFUSAL.NOT_FOUND) : Effect.void,
    ),
});
