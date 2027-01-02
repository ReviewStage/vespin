import {
  DELIVERY_PHASE,
  deliveryTimed,
  type Ephemeral,
  ephemeral,
  NOT_KEPT,
  SyncTelemetry,
} from "@repo/sync";
import { Clock, Effect, Option, Schema, Semaphore } from "effect";
import type { AccountSql, SqlStatement } from "./account-sql.js";
import {
  HELD_READ_LEFT,
  HELD_READ_OVER_ROOM_GONE,
  type HeldSwept,
  heldSweptOf,
} from "./held-read-sweep.js";
import { inTransaction, type LocalDatabaseConnection } from "./local-database.js";
import { HELD_STORE, type StorageTelemetry } from "./storage-telemetry.js";

interface HeldKeptName {
  readonly read: string;
  readonly version: number;
  readonly key: string;
}

type HeldKeptPlace = Omit<HeldKeptName, "version">;

export interface HeldKeptStore {
  readonly loaded: (name: HeldKeptName) => Effect.Effect<string | undefined>;
  readonly kept: (name: HeldKeptName, json: string, bound: HeldKeptBound) => Effect.Effect<void>;
  readonly forgotten: (name: HeldKeptPlace) => Effect.Effect<void>;
  readonly stored?: ((name: HeldKeptName) => Effect.Effect<string | undefined>) | undefined;
}

export interface HeldKept<Key, Rows> {
  readonly loaded: (key: Key) => Effect.Effect<Rows | undefined>;
  readonly keep: (key: Key, rows: Rows) => Effect.Effect<void>;
  readonly forget: (key: Key) => Effect.Effect<void>;
  readonly shared?: boolean | undefined;
}

export interface HeldKeptNested<Key, Rows> extends HeldKept<Key, Rows> {
  readonly forgetOuter: (outer: string) => Effect.Effect<void>;
}

export type HeldKeeping<Key, Rows> = HeldKept<Key, Rows> | Ephemeral;

export const NOT_STORED: Ephemeral = ephemeral(NOT_KEPT.NO_STORE);

export interface Reaches {
  readonly workspace: (workspaceId: string) => boolean;
  readonly task: (taskId: string) => boolean;
  readonly agent: (agentId: string) => boolean;
}

export const REACHES_ALL: Reaches = { workspace: () => true, task: () => true, agent: () => true };

export function keptWhile<Key, Rows>(
  kept: HeldKept<Key, Rows>,
  reaches: (key: Key) => boolean,
): HeldKept<Key, Rows>;
export function keptWhile<Key, Rows>(
  kept: HeldKeeping<Key, Rows>,
  reaches: (key: Key) => boolean,
): HeldKeeping<Key, Rows>;
export function keptWhile<Key, Rows>(
  kept: HeldKeeping<Key, Rows>,
  reaches: (key: Key) => boolean,
): HeldKeeping<Key, Rows> {
  if ("ephemeral" in kept) return kept;

  return {
    loaded: (key) => Effect.suspend(() => (reaches(key) ? kept.loaded(key) : Effect.undefined)),
    keep: (key, rows) => Effect.suspend(() => (reaches(key) ? kept.keep(key, rows) : Effect.void)),
    forget: kept.forget,
    shared: kept.shared,
  };
}

interface HeldKeptBound {
  readonly entries: number;
  readonly characters: number;
}

export const HELD_KEPT_CHARACTERS_EACH = 256 * 1024;

export const HELD_KEPT_CHARACTERS = 16 * 1024 * 1024;

export const HELD_KEPT_CHARACTERS_A_SWEEP = 1024 * 1024;

export const HELD_KEPT_CHARACTERS_SWEPT_TO = HELD_KEPT_CHARACTERS - HELD_KEPT_CHARACTERS_A_SWEEP;

const keptRowSchema = Schema.Struct({ version: Schema.Number, json: Schema.String });

const decodeKeptRows = Schema.decodeUnknownSync(Schema.Array(keptRowSchema));

const HELD_READ_AT =
  "SELECT version, json FROM held_read WHERE read = ? AND key = ? AND version = ?";

const HELD_READ_GONE = "DELETE FROM held_read WHERE read = ? AND key = ?";

function heldKeeps() {
  let unswept = HELD_KEPT_CHARACTERS_A_SWEEP;

  return {
    written: (
      { read, version, key }: HeldKeptName,
      json: string,
      { entries, characters }: HeldKeptBound,
      at: number,
    ) => {
      if (json.length > characters)
        return { sweeps: false, statements: [{ sql: HELD_READ_GONE, params: [read, key] }] };

      unswept += json.length;
      const sweeps = unswept > HELD_KEPT_CHARACTERS_A_SWEEP;

      if (sweeps) unswept = 0;

      const statements = [
        {
          sql: "INSERT OR REPLACE INTO held_read (read, key, version, at, size, json) VALUES (?, ?, ?, ?, ?, ?)",
          params: [read, key, version, at, json.length, json],
        },
        {
          sql: "DELETE FROM held_read WHERE read = ? AND key NOT IN (SELECT key FROM held_read WHERE read = ? ORDER BY at DESC LIMIT ?)",
          params: [read, read, entries],
        },
      ];

      return { sweeps, statements };
    },
    failed: () => {
      unswept = HELD_KEPT_CHARACTERS_A_SWEEP;
    },
  };
}

function tried<A>(step: () => A, fallback: A): Effect.Effect<A> {
  return Effect.try(step).pipe(
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning(`a kept held read was not read or written: ${failure._tag}`),
        fallback,
      ),
    ),
  );
}

function localHeldSwept(connection: LocalDatabaseConnection): HeldSwept {
  const started = performance.now();
  const gone = connection.prepare(HELD_READ_OVER_ROOM_GONE).all(HELD_KEPT_CHARACTERS_SWEPT_TO);
  const milliseconds = performance.now() - started;

  return heldSweptOf(gone, connection.prepare(HELD_READ_LEFT).all(), milliseconds);
}

export function localHeldKept(
  connection: LocalDatabaseConnection,
  telemetry: StorageTelemetry,
): HeldKeptStore {
  const keeps = heldKeeps();

  return {
    loaded: ({ read, version, key }) =>
      tried(() => {
        const [row] = decodeKeptRows(
          connection
            .prepare("SELECT version, json FROM held_read WHERE read = ? AND key = ?")
            .all(read, key),
        );

        if (row === undefined) return undefined;

        if (row.version !== version) {
          connection.prepare("DELETE FROM held_read WHERE read = ? AND key = ?").run(read, key);

          return undefined;
        }

        return row.json;
      }, undefined),
    kept: (name, json, bound) =>
      Effect.flatMap(Clock.currentTimeMillis, (at) =>
        tried(() => {
          const { sweeps, statements } = keeps.written(name, json, bound, at);
          let swept: HeldSwept | undefined;

          try {
            inTransaction(connection, () => {
              for (const { sql, params } of statements) connection.prepare(sql).run(...params);

              if (sweeps) swept = localHeldSwept(connection);
            });
          } catch (cause) {
            keeps.failed();
            throw cause;
          }

          if (swept !== undefined) telemetry.heldSwept(HELD_STORE.LOCAL, swept);
        }, undefined),
      ),
    forgotten: ({ read, key }) =>
      tried(() => {
        connection.prepare("DELETE FROM held_read WHERE read = ? AND key = ?").run(read, key);
      }, undefined),
  };
}

function heldTried<A>(step: () => Promise<A>, fallback: A): Effect.Effect<A> {
  return Effect.tryPromise(step).pipe(
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning(`a kept held read was not read or written: ${failure._tag}`),
        fallback,
      ),
    ),
  );
}

export function accountHeldKept(sql: AccountSql, telemetry: StorageTelemetry): HeldKeptStore {
  const { readNow } = sql;
  const writing = new Set<HeldKeptPlace>();
  const keeps = heldKeeps();

  const written = (place: HeldKeptPlace, statements: readonly SqlStatement[], sweeps = false) =>
    heldTried(async () => {
      writing.add(place);

      try {
        await sql.batch(statements);

        if (sweeps)
          telemetry.heldSwept(
            HELD_STORE.ACCOUNT,
            await sql.heldReadsSwept(HELD_KEPT_CHARACTERS_SWEPT_TO),
          );
      } catch (cause) {
        keeps.failed();
        throw cause;
      } finally {
        writing.delete(place);
      }
    }, undefined);

  const isBeingWritten = ({ read, key }: HeldKeptPlace) =>
    [...writing].some((place) => place.read === read && place.key === key);

  return {
    loaded: (name) => {
      const params = [name.read, name.key, name.version];

      const queued = heldTried(
        async () => decodeKeptRows(await sql.all(HELD_READ_AT, params))[0]?.json,
        undefined,
      );

      if (readNow === undefined) return queued;

      const now = Effect.flatMap(SyncTelemetry, (telemetry) =>
        tried(() => {
          const rows = isBeingWritten(name)
            ? undefined
            : deliveryTimed(telemetry, DELIVERY_PHASE.READ_NOW, () =>
                readNow(HELD_READ_AT, params),
              );

          return rows === undefined ? undefined : { json: decodeKeptRows(rows)[0]?.json };
        }, undefined),
      );

      return Effect.flatMap(now, (found) =>
        found === undefined ? queued : Effect.succeed(found.json),
      );
    },
    kept: (name, json, bound) =>
      Effect.flatMap(Clock.currentTimeMillis, (at) => {
        const { sweeps, statements } = keeps.written(name, json, bound, at);

        return written({ read: name.read, key: name.key }, statements, sweeps);
      }),
    forgotten: ({ read, key }) =>
      written({ read, key }, [{ sql: HELD_READ_GONE, params: [read, key] }]),
  };
}

interface HeldKeptOptions<Key, Rows, Kept> {
  readonly read: string;
  readonly version: number;
  readonly entries: number;
  readonly characters?: number | undefined;
  readonly keyOf: (key: Key) => string;
  readonly schema: Schema.Codec<Kept, unknown>;
  readonly keptOf: (rows: Rows) => Kept;
  readonly rowsOf: (kept: Kept) => Rows;
}

export function keptHeld<Key, Rows, Kept>(
  store: HeldKeptStore,
  options: HeldKeptOptions<Key, Rows, Kept>,
): HeldKept<Key, Rows>;
export function keptHeld<Key, Rows, Kept>(
  store: HeldKeptStore | undefined,
  options: HeldKeptOptions<Key, Rows, Kept>,
): HeldKeeping<Key, Rows>;
export function keptHeld<Key, Rows, Kept>(
  store: HeldKeptStore | undefined,
  options: HeldKeptOptions<Key, Rows, Kept>,
): HeldKeeping<Key, Rows> {
  if (store === undefined) return NOT_STORED;

  const codec = Schema.fromJsonString(options.schema);
  const decode = Schema.decodeOption(codec);
  const encode = Schema.encodeOption(codec);

  const nameOf = (key: Key): HeldKeptName => ({
    read: options.read,
    version: options.version,
    key: options.keyOf(key),
  });

  return {
    loaded: (key) =>
      Effect.map(store.loaded(nameOf(key)), (json) =>
        json === undefined
          ? undefined
          : Option.getOrUndefined(Option.map(decode(json), options.rowsOf)),
      ),
    keep: (key, rows) =>
      Effect.suspend(() =>
        Option.match(encode(options.keptOf(rows)), {
          onNone: () => Effect.void,
          onSome: (json) =>
            store.kept(nameOf(key), json, {
              entries: options.entries,
              characters: options.characters ?? HELD_KEPT_CHARACTERS_EACH,
            }),
        }),
      ),
    forget: (key) => Effect.suspend(() => store.forgotten(nameOf(key))),
  };
}

const asIs = <Rows>(rows: Rows): Rows => rows;

type HeldAsIsOptions<Key, Rows> = Omit<HeldKeptOptions<Key, Rows, Rows>, "keptOf" | "rowsOf">;

export function keptAsIs<Key, Rows>(
  store: HeldKeptStore,
  options: HeldAsIsOptions<Key, Rows>,
): HeldKept<Key, Rows>;
export function keptAsIs<Key, Rows>(
  store: HeldKeptStore | undefined,
  options: HeldAsIsOptions<Key, Rows>,
): HeldKeeping<Key, Rows>;
export function keptAsIs<Key, Rows>(
  store: HeldKeptStore | undefined,
  options: HeldAsIsOptions<Key, Rows>,
): HeldKeeping<Key, Rows> {
  return keptHeld(store, { ...options, keptOf: asIs<Rows>, rowsOf: asIs<Rows> });
}

interface HeldKeptNestedOptions<Key, Rows> {
  readonly read: string;
  readonly version: number;
  readonly entries: number;
  readonly each: number;
  readonly characters?: number | undefined;
  readonly outerOf: (key: Key) => string;
  readonly innerOf: (key: Key) => string;
  readonly schema: Schema.Codec<Rows, unknown>;
}

export function keptNested<Key, Rows>(
  store: HeldKeptStore,
  options: HeldKeptNestedOptions<Key, Rows>,
): HeldKeptNested<Key, Rows>;
export function keptNested<Key, Rows>(
  store: HeldKeptStore | undefined,
  options: HeldKeptNestedOptions<Key, Rows>,
): HeldKeptNested<Key, Rows> | Ephemeral;
export function keptNested<Key, Rows>(
  store: HeldKeptStore | undefined,
  options: HeldKeptNestedOptions<Key, Rows>,
): HeldKeptNested<Key, Rows> | Ephemeral {
  if (store === undefined) return NOT_STORED;

  const { characters } = options;
  const encode = Schema.encodeOption(Schema.fromJsonString(options.schema));

  const fits = (inner: string, rows: Rows) =>
    characters === undefined ||
    Option.match(encode(rows), {
      onNone: () => false,
      onSome: (json) => JSON.stringify(inner).length + json.length + 2 <= characters,
    });

  const byOuterOf = (over: HeldKeptStore) =>
    keptAsIs(over, {
      read: options.read,
      version: options.version,
      entries: options.entries,
      characters: characters === undefined ? undefined : options.each * characters + 2,
      keyOf: (outer: string) => outer,
      schema: Schema.Record(Schema.String, options.schema),
    });

  const byOuter = byOuterOf(store);
  const stored = byOuterOf({ ...store, loaded: store.stored ?? store.loaded });

  const lock = Semaphore.makeUnsafe(1);

  const changed = (
    key: Key,
    change: (answers: Readonly<Record<string, Rows>>, inner: string) => Record<string, Rows>,
  ) =>
    lock.withPermits(1)(
      Effect.suspend(() => {
        const outer = options.outerOf(key);

        return Effect.flatMap(stored.loaded(outer), (answers) => {
          const next = change(answers ?? {}, options.innerOf(key));

          return Object.keys(next).length === 0 ? byOuter.forget(outer) : byOuter.keep(outer, next);
        });
      }),
    );

  const without = (answers: Readonly<Record<string, Rows>>, inner: string) =>
    Object.entries(answers).filter(([each]) => each !== inner);

  return {
    loaded: (key) =>
      Effect.suspend(() =>
        Effect.map(byOuter.loaded(options.outerOf(key)), (answers) =>
          answers === undefined ? undefined : answers[options.innerOf(key)],
        ),
      ),
    keep: (key, rows) =>
      changed(key, (answers, inner) =>
        fits(inner, rows)
          ? {
              ...Object.fromEntries(without(answers, inner).slice(-(options.each - 1))),
              [inner]: rows,
            }
          : Object.fromEntries(without(answers, inner)),
      ),
    forget: (key) => changed(key, (answers, inner) => Object.fromEntries(without(answers, inner))),
    forgetOuter: (outer) => lock.withPermits(1)(byOuter.forget(outer)),
  };
}
