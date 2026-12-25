import { PULL_REQUEST_STATE } from "@repo/features/agent-wire";
import { and, desc, eq, sql } from "drizzle-orm";
import { Clock, Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import { findRows } from "../core/rows.js";
import { agentTable, type StoredPullRequest } from "../schemas/agent.js";
import { agentPullRequest } from "../schemas/agent-pull-request.js";
import { recordPullRequestMilestones } from "./agent-milestones.js";
import { type AgentStoreEffect, newlyMerged, PublishedColumnSchema } from "./agent-store.js";
import { agentReachableBy } from "./workspace-store.js";

export const PULL_REQUEST_MERGED_AT_MS = sql<number>`(${agentPullRequest.pullRequest} ->> 'mergedAt')::bigint`;

export const PULL_REQUEST_MERGED = sql<boolean>`(${PULL_REQUEST_MERGED_AT_MS} is not null or ${agentPullRequest.state} = ${PULL_REQUEST_STATE.MERGED})`;

export const PULL_REQUEST_IDENTITY = sql`(lower(${agentPullRequest.repository}), ${agentPullRequest.number})`;

export interface AgentPullRequestRead {
  readonly repository: string;
  readonly headBranch: string;
  readonly pullRequest: StoredPullRequest;
}

export interface AgentPullRequestPublished extends AgentPullRequestRead {
  readonly failedChecks: readonly string[];
}

export interface AgentPullRequestRow extends AgentPullRequestRead {
  readonly createdAt: Date;
}

const AGENT_PULL_REQUEST_ROW_DECODERS = {
  pullRequest: PublishedColumnSchema,
};

const AgentKeySchema = Schema.Struct({ userId: Schema.String, agentId: Schema.String });

const lockAgent = SqlSchema.findOneOption({
  Request: AgentKeySchema,
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, agentId }) =>
    Database.use((db) =>
      db
        .select({ id: agentTable.id })
        .from(agentTable)
        .where(and(eq(agentTable.id, agentId), agentReachableBy(userId)))
        .limit(1)
        .for("update", { of: agentTable }),
    ),
});

const findAgentPullRequests = findRows({
  Request: AgentKeySchema,
  decode: AGENT_PULL_REQUEST_ROW_DECODERS,
  execute: ({ userId, agentId }) =>
    Database.use((db) =>
      db
        .select({
          repository: agentPullRequest.repository,
          headBranch: agentPullRequest.headBranch,
          pullRequest: agentPullRequest.pullRequest,
          createdAt: agentPullRequest.createdAt,
        })
        .from(agentPullRequest)
        .innerJoin(agentTable, eq(agentTable.id, agentPullRequest.agentId))
        .where(and(eq(agentPullRequest.agentId, agentId), agentReachableBy(userId)))
        .orderBy(desc(agentPullRequest.createdAt), desc(agentPullRequest.number)),
    ),
});

const findTaskPullRequests = findRows({
  Request: Schema.Struct({ userId: Schema.String, taskId: Schema.String }),
  decode: AGENT_PULL_REQUEST_ROW_DECODERS,
  execute: ({ userId, taskId }) =>
    Database.use((db) =>
      db
        .select({
          repository: agentPullRequest.repository,
          headBranch: agentPullRequest.headBranch,
          pullRequest: agentPullRequest.pullRequest,
          createdAt: agentPullRequest.createdAt,
        })
        .from(agentPullRequest)
        .innerJoin(agentTable, eq(agentTable.id, agentPullRequest.agentId))
        .where(and(eq(agentTable.taskId, taskId), agentReachableBy(userId)))
        .orderBy(desc(agentPullRequest.createdAt), desc(agentPullRequest.number)),
    ),
});

const upsertAgentPullRequest = SqlSchema.void({
  Request: Schema.Struct({
    agentId: Schema.String,
    repository: Schema.String,
    headBranch: Schema.String,
    pullRequest: PublishedColumnSchema,
  }),
  execute: ({ agentId, repository, headBranch, pullRequest }) =>
    Database.use((db) =>
      db
        .insert(agentPullRequest)
        .values({ agentId, repository, number: pullRequest.number, headBranch, pullRequest })
        .onConflictDoUpdate({
          target: [agentPullRequest.agentId, agentPullRequest.repository, agentPullRequest.number],
          set: {
            headBranch: sql`excluded.head_branch`,
            pullRequest: sql`excluded.pull_request`,
          },
        }),
    ),
});

function sameAs(row: AgentPullRequestRead, read: AgentPullRequestRead): boolean {
  return (
    row.pullRequest.number === read.pullRequest.number &&
    row.repository.toLowerCase() === read.repository.toLowerCase()
  );
}

export function readAgentPullRequests(
  userId: string,
  agentId: string,
): AgentStoreEffect<readonly AgentPullRequestRow[]> {
  return findAgentPullRequests({ userId, agentId });
}

export function readTaskPullRequests(
  userId: string,
  taskId: string,
): AgentStoreEffect<readonly AgentPullRequestRow[]> {
  return findTaskPullRequests({ userId, taskId });
}

export function recordAgentPullRequests(
  userId: string,
  agentId: string,
  reads: readonly AgentPullRequestPublished[],
): AgentStoreEffect<number> {
  if (reads.length === 0) return Effect.succeed(0);

  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        if (Option.isNone(yield* lockAgent({ userId, agentId }))) return 0;
        const kept = yield* findAgentPullRequests({ userId, agentId });
        const at = new Date(yield* Clock.currentTimeMillis);
        let firstMerged = 0;

        for (const read of reads) {
          const before = kept.find((row) => sameAs(row, read));

          if (before?.pullRequest.state === PULL_REQUEST_STATE.MERGED) continue;

          if (newlyMerged(before?.pullRequest ?? null, read.pullRequest)) firstMerged += 1;
          yield* upsertAgentPullRequest({
            agentId,
            repository: before?.repository ?? read.repository,
            headBranch: read.headBranch,
            pullRequest: read.pullRequest,
          });
          yield* recordPullRequestMilestones(agentId, before?.pullRequest, read, at);
        }

        return firstMerged;
      }),
    ),
  );
}
