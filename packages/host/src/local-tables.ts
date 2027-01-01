import { Effect, Option, Schema } from "effect";
import type { SqlStatement } from "./account-sql.js";
import { KEPT_LIST, keptRowSchemas } from "./kept-lists.js";

export const META_KEY = {
  SCHEMA_HASH: "schemaHash",
  ROWS_GENERATION: "rowsGeneration",
} as const;

export const heldReadTable = (name: string) => `CREATE TABLE ${name} (
  read TEXT NOT NULL,
  key TEXT NOT NULL,
  version INTEGER NOT NULL,
  at INTEGER NOT NULL,
  size INTEGER NOT NULL DEFAULT 0,
  json TEXT NOT NULL,
  PRIMARY KEY (read, key)
) WITHOUT ROWID;
`;

export const CREATE_TABLES = `
CREATE TABLE IF NOT EXISTS row (
  kind TEXT NOT NULL,
  key TEXT NOT NULL,
  row TEXT NOT NULL,
  PRIMARY KEY (kind, key)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS held (
  read TEXT NOT NULL,
  workspace TEXT NOT NULL,
  kind TEXT NOT NULL,
  key TEXT NOT NULL,
  position INTEGER NOT NULL,
  PRIMARY KEY (read, workspace, key)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS held_row ON held (kind, key);
CREATE TABLE IF NOT EXISTS cursor (
  read TEXT NOT NULL,
  workspace TEXT NOT NULL,
  cursor TEXT,
  PRIMARY KEY (read, workspace)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS outbox (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  input TEXT NOT NULL,
  kept_at INTEGER,
  trace_parent TEXT,
  baggage TEXT
);
CREATE TABLE IF NOT EXISTS refused (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  entry TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS draft (
  task TEXT PRIMARY KEY,
  draft TEXT NOT NULL
) WITHOUT ROWID;
${heldReadTable("IF NOT EXISTS held_read")}CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
) WITHOUT ROWID;
`;

const OUTBOX_COLUMNS_ADDED = {
  kept_at: "INTEGER",
  trace_parent: "TEXT",
  baggage: "TEXT",
} as const;

export const OUTBOX_COLUMNS = "PRAGMA table_info(outbox)";

const decodeColumnNames = Schema.decodeUnknownSync(
  Schema.Array(Schema.Struct({ name: Schema.String })),
);

export function outboxColumnsAdded(columns: readonly unknown[]): readonly SqlStatement[] {
  const there = new Set(decodeColumnNames(columns).map(({ name }) => name));

  return Object.entries(OUTBOX_COLUMNS_ADDED).flatMap(([name, type]) =>
    there.has(name) ? [] : [{ sql: `ALTER TABLE outbox ADD COLUMN ${name} ${type}` }],
  );
}

export const HELD_IN_ORDER =
  "CREATE INDEX IF NOT EXISTS held_order ON held (read, workspace, position)";

const MIGRATED_VERSION = 2;

export const USER_VERSION = "PRAGMA user_version";

export const MIGRATED = `PRAGMA user_version = ${MIGRATED_VERSION}`;

export const UNSIZED_HELD_READS_GONE = "DELETE FROM held_read WHERE size = 0";

const decodeUserVersion = Schema.decodeUnknownSync(
  Schema.Tuple([Schema.Struct({ user_version: Schema.Number })]),
);

export function isMigrated(rows: readonly unknown[]): boolean {
  const [{ user_version }] = decodeUserVersion(rows);

  return user_version >= MIGRATED_VERSION;
}

const CACHED_LISTS_CLEARED: readonly SqlStatement[] = [
  { sql: "DELETE FROM row" },
  { sql: "DELETE FROM held" },
  { sql: "DELETE FROM cursor" },
];

const KIND_HASH_PREFIX = `${META_KEY.SCHEMA_HASH}:`;

export const ROWS_OF_OTHER_KINDS =
  "SELECT kind, key, row FROM row WHERE kind NOT IN (SELECT value FROM json_each(?))";

const HELD_WITHOUT_ROW_GONE =
  "DELETE FROM held WHERE kind NOT IN (SELECT value FROM json_each(?)) AND NOT EXISTS (SELECT 1 FROM row WHERE row.kind = held.kind AND row.key = held.key)";

const OTHER_READS_READ_AGAIN_WHOLE =
  "UPDATE cursor SET cursor = NULL WHERE read NOT IN (SELECT value FROM json_each(?))";

export const META_ROWS = "SELECT key, value FROM meta";

const decodeJson = Schema.decodeOption(Schema.fromJsonString(Schema.Unknown));

const keptRowGuards: ReadonlyMap<string, (text: string) => boolean> = new Map(
  Object.entries(keptRowSchemas.fields).map(([kind, schema]) => {
    const stands = Schema.is(schema);

    return [kind, (text: string) => Option.exists(decodeJson(text), stands)];
  }),
);

const KEPT_ROWS_BREAKING_GENERATION = 2;

const STORED_ROWS_GENERATION_BEFORE_KEPT = 2;

const storedRowSchema = Schema.Struct({
  kind: Schema.String,
  key: Schema.String,
  row: Schema.String,
});

const decodeMeta = Schema.decodeUnknownSync(
  Schema.Array(Schema.Struct({ key: Schema.String, value: Schema.String })),
);

const decodeStoredRows = Schema.decodeUnknownSync(Schema.Array(storedRowSchema));

export function keptRowStands(kind: string, text: string): boolean {
  const guard = keptRowGuards.get(kind);

  return guard?.(text) === true;
}

export function keptRowsBroken(storedGeneration: string | undefined): boolean {
  return (
    Number(storedGeneration ?? STORED_ROWS_GENERATION_BEFORE_KEPT) !== KEPT_ROWS_BREAKING_GENERATION
  );
}

export const KEPT_ROWS_GENERATION_VALUE = String(KEPT_ROWS_BREAKING_GENERATION);

const schemaHashed = (schema: Schema.Top): Effect.Effect<string> =>
  Effect.map(
    Effect.promise(() =>
      crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(JSON.stringify(Schema.toJsonSchemaDocument(schema))),
      ),
    ),
    (digest) =>
      [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join(""),
  );

export const keptRowsHash: Effect.Effect<string> = schemaHashed(keptRowSchemas);

export interface KeptHashes {
  readonly whole: string;
  readonly kinds: ReadonlyMap<string, string>;
}

export const keptHashes: Effect.Effect<KeptHashes> = Effect.all({
  whole: keptRowsHash,
  kinds: Effect.map(
    Effect.forEach(Object.entries(keptRowSchemas.fields), ([kind, schema]) =>
      Effect.map(schemaHashed(schema), (hash) => [kind, hash] as const),
    ),
    (hashed) => new Map(hashed),
  ),
});

export function metaIn(rows: readonly unknown[]): ReadonlyMap<string, string> {
  return new Map(decodeMeta(rows).map(({ key, value }) => [key, value]));
}

function kindHashesTrusted(
  meta: ReadonlyMap<string, string>,
  hashes: KeptHashes,
): ReadonlyMap<string, string> {
  const leftByOlderBuild = meta.get(META_KEY.SCHEMA_HASH);

  if (leftByOlderBuild !== undefined)
    return leftByOlderBuild === hashes.whole ? hashes.kinds : new Map();

  return new Map(
    [...meta].flatMap(([key, value]) =>
      key.startsWith(KIND_HASH_PREFIX) ? [[key.slice(KIND_HASH_PREFIX.length), value]] : [],
    ),
  );
}

export interface KeptRowsPlan {
  readonly unchanged: readonly string[] | undefined;
  readonly upgrades: boolean;
}

export function keptRowsPlan(metaRows: readonly unknown[], hashes: KeptHashes): KeptRowsPlan {
  const meta = metaIn(metaRows);

  if (keptRowsBroken(meta.get(META_KEY.ROWS_GENERATION)))
    return { unchanged: undefined, upgrades: false };

  const stored = kindHashesTrusted(meta, hashes);
  const every = new Set([...stored.keys(), ...hashes.kinds.keys()]);
  const unchanged = [...every].filter((kind) => stored.get(kind) === hashes.kinds.get(kind));

  return { unchanged, upgrades: unchanged.length < every.size };
}

function upgradeStatements(
  unchanged: readonly string[],
  others: readonly unknown[],
): readonly SqlStatement[] {
  const kinds = JSON.stringify(unchanged);

  const reads = JSON.stringify(
    Object.values(KEPT_LIST).flatMap(({ name, kind }) => (unchanged.includes(kind) ? [name] : [])),
  );

  return [
    ...decodeStoredRows(others)
      .filter(({ kind, row }) => !keptRowStands(kind, row))
      .map(({ kind, key }) => ({
        sql: "DELETE FROM row WHERE kind = ? AND key = ?",
        params: [kind, key],
      })),
    { sql: HELD_WITHOUT_ROW_GONE, params: [kinds] },
    { sql: OTHER_READS_READ_AGAIN_WHOLE, params: [reads] },
  ];
}

export function keptRowsStatements(
  { unchanged, upgrades }: KeptRowsPlan,
  others: readonly unknown[],
  hashes: KeptHashes,
): readonly SqlStatement[] {
  const rows =
    unchanged === undefined
      ? CACHED_LISTS_CLEARED
      : upgrades
        ? upgradeStatements(unchanged, others)
        : [];

  return [
    ...rows,
    {
      sql: "DELETE FROM meta WHERE key = ? OR substr(key, 1, ?) = ?",
      params: [META_KEY.SCHEMA_HASH, KIND_HASH_PREFIX.length, KIND_HASH_PREFIX],
    },
    ...[
      ...[...hashes.kinds].map(([kind, hash]) => [`${KIND_HASH_PREFIX}${kind}`, hash]),
      [META_KEY.ROWS_GENERATION, KEPT_ROWS_GENERATION_VALUE],
    ].map((params) => ({
      sql: "INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)",
      params,
    })),
  ];
}
