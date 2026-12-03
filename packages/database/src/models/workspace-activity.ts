/**
 * workspace-activity.ts -- one workspace's month of work: the coding agents its members started and the pull requests those agents merged.
 *
 * An agent counts in the UTC month it was started in, under its starter and
 * the repository it was started on. A pull request counts in the UTC month
 * GitHub says it merged in (`mergedAt` of its row's last read), once for each
 * member whose coding agent it is linked to (a Manager's are left out, as its
 * start is), under the repository it is in; two
 * agents of one member linked to it count it once. Only rows still on record
 * count: an agent deleted with its task takes its pull requests with it.
 * Every read names its workspace, so none answers another workspace's work.
 */

import { AGENT_KIND } from "@repo/features/agent-wire";
import { and, count, eq, gte, lt, sql } from "drizzle-orm";
import { Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { agentPullRequest } from "../schemas/agent-pull-request.js";
import type { AgentStoreEffect } from "./agent-store.js";
import { utcMonthOf } from "./usage-charges.js";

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

/** How many coding agents a member started on a repository in a month; none on record under a null one. */
export type WorkspaceAgentsStarted = typeof StartedSchema.Type;

const MergedSchema = Schema.Struct({
  userId: Schema.String,
  repository: Schema.String,
  number: Schema.Number,
});

/** One pull request merged in a month, by the repository it is in and its number, under a member whose agent it is linked to. */
export type WorkspaceMergedPullRequest = typeof MergedSchema.Type;

/** When a pull request merged, in milliseconds, as its row's last read of GitHub says. */
const MERGED_AT = sql<number>`(${agentPullRequest.pullRequest}->>'mergedAt')::bigint`;

/** The workspace's agents, the named member's alone where one is named. */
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
          userId: agentTable.userId,
          repository: agentTable.repository,
          agents: count(),
        })
        .from(agentTable)
        .where(
          and(
            ofWorkspace(organizationId, member),
            eq(agentTable.kind, AGENT_KIND.CODER),
            gte(agentTable.createdAt, from),
            lt(agentTable.createdAt, to),
          ),
        )
        .groupBy(agentTable.userId, agentTable.repository),
    ),
});

const findMerged = SqlSchema.findAll({
  Request: MonthSchema,
  Result: MergedSchema,
  execute: ({ organizationId, from, to, member }) =>
    Database.use((db) =>
      db
        .selectDistinct({
          userId: agentTable.userId,
          repository: agentPullRequest.repository,
          number: agentPullRequest.number,
        })
        .from(agentPullRequest)
        .innerJoin(agentTable, eq(agentTable.id, agentPullRequest.agentId))
        .where(
          and(
            ofWorkspace(organizationId, member),
            eq(agentTable.kind, AGENT_KIND.CODER),
            gte(MERGED_AT, from.getTime()),
            lt(MERGED_AT, to.getTime()),
          ),
        ),
    ),
});

/** The coding agents the workspace's members started in the UTC month the instant falls in, by starter and repository, or the named member's own alone. */
export function workspaceMonthAgentsStarted(
  organizationId: string,
  instant: Date,
  member: string | null,
): AgentStoreEffect<readonly WorkspaceAgentsStarted[]> {
  return findStarted({ organizationId, member, ...utcMonthOf(instant) });
}

/** The pull requests the workspace's agents merged in the UTC month the instant falls in, once for each member whose agent each is linked to, or the named member's own alone. */
export function workspaceMonthMergedPullRequests(
  organizationId: string,
  instant: Date,
  member: string | null,
): AgentStoreEffect<readonly WorkspaceMergedPullRequest[]> {
  return findMerged({ organizationId, member, ...utcMonthOf(instant) });
}
