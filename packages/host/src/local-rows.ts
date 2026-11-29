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
 * A load parses its rows a slice at a time (`LOAD_SLICE_CHARACTERS`),
 * yielding to the event loop between slices, because the Mac's host runs on
 * Electron's main process over `node:sqlite`'s synchronous calls: a busy
 * account's kept Inbox is some 19 MB of JSON, and read and parsed in one go
 * it held main's loop for over half a second at launch.
 */

import { failureKind } from "@repo/runtime/effect";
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
 * The rows of `keys` from `from` on, each parsed onto `rows`, until a slice
 * of `LOAD_SLICE_CHARACTERS` is parsed, answering where the next slice
 * starts. A key with no row is passed over, as the held keys' join left it
 * out. Note that each row's JSON is parsed by `JSON.parse` itself rather
 * than through a schema's, because a launch loads every kept row, thousands
 * of them, and the schema's walk cost as much as the parse.
 */
function sliceLoaded(
  rowOf: LocalDatabaseStatement,
  keys: StoredRead["keys"],
  from: number,
  rows: unknown[],
): number {
  let characters = 0;

  for (let at = from; at < keys.length; at += 1) {
    const held = keys[at];

    if (held === undefined || characters >= LOAD_SLICE_CHARACTERS) return at;
    const { kind, key } = held;
    const text = rowOf.all(kind, key)[0]?.["row"];

    if (text === undefined) continue;

    if (!Predicate.isString(text)) throw new TypeError(`the kept row ${key} is not text`);
    rows.push(JSON.parse(text));
    characters += text.length;
  }

  return keys.length;
}

/** What `connection` holds of `name`, its rows in held order and its cursor, read a slice at a time; none where it never answered. */
const loadedFrom = Effect.fnUntraced(function* (
  connection: LocalDatabaseConnection,
  name: KeptName,
) {
  const stored = yield* Effect.try(() => storedOf(connection, name));

  if (stored === undefined) return undefined;

  const rowOf = yield* Effect.try(() =>
    connection.prepare("SELECT row FROM row WHERE kind = ? AND key = ?"),
  );

  const rows: unknown[] = [];
  let at = 0;

  while (at < stored.keys.length) {
    // Note that the loop yields before every slice but the first, so the event loop runs between them.
    if (at > 0) yield* Effect.yieldNow;
    const from = at;
    at = yield* Effect.try(() => sliceLoaded(rowOf, stored.keys, from, rows));
  }

  return { rows, cursor: stored.cursor } satisfies KeptLoad;
});

/** How many keys a drop of a retired read deletes in one transaction before it yields, so no launch holds its thread for the whole read. */
const DROP_SLICE = 500;

/** A key of a read's `held`, as a drop reads it. */
const heldOfReadSchema = Schema.Struct({ workspace: Schema.String, key: Schema.String });

/** A row's key no read holds any longer, as a drop reads it. */
const unheldRowSchema = Schema.Struct({ key: Schema.String });

const decodeHeldOfRead = Schema.decodeUnknownSync(Schema.Array(heldOfReadSchema));
const decodeUnheldRows = Schema.decodeUnknownSync(Schema.Array(unheldRowSchema));

/** Runs `slice` until it deletes nothing, yielding between each, answering nothing. */
function inSlices(slice: () => number): Effect.Effect<void> {
  return Effect.gen(function* () {
    while ((yield* Effect.try(slice)) > 0) yield* Effect.yieldNow;
  }).pipe(Effect.orDie);
}

/**
 * Drops what `connection` keeps of each of `reads`, reads no build of this
 * platform keeps any longer, as the iPhone's task list and Inbox once kept
 * here before their kinds were kept on disk whole: every key each held, its
 * cursor, and every row of its kind no read holds once those keys are gone.
 * Note that each is deleted a slice of keys at a time, yielding between
 * slices, since a busy account's task list runs to tens of thousands of
 * rows and the platform's driver runs each statement on the caller's thread;
 * a failure is logged and leaves the rest for the next launch.
 */
export function keptReadsDropped(
  connection: LocalDatabaseConnection,
  reads: readonly { readonly name: string; readonly kind: string }[],
): Effect.Effect<void> {
  const heldOf = connection.prepare(
    `SELECT workspace, key FROM held WHERE read = ? LIMIT ${DROP_SLICE}`,
  );

  const heldGone = connection.prepare(
    "DELETE FROM held WHERE read = ? AND workspace = ? AND key = ?",
  );

  const cursorGone = connection.prepare("DELETE FROM cursor WHERE read = ?");

  const unheld = connection.prepare(
    `SELECT key FROM row WHERE kind = ? AND NOT EXISTS (SELECT 1 FROM held WHERE held.kind = row.kind AND held.key = row.key) LIMIT ${DROP_SLICE}`,
  );

  const rowGone = connection.prepare("DELETE FROM row WHERE kind = ? AND key = ?");

  return Effect.forEach(
    reads,
    ({ name, kind }) =>
      Effect.gen(function* () {
        yield* inSlices(() => {
          const held = decodeHeldOfRead(heldOf.all(name));
          inTransaction(connection, () => {
            for (const { workspace, key } of held) heldGone.run(name, workspace, key);
          });

          return held.length;
        });

        yield* Effect.try(() => cursorGone.run(name)).pipe(Effect.orDie);

        yield* inSlices(() => {
          const rows = decodeUnheldRows(unheld.all(kind));
          inTransaction(connection, () => {
            for (const { key } of rows) rowGone.run(kind, key);
          });

          return rows.length;
        });
      }),
    { discard: true },
  ).pipe(
    Effect.catchDefect((defect) =>
      Effect.logWarning(`the retired local rows were not dropped: ${failureKind(defect)}`),
    ),
  );
}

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
