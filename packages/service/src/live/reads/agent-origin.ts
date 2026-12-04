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
import { and, eq, isNotNull, sql } from "drizzle-orm";
import { Effect, Option } from "effect";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../../http/http-effect.js";
import { bindLiveRead, liveRowsStatement } from "../live-read-binding.js";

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
  statements: ({ userId, id }) => ({
    origin: liveRowsStatement(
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
            ),
          ),
    ),
  }),
  admit: ({ userId, id }) =>
    Effect.flatMap(hostedStoreOrUnavailable(readVisibleAgent(userId, id)), (agent) =>
      Option.isNone(agent) ? Effect.fail(HOSTED_REFUSAL.NOT_FOUND) : Effect.void,
    ),
});
