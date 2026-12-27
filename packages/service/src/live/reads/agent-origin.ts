import { liveKeysIn } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { agentTable } from "@repo/database/schemas/agent";
import { user } from "@repo/database/schemas/auth";
import { TOPIC } from "@repo/database/sync/notification";
import { userSync } from "@repo/database/sync/tables";
import { AGENT_ORIGIN_READ } from "@repo/features/agent-origin-live";
import { and, eq, exists, isNotNull, type SQL, sql } from "drizzle-orm";
import type { SyncMoved } from "../../sync/live-query.js";
import { bindLiveRead, liveRowsStatement } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";

function originStatement(id: string, reached: SQL, narrowed?: SQL) {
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
          and(eq(agentTable.id, id), isNotNull(agentTable.automationOrigin), reached, narrowed),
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
  scope: {
    of: LIVE_SCOPE.AGENT,
    id: "id",
    alsoLost: ({ id }, moved) => runnerMoved(id, moved),
  },
  reads: [userSync],
  topics: ({ userId, id }) => [
    [TOPIC.AGENT, id],
    [TOPIC.ACCOUNT, userId],
  ],
  statements: ({ id }, reached) => ({ origin: originStatement(id, reached) }),
  delta: {
    anyTopic: [userSync],
    own: {},
    statements: ({ id }, _moved, reached) => ({ origin: originStatement(id, reached, sql`false`) }),
  },
});
