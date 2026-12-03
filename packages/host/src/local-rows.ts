import type { KeptAnswer, KeptLoad, KeptName, RowsStore } from "@repo/sync";
import { Effect, Predicate, Schema } from "effect";
import type { LocalDatabaseConnection, LocalDatabaseStatement } from "./local-database.js";

const NO_WORKSPACE = "";

const LOAD_SLICE_CHARACTERS = 512_000;

const heldRowSchema = Schema.Struct({ key: Schema.String, position: Schema.Number });

const lastPositionSchema = Schema.Struct({ last: Schema.NullOr(Schema.Number) });

const heldKeySchema = Schema.Struct({ kind: Schema.String, key: Schema.String });

const cursorRowSchema = Schema.Struct({
  cursor: Schema.NullOr(Schema.fromJsonString(Schema.Unknown)),
});

const decodeHeldRows = Schema.decodeUnknownSync(Schema.Array(heldRowSchema));
const decodeLastPosition = Schema.decodeUnknownSync(Schema.Array(lastPositionSchema));
const decodeHeldKeys = Schema.decodeUnknownSync(Schema.Array(heldKeySchema));
const decodeCursorRows = Schema.decodeUnknownSync(Schema.Array(cursorRowSchema));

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

function appendedWritten(
  connection: LocalDatabaseConnection,
  { heldGone, heldKept }: Statements,
  answer: KeptAnswer,
  appended: readonly string[],
): readonly string[] {
  const workspace = answer.workspace ?? NO_WORKSPACE;

  for (const key of answer.deleted) heldGone.run(answer.read, workspace, key);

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
        : appendedWritten(connection, statements, answer, held.appended);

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

function storedOf(connection: LocalDatabaseConnection, name: KeptName): StoredRead | undefined {
  const workspace = name.workspace ?? NO_WORKSPACE;

  const [stored] = decodeCursorRows(
    connection
      .prepare("SELECT cursor FROM cursor WHERE read = ? AND workspace = ?")
      .all(name.read, workspace),
  );

  if (stored === undefined) return undefined;

  const keys = decodeHeldKeys(
    connection
      .prepare("SELECT kind, key FROM held WHERE read = ? AND workspace = ? ORDER BY position")
      .all(name.read, workspace),
  );

  return { keys, cursor: stored.cursor ?? undefined };
}

const LOAD_SLICE_KEYS = { FIRST: 32, FEWEST: 16, MOST: 4096 } as const;

const SLICE_ROWS =
  "SELECT r.row AS row FROM json_each(?) AS j JOIN row AS r ON r.kind = json_extract(j.value, '$[0]') AND r.key = json_extract(j.value, '$[1]') ORDER BY j.key";

function sliceLoaded(
  sliceRows: LocalDatabaseStatement,
  slice: StoredRead["keys"],
  rows: unknown[],
): number {
  let characters = 0;

  for (const found of sliceRows.all(JSON.stringify(slice.map(({ kind, key }) => [kind, key])))) {
    const text = found["row"];

    if (!Predicate.isString(text)) throw new TypeError("a kept row is not text");
    rows.push(JSON.parse(text));
    characters += text.length;
  }

  return characters;
}

function nextSliceKeys(read: number, characters: number): number {
  const perKey = characters / Math.max(1, read);
  const fits = perKey === 0 ? LOAD_SLICE_KEYS.MOST : Math.floor(LOAD_SLICE_CHARACTERS / perKey);

  return Math.min(LOAD_SLICE_KEYS.MOST, Math.max(LOAD_SLICE_KEYS.FEWEST, fits));
}

const loadedFrom = Effect.fnUntraced(function* (
  connection: LocalDatabaseConnection,
  name: KeptName,
) {
  const stored = yield* Effect.try(() => storedOf(connection, name));

  if (stored === undefined) return undefined;

  const sliceRows = yield* Effect.try(() => connection.prepare(SLICE_ROWS));
  const rows: unknown[] = [];
  let at = 0;
  let size: number = LOAD_SLICE_KEYS.FIRST;

  while (at < stored.keys.length) {
    if (at > 0) yield* Effect.yieldNow;
    const slice = stored.keys.slice(at, at + size);
    const characters = yield* Effect.try(() => sliceLoaded(sliceRows, slice, rows));
    at += slice.length;
    size = nextSliceKeys(slice.length, characters);
  }

  return { rows, cursor: stored.cursor } satisfies KeptLoad;
});

export function localRows(connection: LocalDatabaseConnection): RowsStore {
  return {
    answered: (answer) =>
      Effect.try(() => written(connection, answer)).pipe(
        Effect.catch((failure) =>
          Effect.logWarning(`the local rows of ${answer.read} were not written: ${failure._tag}`),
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
