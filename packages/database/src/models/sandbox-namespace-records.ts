import { SANDBOX_RECORD_KIND } from "@repo/wire";
import { and, eq } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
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

export function recordSandboxInNamespace(
  record: SandboxNamespaceRecord,
  recordedAt: Date,
): RecordEffect<void> {
  return insertRecord({ ...record, recordedAt });
}

export function sandboxRecordedInNamespace(record: SandboxNamespaceRecord): RecordEffect<boolean> {
  return Effect.map(findRecord(record), Option.isSome);
}

export function forgetSandboxInNamespace(record: SandboxNamespaceRecord): RecordEffect<void> {
  return deleteRecord(record);
}
