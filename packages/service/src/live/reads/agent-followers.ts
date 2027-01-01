import { liveKeysIn } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import type { ScopedQueries } from "@repo/database/core/scoped-db";
import { followerOf } from "@repo/database/models/follower-rows";
import { agentReadableBy } from "@repo/database/models/workspace-store";
import { agentTable } from "@repo/database/schemas/agent";
import { member } from "@repo/database/schemas/auth";
import { follower } from "@repo/database/schemas/follower";
import { FOLLOWER_TARGET } from "@repo/database/storage-vocabulary";
import { TOPIC } from "@repo/database/sync/notification";
import { agentSync, followerSync, memberSync } from "@repo/database/sync/tables";
import { AGENT_FOLLOWERS_READ } from "@repo/features/agent-followers-live";
import type { AgentFollowerWire } from "@repo/features/agent-followers-wire";
import { and, eq, exists, isNull, or, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { SyncMoved } from "../../sync/live-query.js";
import { liveRowsStatement } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";
import { type ServeArgs, serveRows } from "../serve.js";

const theirs = alias(member, "their_member");

function memberOfAgentWorkspace(userId: typeof agentTable.userId | typeof follower.userId) {
  return exists(
    queryBuilder
      .select({ one: theirs.id })
      .from(theirs)
      .where(and(eq(theirs.userId, userId), eq(theirs.organizationId, agentTable.organizationId))),
  );
}

function ownerStatement(db: ScopedQueries, ordered: boolean, agentId: string, narrowed?: SQL) {
  return liveRowsStatement(
    AGENT_FOLLOWERS_READ.parts.owner,
    {
      ordered,
      columns: { userId: sql<string>`${agentTable.userId}` },
      instants: { startedAt: agentTable.createdAt },
    },
    (selection) =>
      db.selectAgents(
        selection,
        and(
          eq(agentTable.id, agentId),
          isNull(agentTable.taskId),
          memberOfAgentWorkspace(agentTable.userId),
          narrowed,
        ),
      ),
  );
}

function followersStatement(db: ScopedQueries, ordered: boolean, agentId: string, narrowed?: SQL) {
  return liveRowsStatement(
    AGENT_FOLLOWERS_READ.parts.followers,
    {
      ordered,
      columns: { userId: follower.userId, machines: follower.machines },
      instants: { followedAt: follower.createdAt },
    },
    (selection) =>
      db
        .selectAgentFollowers(
          selection,
          and(
            eq(agentTable.id, agentId),
            isNull(agentTable.taskId),
            sql`${follower.userId} is distinct from ${agentTable.userId}`,
            memberOfAgentWorkspace(follower.userId),
            agentReadableBy(follower.userId),
            narrowed,
          ),
        )
        .innerJoin(agentTable, eq(agentTable.id, follower.targetId)),
  );
}

function movedAgent(moved: SyncMoved): SQL {
  return liveKeysIn(agentTable.id, moved.keys(agentSync, agentTable.id));
}

function movedFollowers(moved: SyncMoved): SQL {
  return (
    or(movedAgent(moved), liveKeysIn(follower.userId, moved.keys(followerSync, follower.userId))) ??
    sql`false`
  );
}

function peopleMoved(agentId: string, moved: SyncMoved): SQL {
  const people = moved.topics(memberSync, TOPIC.ACCOUNT);

  const followed = queryBuilder
    .select({ one: sql`1` })
    .from(agentTable)
    .leftJoin(follower, followerOf(FOLLOWER_TARGET.AGENT, agentTable.id))
    .where(
      and(
        eq(agentTable.id, agentId),
        or(liveKeysIn(agentTable.userId, people), liveKeysIn(follower.userId, people)),
      ),
    );

  return exists(followed);
}

export const agentFollowersServed = serveRows(
  AGENT_FOLLOWERS_READ,
  (db, { input: id, moved }: ServeArgs<string>) =>
    (ordered) => ({
      owner: ownerStatement(db, ordered, id, moved === undefined ? undefined : movedAgent(moved)),
      followers: followersStatement(
        db,
        ordered,
        id,
        moved === undefined ? undefined : movedFollowers(moved),
      ),
    }),
  {
    scope: {
      of: LIVE_SCOPE.UNTASKED_AGENT,
      id: "id",
      alsoLost: ({ id }, moved) => peopleMoved(id, moved),
    },
    reads: [followerSync],
    topics: ({ userId, id }) => [
      [TOPIC.AGENT, id],
      [TOPIC.ACCOUNT, userId],
    ],
    delta: {
      anyTopic: [memberSync],
      own: { followers: { table: followerSync, column: follower.userId } },
    },
    input: ({ id }) => id,
    answer: ({ owner, followers }): readonly AgentFollowerWire[] => [
      ...owner.map(({ userId }) => ({ userId, owner: true, machines: true })),
      ...followers.map(({ userId, machines }) => ({ userId, owner: false, machines })),
    ],
  },
);

export const agentFollowersRead = agentFollowersServed.live;
