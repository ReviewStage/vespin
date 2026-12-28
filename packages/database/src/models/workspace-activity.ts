import { AGENT_KIND } from "@repo/features/agent-wire";
import { NO_OWNER } from "@repo/features/owner-wire";
import { and, count, eq, gte, lt, min, sql } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import type { WorkspaceDatabase } from "../core/scoped-db.js";
import { agentTable } from "../schemas/agent.js";
import { agentPullRequest } from "../schemas/agent-pull-request.js";
import { agentRepository } from "../schemas/agent-repository.js";
import { PULL_REQUEST_IDENTITY, PULL_REQUEST_MERGED_AT_MS } from "./agent-pull-requests.js";
import type { AgentStoreEffect } from "./agent-store.js";
import { JOINS_PRIMARY_REPOSITORY } from "./primary-repository.js";

const MonthSchema = Schema.Struct({
  organizationId: Schema.String,
  from: Schema.Date,
  to: Schema.Date,
  member: Schema.NullOr(Schema.String),
});

const StartedSchema = Schema.Struct({
  userId: Schema.String,
  repository: Schema.NullOr(Schema.String),
  agents: Schema.Number,
});

export type WorkspaceAgentsStarted = typeof StartedSchema.Type;

const MergedSchema = Schema.Struct({
  userId: Schema.String,
  repository: Schema.String,
  number: Schema.Number,
});

export type WorkspaceMergedPullRequest = typeof MergedSchema.Type;

const SpanSchema = Schema.Struct({
  organizationId: Schema.String,
  from: Schema.Date,
  to: Schema.Date,
  member: Schema.NullOr(Schema.String),
});

const StartedDaySchema = Schema.Struct({
  day: Schema.String,
  agents: Schema.Number,
});

export type WorkspaceAgentsStartedDay = typeof StartedDaySchema.Type;

const WorkspaceMemberSchema = Schema.Struct({
  organizationId: Schema.String,
  member: Schema.NullOr(Schema.String),
});

const EarliestSchema = Schema.Struct({ earliest: Schema.NullOr(Schema.Date) });

function ofWorkspace(organizationId: string, member: string | null) {
  return member === null
    ? eq(agentTable.organizationId, organizationId)
    : and(eq(agentTable.organizationId, organizationId), eq(agentTable.userId, member));
}

const findStarted = SqlSchema.findAll({
  Request: MonthSchema,
  Result: StartedSchema,
  execute: ({ organizationId, from, to, member }) =>
    Database.use((db) =>
      db
        .select({
          userId: sql<string>`coalesce(${agentTable.userId}, ${NO_OWNER})`,
          repository: agentRepository.repository,
          agents: count(),
        })
        .from(agentTable)
        .leftJoin(agentRepository, JOINS_PRIMARY_REPOSITORY)
        .where(
          and(
            ofWorkspace(organizationId, member),
            eq(agentTable.kind, AGENT_KIND.CODER),
            gte(agentTable.createdAt, from),
            lt(agentTable.createdAt, to),
          ),
        )
        .groupBy(agentTable.userId, agentRepository.repository),
    ),
});

const findMerged = SqlSchema.findAll({
  Request: MonthSchema,
  Result: MergedSchema,
  execute: ({ organizationId, from, to, member }) =>
    Database.use((db) =>
      db
        .selectDistinctOn([agentTable.userId, PULL_REQUEST_IDENTITY], {
          userId: sql<string>`coalesce(${agentTable.userId}, ${NO_OWNER})`,
          repository: agentPullRequest.repository,
          number: agentPullRequest.number,
        })
        .from(agentPullRequest)
        .innerJoin(agentTable, eq(agentTable.id, agentPullRequest.agentId))
        .where(
          and(
            ofWorkspace(organizationId, member),
            eq(agentTable.kind, AGENT_KIND.CODER),
            gte(PULL_REQUEST_MERGED_AT_MS, from.getTime()),
            lt(PULL_REQUEST_MERGED_AT_MS, to.getTime()),
          ),
        ),
    ),
});

const STARTED_DAY = sql<string>`to_char(${agentTable.createdAt} at time zone 'UTC', 'YYYY-MM-DD')`;

const findStartedByDay = SqlSchema.findAll({
  Request: SpanSchema,
  Result: StartedDaySchema,
  execute: ({ organizationId, from, to, member }) =>
    Database.use((db) =>
      db
        .select({ day: STARTED_DAY, agents: count() })
        .from(agentTable)
        .where(
          and(
            ofWorkspace(organizationId, member),
            eq(agentTable.kind, AGENT_KIND.CODER),
            gte(agentTable.createdAt, from),
            lt(agentTable.createdAt, to),
          ),
        )
        .groupBy(STARTED_DAY),
    ),
});

const findEarliest = SqlSchema.findAll({
  Request: WorkspaceMemberSchema,
  Result: EarliestSchema,
  execute: ({ organizationId, member }) =>
    Database.use((db) =>
      db
        .select({ earliest: min(agentTable.createdAt) })
        .from(agentTable)
        .where(ofWorkspace(organizationId, member)),
    ),
});

export function workspaceAgentsStarted(
  db: WorkspaceDatabase,
  from: Date,
  to: Date,
  member: string | null,
): AgentStoreEffect<readonly WorkspaceAgentsStarted[]> {
  return findStarted({ organizationId: db.workspace.id, member, from, to });
}

export function workspaceMergedPullRequests(
  db: WorkspaceDatabase,
  from: Date,
  to: Date,
  member: string | null,
): AgentStoreEffect<readonly WorkspaceMergedPullRequest[]> {
  return findMerged({ organizationId: db.workspace.id, member, from, to });
}

export function workspaceAgentsStartedByDay(
  db: WorkspaceDatabase,
  from: Date,
  to: Date,
  member: string | null,
): AgentStoreEffect<readonly WorkspaceAgentsStartedDay[]> {
  return findStartedByDay({ organizationId: db.workspace.id, from, to, member });
}

export function earliestWorkspaceAgent(
  db: WorkspaceDatabase,
  member: string | null,
): AgentStoreEffect<Date | undefined> {
  return Effect.map(
    findEarliest({ organizationId: db.workspace.id, member }),
    (rows) => rows[0]?.earliest ?? undefined,
  );
}
