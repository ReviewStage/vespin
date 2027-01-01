import { and, asc, eq, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Effect, Option, Redacted, Result, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { MemberDatabaseSchema } from "../core/member-database.js";
import {
  Database,
  type DatabaseServices,
  inTransaction,
  type StoreFailure,
} from "../core/query.js";
import { findRows } from "../core/rows.js";
import type { MemberDatabase } from "../core/scoped-db.js";
import { agentTable } from "../schemas/agent.js";
import { user } from "../schemas/auth.js";
import { workspaceEnvironmentVariable as variable } from "../schemas/workspace-environment-variable.js";
import { InstantColumnSchema } from "./columns.js";
import { SHARED_MANAGER } from "./manager-member-store.js";
import {
  type KeyRing,
  openAgentVariable,
  type SealedWorkspaceVariable,
} from "./provider-key-seal.js";
import { type ListedWorkspaceVariable, listedVariable } from "./workspace-environment-store.js";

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
}

const sealedColumns = {
  keyVersion: variable.keyVersion,
  sealedDataKey: variable.sealedDataKey,
  sealedValue: variable.sealedValue,
  secret: variable.secret,
};

const ManagerKeySchema = Schema.Struct({ db: MemberDatabaseSchema, managerId: Schema.String });

const findListed = findRows({
  Request: ManagerKeySchema,
  execute: ({ db, managerId }) =>
    db
      .selectAgents(
        {
          name: variable.name,
          createdAt: variable.createdAt,
          updatedAt: variable.updatedAt,
          createdById: creator.id,
          createdByName: creator.name,
          updatedById: updater.id,
          updatedByName: updater.name,
          ...sealedColumns,
        },
        and(eq(agentTable.id, managerId), SHARED_MANAGER),
      )
      .innerJoin(variable, eq(variable.agentId, agentTable.id))
      .leftJoin(creator, eq(creator.id, variable.createdBy))
      .leftJoin(updater, eq(updater.id, variable.updatedBy))
      .orderBy(asc(variable.name)),
});

const lockManager = SqlSchema.findOneOption({
  Request: ManagerKeySchema,
  Result: Schema.Struct({ organizationId: Schema.String }),
  execute: ({ db, managerId }) =>
    db
      .selectAgents(
        { organizationId: agentTable.organizationId },
        and(eq(agentTable.id, managerId), SHARED_MANAGER),
      )
      .for("update"),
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

const upsertRow = SqlSchema.void({
  Request: Schema.Struct({
    organizationId: Schema.String,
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
          target: [variable.organizationId, variable.agentId, variable.name],
          set: {
            keyVersion: row.keyVersion,
            sealedDataKey: row.sealedDataKey,
            sealedValue: row.sealedValue,
            secret: sql`${variable.secret} or ${row.secret}`,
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
  db: MemberDatabase,
  managerId: string,
  write: (organizationId: string) => EnvironmentEffect<void>,
): EnvironmentEffect<boolean> {
  return inTransaction(
    Effect.gen(function* () {
      const manager = yield* lockManager({ db, managerId });

      if (Option.isNone(manager)) return false;
      yield* write(manager.value.organizationId);

      return true;
    }),
  );
}

export function listAgentVariables(
  db: MemberDatabase,
  managerId: string,
): EnvironmentEffect<readonly ListedWorkspaceVariable[]> {
  return Effect.map(findListed({ db, managerId }), (rows) => rows.map(listedVariable));
}

export function setAgentVariables(
  db: MemberDatabase,
  managerId: string,
  variables: readonly SetAgentVariable[],
  secret: boolean,
  now: Date,
): EnvironmentEffect<boolean> {
  return asMember(db, managerId, (organizationId) =>
    Effect.forEach(
      variables,
      ({ name, sealed }) =>
        upsertRow({
          organizationId,
          agentId: managerId,
          name,
          ...sealed,
          secret,
          by: db.userId,
          now,
        }),
      { discard: true },
    ),
  );
}

export function removeAgentVariable(
  db: MemberDatabase,
  managerId: string,
  name: string,
): EnvironmentEffect<boolean> {
  return asMember(db, managerId, () => deleteRow({ managerId, name }));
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
      yield* Effect.logWarning("a Manager's variable cannot be opened");
      continue;
    }

    environment[name] = Redacted.value(opened.success);

    if (secret) secrets.push(name);
  }

  return { environment, secrets };
});
