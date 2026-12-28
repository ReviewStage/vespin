import { liveKeysIn, liveStatementOf } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { memberWorkspaceIds } from "@repo/database/models/workspace-store";
import { agentTable } from "@repo/database/schemas/agent";
import { user } from "@repo/database/schemas/auth";
import { inboxItem } from "@repo/database/schemas/inbox";
import { inboxMessage } from "@repo/database/schemas/inbox-message";
import { laterItem } from "@repo/database/schemas/later-item";
import { type SyncTopic, TOPIC } from "@repo/database/sync/notification";
import {
  agentSync,
  inboxItemSync,
  inboxMessageSync,
  laterItemSync,
  taskSync,
  userSync,
} from "@repo/database/sync/tables";
import { hostedOperations } from "@repo/features/contract";
import { LATER_READ, type LaterLiveRow } from "@repo/features/later-live";
import { and, eq, not, or, type SQL, sql } from "drizzle-orm";
import { Effect } from "effect";
import {
  LATER_AGENT,
  LATER_SUBJECT_COLUMN,
  LATER_SUBJECT_JOINED,
  LATER_TASK,
  laterPlaces,
  laterReachedBy,
} from "../../later/later-store.js";
import type { SyncMoved } from "../../sync/live-query.js";
import { liveRowsStatement } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";
import { serve } from "../serve.js";
import { TASK_ADMISSION_TABLES } from "./task-reach.js";

function laterTopics(userId: string) {
  return Effect.map(
    Effect.all([memberWorkspaceIds(userId), laterPlaces(userId)]),
    ([workspaceIds, places]): readonly SyncTopic[] => [
      [TOPIC.ACCOUNT, userId],
      ...workspaceIds.map((workspaceId): SyncTopic => [TOPIC.WORKSPACE_PEOPLE, workspaceId]),
      ...places.flatMap(({ agentId, taskId }): readonly SyncTopic[] => [
        ...(agentId === null ? [] : [[TOPIC.AGENT, agentId] as const]),
        ...(taskId === null ? [] : [[TOPIC.TASK, taskId] as const]),
      ]),
    ],
  );
}

function renamedAgents(moved: SyncMoved): readonly string[] {
  return moved
    .named(agentSync, agentTable.id, TOPIC.WORKSPACE_MANAGER_CHATS)
    .flatMap(({ key, topics }) => (topics.length === 0 ? [] : [key]));
}

function placedIn(agents: readonly string[], tasks: readonly string[]): SQL | undefined {
  return or(liveKeysIn(LATER_AGENT, agents), liveKeysIn(LATER_TASK, tasks));
}

function movedLater(moved: SyncMoved): SQL | undefined {
  return or(
    liveKeysIn(laterItem.id, moved.keys(laterItemSync, laterItem.id)),
    liveKeysIn(laterItem.messageId, moved.keys(inboxMessageSync, inboxMessage.id)),
    liveKeysIn(inboxMessage.itemId, moved.keys(inboxItemSync, inboxItem.id)),
    liveKeysIn(inboxMessage.userId, moved.keys(userSync, user.id)),
    placedIn(
      [...renamedAgents(moved), ...moved.topics(agentSync, TOPIC.REACH)],
      moved.topics(taskSync, TOPIC.REACH),
    ),
  );
}

function lostLater(userId: string, moved: SyncMoved) {
  const agents = moved.topics(agentSync, TOPIC.REACH);
  const tasks = moved.topics(taskSync, TOPIC.REACH);

  if (agents.length === 0 && tasks.length === 0) return undefined;

  return liveStatementOf(
    queryBuilder
      .select({ id: laterItem.id })
      .from(laterItem)
      .innerJoin(inboxMessage, LATER_SUBJECT_JOINED)
      .where(
        and(eq(laterItem.userId, userId), placedIn(agents, tasks), not(laterReachedBy(userId))),
      ),
  );
}

export const laterServed = serve(
  hostedOperations["later.list"],
  LATER_READ,
  (db, { userId, moved }) =>
    () => ({
      items: liveRowsStatement(
        LATER_READ.parts.items,
        {
          columns: {
            id: laterItem.id,
            subject: sql<LaterLiveRow["subject"]>`${LATER_SUBJECT_COLUMN}`,
          },
          instants: {
            savedAt: laterItem.savedAt,
            remindAt: laterItem.remindAt,
            completedAt: laterItem.completedAt,
          },
        },
        (selection) =>
          db
            .selectLaterItems(
              selection,
              and(laterReachedBy(userId), moved === undefined ? undefined : movedLater(moved)),
            )
            .leftJoin(inboxMessage, LATER_SUBJECT_JOINED),
      ),
    }),
  {
    scope: { of: LIVE_SCOPE.SELF },
    reads: [laterItemSync, inboxItemSync, inboxMessageSync, agentSync, taskSync, userSync],
    topics: ({ userId }) => laterTopics(userId),
    delta: {
      whole: TASK_ADMISSION_TABLES,
      anyTopic: [],
      own: { items: laterItemSync },
      lost: ({ userId }, moved) => lostLater(userId, moved),
    },
    input: () => undefined,
    answer: ({ items }) => Effect.succeed({ items }),
  },
);

export const laterRead = laterServed.live;
