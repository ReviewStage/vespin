import { and, desc, eq, gte, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { sandboxOwnerTable } from "../schemas/sandbox-owner.js";
import type { AgentStoreEffect } from "./agent-store.js";

const OwnerSchema = Schema.Struct({
  sandboxName: Schema.String,
  organizationId: Schema.String,
  agentId: Schema.NullOr(Schema.String),
  userId: Schema.NullOr(Schema.String),
  createdAt: Schema.Date,
});

export type SandboxOwner = typeof OwnerSchema.Type;

const OWNER_COLUMNS = {
  sandboxName: sandboxOwnerTable.sandboxName,
  organizationId: sandboxOwnerTable.organizationId,
  agentId: sandboxOwnerTable.agentId,
  userId: sandboxOwnerTable.userId,
  createdAt: sandboxOwnerTable.createdAt,
};

const insertOwner = SqlSchema.void({
  Request: OwnerSchema,
  execute: (owner) =>
    Database.use((db) =>
      db
        .insert(sandboxOwnerTable)
        .values(owner)
        .onConflictDoNothing({ target: sandboxOwnerTable.sandboxName }),
    ),
});

const findOwners = SqlSchema.findAll({
  Request: Schema.Array(Schema.String),
  Result: OwnerSchema,
  execute: (sandboxNames) =>
    Database.use((db) =>
      db
        .select(OWNER_COLUMNS)
        .from(sandboxOwnerTable)
        .where(inArray(sandboxOwnerTable.sandboxName, [...sandboxNames])),
    ),
});

const findSeedBuilders = SqlSchema.findAll({
  Request: Schema.Struct({ organizationId: Schema.String, since: Schema.Date }),
  Result: OwnerSchema,
  execute: ({ organizationId, since }) =>
    Database.use((db) =>
      db
        .select(OWNER_COLUMNS)
        .from(sandboxOwnerTable)
        .where(
          and(
            eq(sandboxOwnerTable.organizationId, organizationId),
            isNull(sandboxOwnerTable.agentId),
            gte(sandboxOwnerTable.createdAt, since),
          ),
        )
        .orderBy(desc(sandboxOwnerTable.createdAt)),
    ),
});

const countOwnersSince = SqlSchema.findAll({
  Request: Schema.Date,
  Result: Schema.Struct({ count: Schema.Number }),
  execute: (since) =>
    Database.use((db) =>
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(sandboxOwnerTable)
        .where(gte(sandboxOwnerTable.createdAt, since)),
    ),
});

const findAgentOwner = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: Schema.Struct({ organizationId: Schema.String, userId: Schema.String }),
  execute: (agentId) =>
    Database.use((db) =>
      db
        .select({ organizationId: agentTable.organizationId, userId: agentTable.userId })
        .from(agentTable)
        .where(and(eq(agentTable.id, agentId), isNotNull(agentTable.userId)))
        .limit(1),
    ),
});

export function recordSandboxOwner(owner: SandboxOwner): AgentStoreEffect<void> {
  return insertOwner(owner);
}

export function recordAgentSandboxOwner(
  sandboxName: string,
  agentId: string,
  createdAt: Date,
): AgentStoreEffect<boolean> {
  return Effect.flatMap(findAgentOwner(agentId), (owner) =>
    Option.isNone(owner)
      ? Effect.succeed(false)
      : Effect.as(insertOwner({ sandboxName, agentId, ...owner.value, createdAt }), true),
  );
}

export function sandboxOwnersNamed(
  sandboxNames: readonly string[],
): AgentStoreEffect<ReadonlyMap<string, SandboxOwner>> {
  if (sandboxNames.length === 0) return Effect.succeed(new Map());

  return Effect.map(
    findOwners(sandboxNames),
    (owners) => new Map(owners.map((owner) => [owner.sandboxName, owner])),
  );
}

export function seedBuildersSince(
  organizationId: string,
  since: Date,
): AgentStoreEffect<readonly SandboxOwner[]> {
  return findSeedBuilders({ organizationId, since });
}

export function sandboxesOpenedSince(since: Date): AgentStoreEffect<number> {
  return Effect.map(countOwnersSince(since), ([opened]) => opened?.count ?? 0);
}
