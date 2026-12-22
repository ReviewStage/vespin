import { and, asc, eq, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Data, Effect, Option, Redacted, Result, Schema } from "effect";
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
import {
  ListedVariableRowSchema,
  type ListedWorkspaceVariable,
  listedVariable,
} from "./workspace-environment-store.js";
import { memberOfManager } from "./workspace-store.js";

type EnvironmentEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const creator = alias(user, "creator");
const updater = alias(user, "updater");

const SealedRowSchema = Schema.Struct({
  name: Schema.String,
  keyVersion: Schema.Int,
  sealedDataKey: Schema.String,
  sealedValue: Schema.String,
  secret: Schema.Boolean,
});

const StampSchema = Schema.Struct({ name: Schema.String, updatedAt: InstantColumnSchema });

export interface SetAgentVariable {
  readonly name: string;
  readonly sealed: SealedWorkspaceVariable;
  readonly redactable: boolean;
}

export class AgentSecretNotRedactable extends Data.TaggedError("AgentSecretNotRedactable")<{
  readonly name: string;
}> {}

const sealedColumns = {
  keyVersion: variable.keyVersion,
  sealedDataKey: variable.sealedDataKey,
  sealedValue: variable.sealedValue,
  secret: variable.secret,
};

const findListed = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, managerId: Schema.String }),
  Result: ListedVariableRowSchema,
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
          ...sealedColumns,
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
        .select({ name: variable.name, ...sealedColumns })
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

const upsertRow = SqlSchema.findAll({
  Request: Schema.Struct({
    agentId: Schema.String,
    ...SealedRowSchema.fields,
    by: Schema.String,
    now: Schema.Date,
  }),
  Result: Schema.Struct({ secret: Schema.Boolean }),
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
            secret: sql`${variable.secret} or ${row.secret}`,
            updatedBy: by,
            updatedAt: now,
          },
        })
        .returning({ secret: variable.secret }),
    ),
});

const deleteRow = SqlSchema.void({
  Request: Schema.Struct({ managerId: Schema.String, name: Schema.String }),
  execute: ({ managerId, name }) =>
    Database.use((db) =>
      db.delete(variable).where(and(eq(variable.agentId, managerId), eq(variable.name, name))),
    ),
});

function asMember<E>(
  userId: string,
  managerId: string,
  write: Effect.Effect<void, E, DatabaseServices>,
): Effect.Effect<boolean, E | StoreFailure, DatabaseServices> {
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
): EnvironmentEffect<readonly ListedWorkspaceVariable[]> {
  return Effect.map(findListed({ userId, managerId }), (rows) => rows.map(listedVariable));
}

export function setAgentVariables(
  userId: string,
  managerId: string,
  variables: readonly SetAgentVariable[],
  secret: boolean,
  now: Date,
): Effect.Effect<boolean, AgentSecretNotRedactable | StoreFailure, DatabaseServices> {
  return asMember(
    userId,
    managerId,
    Effect.forEach(
      variables,
      ({ name, sealed, redactable }) =>
        Effect.flatMap(
          upsertRow({ agentId: managerId, name, ...sealed, secret, by: userId, now }),
          (saved) =>
            !redactable && saved.some((row) => row.secret)
              ? Effect.fail(new AgentSecretNotRedactable({ name }))
              : Effect.void,
        ),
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

export interface OpenedAgentEnvironment {
  readonly environment: Readonly<Record<string, string>>;
  readonly secrets: readonly string[];
}

export const openAgentEnvironment = /* @__PURE__ */ Effect.fnUntraced(function* (
  ring: KeyRing,
  organizationId: string,
  managerId: string,
): Effect.fn.Return<OpenedAgentEnvironment, StoreFailure, DatabaseServices> {
  const environment: Record<string, string> = {};
  const secrets: string[] = [];

  for (const { name, secret, ...sealed } of yield* findSealed(managerId)) {
    const opened = openAgentVariable(ring, { organizationId, agentId: managerId, name }, sealed);

    if (Result.isFailure(opened)) {
      yield* Effect.logWarning("a private Manager's variable cannot be opened");
      continue;
    }

    environment[name] = Redacted.value(opened.success);

    if (secret) secrets.push(name);
  }

  return { environment, secrets };
});
