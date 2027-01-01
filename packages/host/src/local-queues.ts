import { type SendTrace, SentSendTrace } from "@repo/features/sentry-tracing";
import type { QueuedEntry, ReplicaOutbox } from "@repo/sync";
import { Clock, Data, Effect, Schema } from "effect";
import type { AccountSql, SqlStatement } from "./account-sql.js";
import type { SqliteValue } from "./kept-sqlite.js";
import { inTransaction, type LocalDatabaseConnection } from "./local-database.js";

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

const OUTBOX_ADDED =
  "INSERT OR IGNORE INTO outbox (name, idempotency_key, input, kept_at, trace_parent, baggage) VALUES (?, ?, ?, ?, ?, ?)";

const OUTBOX_REMOVED = "DELETE FROM outbox WHERE idempotency_key = ?";

const OUTBOX_REPLACED = "UPDATE outbox SET input = ? WHERE idempotency_key = ?";

const OUTBOX_DATED = "UPDATE outbox SET kept_at = ? WHERE seq > 0 AND kept_at IS NULL";

const OUTBOX_ROWS =
  "SELECT name, idempotency_key, input, kept_at, trace_parent, baggage FROM outbox WHERE seq > 0 ORDER BY seq";

const REFUSED_ROWS = "SELECT seq, entry FROM refused WHERE seq > 0 ORDER BY seq";

const DRAFT_KEPT = "INSERT OR REPLACE INTO draft (task, draft) VALUES (?, ?)";

const DRAFT_SETTLED = "DELETE FROM draft WHERE task = ?";

const DRAFT_ROWS = "SELECT draft FROM draft WHERE task >= ''";

const writeTo =
  (sql: AccountSql, queue: LocalQueue) =>
  (statements: readonly SqlStatement[]): Effect.Effect<boolean> =>
    Effect.tryPromise(() => sql.batch(statements)).pipe(
      Effect.as(true),
      Effect.catch((failure) =>
        Effect.as(Effect.logWarning(`the local ${queue} was not written: ${failure._tag}`), false),
      ),
    );

const outboxRowSchema = Schema.Struct({
  name: Schema.String,
  idempotency_key: Schema.String,
  input: Schema.fromJsonString(Schema.Unknown),
  kept_at: Schema.Number,
  trace_parent: Schema.NullOr(Schema.String),
  baggage: Schema.NullOr(Schema.String),
});

const refusedRowSchema = Schema.Struct({ entry: Schema.fromJsonString(Schema.Unknown) });

const refusedTextSchema = Schema.Struct({ seq: Schema.Number, entry: Schema.String });

const draftRowSchema = Schema.Struct({ draft: Schema.fromJsonString(Schema.Unknown) });

const decodeDraftRows = Schema.decodeUnknownSync(Schema.Array(draftRowSchema));

const decodeOutboxRows = Schema.decodeUnknownSync(Schema.Array(outboxRowSchema));
const decodeRefusedRows = Schema.decodeUnknownSync(Schema.Array(refusedRowSchema));
const decodeRefusedTexts = Schema.decodeUnknownSync(Schema.Array(refusedTextSchema));

function queuedEntries(rows: readonly unknown[]): readonly QueuedEntry[] {
  return decodeOutboxRows(rows).map(
    ({ name, idempotency_key, input, kept_at, trace_parent, baggage }) => ({
      name,
      key: idempotency_key,
      input,
      laidAt: kept_at,
      ...(trace_parent === null
        ? undefined
        : {
            trace: { sentryTrace: trace_parent, ...(baggage === null ? undefined : { baggage }) },
          }),
    }),
  );
}

const KEPT_BAGGAGE: ReadonlySet<string> = new Set([
  "sentry-trace_id",
  "sentry-sample_rate",
  "sentry-release",
]);

function keptBaggage(baggage: string | undefined): string | null {
  const kept = (baggage ?? "")
    .split(",")
    .map((member) => member.trim())
    .filter((member) => KEPT_BAGGAGE.has(member.slice(0, member.indexOf("="))));

  return kept.length === 0 ? null : kept.join(",");
}

function addedParams(
  { name, key, input, laidAt }: QueuedEntry,
  trace: SendTrace | undefined,
): readonly SqliteValue[] {
  return [
    name,
    key,
    JSON.stringify(input),
    laidAt,
    trace?.sentryTrace ?? null,
    keptBaggage(trace?.baggage),
  ];
}

export function resumedInTrace<Answer>(
  { trace }: QueuedEntry,
  send: Effect.Effect<Answer>,
): Effect.Effect<Answer> {
  return trace === undefined ? send : Effect.provideService(send, SentSendTrace, trace);
}

export type LocalOutbox = ReplicaOutbox<LocalQueueReadFailed>;

export interface LocalRefused {
  readonly keep: (entries: readonly unknown[]) => Effect.Effect<void>;
  readonly kept: Effect.Effect<readonly unknown[], LocalQueueReadFailed>;
}

export interface LocalDrafts {
  readonly kept: (taskId: string, json: string) => Effect.Effect<boolean>;
  readonly settled: (taskId: string) => Effect.Effect<boolean>;
  readonly restored: Effect.Effect<readonly unknown[], LocalQueueReadFailed>;
}

export interface LocalQueues {
  readonly outbox: LocalOutbox;
  readonly refused: LocalRefused;
  readonly drafts: LocalDrafts;
}

export function localOutbox(connection: LocalDatabaseConnection): LocalOutbox {
  return {
    added: (entry) =>
      Effect.flatMap(SentSendTrace, (trace) =>
        committed(LOCAL_QUEUE.OUTBOX, () =>
          connection.prepare(OUTBOX_ADDED).run(...addedParams(entry, trace)),
        ),
      ),
    removed: (entry) =>
      committed(LOCAL_QUEUE.OUTBOX, () => connection.prepare(OUTBOX_REMOVED).run(entry.key)),
    replaced: (entry) =>
      committed(LOCAL_QUEUE.OUTBOX, () =>
        connection.prepare(OUTBOX_REPLACED).run(JSON.stringify(entry.input), entry.key),
      ),
    restored: Effect.flatMap(Clock.currentTimeMillis, (now) =>
      Effect.try({
        try: () => {
          connection.prepare(OUTBOX_DATED).run(now);

          return queuedEntries(connection.prepare(OUTBOX_ROWS).all());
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
            decodeRefusedTexts(connection.prepare(REFUSED_ROWS).all()).map((row) => row.entry),
          );

          const deleted = connection.prepare("DELETE FROM refused WHERE entry = ?");
          const inserted = connection.prepare("INSERT INTO refused (entry) VALUES (?)");

          for (const entry of stored) if (!now.has(entry)) deleted.run(entry);

          for (const entry of now) if (!stored.has(entry)) inserted.run(entry);
        }),
      ),
    kept: Effect.try({
      try: () => decodeRefusedRows(connection.prepare(REFUSED_ROWS).all()).map((row) => row.entry),
      catch: (cause) => new LocalQueueReadFailed({ queue: LOCAL_QUEUE.REFUSED, cause }),
    }),
  };
}

export function localDrafts(connection: LocalDatabaseConnection): LocalDrafts {
  return {
    kept: (taskId, json) => draftWritten(() => connection.prepare(DRAFT_KEPT).run(taskId, json)),
    settled: (taskId) => draftWritten(() => connection.prepare(DRAFT_SETTLED).run(taskId)),
    restored: Effect.try({
      try: () => decodeDraftRows(connection.prepare(DRAFT_ROWS).all()).map((row) => row.draft),
      catch: (cause) => new LocalQueueReadFailed({ queue: LOCAL_QUEUE.DRAFT, cause }),
    }),
  };
}

const REFUSED_LET_GO = "DELETE FROM refused WHERE seq = ?";

const REFUSED_KEPT = "INSERT INTO refused (entry) VALUES (?)";

const readFrom =
  (sql: AccountSql, queue: LocalQueue) =>
  <A>(text: string, decoded: (rows: readonly unknown[]) => readonly A[]) =>
    Effect.tryPromise({
      try: async () => decoded(await sql.all(text)),
      catch: (cause) => new LocalQueueReadFailed({ queue, cause }),
    });

function accountOutbox(sql: AccountSql): LocalOutbox {
  const write = writeTo(sql, LOCAL_QUEUE.OUTBOX);

  const written = (text: string, params: readonly SqliteValue[]) =>
    Effect.asVoid(write([{ sql: text, params }]));

  return {
    added: (entry) =>
      Effect.flatMap(SentSendTrace, (trace) => written(OUTBOX_ADDED, addedParams(entry, trace))),
    removed: ({ key }) => written(OUTBOX_REMOVED, [key]),
    replaced: ({ key, input }) => written(OUTBOX_REPLACED, [JSON.stringify(input), key]),
    restored: Effect.flatMap(Clock.currentTimeMillis, (now) =>
      Effect.andThen(
        written(OUTBOX_DATED, [now]),
        readFrom(sql, LOCAL_QUEUE.OUTBOX)(OUTBOX_ROWS, queuedEntries),
      ),
    ),
  };
}

function accountRefused(sql: AccountSql): LocalRefused {
  const write = writeTo(sql, LOCAL_QUEUE.REFUSED);

  return {
    keep: (entries) =>
      readFrom(sql, LOCAL_QUEUE.REFUSED)(REFUSED_ROWS, decodeRefusedTexts).pipe(
        Effect.flatMap((stored) => {
          const now = new Set(entries.map((entry) => JSON.stringify(entry)));
          const there = new Set(stored.map(({ entry }) => entry));

          return write([
            ...stored.flatMap(({ seq, entry }) =>
              now.has(entry) ? [] : [{ sql: REFUSED_LET_GO, params: [seq] }],
            ),
            ...[...now].flatMap((entry) =>
              there.has(entry) ? [] : [{ sql: REFUSED_KEPT, params: [entry] }],
            ),
          ]);
        }),
        Effect.catch((failure) =>
          Effect.logWarning(`the local ${LOCAL_QUEUE.REFUSED} was not written: ${failure._tag}`),
        ),
        Effect.asVoid,
      ),
    kept: readFrom(sql, LOCAL_QUEUE.REFUSED)(REFUSED_ROWS, (rows) =>
      decodeRefusedRows(rows).map(({ entry }) => entry),
    ),
  };
}

function accountDrafts(sql: AccountSql): LocalDrafts {
  const write = writeTo(sql, LOCAL_QUEUE.DRAFT);

  return {
    kept: (taskId, json) => write([{ sql: DRAFT_KEPT, params: [taskId, json] }]),
    settled: (taskId) => write([{ sql: DRAFT_SETTLED, params: [taskId] }]),
    restored: readFrom(sql, LOCAL_QUEUE.DRAFT)(DRAFT_ROWS, (rows) =>
      decodeDraftRows(rows).map(({ draft }) => draft),
    ),
  };
}

export function accountQueues(sql: AccountSql): LocalQueues {
  return {
    outbox: accountOutbox(sql),
    refused: accountRefused(sql),
    drafts: accountDrafts(sql),
  };
}
