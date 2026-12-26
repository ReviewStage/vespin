import type { AgentRepository } from "@repo/features/agent-wire";
import { GITHUB_ACCESS, type GitHubAccess } from "@repo/features/github-repositories-wire";
import { sameRepository } from "@repo/wire";
import { and, asc, eq, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import { findRows } from "../core/rows.js";
import { agentTable, type StoredPullRequest } from "../schemas/agent.js";
import { agentRepository } from "../schemas/agent-repository.js";
import {
  type AgentStoreEffect,
  PublishedColumnSchema,
  pullRequestOfBranch,
} from "./agent-store.js";
import { agentReachableBy } from "./workspace-store.js";

export interface AgentRepositoryEntry extends AgentRepository {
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
          baseBranch: agentRepository.baseBranch,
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

export const REPOSITORIES_OF_AGENT = sql<
  readonly AgentRepository[]
>`array(select jsonb_build_object('repository', ${agentRepository.repository}, 'baseBranch', ${agentRepository.baseBranch}, 'headBranch', ${agentRepository.headBranch}) from ${agentRepository} where ${agentRepository.agentId} = ${agentTable.id} order by ${agentRepository.position})`;

export function besideOwn(
  own: string | null,
  repositories: readonly AgentRepositoryEntry[],
): readonly AgentRepositoryEntry[] {
  return repositories.filter((each) => !sameRepository(each.repository, own));
}

const POSITION = { OWN: 0 } as const;

const lockReachableAgent = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, agentId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, agentId }) =>
    Database.use((db) =>
      db
        .select({ id: agentTable.id })
        .from(agentTable)
        .where(and(eq(agentTable.id, agentId), agentReachableBy(userId)))
        .for("update", { of: agentTable }),
    ),
});

const HeadSchema = Schema.Struct({
  agentId: Schema.String,
  repository: Schema.String,
  headBranch: Schema.String,
});

const NewHeadSchema = Schema.Struct({
  ...HeadSchema.fields,
  githubAccess: Schema.Literals(Object.values(GITHUB_ACCESS)),
});

const updateHead = SqlSchema.findAll({
  Request: HeadSchema,
  Result: Schema.Struct({ position: Schema.Int }),
  execute: ({ agentId, repository, headBranch }) =>
    Database.use((db) =>
      db
        .update(agentRepository)
        .set({ headBranch })
        .where(
          and(
            eq(agentRepository.agentId, agentId),
            eq(sql`lower(${agentRepository.repository})`, repository.toLowerCase()),
          ),
        )
        .returning({ position: agentRepository.position }),
    ),
});

const insertHead = SqlSchema.void({
  Request: NewHeadSchema,
  execute: ({ agentId, repository, headBranch, githubAccess }) =>
    Database.use((db) =>
      db.insert(agentRepository).values({
        agentId,
        position: sql`(select coalesce(max(position), ${POSITION.OWN}::int) + 1 from agent_repository where agent_id = ${agentId})`,
        repository,
        headBranch,
        githubAccess,
      }),
    ),
});

export function recordAgentRepositoryHead(
  userId: string,
  agentId: string,
  repository: string,
  headBranch: string,
  githubAccess: GitHubAccess,
): AgentStoreEffect<void> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        if (Option.isNone(yield* lockReachableAgent({ userId, agentId }))) return;
        const head = { agentId, repository, headBranch };

        if ((yield* updateHead(head)).length === 0) {
          yield* insertHead({ ...head, githubAccess });
        }
      }),
    ),
  );
}
