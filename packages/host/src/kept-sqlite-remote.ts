import type { WireBoundaryInput } from "@repo/wire";
import { Option, Schema } from "effect";
import type { SqlitePrimitives, SqliteRow, SqliteValue } from "./kept-sqlite.js";
import type { SpawnAskedProcess } from "./process-asking.js";

export const KEPT_SQLITE_STEP = {
  OPEN: "open",
  EXEC: "exec",
  ALL: "all",
  RUN: "run",
  CLOSE: "close",
} as const;

const sqliteValueSchema = Schema.Union([Schema.Null, Schema.Number, Schema.String]);

export const keptSqliteRequestSchema = Schema.Struct({
  id: Schema.Number,
  step: Schema.Literals(Object.values(KEPT_SQLITE_STEP)),
  sql: Schema.String,
  params: Schema.Array(sqliteValueSchema),
});

export type KeptSqliteRequest = typeof keptSqliteRequestSchema.Type;

const keptSqliteAnswerSchema = Schema.Struct({
  id: Schema.Number,
  rows: Schema.optionalKey(Schema.Array(Schema.Record(Schema.String, sqliteValueSchema))),
  failed: Schema.optionalKey(Schema.String),
});

export type KeptSqliteAnswer = typeof keptSqliteAnswerSchema.Type;

export type SpawnKeptSqliteProcess = SpawnAskedProcess<KeptSqliteRequest>;

interface Pending {
  readonly resolve: (rows: readonly SqliteRow[]) => void;
  readonly reject: (cause: Error) => void;
}

const decodeAnswer = Schema.decodeUnknownOption(keptSqliteAnswerSchema);

export function portedSqlitePrimitives(
  spawn: SpawnKeptSqliteProcess,
  file: string,
): Promise<SqlitePrimitives> {
  const pending = new Map<number, Pending>();
  let gone: Error | undefined;
  let lastId = 0;

  const answered = (message: WireBoundaryInput) => {
    const answer = decodeAnswer(message);

    if (Option.isNone(answer)) return;
    const { id, rows, failed } = answer.value;
    const waiting = pending.get(id);
    pending.delete(id);

    if (failed === undefined) waiting?.resolve(rows ?? []);
    else waiting?.reject(new Error(failed));
  };

  const exited = () => {
    gone = new Error("the kept collections' process exited");

    for (const waiting of pending.values()) waiting.reject(gone);
    pending.clear();
  };

  const child = spawn({ onMessage: answered, onExit: exited });

  const asked = (
    step: KeptSqliteRequest["step"],
    sql: string,
    params: readonly SqliteValue[] = [],
  ) =>
    new Promise<readonly SqliteRow[]>((resolve, reject) => {
      if (gone !== undefined) return reject(gone);
      lastId += 1;
      pending.set(lastId, { resolve, reject });
      child.send({ id: lastId, step, sql, params });
    });

  const primitives: SqlitePrimitives = {
    exec: async (sql) => {
      await asked(KEPT_SQLITE_STEP.EXEC, sql);
    },
    all: (sql, params) => asked(KEPT_SQLITE_STEP.ALL, sql, params),
    run: async (sql, params) => {
      await asked(KEPT_SQLITE_STEP.RUN, sql, params);
    },
    close: async () => {
      await asked(KEPT_SQLITE_STEP.CLOSE, "").catch(() => undefined);
      child.kill();
    },
  };

  return asked(KEPT_SQLITE_STEP.OPEN, file).then(
    () => primitives,
    (cause: unknown) => {
      child.kill();
      throw cause;
    },
  );
}
