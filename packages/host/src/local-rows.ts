import type { KeptAnswer, KeptHeldKeys, KeptLoad, KeptName, RowsStore } from "@repo/sync";
import { Array as Arr, type Cause, Effect, Predicate, Schema, Semaphore } from "effect";
import type { AccountSql, SqlStatement } from "./account-sql.js";
import {
  inTransaction,
  type LocalDatabaseConnection,
  type LocalDatabaseRow,
} from "./local-database.js";

const NO_WORKSPACE = "";

const LOAD_SLICE_CHARACTERS = 512_000;

const PARSE_SLICE_CHARACTERS = 64_000;

const leftKeySchema = Schema.Struct({ key: Schema.String });

const lastPositionSchema = Schema.Struct({ last: Schema.NullOr(Schema.Number) });

const firstPositionSchema = Schema.Struct({ first: Schema.NullOr(Schema.Number) });

const heldKeySchema = Schema.Struct({ kind: Schema.String, key: Schema.String });

const storedReadRowSchema = Schema.Struct({
  cursor: Schema.NullOr(Schema.String),
  kind: Schema.NullOr(Schema.String),
  key: Schema.NullOr(Schema.String),
});

const decodeLeftKeys = Schema.decodeUnknownSync(Schema.Array(leftKeySchema));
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

type RowsRead = (
  sql: string,
  parameters: readonly string[],
) => Effect.Effect<readonly LocalDatabaseRow[], Cause.UnknownError>;

const readOf =
  (connection: LocalDatabaseConnection): RowsRead =>
  (sql, parameters) => {
    const { allAsync } = connection;

    return allAsync === undefined
      ? Effect.try(() => connection.prepare(sql).all(...parameters))
      : Effect.tryPromise(() => allAsync(sql, parameters));
  };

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

const HELD_LEFT =
  "SELECT key FROM held WHERE read = ? AND workspace = ? AND key NOT IN (SELECT value FROM json_each(?))";

const HELD_LEFT_GONE =
  "DELETE FROM held WHERE read = ? AND workspace = ? AND key NOT IN (SELECT value FROM json_each(?))";

const HELD_MOVED =
  "INSERT OR REPLACE INTO held (read, workspace, kind, key, position) SELECT ?, ?, ?, j.value, j.key FROM json_each(?) AS j WHERE NOT EXISTS (SELECT 1 FROM held AS h WHERE h.read = ? AND h.workspace = ? AND h.key = j.value AND h.position = j.key)";

function everyHeldWritten(
  connection: LocalDatabaseConnection,
  answer: KeptAnswer,
  held: readonly string[],
): readonly string[] {
  const workspace = answer.workspace ?? NO_WORKSPACE;
  const every = JSON.stringify(held);

  const left = decodeLeftKeys(connection.prepare(HELD_LEFT).all(answer.read, workspace, every)).map(
    ({ key }) => key,
  );

  if (left.length > 0) connection.prepare(HELD_LEFT_GONE).run(answer.read, workspace, every);

  connection
    .prepare(HELD_MOVED)
    .run(answer.read, workspace, answer.kind, every, answer.read, workspace);

  return left;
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
        ? everyHeldWritten(connection, answer, held.every)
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

const storedOf = Effect.fnUntraced(function* (read: RowsRead, name: KeptName) {
  const named = [name.read, name.workspace ?? NO_WORKSPACE];
  const stored = yield* decodeStoredReadRows(yield* read(STORED_READ, named));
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
  return found.toSorted((one, other) => Number(one.at) - Number(other.at));
}

interface Parsed {
  readonly at: number;
  readonly characters: number;
}

function parsedFrom(found: readonly LocalDatabaseRow[], from: number, rows: unknown[]): Parsed {
  let characters = 0;
  let at = from;

  while (at < found.length && characters < PARSE_SLICE_CHARACTERS) {
    const text = found[at]?.row;

    if (!Predicate.isString(text)) throw new TypeError("a kept row is not text");
    rows.push(JSON.parse(text));
    characters += text.length;
    at += 1;
  }

  return { at, characters };
}

const sliceLoaded = Effect.fnUntraced(function* (
  read: RowsRead,
  slice: StoredRead["keys"],
  rows: unknown[],
) {
  const keys = JSON.stringify(slice.map(({ kind, key }) => [kind, key]));
  const found = inSliceOrder(yield* read(SLICE_ROWS, [keys]));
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

const heldOf = Effect.fnUntraced(function* (read: RowsRead, name: KeptName) {
  const named = [name.read, name.workspace ?? NO_WORKSPACE];
  const [stored] = yield* decodeHeldRead(yield* read(HELD_READ, named));

  if (stored === undefined) return undefined;

  return {
    keys: stored.keys,
    cursor: yield* decodeCursor(stored.cursor),
  } satisfies KeptHeldKeys;
});

const keyedFrom = Effect.fnUntraced(function* (
  read: RowsRead,
  name: KeptName,
  keys: readonly string[],
) {
  const rows: unknown[] = [];
  yield* sliceLoaded(
    read,
    keys.map((key) => ({ kind: name.kind, key })),
    rows,
  );

  return rows;
});

const loadedFrom = Effect.fnUntraced(function* (read: RowsRead, name: KeptName) {
  const stored = yield* storedOf(read, name);

  if (stored === undefined) return undefined;

  const rows: unknown[] = [];
  let at = 0;
  let size: number = LOAD_SLICE_KEYS.FIRST;

  while (at < stored.keys.length) {
    const slice = stored.keys.slice(at, at + size);
    const characters = yield* sliceLoaded(read, slice, rows);
    at += slice.length;
    size = nextSliceKeys(slice.length, characters);
  }

  return { rows, cursor: stored.cursor } satisfies KeptLoad;
});

const notRead = (what: string) => (failure: { readonly _tag: string }) =>
  Effect.as(Effect.logWarning(`${what}: ${failure._tag}`), undefined);

function rowsReadBy(read: RowsRead): Required<Omit<RowsStore, "answered">> {
  return {
    held: (name) =>
      heldOf(read, name).pipe(Effect.catch(notRead(`the held keys of ${name.read} were not read`))),
    keyed: (name, keys) =>
      keyedFrom(read, name, keys).pipe(
        Effect.catch(notRead(`the local rows of ${name.read} were not read`)),
      ),
    loaded: (name) =>
      loadedFrom(read, name).pipe(
        Effect.catch(notRead(`the local rows of ${name.read} were not loaded`)),
      ),
  };
}

function oneAtATime(write: (answer: KeptAnswer) => Effect.Effect<void, { readonly _tag: string }>) {
  const writing = Semaphore.makeUnsafe(1);

  return (answer: KeptAnswer) =>
    write(answer).pipe(
      writing.withPermits(1),
      Effect.catch(notRead(`the local rows of ${answer.read} were not written`)),
      Effect.asVoid,
    );
}

export function localRows(connection: LocalDatabaseConnection): RowsStore {
  return {
    ...rowsReadBy(readOf(connection)),
    answered: oneAtATime((answer) => writtenInSlices(connection, answer)),
  };
}

const ROWS_KEPT = `INSERT OR REPLACE INTO row (kind, key, row)
SELECT ?, json_extract(value, '$[0]'), json_extract(value, '$[1]') FROM json_each(?)`;

const ROWS_GONE = `DELETE FROM row WHERE kind = ? AND key IN (SELECT value FROM json_each(?))
AND NOT EXISTS (SELECT 1 FROM held WHERE held.kind = row.kind AND held.key = row.key)`;

const HELD_GONE =
  "DELETE FROM held WHERE read = ? AND workspace = ? AND key IN (SELECT value FROM json_each(?))";

const HELD_FROM = `INSERT OR REPLACE INTO held (read, workspace, kind, key, position)
SELECT ?, ?, ?, value, key + ? FROM json_each(?)`;

const HELD_SPAN = `SELECT MIN(position) AS first, MAX(position) AS last FROM held
WHERE read = ? AND workspace = ? AND key NOT IN (SELECT value FROM json_each(?))`;

const decodeSpan = Schema.decodeUnknownEffect(
  Schema.Tuple([Schema.Struct({ ...firstPositionSchema.fields, ...lastPositionSchema.fields })]),
);

const askedOf =
  (sql: AccountSql): RowsRead =>
  (text, parameters) =>
    Effect.tryPromise(() => sql.all(text, parameters));

interface HeldMoved {
  readonly left: readonly string[];
  readonly statements: readonly SqlStatement[];
}

const everyHeldMoved = Effect.fnUntraced(function* (
  read: RowsRead,
  answer: KeptAnswer,
  held: readonly string[],
) {
  const named = [answer.read, answer.workspace ?? NO_WORKSPACE] as const;
  const every = JSON.stringify(held);
  const left = decodeLeftKeys(yield* read(HELD_LEFT, [...named, every])).map(({ key }) => key);

  return {
    left,
    statements: [
      { sql: HELD_LEFT_GONE, params: [...named, every] },
      { sql: HELD_MOVED, params: [...named, answer.kind, every, ...named] },
    ],
  } satisfies HeldMoved;
});

const appendedMoved = Effect.fnUntraced(function* (
  read: RowsRead,
  answer: KeptAnswer,
  appended: readonly string[],
  ahead: readonly string[],
) {
  const named = [answer.read, answer.workspace ?? NO_WORKSPACE] as const;
  const deleted = JSON.stringify(answer.deleted);
  const [{ first, last }] = yield* decodeSpan(yield* read(HELD_SPAN, [...named, deleted]));
  const start = first ?? 0;
  const after = (last ?? start - 1) + 1;

  return {
    left: [],
    statements: [
      { sql: HELD_GONE, params: [...named, deleted] },
      {
        sql: HELD_FROM,
        params: [...named, answer.kind, start - ahead.length, JSON.stringify(ahead)],
      },
      { sql: HELD_FROM, params: [...named, answer.kind, after, JSON.stringify(appended)] },
    ],
  } satisfies HeldMoved;
});

function rowsKept(answer: KeptAnswer): readonly SqlStatement[] {
  return Arr.chunksOf(answer.upserted, ROWS_WRITTEN_A_SLICE).map((slice) => ({
    sql: ROWS_KEPT,
    params: [answer.kind, JSON.stringify(slice.map(({ key, row }) => [key, JSON.stringify(row)]))],
  }));
}

const answerKept = Effect.fnUntraced(function* (sql: AccountSql, answer: KeptAnswer) {
  const { held } = answer;
  const read = askedOf(sql);

  const moved =
    "every" in held
      ? yield* everyHeldMoved(read, answer, held.every)
      : yield* appendedMoved(read, answer, held.appended, held.ahead ?? []);

  const kept = rowsKept(answer);

  for (const slice of kept.slice(0, -1)) yield* Effect.tryPromise(() => sql.batch([slice]));

  const cursor = answer.cursor === undefined ? null : JSON.stringify(answer.cursor);

  yield* Effect.tryPromise(() =>
    sql.batch([
      ...moved.statements,
      ...kept.slice(-1),
      { sql: ROWS_GONE, params: [answer.kind, JSON.stringify([...answer.deleted, ...moved.left])] },
      {
        sql: "INSERT OR REPLACE INTO cursor (read, workspace, cursor) VALUES (?, ?, ?)",
        params: [answer.read, answer.workspace ?? NO_WORKSPACE, cursor],
      },
    ]),
  );
});

export function accountRows(sql: AccountSql): RowsStore {
  return {
    ...rowsReadBy(askedOf(sql)),
    answered: oneAtATime((answer) => answerKept(sql, answer)),
  };
}
