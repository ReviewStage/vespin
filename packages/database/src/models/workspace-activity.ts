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
import { agentWithheldFrom } from "./workspace-store.js";

const MonthSchema = Schema.Struct({
  organizationId: Schema.String,
  from: Schema.Date,
  to: Schema.Date,
  member: Schema.NullOr(Schema.String),
});

const StartedSchema = Schema.Struct({
  userId: Schema.String,
  repository: Schema.NullOr(Schema.String),
  withheld: Schema.Boolean,
  agents: Schema.Number,
});

export type WorkspaceAgentsStarted = typeof StartedSchema.Type;

const MergedSchema = Schema.Struct({
  userId: Schema.String,
  repository: Schema.String,
  number: Schema.Number,
  withheld: Schema.Boolean,
});

export type WorkspaceMergedPullRequest = typeof MergedSchema.Type;

const SpanSchema = Schema.Struct({
  ...MonthSchema.fields,
  timeZone: Schema.String,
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

const findStarted = (viewer: WorkspaceDatabase) =>
  SqlSchema.findAll({
    Request: MonthSchema,
    Result: StartedSchema,
    execute: ({ organizationId, from, to, member }) =>
      Database.use((db) => {
        const withheld = agentWithheldFrom(viewer);

        const started = db
          .select({
            userId: sql<string>`coalesce(${agentTable.userId}, ${NO_OWNER})`.as("user_id"),
            withheld: withheld.as("withheld"),
            repository: sql<
              string | null
            >`case when not ${withheld} then ${agentRepository.repository} end`.as("repository"),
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
          .as("started");

        return db
          .select({
            userId: started.userId,
            repository: started.repository,
            withheld: started.withheld,
            agents: count(),
          })
          .from(started)
          .groupBy(started.userId, started.repository, started.withheld);
      }),
  });

const findMerged = (viewer: WorkspaceDatabase) =>
  SqlSchema.findAll({
    Request: MonthSchema,
    Result: MergedSchema,
    execute: ({ organizationId, from, to, member }) =>
      Database.use((db) => {
        const withheld = agentWithheldFrom(viewer);

        return db
          .selectDistinctOn([agentTable.userId, PULL_REQUEST_IDENTITY], {
            userId: sql<string>`coalesce(${agentTable.userId}, ${NO_OWNER})`,
            repository: agentPullRequest.repository,
            number: agentPullRequest.number,
            withheld,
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
          )
          .orderBy(agentTable.userId, PULL_REQUEST_IDENTITY, withheld);
      }),
  });

const findStartedByDay = SqlSchema.findAll({
  Request: SpanSchema,
  Result: StartedDaySchema,
  execute: ({ organizationId, from, to, member, timeZone }) =>
    Database.use((db) => {
      const day =
        sql<string>`to_char(${agentTable.createdAt} at time zone ${timeZone}, 'YYYY-MM-DD')`.as(
          "day",
        );

      return db
        .select({ day, agents: count() })
        .from(agentTable)
        .where(
          and(
            ofWorkspace(organizationId, member),
            eq(agentTable.kind, AGENT_KIND.CODER),
            gte(agentTable.createdAt, from),
            lt(agentTable.createdAt, to),
          ),
        )
        .groupBy(day);
    }),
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
  return findStarted(db)({ organizationId: db.workspace.id, member, from, to });
}

export function workspaceMergedPullRequests(
  db: WorkspaceDatabase,
  from: Date,
  to: Date,
  member: string | null,
): AgentStoreEffect<readonly WorkspaceMergedPullRequest[]> {
  return findMerged(db)({ organizationId: db.workspace.id, member, from, to });
}

export function workspaceAgentsStartedByDay(
  db: WorkspaceDatabase,
  from: Date,
  to: Date,
  member: string | null,
  timeZone: string,
): AgentStoreEffect<readonly WorkspaceAgentsStartedDay[]> {
  return findStartedByDay({ organizationId: db.workspace.id, from, to, member, timeZone });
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
