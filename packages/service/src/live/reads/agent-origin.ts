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
  memberSync,
  taskSync,
  userSync,
} from "@repo/database/sync/tables";
import { AGENT_ORIGIN_READ } from "@repo/features/agent-origin-live";
import { and, eq, isNotNull, or, type SQL, sql } from "drizzle-orm";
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

function movedOrigin(moved: SyncMoved): SQL {
  return (
    or(
      liveKeysIn(agentTable.id, moved.keys(agentSync, agentTable.id)),
      liveKeysIn(user.id, moved.keys(userSync, user.id)),
    ) ?? sql`false`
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
  ],
  topics: ({ userId, id }) => [
    [TOPIC.AGENT, id],
    [TOPIC.ACCOUNT, userId],
  ],
  statements: ({ userId, id }) => ({ origin: originStatement(userId, id) }),
  delta: {
    whole: TASK_ADMISSION_TABLES,
    anyTopic: [],
    own: {},
    lost: ({ userId, id }, moved) => lostAgent(id, agentVisibleTo(userId), moved),
    statements: ({ userId, id }, moved) => ({
      origin: originStatement(userId, id, movedOrigin(moved)),
    }),
  },
  admit: ({ userId, id }) =>
    Effect.flatMap(hostedStoreOrUnavailable(readVisibleAgent(userId, id)), (agent) =>
      Option.isNone(agent) ? Effect.fail(HOSTED_REFUSAL.NOT_FOUND) : Effect.void,
    ),
});
