import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import {
  and,
  eq,
  gte,
  isNotNull,
  isNull,
  ne,
  notExists,
  or,
  type SQLWrapper,
  sql,
} from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, queryBuilder } from "../core/query.js";
import { findRows } from "../core/rows.js";
import type { MemberDatabase } from "../core/scoped-db.js";
import { agentTable } from "../schemas/agent.js";
import { agentRepository } from "../schemas/agent-repository.js";
import { member } from "../schemas/auth.js";
import { githubPersonalToken } from "../schemas/github-personal-token.js";
import { githubRepository } from "../schemas/github-repository.js";
import { githubRepositoryRead } from "../schemas/github-repository-read.js";
import { task } from "../schemas/task.js";
import { workspaceRepository } from "../schemas/workspace-repository.js";
import { JOINS_PRIMARY_REPOSITORY } from "./primary-repository.js";
import { repositoryIdNamed, resolvedRepositoryId } from "./repository-ids.js";
import type { TaskStoreEffect } from "./task-store.js";

export interface RepositoryRead {
  readonly repository: string;
  readonly readable: boolean;
}

const UNASKED_REQUEST = Schema.Struct({ userId: Schema.String, since: Schema.Date });

function askedSince(userId: string, repository: SQLWrapper, since: Date) {
  return queryBuilder
    .select({ one: githubRepositoryRead.userId })
    .from(githubRepositoryRead)
    .where(
      and(
        eq(githubRepositoryRead.userId, userId),
        eq(githubRepositoryRead.repository, sql`lower(${repository})`),
        gte(githubRepositoryRead.checkedAt, since),
      ),
    );
}

const findUnaskedTaskRepositories = findRows({
  Request: UNASKED_REQUEST,
  execute: ({ userId, since }) =>
    Database.use((db) =>
      db
        .selectDistinct({ repository: sql<string>`lower(${task.repository})` })
        .from(member)
        .innerJoin(task, eq(task.organizationId, member.organizationId))
        .where(
          and(
            eq(member.userId, userId),
            eq(task.githubAccess, GITHUB_ACCESS.TOKEN),
            or(isNull(task.userId), ne(task.userId, userId)),
            isNotNull(task.repository),
            notExists(askedSince(userId, task.repository, since)),
          ),
        ),
    ),
});

const findUnaskedAgentRepositories = findRows({
  Request: UNASKED_REQUEST,
  execute: ({ userId, since }) =>
    Database.use((db) =>
      db
        .selectDistinct({ repository: sql<string>`lower(${agentRepository.repository})` })
        .from(member)
        .innerJoin(agentTable, eq(agentTable.organizationId, member.organizationId))
        .innerJoin(agentRepository, JOINS_PRIMARY_REPOSITORY)
        .where(
          and(
            eq(member.userId, userId),
            eq(agentTable.githubAccess, GITHUB_ACCESS.TOKEN),
            sql`${agentTable.userId} is distinct from ${userId}`,
            notExists(askedSince(userId, agentRepository.repository, since)),
          ),
        ),
    ),
});

const findUnaskedConnectedRepositories = findRows({
  Request: UNASKED_REQUEST,
  execute: ({ userId, since }) =>
    Database.use((db) =>
      db
        .selectDistinct({ repository: sql<string>`lower(${githubRepository.fullName})` })
        .from(member)
        .innerJoin(
          workspaceRepository,
          eq(workspaceRepository.organizationId, member.organizationId),
        )
        .innerJoin(
          githubRepository,
          eq(githubRepository.id, workspaceRepository.githubRepositoryId),
        )
        .where(
          and(
            eq(member.userId, userId),
            isNotNull(workspaceRepository.tokenAddedAt),
            notExists(askedSince(userId, githubRepository.fullName, since)),
          ),
        ),
    ),
});

const upsertRead = SqlSchema.void({
  Request: Schema.Struct({
    userId: Schema.String,
    repository: Schema.String,
    readable: Schema.Boolean,
    now: Schema.Date,
  }),
  execute: ({ userId, repository, readable, now }) =>
    Database.use((db) =>
      db
        .insert(githubRepositoryRead)
        .values({
          userId,
          repository,
          repositoryId: repositoryIdNamed(repository),
          readable,
          checkedAt: now,
        })
        .onConflictDoUpdate({
          target: [githubRepositoryRead.userId, githubRepositoryRead.repository],
          set: {
            repositoryId: resolvedRepositoryId(githubRepositoryRead.repositoryId),
            readable,
            checkedAt: now,
          },
        }),
    ),
});

const lockTokenSeal = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: Schema.Struct({ sealedToken: Schema.String }),
  execute: (userId) =>
    Database.use((db) =>
      db
        .select({ sealedToken: githubPersonalToken.sealedToken })
        .from(githubPersonalToken)
        .where(eq(githubPersonalToken.userId, userId))
        .for("update"),
    ),
});

const deleteReads = SqlSchema.void({
  Request: Schema.String,
  execute: (userId) =>
    Database.use((db) =>
      db.delete(githubRepositoryRead).where(eq(githubRepositoryRead.userId, userId)),
    ),
});

export function unaskedTokenRepositories(
  db: MemberDatabase,
  since: Date,
): TaskStoreEffect<readonly string[]> {
  const { userId } = db;

  return Effect.gen(function* () {
    const tasks = yield* findUnaskedTaskRepositories({ userId, since });
    const agents = yield* findUnaskedAgentRepositories({ userId, since });

    const connected = yield* findUnaskedConnectedRepositories({ userId, since });

    return [...new Set([...tasks, ...agents, ...connected].map((row) => row.repository))];
  });
}

export function recordRepositoryReads(
  db: MemberDatabase,
  sealedToken: string,
  reads: readonly RepositoryRead[],
  now: Date,
): TaskStoreEffect<boolean> {
  const { userId } = db;

  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const held = yield* lockTokenSeal(userId);

        if (Option.getOrUndefined(held)?.sealedToken !== sealedToken) return false;

        for (const read of reads) {
          const repository = read.repository.toLowerCase();
          yield* upsertRead({ userId, repository, readable: read.readable, now });
        }

        return true;
      }),
    ),
  );
}

export function forgetRepositoryReads(db: MemberDatabase): TaskStoreEffect<void> {
  return deleteReads(db.userId);
}
