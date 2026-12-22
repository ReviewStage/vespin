import { and, asc, eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Effect, Option, Redacted, Result, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import {
  Database,
  type DatabaseServices,
  inTransaction,
  type StoreFailure,
} from "../core/query.js";
import { agentEnvironmentVariable as variable } from "../schemas/agent-environment-variable.js";
import { user } from "../schemas/auth.js";
import { InstantColumnSchema } from "./columns.js";
import { lockPrivateManager } from "./manager-member-store.js";
import {
  type KeyRing,
  openAgentVariable,
  type SealedWorkspaceVariable,
} from "./provider-key-seal.js";
import { memberOfManager } from "./workspace-store.js";

type EnvironmentEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const creator = alias(user, "creator");
const updater = alias(user, "updater");

const ListedRowSchema = Schema.Struct({
  name: Schema.String,
  createdAt: InstantColumnSchema,
  updatedAt: InstantColumnSchema,
  createdById: Schema.NullOr(Schema.String),
  createdByName: Schema.NullOr(Schema.String),
  updatedById: Schema.NullOr(Schema.String),
  updatedByName: Schema.NullOr(Schema.String),
});

export type ListedAgentVariable = typeof ListedRowSchema.Type;

const SealedRowSchema = Schema.Struct({
  name: Schema.String,
  keyVersion: Schema.Int,
  sealedDataKey: Schema.String,
  sealedValue: Schema.String,
});

const StampSchema = Schema.Struct({ name: Schema.String, updatedAt: InstantColumnSchema });

export interface SetAgentVariable {
  readonly name: string;
  readonly sealed: SealedWorkspaceVariable;
}

const findListed = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, managerId: Schema.String }),
  Result: ListedRowSchema,
  execute: ({ userId, managerId }) =>
    Database.use((db) =>
      db
        .select({
          name: variable.name,
          createdAt: variable.createdAt,
          updatedAt: variable.updatedAt,
          createdById: creator.id,
          createdByName: creator.name,
          updatedById: updater.id,
          updatedByName: updater.name,
        })
        .from(variable)
        .leftJoin(creator, eq(creator.id, variable.createdBy))
        .leftJoin(updater, eq(updater.id, variable.updatedBy))
        .where(and(eq(variable.agentId, managerId), memberOfManager(userId, variable.agentId)))
        .orderBy(asc(variable.name)),
    ),
});

const findSealed = SqlSchema.findAll({
  Request: Schema.String,
  Result: SealedRowSchema,
  execute: (managerId) =>
    Database.use((db) =>
      db
        .select({
          name: variable.name,
          keyVersion: variable.keyVersion,
          sealedDataKey: variable.sealedDataKey,
          sealedValue: variable.sealedValue,
        })
        .from(variable)
        .where(eq(variable.agentId, managerId))
        .orderBy(asc(variable.name)),
    ),
});

const findStamps = SqlSchema.findAll({
  Request: Schema.String,
  Result: StampSchema,
  execute: (managerId) =>
    Database.use((db) =>
      db
        .select({ name: variable.name, updatedAt: variable.updatedAt })
        .from(variable)
        .where(eq(variable.agentId, managerId))
        .orderBy(asc(variable.name)),
    ),
});

const upsertRow = SqlSchema.void({
  Request: Schema.Struct({
    agentId: Schema.String,
    ...SealedRowSchema.fields,
    by: Schema.String,
    now: Schema.Date,
  }),
  execute: ({ by, now, ...row }) =>
    Database.use((db) =>
      db
        .insert(variable)
        .values({ ...row, createdBy: by, createdAt: now, updatedAt: now })
        .onConflictDoUpdate({
          target: [variable.agentId, variable.name],
          set: {
            keyVersion: row.keyVersion,
            sealedDataKey: row.sealedDataKey,
            sealedValue: row.sealedValue,
            updatedBy: by,
            updatedAt: now,
          },
        }),
    ),
});

const deleteRow = SqlSchema.void({
  Request: Schema.Struct({ managerId: Schema.String, name: Schema.String }),
  execute: ({ managerId, name }) =>
    Database.use((db) =>
      db.delete(variable).where(and(eq(variable.agentId, managerId), eq(variable.name, name))),
    ),
});

function asMember(
  userId: string,
  managerId: string,
  write: EnvironmentEffect<void>,
): EnvironmentEffect<boolean> {
  return inTransaction(
    Effect.gen(function* () {
      if (Option.isNone(yield* lockPrivateManager({ managerId, userId }))) return false;
      yield* write;

      return true;
    }),
  );
}

export function listAgentVariables(
  userId: string,
  managerId: string,
): EnvironmentEffect<readonly ListedAgentVariable[]> {
  return findListed({ userId, managerId });
}

export function setAgentVariables(
  userId: string,
  managerId: string,
  variables: readonly SetAgentVariable[],
  now: Date,
): EnvironmentEffect<boolean> {
  return asMember(
    userId,
    managerId,
    Effect.forEach(
      variables,
      ({ name, sealed }) => upsertRow({ agentId: managerId, name, ...sealed, by: userId, now }),
      { discard: true },
    ),
  );
}

export function removeAgentVariable(
  userId: string,
  managerId: string,
  name: string,
): EnvironmentEffect<boolean> {
  return asMember(userId, managerId, deleteRow({ managerId, name }));
}

export function agentVariableStamps(
  managerId: string,
): EnvironmentEffect<readonly (typeof StampSchema.Type)[]> {
  return findStamps(managerId);
}

export const openAgentEnvironment = /* @__PURE__ */ Effect.fnUntraced(function* (
  ring: KeyRing,
  organizationId: string,
  managerId: string,
): Effect.fn.Return<Readonly<Record<string, string>>, StoreFailure, DatabaseServices> {
  const environment: Record<string, string> = {};

  for (const { name, ...sealed } of yield* findSealed(managerId)) {
    const opened = openAgentVariable(ring, { organizationId, agentId: managerId, name }, sealed);

    if (Result.isFailure(opened)) {
      yield* Effect.logWarning("a private Manager's secret cannot be opened");
      continue;
    }

    environment[name] = Redacted.value(opened.success);
  }

  return environment;
});
