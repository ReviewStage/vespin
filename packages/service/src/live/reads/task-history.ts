import { liveKeysIn } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import type { ScopedQueries } from "@repo/database/core/scoped-db";
import { agentVisibleTo } from "@repo/database/models/workspace-store";
import { agentTable } from "@repo/database/schemas/agent";
import { oauthClient, user } from "@repo/database/schemas/auth";
import { descriptionRevision } from "@repo/database/schemas/description-revision";
import { TOPIC } from "@repo/database/sync/notification";
import { agentSync, descriptionRevisionSync, userSync } from "@repo/database/sync/tables";
import { hostedOperations } from "@repo/features/contract";
import { revisionsOf, TASK_HISTORY_READ } from "@repo/features/task-history-live";
import { DESCRIPTION_HISTORY_BOUNDS } from "@repo/features/task-wire";
import { and, desc, eq, inArray, lt, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Effect } from "effect";
import { pathUuid } from "../../http/http-effect.js";
import { liveRowsStatement, outerJoined } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";
import { serve } from "../serve.js";

const restored = alias(descriptionRevision, "restored");

function newestSeqs(taskId: string, before: number | undefined): SQL {
  const newest = queryBuilder
    .select({ seq: descriptionRevision.seq })
    .from(descriptionRevision)
    .where(
      and(
        eq(descriptionRevision.taskId, taskId),
        before === undefined ? undefined : lt(descriptionRevision.seq, before),
      ),
    )
    .orderBy(desc(descriptionRevision.seq))
    .limit(DESCRIPTION_HISTORY_BOUNDS.PAGE + 1);

  return inArray(descriptionRevision.seq, newest);
}

function revisionsStatement(
  db: ScopedQueries,
  userId: string,
  taskId: string,
  { ordered, narrowed }: { readonly ordered: boolean; readonly narrowed: SQL },
) {
  return liveRowsStatement(
    TASK_HISTORY_READ.parts.revisions,
    {
      ordered,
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
        at: descriptionRevision.createdAt,
        startedAt: descriptionRevision.startedAt,
        restoredAt: outerJoined(restored.createdAt),
      },
    },
    (selection) =>
      db
        .selectDescriptionRevisions(
          selection,
          and(eq(descriptionRevision.taskId, taskId), narrowed),
        )
        .leftJoin(
          agentTable,
          and(eq(agentTable.id, descriptionRevision.agentId), agentVisibleTo(userId)),
        )
        .leftJoin(user, eq(user.id, descriptionRevision.userId))
        .leftJoin(
          restored,
          and(
            eq(restored.taskId, descriptionRevision.taskId),
            eq(restored.seq, descriptionRevision.restoredFrom),
          ),
        ),
  );
}

export const taskHistoryServed = serve(
  hostedOperations["tasks.descriptionRevisions"],
  TASK_HISTORY_READ,
  (db, { userId, input: { id, before }, moved }) =>
    (ordered) => ({
      revisions: revisionsStatement(db, userId, id, {
        ordered,
        narrowed:
          moved === undefined
            ? newestSeqs(id, before)
            : liveKeysIn(
                descriptionRevision.seq,
                moved.keys(descriptionRevisionSync, descriptionRevision.seq),
              ),
      }),
    }),
  {
    scope: { of: LIVE_SCOPE.TASK, id: "id" },
    reads: [descriptionRevisionSync, agentSync, userSync],
    topics: ({ userId, id }) => [
      [TOPIC.TASK, id],
      [TOPIC.ACCOUNT, userId],
    ],
    input: ({ id }) => ({ id }),
    asked: (input) => Effect.map(pathUuid(input.id), (id) => ({ ...input, id })),
    answer: (rows) => Effect.succeed(revisionsOf(rows)),
    delta: {
      anyTopic: [],
      own: { revisions: { table: descriptionRevisionSync, column: descriptionRevision.seq } },
    },
  },
);

export const taskHistoryRead = taskHistoryServed.live;
