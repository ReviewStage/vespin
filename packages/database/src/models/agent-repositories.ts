import { and, asc, eq, inArray, type SQL, sql } from "drizzle-orm";
import { Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, queryBuilder } from "../core/query.js";
import { findRows } from "../core/rows.js";
import { agentTable, type StoredPullRequest } from "../schemas/agent.js";
import { agentRepository } from "../schemas/agent-repository.js";
import {
  type AgentStoreEffect,
  PublishedColumnSchema,
  pullRequestOfBranch,
} from "./agent-store.js";
import { agentReachableBy } from "./workspace-store.js";

export interface AgentRepositoryEntry {
  readonly repository: string;
  readonly headBranch: string | null;
  readonly pullRequest: StoredPullRequest | null;
}

const findAgentRepositories = findRows({
  Request: Schema.Struct({ userId: Schema.String, agentId: Schema.String }),
  decode: { pullRequest: Schema.NullOr(PublishedColumnSchema) },
  execute: ({ userId, agentId }) =>
    Database.use((db) =>
      db
        .select({
          repository: agentRepository.repository,
          headBranch: agentRepository.headBranch,
          pullRequest: pullRequestOfBranch(
            agentTable.id,
            agentRepository.repository,
            agentRepository.headBranch,
          ),
        })
        .from(agentRepository)
        .innerJoin(agentTable, eq(agentTable.id, agentRepository.agentId))
        .where(and(eq(agentTable.id, agentId), agentReachableBy(userId)))
        .orderBy(asc(agentRepository.position)),
    ),
});

export function readAgentRepositories(
  userId: string,
  agentId: string,
): AgentStoreEffect<readonly AgentRepositoryEntry[]> {
  return findAgentRepositories({ userId, agentId });
}

function extraOf(userId: string, agentId: string, repository: string): SQL | undefined {
  return and(
    eq(agentRepository.agentId, agentId),
    eq(sql`lower(${agentRepository.repository})`, repository.toLowerCase()),
    inArray(
      agentRepository.agentId,
      queryBuilder
        .select({ id: agentTable.id })
        .from(agentTable)
        .where(and(eq(agentTable.id, agentId), agentReachableBy(userId))),
    ),
  );
}

const ExtraKeySchema = Schema.Struct({
  userId: Schema.String,
  agentId: Schema.String,
  repository: Schema.String,
});

const updateExtraHead = SqlSchema.void({
  Request: Schema.Struct({ ...ExtraKeySchema.fields, headBranch: Schema.String }),
  execute: ({ userId, agentId, repository, headBranch }) =>
    Database.use((db) =>
      db
        .update(agentRepository)
        .set({ headBranch })
        .where(extraOf(userId, agentId, repository)),
    ),
});

export function recordAgentRepositoryHead(
  userId: string,
  agentId: string,
  repository: string,
  headBranch: string,
): AgentStoreEffect<void> {
  return updateExtraHead({ userId, agentId, repository, headBranch });
}
