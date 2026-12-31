import { and, desc, eq, gte, inArray, isNotNull, isNull } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { sandboxTable } from "../schemas/sandbox.js";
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
  sandboxName: sandboxTable.providerRef,
  organizationId: sandboxTable.organizationId,
  agentId: sandboxTable.agentId,
  userId: sandboxTable.userId,
  createdAt: sandboxTable.createdAt,
};

const insertOwner = SqlSchema.void({
  Request: Schema.Struct({ ...OwnerSchema.fields, provider: Schema.String }),
  execute: ({ sandboxName, provider, ...owner }) =>
    Database.use((db) =>
      db
        .insert(sandboxTable)
        .values({ ...owner, provider, providerRef: sandboxName })
        .onConflictDoUpdate({
          target: sandboxTable.providerRef,
          set: { provider },
          setWhere: isNull(sandboxTable.provider),
        }),
    ),
});

const findOwners = SqlSchema.findAll({
  Request: Schema.Array(Schema.String),
  Result: OwnerSchema,
  execute: (sandboxNames) =>
    Database.use((db) =>
      db
        .select(OWNER_COLUMNS)
        .from(sandboxTable)
        .where(inArray(sandboxTable.providerRef, [...sandboxNames])),
    ),
});

const findSeedBuilders = SqlSchema.findAll({
  Request: Schema.Struct({ organizationId: Schema.String, since: Schema.Date }),
  Result: OwnerSchema,
  execute: ({ organizationId, since }) =>
    Database.use((db) =>
      db
        .select(OWNER_COLUMNS)
        .from(sandboxTable)
        .where(
          and(
            eq(sandboxTable.organizationId, organizationId),
            isNull(sandboxTable.agentId),
            isNull(sandboxTable.userId),
            gte(sandboxTable.createdAt, since),
          ),
        )
        .orderBy(desc(sandboxTable.createdAt)),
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

export function recordSandboxOwner(owner: SandboxOwner, provider: string): AgentStoreEffect<void> {
  return insertOwner({ ...owner, provider });
}

export function recordAgentSandboxOwner(
  sandboxName: string,
  agentId: string,
  provider: string,
  createdAt: Date,
): AgentStoreEffect<boolean> {
  return Effect.flatMap(findAgentOwner(agentId), (owner) =>
    Option.isNone(owner)
      ? Effect.succeed(false)
      : Effect.as(insertOwner({ sandboxName, agentId, ...owner.value, createdAt, provider }), true),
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
