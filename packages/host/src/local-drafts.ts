import { Data, Effect, Schema } from "effect";
import type { AccountSql, SqlStatement } from "./account-sql.js";
import type { LocalDatabaseConnection } from "./local-database.js";

export class LocalDraftsReadFailed extends Data.TaggedError("LocalDraftsReadFailed")<{
  readonly cause: unknown;
}> {
  override get message(): string {
    return "The local database's drafts would not read back.";
  }
}

export function draftWritten<Failure extends { readonly _tag: string }>(
  write: Effect.Effect<unknown, Failure>,
): Effect.Effect<boolean> {
  return write.pipe(
    Effect.as(true),
    Effect.catch((failure) =>
      Effect.as(Effect.logWarning(`the local draft was not written: ${failure._tag}`), false),
    ),
  );
}

const DRAFT_KEPT = "INSERT OR REPLACE INTO draft (task, draft) VALUES (?, ?)";

const DRAFT_SETTLED = "DELETE FROM draft WHERE task = ?";

const DRAFT_ROWS = "SELECT draft FROM draft WHERE task >= ''";

const draftRowSchema = Schema.Struct({ draft: Schema.fromJsonString(Schema.Unknown) });

const decodeDraftRows = Schema.decodeUnknownSync(Schema.Array(draftRowSchema));

const draftsIn = (rows: readonly unknown[]) => decodeDraftRows(rows).map(({ draft }) => draft);

const readFailed = (cause: unknown) => new LocalDraftsReadFailed({ cause });

export interface LocalDrafts {
  readonly kept: (taskId: string, json: string) => Effect.Effect<boolean>;
  readonly settled: (taskId: string) => Effect.Effect<boolean>;
  readonly restored: Effect.Effect<readonly unknown[], LocalDraftsReadFailed>;
}

export function localDrafts(connection: LocalDatabaseConnection): LocalDrafts {
  return {
    kept: (taskId, json) =>
      draftWritten(Effect.try(() => connection.prepare(DRAFT_KEPT).run(taskId, json))),
    settled: (taskId) =>
      draftWritten(Effect.try(() => connection.prepare(DRAFT_SETTLED).run(taskId))),
    restored: Effect.try({
      try: () => draftsIn(connection.prepare(DRAFT_ROWS).all()),
      catch: readFailed,
    }),
  };
}

export function accountDrafts(sql: AccountSql): LocalDrafts {
  const write = (statement: SqlStatement) =>
    draftWritten(Effect.tryPromise(() => sql.batch([statement])));

  return {
    kept: (taskId, json) => write({ sql: DRAFT_KEPT, params: [taskId, json] }),
    settled: (taskId) => write({ sql: DRAFT_SETTLED, params: [taskId] }),
    restored: Effect.tryPromise({
      try: async () => draftsIn(await sql.all(DRAFT_ROWS)),
      catch: readFailed,
    }),
  };
}
