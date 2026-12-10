import type { KeptAnswer, KeptHeldKeys, KeptLoad, KeptName, RowsStore } from "@repo/sync";
import { Effect, Predicate, Schema, Semaphore } from "effect";
import type {
  LocalDatabaseConnection,
  LocalDatabaseRow,
  LocalDatabaseValue,
} from "./local-database.js";

const NO_WORKSPACE = "";

const LOAD_SLICE_CHARACTERS = 512_000;

const PARSE_SLICE_CHARACTERS = 64_000;

const heldRowSchema = Schema.Struct({ key: Schema.String, position: Schema.Number });

const lastPositionSchema = Schema.Struct({ last: Schema.NullOr(Schema.Number) });

const firstPositionSchema = Schema.Struct({ first: Schema.NullOr(Schema.Number) });

const heldKeySchema = Schema.Struct({ kind: Schema.String, key: Schema.String });

const storedReadRowSchema = Schema.Struct({
  cursor: Schema.NullOr(Schema.String),
  kind: Schema.NullOr(Schema.String),
  key: Schema.NullOr(Schema.String),
});

const decodeHeldRows = Schema.decodeUnknownSync(Schema.Array(heldRowSchema));
const decodeLastPosition = Schema.decodeUnknownSync(Schema.Array(lastPositionSchema));
const decodeFirstPosition = Schema.decodeUnknownSync(Schema.Array(firstPositionSchema));
const decodeStoredReadRows = Schema.decodeUnknownEffect(Schema.Array(storedReadRowSchema));

const heldReadSchema = Schema.Struct({
  cursor: Schema.NullOr(Schema.String),
  keys: Schema.fromJsonString(Schema.Array(Schema.String)),
});

const decodeHeldRead = Schema.decodeUnknownEffect(Schema.Array(heldReadSchema));

const decodeCursor = Schema.decodeUnknownEffect(
  Schema.NullOr(Schema.fromJsonString(Schema.Unknown)),
);

const STORED_READ =
  "SELECT CASE WHEN ROW_NUMBER() OVER (ORDER BY h.position) = 1 THEN c.cursor END AS cursor, h.kind AS kind, h.key AS key FROM cursor AS c LEFT JOIN held AS h ON h.read = c.read AND h.workspace = c.workspace WHERE c.read = ? AND c.workspace = ? ORDER BY h.position";

const HELD_READ =
  "SELECT c.cursor AS cursor, (SELECT json_group_array(key) FROM (SELECT h.key AS key FROM held AS h WHERE h.read = c.read AND h.workspace = c.workspace ORDER BY h.position)) AS keys FROM cursor AS c WHERE c.read = ? AND c.workspace = ?";

function rowsRead(
  connection: LocalDatabaseConnection,
  sql: string,
  parameters: readonly LocalDatabaseValue[],
) {
  const { allAsync } = connection;

  return allAsync === undefined
    ? Effect.try(() => connection.prepare(sql).all(...parameters))
    : Effect.tryPromise(() => allAsync(sql, parameters));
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

type Statements = ReturnType<typeof statementsOf>;

function statementsOf(connection: LocalDatabaseConnection) {
  return {
    heldGone: connection.prepare("DELETE FROM held WHERE read = ? AND workspace = ? AND key = ?"),
    heldKept: connection.prepare(
      "INSERT OR REPLACE INTO held (read, workspace, kind, key, position) VALUES (?, ?, ?, ?, ?)",
    ),
    rowKept: connection.prepare("INSERT OR REPLACE INTO row (kind, key, row) VALUES (?, ?, ?)"),
    rowGone: connection.prepare(
      "DELETE FROM row WHERE kind = ? AND key = ? AND NOT EXISTS (SELECT 1 FROM held WHERE kind = ? AND key = ?)",
    ),
  };
}

function everyHeldWritten(
  connection: LocalDatabaseConnection,
  { heldGone, heldKept }: Statements,
  answer: KeptAnswer,
  held: readonly string[],
): readonly string[] {
  const workspace = answer.workspace ?? NO_WORKSPACE;

  const stored = new Map(
    decodeHeldRows(
      connection
        .prepare("SELECT key, position FROM held WHERE read = ? AND workspace = ?")
        .all(answer.read, workspace),
    ).map(({ key, position }) => [key, position]),
  );

  const now = new Map(held.map((key, position) => [key, position]));

  for (const key of stored.keys()) if (!now.has(key)) heldGone.run(answer.read, workspace, key);

  for (const [key, position] of now)
    if (stored.get(key) !== position)
      heldKept.run(answer.read, workspace, answer.kind, key, position);

  return [...stored.keys()].filter((key) => !now.has(key));
}

function aheadWritten(
  connection: LocalDatabaseConnection,
  { heldKept }: Statements,
  answer: KeptAnswer,
  ahead: readonly string[],
): void {
  const workspace = answer.workspace ?? NO_WORKSPACE;

  const [stood] = decodeFirstPosition(
    connection
      .prepare("SELECT MIN(position) AS first FROM held WHERE read = ? AND workspace = ?")
      .all(answer.read, workspace),
  );

  const before = (stood?.first ?? 0) - ahead.length;

  for (const [at, key] of ahead.entries()) {
    heldKept.run(answer.read, workspace, answer.kind, key, before + at);
  }
}

function appendedWritten(
  connection: LocalDatabaseConnection,
  statements: Statements,
  answer: KeptAnswer,
  appended: readonly string[],
  ahead: readonly string[],
): readonly string[] {
  const { heldGone, heldKept } = statements;
  const workspace = answer.workspace ?? NO_WORKSPACE;

  for (const key of answer.deleted) heldGone.run(answer.read, workspace, key);

  if (ahead.length > 0) aheadWritten(connection, statements, answer, ahead);

  const [stood] = decodeLastPosition(
    connection
      .prepare("SELECT MAX(position) AS last FROM held WHERE read = ? AND workspace = ?")
      .all(answer.read, workspace),
  );

  const after = (stood?.last ?? -1) + 1;

  for (const [at, key] of appended.entries()) {
    heldKept.run(answer.read, workspace, answer.kind, key, after + at);
  }

  return answer.deleted;
}

const ROWS_WRITTEN_A_SLICE = 500;

function rowsWritten(
  connection: LocalDatabaseConnection,
  kind: string,
  slice: KeptAnswer["upserted"],
): void {
  inTransaction(connection, () => {
    const { rowKept } = statementsOf(connection);

    for (const { key, row } of slice) rowKept.run(kind, key, JSON.stringify(row));
  });
}

const writtenInSlices = Effect.fnUntraced(function* (
  connection: LocalDatabaseConnection,
  answer: KeptAnswer,
) {
  const last = Math.max(0, answer.upserted.length - ROWS_WRITTEN_A_SLICE);

  for (let at = 0; at < last; at += ROWS_WRITTEN_A_SLICE) {
    const slice = answer.upserted.slice(at, Math.min(at + ROWS_WRITTEN_A_SLICE, last));
    yield* Effect.try(() => rowsWritten(connection, answer.kind, slice));
    yield* Effect.yieldNow;
  }

  yield* Effect.try(() =>
    written(connection, { ...answer, upserted: answer.upserted.slice(last) }),
  );
});

function written(connection: LocalDatabaseConnection, answer: KeptAnswer): void {
  const workspace = answer.workspace ?? NO_WORKSPACE;
  const cursor = answer.cursor === undefined ? null : JSON.stringify(answer.cursor);
  const { held } = answer;

  inTransaction(connection, () => {
    const statements = statementsOf(connection);
    const { rowKept, rowGone } = statements;

    const left =
      "every" in held
        ? everyHeldWritten(connection, statements, answer, held.every)
        : appendedWritten(connection, statements, answer, held.appended, held.ahead ?? []);

    for (const { key, row } of answer.upserted) rowKept.run(answer.kind, key, JSON.stringify(row));

    for (const key of new Set([...answer.deleted, ...left])) {
      rowGone.run(answer.kind, key, answer.kind, key);
    }

    connection
      .prepare("INSERT OR REPLACE INTO cursor (read, workspace, cursor) VALUES (?, ?, ?)")
      .run(answer.read, workspace, cursor);
  });
}

interface StoredRead {
  readonly keys: readonly (typeof heldKeySchema.Type)[];
  readonly cursor: unknown;
}

const storedOf = Effect.fnUntraced(function* (connection: LocalDatabaseConnection, name: KeptName) {
  const named = [name.read, name.workspace ?? NO_WORKSPACE];
  const stored = yield* decodeStoredReadRows(yield* rowsRead(connection, STORED_READ, named));
  const [first] = stored;

  if (first === undefined) return undefined;

  const cursor = yield* decodeCursor(first.cursor);

  const keys = stored.flatMap(({ kind, key }) =>
    kind === null || key === null ? [] : [{ kind, key }],
  );

  return { keys, cursor: cursor ?? undefined } satisfies StoredRead;
});

const LOAD_SLICE_KEYS = { FIRST: 32, FEWEST: 16, MOST: 4096 } as const;

const SLICE_ROWS =
  "SELECT j.key AS at, r.row AS row FROM json_each(?) AS j JOIN row AS r ON r.kind = json_extract(j.value, '$[0]') AND r.key = json_extract(j.value, '$[1]')";

function inSliceOrder(found: readonly LocalDatabaseRow[]): readonly LocalDatabaseRow[] {
  return found.toSorted((one, other) => Number(one["at"]) - Number(other["at"]));
}

interface Parsed {
  readonly at: number;
  readonly characters: number;
}

function parsedFrom(found: readonly LocalDatabaseRow[], from: number, rows: unknown[]): Parsed {
  let characters = 0;
  let at = from;

  while (at < found.length && characters < PARSE_SLICE_CHARACTERS) {
    const text = found[at]?.["row"];

    if (!Predicate.isString(text)) throw new TypeError("a kept row is not text");
    rows.push(JSON.parse(text));
    characters += text.length;
    at += 1;
  }

  return { at, characters };
}

const sliceLoaded = Effect.fnUntraced(function* (
  connection: LocalDatabaseConnection,
  slice: StoredRead["keys"],
  rows: unknown[],
) {
  const keys = JSON.stringify(slice.map(({ kind, key }) => [kind, key]));
  const found = inSliceOrder(yield* rowsRead(connection, SLICE_ROWS, [keys]));
  let at = 0;
  let characters = 0;

  while (at < found.length) {
    yield* Effect.yieldNow;
    const parsed = yield* Effect.try(() => parsedFrom(found, at, rows));
    at = parsed.at;
    characters += parsed.characters;
  }

  return characters;
});

function nextSliceKeys(read: number, characters: number): number {
  const perKey = characters / Math.max(1, read);
  const fits = perKey === 0 ? LOAD_SLICE_KEYS.MOST : Math.floor(LOAD_SLICE_CHARACTERS / perKey);

  return Math.min(LOAD_SLICE_KEYS.MOST, Math.max(LOAD_SLICE_KEYS.FEWEST, fits));
}

const heldOf = Effect.fnUntraced(function* (connection: LocalDatabaseConnection, name: KeptName) {
  const named = [name.read, name.workspace ?? NO_WORKSPACE];
  const [stored] = yield* decodeHeldRead(yield* rowsRead(connection, HELD_READ, named));

  if (stored === undefined) return undefined;

  return {
    keys: stored.keys,
    cursor: yield* decodeCursor(stored.cursor),
  } satisfies KeptHeldKeys;
});

const keyedFrom = Effect.fnUntraced(function* (
  connection: LocalDatabaseConnection,
  name: KeptName,
  keys: readonly string[],
) {
  const rows: unknown[] = [];
  yield* sliceLoaded(
    connection,
    keys.map((key) => ({ kind: name.kind, key })),
    rows,
  );

  return rows;
});

const loadedFrom = Effect.fnUntraced(function* (
  connection: LocalDatabaseConnection,
  name: KeptName,
) {
  const stored = yield* storedOf(connection, name);

  if (stored === undefined) return undefined;

  const rows: unknown[] = [];
  let at = 0;
  let size: number = LOAD_SLICE_KEYS.FIRST;

  while (at < stored.keys.length) {
    const slice = stored.keys.slice(at, at + size);
    const characters = yield* sliceLoaded(connection, slice, rows);
    at += slice.length;
    size = nextSliceKeys(slice.length, characters);
  }

  return { rows, cursor: stored.cursor } satisfies KeptLoad;
});

export function localRows(connection: LocalDatabaseConnection): RowsStore {
  const writing = Semaphore.makeUnsafe(1);

  return {
    answered: (answer) =>
      writtenInSlices(connection, answer).pipe(
        writing.withPermits(1),
        Effect.catch((failure) =>
          Effect.logWarning(`the local rows of ${answer.read} were not written: ${failure._tag}`),
        ),
      ),
    held: (name) =>
      heldOf(connection, name).pipe(
        Effect.catch((failure) =>
          Effect.as(
            Effect.logWarning(`the held keys of ${name.read} were not read: ${failure._tag}`),
            undefined,
          ),
        ),
      ),
    keyed: (name, keys) =>
      keyedFrom(connection, name, keys).pipe(
        Effect.catch((failure) =>
          Effect.as(
            Effect.logWarning(`the local rows of ${name.read} were not read: ${failure._tag}`),
            undefined,
          ),
        ),
      ),
    loaded: (name) =>
      loadedFrom(connection, name).pipe(
        Effect.catch((failure) =>
          Effect.as(
            Effect.logWarning(`the local rows of ${name.read} were not loaded: ${failure._tag}`),
            undefined,
          ),
        ),
      ),
  };
}
