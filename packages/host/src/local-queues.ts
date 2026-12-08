import type { OutboxStore, QueuedEntry } from "@repo/sync";
import { Clock, Data, Effect, Schema } from "effect";
import type { LocalDatabaseConnection } from "./local-database.js";

export const LOCAL_QUEUE = {
  OUTBOX: "outbox",
  REFUSED: "refused",
  DRAFT: "draft",
} as const;

export type LocalQueue = (typeof LOCAL_QUEUE)[keyof typeof LOCAL_QUEUE];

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

function draftWritten(write: () => void): Effect.Effect<boolean> {
  return Effect.try(write).pipe(
    Effect.as(true),
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning(`the local ${LOCAL_QUEUE.DRAFT} was not written: ${failure._tag}`),
        false,
      ),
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
  kept_at: Schema.Number,
});

const refusedRowSchema = Schema.Struct({ entry: Schema.fromJsonString(Schema.Unknown) });

const refusedTextSchema = Schema.Struct({ entry: Schema.String });

const draftRowSchema = Schema.Struct({ draft: Schema.fromJsonString(Schema.Unknown) });

const decodeDraftRows = Schema.decodeUnknownSync(Schema.Array(draftRowSchema));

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

export interface LocalDrafts {
  readonly kept: (taskId: string, json: string) => Effect.Effect<boolean>;
  readonly settled: (taskId: string) => Effect.Effect<boolean>;
  readonly restored: Effect.Effect<readonly unknown[], LocalQueueReadFailed>;
}

export function localOutbox(connection: LocalDatabaseConnection): LocalOutbox {
  return {
    added: (entry) =>
      committed(LOCAL_QUEUE.OUTBOX, () =>
        connection
          .prepare(
            "INSERT OR IGNORE INTO outbox (name, idempotency_key, input, kept_at) VALUES (?, ?, ?, ?)",
          )
          .run(entry.name, entry.key, JSON.stringify(entry.input), entry.laidAt),
      ),
    removed: (entry) =>
      committed(LOCAL_QUEUE.OUTBOX, () =>
        connection.prepare("DELETE FROM outbox WHERE idempotency_key = ?").run(entry.key),
      ),
    replaced: (entry) =>
      committed(LOCAL_QUEUE.OUTBOX, () =>
        connection
          .prepare("UPDATE outbox SET input = ? WHERE idempotency_key = ?")
          .run(JSON.stringify(entry.input), entry.key),
      ),
    restored: Effect.flatMap(Clock.currentTimeMillis, (now) =>
      Effect.try({
        try: () => {
          connection.prepare("UPDATE outbox SET kept_at = ? WHERE kept_at IS NULL").run(now);

          return decodeOutboxRows(
            connection
              .prepare("SELECT name, idempotency_key, input, kept_at FROM outbox ORDER BY seq")
              .all(),
          ).map(({ name, idempotency_key, input, kept_at }) => ({
            name,
            key: idempotency_key,
            input,
            laidAt: kept_at,
          }));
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

export function localDrafts(connection: LocalDatabaseConnection): LocalDrafts {
  return {
    kept: (taskId, json) =>
      draftWritten(() =>
        connection
          .prepare("INSERT OR REPLACE INTO draft (task, draft) VALUES (?, ?)")
          .run(taskId, json),
      ),
    settled: (taskId) =>
      draftWritten(() => connection.prepare("DELETE FROM draft WHERE task = ?").run(taskId)),
    restored: Effect.try({
      try: () =>
        decodeDraftRows(connection.prepare("SELECT draft FROM draft").all()).map(
          (row) => row.draft,
        ),
      catch: (cause) => new LocalQueueReadFailed({ queue: LOCAL_QUEUE.DRAFT, cause }),
    }),
  };
}
