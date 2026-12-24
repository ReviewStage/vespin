import { liveKeysIn } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { agentReadableBy } from "@repo/database/models/workspace-store";
import { agentTable } from "@repo/database/schemas/agent";
import { agentFollower } from "@repo/database/schemas/agent-follower";
import { member } from "@repo/database/schemas/auth";
import { TOPIC } from "@repo/database/sync/notification";
import { agentFollowerSync, agentSync, memberSync } from "@repo/database/sync/tables";
import { AGENT_FOLLOWERS_READ } from "@repo/features/agent-followers-live";
import { and, eq, exists, ne, or, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { SyncMoved } from "../../sync/live-query.js";
import { bindLiveRead, liveRowsStatement } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";

const theirs = alias(member, "their_member");

function memberOfAgentWorkspace(userId: typeof agentTable.userId | typeof agentFollower.userId) {
  return exists(
    queryBuilder
      .select({ one: theirs.id })
      .from(theirs)
      .where(and(eq(theirs.userId, userId), eq(theirs.organizationId, agentTable.organizationId))),
  );
}

function ownerStatement(reached: SQL, agentId: string, narrowed?: SQL) {
  return liveRowsStatement(
    AGENT_FOLLOWERS_READ.parts.owner,
    { columns: { userId: agentTable.userId }, instants: { startedAt: agentTable.createdAt } },
    (selection) =>
      queryBuilder
        .select(selection)
        .from(agentTable)
        .where(
          and(
            eq(agentTable.id, agentId),
            reached,
            memberOfAgentWorkspace(agentTable.userId),
            narrowed,
          ),
        ),
  );
}

function followersStatement(reached: SQL, agentId: string, narrowed?: SQL) {
  return liveRowsStatement(
    AGENT_FOLLOWERS_READ.parts.followers,
    {
      columns: { userId: agentFollower.userId, machines: agentFollower.machines },
      instants: { followedAt: agentFollower.createdAt },
    },
    (selection) =>
      queryBuilder
        .select(selection)
        .from(agentFollower)
        .innerJoin(agentTable, eq(agentTable.id, agentFollower.agentId))
        .where(
          and(
            eq(agentTable.id, agentId),
            reached,
            ne(agentFollower.userId, agentTable.userId),
            memberOfAgentWorkspace(agentFollower.userId),
            agentReadableBy(agentFollower.userId),
            narrowed,
          ),
        ),
  );
}

function movedAgent(moved: SyncMoved): SQL {
  return liveKeysIn(agentTable.id, moved.keys(agentSync, agentTable.id));
}

function movedFollowers(moved: SyncMoved): SQL {
  return (
    or(
      movedAgent(moved),
      liveKeysIn(agentFollower.userId, moved.keys(agentFollowerSync, agentFollower.userId)),
    ) ?? sql`false`
  );
}

function peopleMoved(agentId: string, moved: SyncMoved): SQL {
  const people = moved.topics(memberSync, TOPIC.ACCOUNT);

  const followed = queryBuilder
    .select({ one: sql`1` })
    .from(agentTable)
    .leftJoin(agentFollower, eq(agentFollower.agentId, agentTable.id))
    .where(
      and(
        eq(agentTable.id, agentId),
        or(liveKeysIn(agentTable.userId, people), liveKeysIn(agentFollower.userId, people)),
      ),
    );

  return exists(followed);
}

export const agentFollowersRead = bindLiveRead(AGENT_FOLLOWERS_READ, {
  scope: {
    of: LIVE_SCOPE.UNTASKED_AGENT,
    id: "id",
    alsoLost: ({ id }, moved) => peopleMoved(id, moved),
  },
  reads: [agentFollowerSync],
  topics: ({ userId, id }) => [
    [TOPIC.AGENT, id],
    [TOPIC.ACCOUNT, userId],
  ],
  statements: ({ id }, reached) => ({
    owner: ownerStatement(reached, id),
    followers: followersStatement(reached, id),
  }),
  delta: {
    anyTopic: [memberSync],
    own: { followers: { table: agentFollowerSync, column: agentFollower.userId } },
    statements: ({ id }, moved, reached) => ({
      owner: ownerStatement(reached, id, movedAgent(moved)),
      followers: followersStatement(reached, id, movedFollowers(moved)),
    }),
  },
});
