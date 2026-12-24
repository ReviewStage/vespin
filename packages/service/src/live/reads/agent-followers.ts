import { liveKeysIn } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { readVisibleAgent } from "@repo/database/models/agent-store";
import { agentReachableBy, agentReadableBy } from "@repo/database/models/workspace-store";
import { agentTable } from "@repo/database/schemas/agent";
import { agentFollower } from "@repo/database/schemas/agent-follower";
import { member } from "@repo/database/schemas/auth";
import { TOPIC } from "@repo/database/sync/notification";
import {
  agentFollowerSync,
  agentSync,
  githubPersonalTokenSync,
  githubRepositoryReadSync,
  managerMemberSync,
  memberSync,
} from "@repo/database/sync/tables";
import { AGENT_FOLLOWERS_READ } from "@repo/features/agent-followers-live";
import { and, eq, exists, isNull, ne, or, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Effect, Option } from "effect";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../../http/http-effect.js";
import type { SyncMoved } from "../../sync/live-query.js";
import { bindLiveRead, liveRowsStatement } from "../live-read-binding.js";
import { lostAgent, TASK_ADMISSION_TABLES } from "./task-reach.js";

const theirs = alias(member, "their_member");

function memberOfAgentWorkspace(userId: typeof agentTable.userId | typeof agentFollower.userId) {
  return exists(
    queryBuilder
      .select({ one: theirs.id })
      .from(theirs)
      .where(and(eq(theirs.userId, userId), eq(theirs.organizationId, agentTable.organizationId))),
  );
}

function reachedAgent(userId: string, agentId: string): SQL | undefined {
  return and(eq(agentTable.id, agentId), isNull(agentTable.taskId), agentReachableBy(userId));
}

function readerJoin(userId: string) {
  return and(eq(member.organizationId, agentTable.organizationId), eq(member.userId, userId));
}

function ownerStatement(userId: string, agentId: string, narrowed?: SQL) {
  return liveRowsStatement(
    AGENT_FOLLOWERS_READ.parts.owner,
    { columns: { userId: agentTable.userId }, instants: { startedAt: agentTable.createdAt } },
    (selection) =>
      queryBuilder
        .select(selection)
        .from(agentTable)
        .innerJoin(member, readerJoin(userId))
        .where(
          and(reachedAgent(userId, agentId), memberOfAgentWorkspace(agentTable.userId), narrowed),
        ),
  );
}

function followersStatement(userId: string, agentId: string, narrowed?: SQL) {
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
        .innerJoin(member, readerJoin(userId))
        .where(
          and(
            reachedAgent(userId, agentId),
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
  reads: [
    agentFollowerSync,
    agentSync,
    memberSync,
    githubPersonalTokenSync,
    githubRepositoryReadSync,
    managerMemberSync,
  ],
  topics: ({ userId, id }) => [
    [TOPIC.AGENT, id],
    [TOPIC.ACCOUNT, userId],
  ],
  statements: ({ userId, id }) => ({
    owner: ownerStatement(userId, id),
    followers: followersStatement(userId, id),
  }),
  delta: {
    whole: TASK_ADMISSION_TABLES,
    anyTopic: [memberSync],
    own: { followers: { table: agentFollowerSync, column: agentFollower.userId } },
    lost: ({ userId, id }, moved) =>
      lostAgent(id, reachedAgent(userId, id) ?? sql`false`, peopleMoved(id, moved)),
    statements: ({ userId, id }, moved) => ({
      owner: ownerStatement(userId, id, movedAgent(moved)),
      followers: followersStatement(userId, id, movedFollowers(moved)),
    }),
  },
  admit: ({ userId, id }) =>
    Effect.flatMap(hostedStoreOrUnavailable(readVisibleAgent(userId, id)), (agent) =>
      Option.isSome(agent) && agent.value.taskId === null
        ? Effect.void
        : Effect.fail(HOSTED_REFUSAL.NOT_FOUND),
    ),
});
