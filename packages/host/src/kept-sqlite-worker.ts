import type { WireBoundaryInput } from "@repo/wire";
import { Option, Schema } from "effect";
import type { SqlitePrimitives, SqliteRow } from "./kept-sqlite.js";
import {
  KEPT_SQLITE_STEP,
  type KeptSqliteAnswer,
  type KeptSqliteRequest,
  keptSqliteRequestSchema,
} from "./kept-sqlite-remote.js";

export interface KeptSqliteParentPort {
  readonly onMessage: (listener: (message: WireBoundaryInput) => void) => void;
  readonly postMessage: (message: KeptSqliteAnswer) => void;
}

const decodeRequest = Schema.decodeUnknownOption(keptSqliteRequestSchema);

const NOT_OPEN = "the kept collections' database is not open";

export function serveKeptSqlite(
  port: KeptSqliteParentPort,
  open: (file: string) => SqlitePrimitives,
): void {
  let database: SqlitePrimitives | undefined;
  let turn: Promise<void> = Promise.resolve();

  const stepped = async (request: KeptSqliteRequest): Promise<readonly SqliteRow[]> => {
    if (request.step === KEPT_SQLITE_STEP.OPEN) {
      database ??= open(request.sql);

      return [];
    }

    if (database === undefined) throw new Error(NOT_OPEN);

    switch (request.step) {
      case KEPT_SQLITE_STEP.EXEC:
        await database.exec(request.sql);

        return [];
      case KEPT_SQLITE_STEP.ALL:
        return database.all(request.sql, request.params);
      case KEPT_SQLITE_STEP.RUN:
        await database.run(request.sql, request.params);

        return [];
      case KEPT_SQLITE_STEP.CLOSE:
        await database.close();
        database = undefined;

        return [];
    }
  };

  const answered = async (request: KeptSqliteRequest) => {
    try {
      port.postMessage({ id: request.id, rows: await stepped(request) });
    } catch (cause) {
      port.postMessage({
        id: request.id,
        failed: cause instanceof Error ? cause.message : String(cause),
      });
    }
  };

  port.onMessage((message) => {
    const request = decodeRequest(message);

    if (Option.isSome(request)) turn = turn.then(() => answered(request.value));
  });
}
