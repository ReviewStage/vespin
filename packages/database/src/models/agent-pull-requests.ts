import { PULL_REQUEST_STATE } from "@repo/features/agent-wire";
import { desc, eq, type SQL, sql } from "drizzle-orm";
import { Clock, Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { MemberDatabaseSchema } from "../core/member-database.js";
import { Database } from "../core/query.js";
import { findRows } from "../core/rows.js";
import type { MemberDatabase } from "../core/scoped-db.js";
import { agentTable, type StoredPullRequest } from "../schemas/agent.js";
import { agentPullRequest } from "../schemas/agent-pull-request.js";
import { recordPullRequestMilestones } from "./agent-milestones.js";
import { type AgentStoreEffect, newlyMerged, PublishedColumnSchema } from "./agent-store.js";
import { repositoryIdNamed, resolvedRepositoryId } from "./repository-ids.js";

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

const AgentKeySchema = Schema.Struct({ db: MemberDatabaseSchema, agentId: Schema.String });

const AGENT_PULL_REQUEST_COLUMNS = {
  repository: agentPullRequest.repository,
  headBranch: agentPullRequest.headBranch,
  pullRequest: agentPullRequest.pullRequest,
  createdAt: agentPullRequest.createdAt,
} as const;

function selectReached(db: MemberDatabase, where: SQL) {
  return db
    .selectAgents(AGENT_PULL_REQUEST_COLUMNS, where)
    .innerJoin(agentPullRequest, eq(agentPullRequest.agentId, agentTable.id))
    .orderBy(desc(agentPullRequest.createdAt), desc(agentPullRequest.number));
}

const lockAgent = SqlSchema.findOneOption({
  Request: AgentKeySchema,
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ db, agentId }) =>
    db
      .selectAgents({ id: agentTable.id }, eq(agentTable.id, agentId))
      .limit(1)
      .for("update", { of: agentTable }),
});

const findAgentPullRequests = findRows({
  Request: AgentKeySchema,
  decode: AGENT_PULL_REQUEST_ROW_DECODERS,
  execute: ({ db, agentId }) => selectReached(db, eq(agentTable.id, agentId)),
});

const findTaskPullRequests = findRows({
  Request: Schema.Struct({ db: MemberDatabaseSchema, taskId: Schema.String }),
  decode: AGENT_PULL_REQUEST_ROW_DECODERS,
  execute: ({ db, taskId }) => selectReached(db, eq(agentTable.taskId, taskId)),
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
        .values({
          agentId,
          repository,
          repositoryId: repositoryIdNamed(repository),
          number: pullRequest.number,
          headBranch,
          pullRequest,
        })
        .onConflictDoUpdate({
          target: [agentPullRequest.agentId, agentPullRequest.repository, agentPullRequest.number],
          set: {
            repositoryId: resolvedRepositoryId(agentPullRequest.repositoryId),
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
  db: MemberDatabase,
  keyedAgentId: string,
): AgentStoreEffect<readonly AgentPullRequestRow[]> {
  return findAgentPullRequests({ db, agentId: keyedAgentId });
}

export function readTaskPullRequests(
  db: MemberDatabase,
  taskId: string,
): AgentStoreEffect<readonly AgentPullRequestRow[]> {
  return findTaskPullRequests({ db, taskId });
}

export function recordAgentPullRequests(
  db: MemberDatabase,
  keyedAgentId: string,
  reads: readonly AgentPullRequestPublished[],
): AgentStoreEffect<number> {
  if (reads.length === 0) return Effect.succeed(0);

  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        if (Option.isNone(yield* lockAgent({ db, agentId: keyedAgentId }))) return 0;
        const kept = yield* findAgentPullRequests({ db, agentId: keyedAgentId });
        const at = new Date(yield* Clock.currentTimeMillis);
        let firstMerged = 0;

        for (const read of reads) {
          const before = kept.find((row) => sameAs(row, read));

          if (before?.pullRequest.state === PULL_REQUEST_STATE.MERGED) continue;

          if (newlyMerged(before?.pullRequest ?? null, read.pullRequest)) firstMerged += 1;
          yield* upsertAgentPullRequest({
            agentId: keyedAgentId,
            repository: before?.repository ?? read.repository,
            headBranch: read.headBranch,
            pullRequest: read.pullRequest,
          });
          yield* recordPullRequestMilestones(keyedAgentId, before?.pullRequest, read, at);
        }

        return firstMerged;
      }),
    ),
  );
}
