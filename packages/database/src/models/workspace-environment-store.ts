import { and, asc, eq, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Effect, Redacted, Result, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { user } from "../schemas/auth.js";
import { workspaceEnvironmentVariable as variable } from "../schemas/workspace-environment-variable.js";
import { InstantColumnSchema } from "./columns.js";
import {
  type KeyRing,
  openWorkspaceVariable,
  type SealedWorkspaceVariable,
} from "./provider-key-seal.js";
import { workspaceReachableBy } from "./workspace-store.js";

type EnvironmentEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const creator = alias(user, "creator");
const updater = alias(user, "updater");

const SealedFieldsSchema = Schema.Struct({
  keyVersion: Schema.Int,
  sealedDataKey: Schema.String,
  sealedValue: Schema.String,
});

export const ListedVariableRowSchema = Schema.Struct({
  name: Schema.String,
  secret: Schema.Boolean,
  createdAt: InstantColumnSchema,
  updatedAt: InstantColumnSchema,
  createdById: Schema.NullOr(Schema.String),
  createdByName: Schema.NullOr(Schema.String),
  updatedById: Schema.NullOr(Schema.String),
  updatedByName: Schema.NullOr(Schema.String),
  ...SealedFieldsSchema.fields,
});

interface WorkspaceVariableMember {
  readonly userId: string;
  readonly name: string;
}

export interface ListedWorkspaceVariable {
  readonly name: string;
  readonly secret: boolean;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly createdBy: WorkspaceVariableMember | undefined;
  readonly updatedBy: WorkspaceVariableMember | undefined;
  readonly config: SealedWorkspaceVariable | undefined;
}

export interface SetWorkspaceVariable {
  readonly name: string;
  readonly sealed: SealedWorkspaceVariable;
}

const SealedSchema = Schema.Struct({ name: Schema.String, ...SealedFieldsSchema.fields });

const FlaggedSealedSchema = Schema.Struct({ ...SealedSchema.fields, secret: Schema.Boolean });

const sealedColumns = {
  keyVersion: variable.keyVersion,
  sealedDataKey: variable.sealedDataKey,
  sealedValue: variable.sealedValue,
};

const findListed = SqlSchema.findAll({
  Request: Schema.String,
  Result: ListedVariableRowSchema,
  execute: (organizationId) =>
    Database.use((db) =>
      db
        .select({
          name: variable.name,
          secret: variable.secret,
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
        .where(eq(variable.organizationId, organizationId))
        .orderBy(asc(variable.name)),
    ),
});

const findSealed = SqlSchema.findAll({
  Request: Schema.String,
  Result: FlaggedSealedSchema,
  execute: (organizationId) =>
    Database.use((db) =>
      db
        .select({ name: variable.name, secret: variable.secret, ...sealedColumns })
        .from(variable)
        .where(eq(variable.organizationId, organizationId))
        .orderBy(asc(variable.name)),
    ),
});

const findConfigsReached = SqlSchema.findAll({
  Request: Schema.Struct({ organizationId: Schema.String, userId: Schema.String }),
  Result: SealedSchema,
  execute: ({ organizationId, userId }) =>
    Database.use((db) =>
      db
        .select({ name: variable.name, ...sealedColumns })
        .from(variable)
        .where(
          and(
            eq(variable.organizationId, organizationId),
            eq(variable.secret, false),
            workspaceReachableBy(userId, organizationId),
          ),
        )
        .orderBy(asc(variable.name)),
    ),
});

const upsertRow = SqlSchema.void({
  Request: Schema.Struct({
    organizationId: Schema.String,
    name: Schema.String,
    keyVersion: Schema.Int,
    sealedDataKey: Schema.String,
    sealedValue: Schema.String,
    secret: Schema.UndefinedOr(Schema.Boolean),
    by: Schema.String,
    now: Schema.Date,
  }),
  execute: ({ now, by, secret, ...row }) =>
    Database.use((db) =>
      db
        .insert(variable)
        .values({
          ...row,
          secret: secret ?? true,
          createdBy: by,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [variable.organizationId, variable.name],
          set: {
            keyVersion: row.keyVersion,
            sealedDataKey: row.sealedDataKey,
            sealedValue: row.sealedValue,
            updatedBy: by,
            updatedAt: now,
            secret: secret === undefined ? undefined : sql`${variable.secret} or ${secret}`,
          },
        }),
    ),
});

const deleteRow = SqlSchema.findAll({
  Request: Schema.Struct({ organizationId: Schema.String, name: Schema.String }),
  Result: Schema.Struct({ name: Schema.String }),
  execute: ({ organizationId, name }) =>
    Database.use((db) =>
      db
        .delete(variable)
        .where(and(eq(variable.organizationId, organizationId), eq(variable.name, name)))
        .returning({ name: variable.name }),
    ),
});

function memberOf(userId: string | null, name: string | null): WorkspaceVariableMember | undefined {
  return userId === null || name === null ? undefined : { userId, name };
}

export function listedVariable(row: typeof ListedVariableRowSchema.Type): ListedWorkspaceVariable {
  return {
    name: row.name,
    secret: row.secret,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    createdBy: memberOf(row.createdById, row.createdByName),
    updatedBy: memberOf(row.updatedById, row.updatedByName),
    config: row.secret
      ? undefined
      : {
          keyVersion: row.keyVersion,
          sealedDataKey: row.sealedDataKey,
          sealedValue: row.sealedValue,
        },
  };
}

export function listWorkspaceVariables(
  organizationId: string,
): EnvironmentEffect<readonly ListedWorkspaceVariable[]> {
  return Effect.map(findListed(organizationId), (rows) => rows.map(listedVariable));
}

export function setWorkspaceVariables(
  organizationId: string,
  variables: readonly SetWorkspaceVariable[],
  secret: boolean | undefined,
  by: string,
  now: Date,
): EnvironmentEffect<void> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.forEach(
        variables,
        ({ name, sealed }) => upsertRow({ organizationId, name, ...sealed, secret, by, now }),
        { discard: true },
      ),
    ),
  );
}

export function removeWorkspaceVariable(
  organizationId: string,
  name: string,
): EnvironmentEffect<boolean> {
  return Effect.map(deleteRow({ organizationId, name }), (rows) => rows.length > 0);
}

export interface OpenedConfig {
  readonly name: string;
  readonly value: string;
}

export const openWorkspaceConfigsFor = /* @__PURE__ */ Effect.fnUntraced(function* (
  ring: KeyRing,
  organizationId: string,
  userId: string,
): Effect.fn.Return<readonly OpenedConfig[], StoreFailure, DatabaseServices> {
  const rows = yield* findConfigsReached({ organizationId, userId });
  const configs: OpenedConfig[] = [];

  for (const row of rows) {
    const opened = openWorkspaceVariable(ring, { organizationId, name: row.name }, row);

    if (Result.isFailure(opened)) {
      yield* Effect.logWarning(`The workspace variable ${row.name} cannot be opened.`);
      continue;
    }

    configs.push({ name: row.name, value: Redacted.value(opened.success) });
  }

  return configs;
});

export interface OpenedWorkspaceEnvironment {
  readonly environment: Readonly<Record<string, string>>;
  readonly secrets: readonly string[];
  readonly unopened: number;
}

export const openWorkspaceEnvironmentNamingSecrets = /* @__PURE__ */ Effect.fnUntraced(function* (
  ring: KeyRing,
  organizationId: string,
): Effect.fn.Return<OpenedWorkspaceEnvironment, StoreFailure, DatabaseServices> {
  const rows = yield* findSealed(organizationId);
  const environment: Record<string, string> = {};
  const secrets: string[] = [];
  let unopened = 0;

  for (const row of rows) {
    const opened = openWorkspaceVariable(ring, { organizationId, name: row.name }, row);

    if (Result.isFailure(opened)) {
      yield* Effect.logWarning(`The workspace variable ${row.name} cannot be opened.`);

      if (row.secret) unopened += 1;
      continue;
    }

    environment[row.name] = Redacted.value(opened.success);

    if (row.secret) secrets.push(row.name);
  }

  return { environment, secrets, unopened };
});

export const openWorkspaceEnvironment = (ring: KeyRing, organizationId: string) =>
  Effect.map(
    openWorkspaceEnvironmentNamingSecrets(ring, organizationId),
    (opened) => opened.environment,
  );
