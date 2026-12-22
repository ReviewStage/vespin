import { liveKeysIn } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { readVisibleAgent } from "@repo/database/models/agent-store";
import { agentVisibleTo } from "@repo/database/models/workspace-store";
import { agentTable } from "@repo/database/schemas/agent";
import { user } from "@repo/database/schemas/auth";
import { TOPIC } from "@repo/database/sync/notification";
import {
  agentSync,
  githubPersonalTokenSync,
  githubRepositoryReadSync,
  managerMemberSync,
  memberSync,
  taskSync,
  userSync,
} from "@repo/database/sync/tables";
import { AGENT_ORIGIN_READ } from "@repo/features/agent-origin-live";
import { and, eq, exists, isNotNull, type SQL, sql } from "drizzle-orm";
import { Effect, Option } from "effect";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../../http/http-effect.js";
import type { SyncMoved } from "../../sync/live-query.js";
import { bindLiveRead, liveRowsStatement } from "../live-read-binding.js";
import { lostAgent, TASK_ADMISSION_TABLES } from "./task-reach.js";

function originStatement(userId: string, id: string, narrowed?: SQL) {
  return liveRowsStatement(
    AGENT_ORIGIN_READ.parts.origin,
    {
      ordered: false,
      columns: {
        origin: sql<
          typeof AGENT_ORIGIN_READ.parts.origin.row.Encoded.origin
        >`${agentTable.automationOrigin}`,
        runnerName: sql<string | null>`${user.name}`,
      },
    },
    (selection) =>
      queryBuilder
        .select(selection)
        .from(agentTable)
        .leftJoin(user, eq(user.id, sql`${agentTable.automationOrigin} -> 'firing' ->> 'userId'`))
        .where(
          and(
            eq(agentTable.id, id),
            isNotNull(agentTable.automationOrigin),
            agentVisibleTo(userId),
            narrowed,
          ),
        ),
  );
}

function runnerMoved(id: string, moved: SyncMoved): SQL {
  return exists(
    queryBuilder
      .select({ one: sql`1` })
      .from(agentTable)
      .where(
        and(
          eq(agentTable.id, id),
          liveKeysIn(
            sql`${agentTable.automationOrigin} -> 'firing' ->> 'userId'`,
            moved.keys(userSync, user.id),
          ),
        ),
      ),
  );
}

export const agentOriginRead = bindLiveRead(AGENT_ORIGIN_READ, {
  reads: [
    agentSync,
    userSync,
    taskSync,
    memberSync,
    githubPersonalTokenSync,
    githubRepositoryReadSync,
    managerMemberSync,
  ],
  topics: ({ userId, id }) => [
    [TOPIC.AGENT, id],
    [TOPIC.ACCOUNT, userId],
  ],
  statements: ({ userId, id }) => ({ origin: originStatement(userId, id) }),
  delta: {
    whole: TASK_ADMISSION_TABLES,
    anyTopic: [userSync],
    own: {},
    lost: ({ userId, id }, moved) => lostAgent(id, agentVisibleTo(userId), runnerMoved(id, moved)),
    statements: ({ userId, id }) => ({ origin: originStatement(userId, id, sql`false`) }),
  },
  admit: ({ userId, id }) =>
    Effect.flatMap(hostedStoreOrUnavailable(readVisibleAgent(userId, id)), (agent) =>
      Option.isNone(agent) ? Effect.fail(HOSTED_REFUSAL.NOT_FOUND) : Effect.void,
    ),
});
