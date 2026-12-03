import { queryBuilder } from "@repo/database/core/query";
import { readVisibleAgent } from "@repo/database/models/agent-store";
import { readTaskHeader } from "@repo/database/models/task-store";
import { agentVisibleTo, taskReachedByJoin } from "@repo/database/models/workspace-store";
import { agentTable } from "@repo/database/schemas/agent";
import { member } from "@repo/database/schemas/auth";
import { task } from "@repo/database/schemas/task";
import { taskPageVersion } from "@repo/database/schemas/task-page";
import { TOPIC } from "@repo/database/sync/notification";
import {
  agentSync,
  githubPersonalTokenSync,
  githubRepositoryReadSync,
  memberSync,
  taskPageVersionSync,
  taskSync,
} from "@repo/database/sync/tables";
import { AGENT_PAGES_READ, TASK_PAGES_READ } from "@repo/features/task-pages-live";
import { and, desc, eq, isNull } from "drizzle-orm";
import { Effect, Option } from "effect";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../../http/http-effect.js";
import { bindLiveRead, liveRowsStatement } from "../live-read-binding.js";

const NEWEST_COLUMNS = {
  pageId: taskPageVersion.pageId,
  title: taskPageVersion.title,
  version: taskPageVersion.version,
  at: taskPageVersion.at,
  shownBy: taskPageVersion.shownBy,
};

function taskPagesNewest(userId: string, taskId: string) {
  return queryBuilder
    .selectDistinctOn([taskPageVersion.pageId], NEWEST_COLUMNS)
    .from(taskPageVersion)
    .innerJoin(task, eq(task.id, taskPageVersion.taskId))
    .innerJoin(member, taskReachedByJoin(userId))
    .where(eq(taskPageVersion.taskId, taskId))
    .orderBy(taskPageVersion.pageId, desc(taskPageVersion.version))
    .as("newest");
}

function agentPagesNewest(userId: string, agentId: string) {
  return queryBuilder
    .selectDistinctOn([taskPageVersion.pageId], NEWEST_COLUMNS)
    .from(taskPageVersion)
    .innerJoin(agentTable, eq(agentTable.id, taskPageVersion.agentId))
    .where(
      and(
        isNull(taskPageVersion.taskId),
        eq(taskPageVersion.agentId, agentId),
        agentVisibleTo(userId),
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
];

export const taskPagesRead = bindLiveRead(TASK_PAGES_READ, {
  reads: READS_ON_TASK,
  topics: ({ userId, id }) => [
    [TOPIC.TASK, id],
    [TOPIC.ACCOUNT, userId],
  ],
  statements: ({ userId, id }) => ({ pages: newestPages(taskPagesNewest(userId, id)) }),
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
  admit: ({ userId, id }) =>
    Effect.flatMap(hostedStoreOrUnavailable(readVisibleAgent(userId, id)), (agent) =>
      Option.isNone(agent) ? Effect.fail(HOSTED_REFUSAL.NOT_FOUND) : Effect.void,
    ),
});
