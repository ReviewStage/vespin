import { AGENT_KIND } from "@repo/features/agent-wire";
import { NO_OWNER } from "@repo/features/owner-wire";
import { and, eq, ne, not, or, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import type { WorkspaceDatabase } from "../core/scoped-db.js";
import { agentTable } from "../schemas/agent.js";
import type { AgentStoreEffect } from "./agent-store.js";
import { agentVisibleTo, agentWithheldFrom } from "./workspace-store.js";

export const UsageScopeSchema = Schema.Struct({
  member: Schema.NullOr(Schema.String),
  managerId: Schema.NullOr(Schema.String),
  includeAgents: Schema.Boolean,
});

export type UsageScope = typeof UsageScopeSchema.Type;

export const usageManager = alias(agentTable, "usage_manager");

export const JOINS_USAGE_MANAGER = and(
  eq(usageManager.organizationId, agentTable.organizationId),
  eq(usageManager.kind, AGENT_KIND.MANAGER),
  sql`${usageManager.id} = case when ${agentTable.kind} = ${AGENT_KIND.MANAGER} then ${agentTable.id} else ${agentTable.startedByAgentId} end`,
);

function underManager(
  viewer: WorkspaceDatabase,
  managerId: string,
  includeAgents: boolean,
): SQL | undefined {
  const itself = and(eq(agentTable.id, managerId), eq(agentTable.kind, AGENT_KIND.MANAGER));

  return and(
    includeAgents
      ? or(
          itself,
          and(eq(agentTable.startedByAgentId, managerId), ne(agentTable.kind, AGENT_KIND.MANAGER)),
        )
      : itself,
    not(agentWithheldFrom(viewer)),
  );
}

export function agentsInUsageScope(viewer: WorkspaceDatabase, scope: UsageScope): SQL | undefined {
  return and(
    eq(agentTable.organizationId, viewer.workspace.id),
    scope.member === null ? undefined : eq(agentTable.userId, scope.member),
    scope.managerId === null
      ? undefined
      : underManager(viewer, scope.managerId, scope.includeAgents),
  );
}

const UsageManagerSchema = Schema.Struct({
  id: Schema.String,
  title: Schema.NullOr(Schema.String),
  userId: Schema.String,
});

export type UsageManager = typeof UsageManagerSchema.Type;

const findManagers = SqlSchema.findAll({
  Request: Schema.Struct({ organizationId: Schema.String, viewerId: Schema.String }),
  Result: UsageManagerSchema,
  execute: ({ organizationId, viewerId }) =>
    Database.use((db) =>
      db
        .select({
          id: agentTable.id,
          title: agentTable.title,
          userId: sql<string>`coalesce(${agentTable.userId}, ${NO_OWNER})`,
        })
        .from(agentTable)
        .where(
          and(
            eq(agentTable.organizationId, organizationId),
            eq(agentTable.kind, AGENT_KIND.MANAGER),
            agentVisibleTo(viewerId),
          ),
        ),
    ),
});

export function openableUsageManagers(
  db: WorkspaceDatabase,
): AgentStoreEffect<readonly UsageManager[]> {
  return findManagers({ organizationId: db.workspace.id, viewerId: db.userId });
}
