import { liveKeysIn } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { readTaskHeader } from "@repo/database/models/task-store";
import { taskReachedByJoin } from "@repo/database/models/workspace-store";
import { agentTable } from "@repo/database/schemas/agent";
import { member, oauthClient, user } from "@repo/database/schemas/auth";
import { descriptionRevision } from "@repo/database/schemas/description-revision";
import { task } from "@repo/database/schemas/task";
import { TOPIC } from "@repo/database/sync/notification";
import {
  agentSync,
  descriptionRevisionSync,
  githubPersonalTokenSync,
  githubRepositoryReadSync,
  managerMemberSync,
  memberSync,
  taskSync,
  userSync,
} from "@repo/database/sync/tables";
import { TASK_HISTORY_READ } from "@repo/features/task-history-live";
import { DESCRIPTION_HISTORY_BOUNDS } from "@repo/features/task-wire";
import { and, desc, eq, inArray, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Effect, Option } from "effect";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../../http/http-effect.js";
import { bindLiveRead, liveRowsStatement, outerJoined } from "../live-read-binding.js";
import { lostTask, TASK_ADMISSION_TABLES } from "./task-reach.js";

const restored = alias(descriptionRevision, "restored");

function revisionsStatement(userId: string, taskId: string, narrowed?: SQL) {
  const newest = queryBuilder
    .select({ seq: descriptionRevision.seq })
    .from(descriptionRevision)
    .where(eq(descriptionRevision.taskId, taskId))
    .orderBy(desc(descriptionRevision.seq))
    .limit(DESCRIPTION_HISTORY_BOUNDS.PAGE + 1);

  return liveRowsStatement(
    TASK_HISTORY_READ.parts.revisions,
    {
      ordered: false,
      columns: {
        seq: descriptionRevision.seq,
        actor: descriptionRevision.actor,
        editorId: outerJoined(user.id),
        editorName: outerJoined(user.name),
        liveSessionId: sql<string | null>`null::text`,
        agentId: descriptionRevision.agentId,
        agentModel: outerJoined(agentTable.model),
        agentTitle: agentTable.title,
        callId: sql<string | null>`null::text`,
        changes: descriptionRevision.changes,
        restoredFrom: descriptionRevision.restoredFrom,
        viaClientId: descriptionRevision.viaClientId,
        viaName: sql<
          string | null
        >`(select ${oauthClient.name} from ${oauthClient} where ${oauthClient.clientId} = ${descriptionRevision.viaClientId})`,
      },
      instants: {
        at: descriptionRevision.at,
        startedAt: descriptionRevision.startedAt,
        restoredAt: outerJoined(restored.at),
      },
    },
    (selection) =>
      queryBuilder
        .select(selection)
        .from(descriptionRevision)
        .innerJoin(task, eq(task.id, descriptionRevision.taskId))
        .innerJoin(member, taskReachedByJoin(userId))
        .leftJoin(agentTable, eq(agentTable.id, descriptionRevision.agentId))
        .leftJoin(user, eq(user.id, descriptionRevision.userId))
        .leftJoin(
          restored,
          and(
            eq(restored.taskId, descriptionRevision.taskId),
            eq(restored.seq, descriptionRevision.restoredFrom),
          ),
        )
        .where(
          and(
            eq(descriptionRevision.taskId, taskId),
            narrowed ?? inArray(descriptionRevision.seq, newest),
          ),
        ),
  );
}

export const taskHistoryRead = bindLiveRead(TASK_HISTORY_READ, {
  reads: [
    descriptionRevisionSync,
    taskSync,
    agentSync,
    userSync,
    memberSync,
    githubPersonalTokenSync,
    githubRepositoryReadSync,
    managerMemberSync,
  ],
  topics: ({ userId, id }) => [
    [TOPIC.TASK, id],
    [TOPIC.ACCOUNT, userId],
  ],
  statements: ({ userId, id }) => ({ revisions: revisionsStatement(userId, id) }),
  delta: {
    whole: TASK_ADMISSION_TABLES,
    anyTopic: [],
    own: { revisions: { table: descriptionRevisionSync, column: descriptionRevision.seq } },
    lost: ({ userId, id }, moved) => lostTask(userId, id, moved),
    statements: ({ userId, id }, moved) => ({
      revisions: revisionsStatement(
        userId,
        id,
        liveKeysIn(
          descriptionRevision.seq,
          moved.keys(descriptionRevisionSync, descriptionRevision.seq),
        ),
      ),
    }),
  },
  admit: ({ userId, id }) =>
    Effect.flatMap(hostedStoreOrUnavailable(readTaskHeader(userId, id)), (task) =>
      Option.isNone(task) ? Effect.fail(HOSTED_REFUSAL.NOT_FOUND) : Effect.void,
    ),
});
