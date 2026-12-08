import type { OutboxStore, QueuedEntry } from "@repo/sync";
import { Clock, Data, Effect, Schema } from "effect";
import type { LocalDatabaseConnection } from "./local-database.js";

export const LOCAL_QUEUE = {
  OUTBOX: "outbox",
  REFUSED: "refused",
} as const;

export type LocalQueue = (typeof LOCAL_QUEUE)[keyof typeof LOCAL_QUEUE];

export const OUTBOX_LAID_BACK_FOR_MS = 7 * 24 * 60 * 60_000;

export class LocalQueueReadFailed extends Data.TaggedError("LocalQueueReadFailed")<{
  readonly queue: LocalQueue;
  readonly cause: unknown;
}> {
  override get message(): string {
    return `The local database's ${this.queue} would not read back.`;
  }
}

function committed(queue: LocalQueue, write: () => void): Effect.Effect<void> {
  return Effect.try(write).pipe(
    Effect.catch((failure) =>
      Effect.logWarning(`the local ${queue} was not written: ${failure._tag}`),
    ),
  );
}

function inTransaction(connection: LocalDatabaseConnection, step: () => void): void {
  connection.exec("BEGIN IMMEDIATE;");

  try {
    step();
    connection.exec("COMMIT;");
  } catch (cause) {
    connection.exec("ROLLBACK;");
    throw cause;
  }
}

const outboxRowSchema = Schema.Struct({
  name: Schema.String,
  idempotency_key: Schema.String,
  input: Schema.fromJsonString(Schema.Unknown),
});

const refusedRowSchema = Schema.Struct({ entry: Schema.fromJsonString(Schema.Unknown) });

const refusedTextSchema = Schema.Struct({ entry: Schema.String });

const decodeOutboxRows = Schema.decodeUnknownSync(Schema.Array(outboxRowSchema));
const decodeRefusedRows = Schema.decodeUnknownSync(Schema.Array(refusedRowSchema));
const decodeRefusedTexts = Schema.decodeUnknownSync(Schema.Array(refusedTextSchema));

export interface LocalOutbox extends OutboxStore {
  readonly restored: Effect.Effect<readonly QueuedEntry[], LocalQueueReadFailed>;
}

export interface LocalRefused {
  readonly keep: (entries: readonly unknown[]) => Effect.Effect<void>;
  readonly kept: Effect.Effect<readonly unknown[], LocalQueueReadFailed>;
}

export function localOutbox(connection: LocalDatabaseConnection): LocalOutbox {
  return {
    added: (entry) =>
      Effect.flatMap(Clock.currentTimeMillis, (now) =>
        committed(LOCAL_QUEUE.OUTBOX, () =>
          connection
            .prepare(
              "INSERT OR IGNORE INTO outbox (name, idempotency_key, input, kept_at) VALUES (?, ?, ?, ?)",
            )
            .run(entry.name, entry.key, JSON.stringify(entry.input), now),
        ),
      ),
    removed: (entry) =>
      committed(LOCAL_QUEUE.OUTBOX, () =>
        connection.prepare("DELETE FROM outbox WHERE idempotency_key = ?").run(entry.key),
      ),
    replaced: (entry) =>
      Effect.flatMap(Clock.currentTimeMillis, (now) =>
        committed(LOCAL_QUEUE.OUTBOX, () =>
          connection
            .prepare("UPDATE outbox SET input = ?, kept_at = ? WHERE idempotency_key = ?")
            .run(JSON.stringify(entry.input), now, entry.key),
        ),
      ),
    restored: Effect.flatMap(Clock.currentTimeMillis, (now) =>
      Effect.try({
        try: () => {
          inTransaction(connection, () => {
            connection.prepare("UPDATE outbox SET kept_at = ? WHERE kept_at IS NULL").run(now);
            connection
              .prepare("DELETE FROM outbox WHERE kept_at < ?")
              .run(now - OUTBOX_LAID_BACK_FOR_MS);
          });

          return decodeOutboxRows(
            connection
              .prepare("SELECT name, idempotency_key, input FROM outbox ORDER BY seq")
              .all(),
          ).map(({ name, idempotency_key, input }) => ({ name, key: idempotency_key, input }));
        },
        catch: (cause) => new LocalQueueReadFailed({ queue: LOCAL_QUEUE.OUTBOX, cause }),
      }),
    ),
  };
}

export function localRefused(connection: LocalDatabaseConnection): LocalRefused {
  return {
    keep: (entries) =>
      committed(LOCAL_QUEUE.REFUSED, () =>
        inTransaction(connection, () => {
          const now = new Set(entries.map((entry) => JSON.stringify(entry)));

          const stored = new Set(
            decodeRefusedTexts(connection.prepare("SELECT entry FROM refused").all()).map(
              (row) => row.entry,
            ),
          );

          const deleted = connection.prepare("DELETE FROM refused WHERE entry = ?");
          const inserted = connection.prepare("INSERT INTO refused (entry) VALUES (?)");

          for (const entry of stored) if (!now.has(entry)) deleted.run(entry);

          for (const entry of now) if (!stored.has(entry)) inserted.run(entry);
        }),
      ),
    kept: Effect.try({
      try: () =>
        decodeRefusedRows(connection.prepare("SELECT entry FROM refused ORDER BY seq").all()).map(
          (row) => row.entry,
        ),
      catch: (cause) => new LocalQueueReadFailed({ queue: LOCAL_QUEUE.REFUSED, cause }),
    }),
  };
}
