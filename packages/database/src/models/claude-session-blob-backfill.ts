import { and, eq, isNull, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { claudeSessionEntries } from "../schemas/claude-session-entry.js";
import type { SessionEntry, SessionEntryWrite } from "./claude-session-entries.js";

type BackfillEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const CANDIDATE = {
  MIN_STORED_BYTES: 6_000,
  MARK: "%base64%",
} as const;

export interface SessionBlobCandidate {
  readonly id: number;
  readonly storedBytes: number;
}

const EntrySchema = Schema.Record(Schema.String, Schema.Unknown);

const leaseCursor = SqlSchema.findOneOption({
  Request: Schema.Struct({ leaseMs: Schema.Number }),
  Result: Schema.Struct({ after: Schema.NumberFromString }),
  execute: ({ leaseMs }) =>
    Effect.flatMap(
      SqlClient.SqlClient,
      (client) => client`
        update claude_session_blob_backfill
          set leased_until = clock_timestamp() + ${leaseMs} * interval '1 millisecond'
          where id = 1 and (leased_until is null or leased_until < clock_timestamp())
          returning after::text as after`,
    ),
});

const settleCursor = SqlSchema.void({
  Request: Schema.Struct({ after: Schema.Number }),
  execute: ({ after }) =>
    Effect.flatMap(
      SqlClient.SqlClient,
      (client) => client`
        update claude_session_blob_backfill set after = ${after}, leased_until = null
          where id = 1`,
    ),
});

const findCandidates = SqlSchema.findAll({
  Request: Schema.Struct({ after: Schema.Number, upTo: Schema.Number }),
  Result: Schema.Struct({ id: Schema.NumberFromString, storedBytes: Schema.Number }),
  execute: ({ after, upTo }) =>
    Effect.flatMap(
      SqlClient.SqlClient,
      (client) => client`
        select stored.id::text as id, pg_column_size(stored.entry) as "storedBytes"
          from claude_session_entries stored
          where stored.id > ${after} and stored.id <= ${upTo}
            and stored.blob_keys is null
            and pg_column_size(stored.entry) > ${CANDIDATE.MIN_STORED_BYTES}
            and stored.entry::text like ${CANDIDATE.MARK}
          order by stored.id`,
    ),
});

const findLastId = SqlSchema.findOne({
  Request: Schema.Struct({}),
  Result: Schema.Struct({ id: Schema.NullOr(Schema.NumberFromString) }),
  execute: () =>
    Effect.flatMap(
      SqlClient.SqlClient,
      (client) => client`select max(id)::text as id from claude_session_entries`,
    ),
});

const findEntry = SqlSchema.findOneOption({
  Request: Schema.Struct({ id: Schema.Number }),
  Result: Schema.Struct({ entry: EntrySchema, version: Schema.String }),
  execute: ({ id }) =>
    Database.use((db) =>
      db
        .select({ entry: claudeSessionEntries.entry, version: sql<string>`xmin::text` })
        .from(claudeSessionEntries)
        .where(and(eq(claudeSessionEntries.id, id), isNull(claudeSessionEntries.blobKeys))),
    ),
});

const rewriteEntry = SqlSchema.findAll({
  Request: Schema.Struct({
    id: Schema.Number,
    version: Schema.String,
    entry: EntrySchema,
    blobKeys: Schema.Array(Schema.String),
    blobBytes: Schema.Number,
  }),
  Result: Schema.Struct({ id: Schema.Number }),
  execute: ({ id, version, entry, blobKeys, blobBytes }) =>
    Database.use((db) =>
      db
        .update(claudeSessionEntries)
        .set({ entry, blobKeys: [...blobKeys], blobBytes })
        .where(
          and(
            eq(claudeSessionEntries.id, id),
            isNull(claudeSessionEntries.blobKeys),
            sql`xmin::text = ${version}`,
          ),
        )
        .returning({ id: claudeSessionEntries.id }),
    ),
});

export function leaseSessionBlobBackfill(leaseMs: number): BackfillEffect<Option.Option<number>> {
  return Effect.map(
    leaseCursor({ leaseMs }),
    Option.map((row) => row.after),
  );
}

export function settleSessionBlobBackfill(after: number): BackfillEffect<void> {
  return settleCursor({ after });
}

export function readSessionBlobCandidates(
  after: number,
  upTo: number,
): BackfillEffect<readonly SessionBlobCandidate[]> {
  return findCandidates({ after, upTo });
}

export function lastSessionEntryId(): BackfillEffect<number> {
  return Effect.map(
    Effect.catchTag(findLastId({}), "NoSuchElementError", () => Effect.succeed({ id: null })),
    (row) => row.id ?? 0,
  );
}

export interface InlineSessionEntry {
  readonly entry: SessionEntry;
  readonly version: string;
}

export function readInlineSessionEntry(
  id: number,
): BackfillEffect<Option.Option<InlineSessionEntry>> {
  return findEntry({ id });
}

export function rewriteSessionEntryBlobs(
  id: number,
  version: string,
  write: SessionEntryWrite,
): BackfillEffect<boolean> {
  return Effect.map(rewriteEntry({ id, version, ...write }), (rows) => rows.length > 0);
}
