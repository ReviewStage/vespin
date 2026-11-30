/**
 * local-rows.ts -- the account's kept reads in its local database: each answer's rows, held keys, and cursor written in one transaction, and read back as a kept read first stands.
 *
 * This is the pool's `RowsStore`, kept as Linear's sync engine writes each
 * delta packet to its database before it updates memory: a kept read's
 * answer upserts the rows that moved into `row`, replaces the keys the read
 * holds in `held`, in the order it holds them, and replaces its `cursor`,
 * all in one transaction. An answer that moved only some rows names only the
 * keys it took up, held after every key held already, and those it let go,
 * so its write is as large as the change rather than the read. A key the read let go, as its `deleted` names it
 * or as its held keys leave it out, deletes its row in the same transaction
 * only where no other read's `held` still names it, so a row two reads hold
 * outlives one of them letting it go. Rows leave only on an answer, never
 * as a read's scope closes, and a workspace left is not cleaned up: its
 * lists sit unread until a sign-out deletes the database.
 *
 * The cursor is opaque to the pool, the read's cursor and its answer's
 * other fields together, so it is kept as one JSON value, none where the
 * read answered none. A read with no workspace is kept under the empty
 * one.
 *
 * The pool runs on without its store, so a failed write is logged and
 * left, and a failed load answers none, so the read waits on the service.
 *
 * A load reads its rows a slice of held keys at a time, each slice in one
 * statement, and parses them sized to `LOAD_SLICE_CHARACTERS`, yielding to
 * the event loop between slices, because the Mac's host runs on
 * Electron's main process over `node:sqlite`'s synchronous calls: a busy
 * account's kept Inbox is some 19 MB of JSON, and read and parsed in one go
 * it held main's loop for over half a second at launch.
 */

import type { KeptAnswer, KeptLoad, KeptName, RowsStore } from "@repo/sync";
import { Effect, Predicate, Schema } from "effect";
import type { LocalDatabaseConnection, LocalDatabaseStatement } from "./local-database.js";

/** The workspace a read that names none is kept under. */
const NO_WORKSPACE = "";

/**
 * About how many characters of kept rows' JSON a load reads and parses
 * before it yields to the event loop: some 2 ms of work on a Mac, so no
 * launch holds main's loop past its budget however much is kept.
 */
const LOAD_SLICE_CHARACTERS = 512_000;

/** A `held` row as a write compares it. */
const heldRowSchema = Schema.Struct({ key: Schema.String, position: Schema.Number });

/** The last place a read holds a key at, none where it holds none. */
const lastPositionSchema = Schema.Struct({ last: Schema.NullOr(Schema.Number) });

/** A key a read holds, in held order, as a load reads it before its row. */
const heldKeySchema = Schema.Struct({ kind: Schema.String, key: Schema.String });

/** A `cursor` row's JSON, none where the read answered none. */
const cursorRowSchema = Schema.Struct({
  cursor: Schema.NullOr(Schema.fromJsonString(Schema.Unknown)),
});

const decodeHeldRows = Schema.decodeUnknownSync(Schema.Array(heldRowSchema));
const decodeLastPosition = Schema.decodeUnknownSync(Schema.Array(lastPositionSchema));
const decodeHeldKeys = Schema.decodeUnknownSync(Schema.Array(heldKeySchema));
const decodeCursorRows = Schema.decodeUnknownSync(Schema.Array(cursorRowSchema));

/** Runs `step` inside one immediate transaction, rolled back where it throws. */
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

/** The statements an answer's write runs. */
type Statements = ReturnType<typeof statementsOf>;

/** The statements an answer's write runs, prepared on `connection`. */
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

/** Writes `held`, every key `answer`'s read holds in order, over what `connection` holds of it, answering the keys it no longer holds. */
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

/** Writes `appended` after every key `answer`'s read holds on `connection`, and lets go each key its answer deleted, answering those. */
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

/** Writes `answer` to `connection` in one transaction: its rows, its held keys in order, the rows no read holds any more, and its cursor. */
function written(connection: LocalDatabaseConnection, answer: KeptAnswer): void {
  const workspace = answer.workspace ?? NO_WORKSPACE;
  // Note that the cursor's JSON is made before the transaction opens, because a value JSON cannot hold throws here and should leave nothing half written.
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

    // Note that a key let go deletes its row only once no read holds it, because another read on the kind may stand on it still.
    for (const key of new Set([...answer.deleted, ...left])) {
      rowGone.run(answer.kind, key, answer.kind, key);
    }

    connection
      .prepare("INSERT OR REPLACE INTO cursor (read, workspace, cursor) VALUES (?, ?, ?)")
      .run(answer.read, workspace, cursor);
  });
}

/** What `connection` holds of `name` before its rows are read: the keys it holds in held order and its cursor; none where it never answered. */
interface StoredRead {
  readonly keys: readonly (typeof heldKeySchema.Type)[];
  readonly cursor: unknown;
}

/** The keys and cursor `connection` holds of `name`, none where it never answered: small, so read in one go. */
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

/**
 * How many held keys a load reads in its first slice, few enough that even
 * rows of tens of kilobytes stay inside one slice's budget before the load
 * knows how large the read's rows run, and the fewest and most any later
 * slice reads.
 */
const LOAD_SLICE_KEYS = { FIRST: 32, FEWEST: 16, MOST: 4096 } as const;

/**
 * The rows of a slice of held keys, in the order the keys are given, read in
 * one statement: each key's row looked up by its kind and key, as `json_each`
 * walks the slice, so a slice costs one call into SQLite rather than one per
 * row. A key with no row is passed over, as the held keys' join left it out.
 */
const SLICE_ROWS =
  "SELECT r.row AS row FROM json_each(?) AS j JOIN row AS r ON r.kind = json_extract(j.value, '$[0]') AND r.key = json_extract(j.value, '$[1]') ORDER BY j.key";

/**
 * The rows of `slice`, the held keys a slice reads in held order, each
 * parsed onto `rows`, answering how many characters of JSON they held. Note
 * that each row's JSON is parsed by `JSON.parse` itself rather than through a
 * schema's, because a launch loads every kept row, thousands of them, and
 * the schema's walk cost as much as the parse.
 */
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

/** How many keys the slice after one of `read` keys holding `characters` of JSON reads, so each slice parses about `LOAD_SLICE_CHARACTERS`. */
function nextSliceKeys(read: number, characters: number): number {
  const perKey = characters / Math.max(1, read);
  const fits = perKey === 0 ? LOAD_SLICE_KEYS.MOST : Math.floor(LOAD_SLICE_CHARACTERS / perKey);

  return Math.min(LOAD_SLICE_KEYS.MOST, Math.max(LOAD_SLICE_KEYS.FEWEST, fits));
}

/** What `connection` holds of `name`, its rows in held order and its cursor, read a slice at a time; none where it never answered. */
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
    // Note that the loop yields before every slice but the first, so the event loop runs between them.
    if (at > 0) yield* Effect.yieldNow;
    const slice = stored.keys.slice(at, at + size);
    const characters = yield* Effect.try(() => sliceLoaded(sliceRows, slice, rows));
    at += slice.length;
    size = nextSliceKeys(slice.length, characters);
  }

  return { rows, cursor: stored.cursor } satisfies KeptLoad;
});

/** The pool's rows store over the account's open database. */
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
