import { eq, inArray } from "drizzle-orm";
import { Effect, type Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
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

const findOwner = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: OwnerSchema,
  execute: (sandboxName) =>
    Database.use((db) =>
      db
        .select(OWNER_COLUMNS)
        .from(sandboxOwnerTable)
        .where(eq(sandboxOwnerTable.sandboxName, sandboxName)),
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

export function recordSandboxOwner(owner: SandboxOwner): AgentStoreEffect<void> {
  return insertOwner(owner);
}

export function sandboxOwner(sandboxName: string): AgentStoreEffect<Option.Option<SandboxOwner>> {
  return findOwner(sandboxName);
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
