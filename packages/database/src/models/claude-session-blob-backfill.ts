import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { Effect, type Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import {
  claudeSessionBlobBackfill,
  claudeSessionEntries,
} from "../schemas/claude-session-entry.js";
import type { SessionEntry, SessionEntryWrite } from "./claude-session-entries.js";

type BackfillEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const CANDIDATE = {
  MIN_STORED_BYTES: 6_000,
  MARK: "%base64%",
} as const;

export const SESSION_BLOB_BACKFILL_PASS = {
  WALK: 1,
  RECHECK: 2,
  DONE: 3,
} as const;

export type SessionBlobBackfillPass =
  (typeof SESSION_BLOB_BACKFILL_PASS)[keyof typeof SESSION_BLOB_BACKFILL_PASS];

export interface SessionBlobBackfillLease {
  readonly token: string;
  readonly after: number;
  readonly pass: SessionBlobBackfillPass;
  readonly passed: readonly number[];
}

const PassSchema = Schema.Literals(Object.values(SESSION_BLOB_BACKFILL_PASS));

export interface SessionBlobCandidate {
  readonly id: number;
  readonly storedBytes: number;
}

const EntrySchema = Schema.Record(Schema.String, Schema.Unknown);

const leaseCursor = SqlSchema.findOneOption({
  Request: Schema.Struct({ leaseMs: Schema.Number }),
  Result: Schema.Struct({
    after: Schema.NumberFromString,
    pass: PassSchema,
    passed: Schema.Array(Schema.NumberFromString),
    token: Schema.String,
  }),
  execute: ({ leaseMs }) =>
    Effect.flatMap(
      SqlClient.SqlClient,
      (client) => client`
        update claude_session_blob_backfill
          set leased_until = clock_timestamp() + ${leaseMs} * interval '1 millisecond'
          where id = 1 and (leased_until is null or leased_until < clock_timestamp())
          returning after::text as after, pass, passed::text[] as passed,
            leased_until::text as token`,
    ),
});

const settleCursor = SqlSchema.void({
  Request: Schema.Struct({
    token: Schema.String,
    after: Schema.Number,
    pass: PassSchema,
    passed: Schema.Array(Schema.Number),
  }),
  execute: ({ token, after, pass, passed }) =>
    Database.use((db) =>
      db
        .update(claudeSessionBlobBackfill)
        .set({ after, pass, passed: [...passed], leasedUntil: null })
        .where(
          and(
            eq(claudeSessionBlobBackfill.id, 1),
            sql`${claudeSessionBlobBackfill.leasedUntil}::text = ${token}`,
          ),
        ),
    ),
});

const candidateWhere = sql`${claudeSessionEntries.blobKeys} is null
  and pg_column_size(${claudeSessionEntries.entry}) > ${CANDIDATE.MIN_STORED_BYTES}
  and ${claudeSessionEntries.entry}::text like ${CANDIDATE.MARK}`;

const candidateColumns = {
  id: claudeSessionEntries.id,
  storedBytes: sql<number>`pg_column_size(${claudeSessionEntries.entry})`.mapWith(Number),
};

const findCandidates = SqlSchema.findAll({
  Request: Schema.Struct({ after: Schema.Number, upTo: Schema.Number }),
  Result: Schema.Struct({ id: Schema.Number, storedBytes: Schema.Number }),
  execute: ({ after, upTo }) =>
    Database.use((db) =>
      db
        .select(candidateColumns)
        .from(claudeSessionEntries)
        .where(
          and(
            sql`${claudeSessionEntries.id} > ${after} and ${claudeSessionEntries.id} <= ${upTo}`,
            candidateWhere,
          ),
        )
        .orderBy(claudeSessionEntries.id),
    ),
});

const findCandidatesAmong = SqlSchema.findAll({
  Request: Schema.Struct({ ids: Schema.Array(Schema.Number) }),
  Result: Schema.Struct({ id: Schema.Number, storedBytes: Schema.Number }),
  execute: ({ ids }) =>
    Database.use((db) =>
      db
        .select(candidateColumns)
        .from(claudeSessionEntries)
        .where(and(inArray(claudeSessionEntries.id, [...ids]), candidateWhere))
        .orderBy(claudeSessionEntries.id),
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

export function leaseSessionBlobBackfill(
  leaseMs: number,
): BackfillEffect<Option.Option<SessionBlobBackfillLease>> {
  return leaseCursor({ leaseMs });
}

export interface SessionBlobBackfillSettle {
  readonly after: number;
  readonly pass: SessionBlobBackfillPass;
  readonly passed: readonly number[];
}

export function settleSessionBlobBackfill(
  lease: SessionBlobBackfillLease,
  settle: SessionBlobBackfillSettle,
): BackfillEffect<void> {
  return settleCursor({ token: lease.token, ...settle });
}

export function readSessionBlobCandidates(
  after: number,
  upTo: number,
): BackfillEffect<readonly SessionBlobCandidate[]> {
  return findCandidates({ after, upTo });
}

export function readSessionBlobCandidatesAmong(
  ids: readonly number[],
): BackfillEffect<readonly SessionBlobCandidate[]> {
  return ids.length === 0 ? Effect.succeed([]) : findCandidatesAmong({ ids });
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
