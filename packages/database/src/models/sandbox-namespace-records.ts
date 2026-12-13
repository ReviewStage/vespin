import { SANDBOX_RECORD_KIND } from "@repo/wire";
import { and, asc, eq, lt, notExists, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import {
  Database,
  type DatabaseClient,
  type DatabaseServices,
  type StoreFailure,
} from "../core/query.js";
import { agentSandboxTable } from "../schemas/agent-sandbox.js";
import { agentSessionSandboxTable } from "../schemas/agent-session-sandbox.js";
import { sandboxNamespaceRecordTable } from "../schemas/sandbox-namespace-record.js";

type RecordEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const RecordSchema = Schema.Struct({
  provider: Schema.String,
  namespace: Schema.String,
  kind: Schema.Literals(Object.values(SANDBOX_RECORD_KIND)),
  id: Schema.String,
});

export type SandboxNamespaceRecord = typeof RecordSchema.Type;

function whereRecord({ provider, namespace, kind, id }: SandboxNamespaceRecord) {
  return and(
    eq(sandboxNamespaceRecordTable.provider, provider),
    eq(sandboxNamespaceRecordTable.namespace, namespace),
    eq(sandboxNamespaceRecordTable.kind, kind),
    eq(sandboxNamespaceRecordTable.id, id),
  );
}

const insertRecord = SqlSchema.void({
  Request: Schema.Struct({ ...RecordSchema.fields, recordedAt: Schema.Date }),
  execute: (record) =>
    Database.use((db) =>
      db.insert(sandboxNamespaceRecordTable).values(record).onConflictDoNothing(),
    ),
});

const findRecord = SqlSchema.findOneOption({
  Request: RecordSchema,
  Result: Schema.Struct({ id: Schema.String }),
  execute: (record) =>
    Database.use((db) =>
      db
        .select({ id: sandboxNamespaceRecordTable.id })
        .from(sandboxNamespaceRecordTable)
        .where(whereRecord(record)),
    ),
});

const deleteRecord = SqlSchema.void({
  Request: RecordSchema,
  execute: (record) =>
    Database.use((db) => db.delete(sandboxNamespaceRecordTable).where(whereRecord(record))),
});

const deleteSnapshotsRecordedBefore = SqlSchema.findAll({
  Request: Schema.Struct({
    provider: Schema.String,
    namespace: Schema.String,
    before: Schema.Date,
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ provider, namespace, before }) =>
    Database.use((db) =>
      db
        .delete(sandboxNamespaceRecordTable)
        .where(
          and(
            eq(sandboxNamespaceRecordTable.provider, provider),
            eq(sandboxNamespaceRecordTable.namespace, namespace),
            eq(sandboxNamespaceRecordTable.kind, SANDBOX_RECORD_KIND.SNAPSHOT),
            lt(sandboxNamespaceRecordTable.recordedAt, before),
          ),
        )
        .returning({ id: sandboxNamespaceRecordTable.id }),
    ),
});

function namedByNoSandboxRow(db: DatabaseClient) {
  return and(
    notExists(
      db
        .select({ sessionId: agentSessionSandboxTable.sessionId })
        .from(agentSessionSandboxTable)
        .where(
          and(
            eq(agentSessionSandboxTable.instanceId, sandboxNamespaceRecordTable.id),
            eq(agentSessionSandboxTable.provider, sandboxNamespaceRecordTable.provider),
            eq(agentSessionSandboxTable.namespace, sandboxNamespaceRecordTable.namespace),
          ),
        ),
    ),
    notExists(
      db
        .select({ sandboxName: agentSandboxTable.sandboxName })
        .from(agentSandboxTable)
        .where(eq(agentSandboxTable.sandboxName, sandboxNamespaceRecordTable.id)),
    ),
  );
}

const deleteUnnamedBox = SqlSchema.findAll({
  Request: RecordSchema,
  Result: Schema.Struct({ id: Schema.String }),
  execute: (record) =>
    Database.use((db) =>
      db
        .delete(sandboxNamespaceRecordTable)
        .where(and(whereRecord(record), namedByNoSandboxRow(db)))
        .returning({ id: sandboxNamespaceRecordTable.id }),
    ),
});

const findBoxes = SqlSchema.findAll({
  Request: Schema.Struct({ namespace: Schema.String, limit: Schema.Number }),
  Result: RecordSchema,
  execute: ({ namespace, limit }) =>
    Database.use((db) =>
      db
        .select({
          provider: sandboxNamespaceRecordTable.provider,
          namespace: sandboxNamespaceRecordTable.namespace,
          kind: sandboxNamespaceRecordTable.kind,
          id: sandboxNamespaceRecordTable.id,
        })
        .from(sandboxNamespaceRecordTable)
        .where(
          and(
            eq(sandboxNamespaceRecordTable.namespace, namespace),
            eq(sandboxNamespaceRecordTable.kind, SANDBOX_RECORD_KIND.SANDBOX),
            namedByNoSandboxRow(db),
          ),
        )
        .orderBy(
          sql`${sandboxNamespaceRecordTable.checkedAt} asc nulls first`,
          asc(sandboxNamespaceRecordTable.recordedAt),
        )
        .limit(limit),
    ),
});

const markChecked = SqlSchema.void({
  Request: Schema.Struct({ ...RecordSchema.fields, checkedAt: Schema.Date }),
  execute: ({ checkedAt, ...record }) =>
    Database.use((db) =>
      db.update(sandboxNamespaceRecordTable).set({ checkedAt }).where(whereRecord(record)),
    ),
});

export function recordSandboxInNamespace(
  record: SandboxNamespaceRecord,
  recordedAt: Date,
  expiredBefore: Date | undefined,
): RecordEffect<void> {
  const recorded = insertRecord({ ...record, recordedAt });

  if (expiredBefore === undefined || record.kind !== SANDBOX_RECORD_KIND.SNAPSHOT) return recorded;

  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.andThen(
        recorded,
        deleteSnapshotsRecordedBefore({
          provider: record.provider,
          namespace: record.namespace,
          before: expiredBefore,
        }),
      ),
    ),
  ).pipe(Effect.asVoid);
}

export function markBoxCheckedInNamespace(
  record: SandboxNamespaceRecord,
  checkedAt: Date,
): RecordEffect<void> {
  return markChecked({ ...record, checkedAt });
}

export function sandboxRecordedInNamespace(record: SandboxNamespaceRecord): RecordEffect<boolean> {
  return Effect.map(findRecord(record), Option.isSome);
}

export function forgetSandboxInNamespace(record: SandboxNamespaceRecord): RecordEffect<void> {
  return deleteRecord(record);
}

export function pruneSnapshotsRecordedBefore(
  provider: string,
  namespace: string,
  before: Date,
): RecordEffect<number> {
  return Effect.map(
    deleteSnapshotsRecordedBefore({ provider, namespace, before }),
    (rows) => rows.length,
  );
}

export function forgetGoneBoxInNamespace(record: SandboxNamespaceRecord): RecordEffect<boolean> {
  return Effect.map(deleteUnnamedBox(record), (rows) => rows.length > 0);
}

export function unnamedBoxesRecordedInNamespace(
  namespace: string,
  limit: number,
): RecordEffect<readonly SandboxNamespaceRecord[]> {
  return findBoxes({ namespace, limit });
}
