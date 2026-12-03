/**
 * held-kept.ts -- the last answer of each held read a window opened, kept on the account's disk so the next launch draws it before the service answers, as the pool's kept reads draw a list.
 *
 * A held read (`heldSlice`) answers what one window shows, such as a
 * Manager's chat, and lives in memory, so a launch drew none of them until
 * the service answered. A read that declares itself kept (`keptHeld`) has
 * its answer written here, trimmed to its own bound, at most once every ten
 * seconds, the latest as each stretch ends, and again as a window lets it
 * go; and a window
 * holding it where nothing stands has that answer laid first, marked kept
 * (`AppHostRead.kept`), until the service's answer takes its place, as
 * Slack opens a channel from its local store. The store is one table of the
 * account's local database (`held_read`), beside the pool's kept rows and
 * the account's queues, opened at sign-in and deleted with the account's
 * folder at sign-out (`local-copy.ts`). Each read is kept under its own
 * name and version, so a build that changes what a read keeps bumps its
 * version and reads it again, leaving every other read's answers alone, and
 * each keeps only its most recently kept `entries` keys, the rest let go.
 *
 * Nothing kept here is the service's word: it is drawn only until the read
 * answers, and a read that never answers again leaves it standing, as the
 * windows draw a read that stops answering. A row that would not write or
 * read back is logged and left, since a window then waits on the service as
 * it did before anything was kept.
 */

import { type Ephemeral, ephemeral, NOT_KEPT } from "@repo/sync";
import { Clock, Effect, Option, Schema, type Scope, Semaphore, type Stream } from "effect";
import type { LocalDatabaseConnection } from "./local-database.js";

/** A kept answer as the store names it: its read, the version of what that read keeps, and the key it was held under. */
interface HeldKeptName {
  readonly read: string;
  readonly version: number;
  readonly key: string;
}

/**
 * Each time Instant surfaces turns on in a workspace of the account where it
 * was off, the account's workspaces first drawn at a launch among them,
 * heard from the subscription taken in the caller's scope.
 */
type TurnedOn = Effect.Effect<Stream.Stream<void>, never, Scope.Scope>;

/** Where the account keeps its held reads' last answers: the local database where the platform has one, nowhere otherwise. */
export interface HeldKeptStore {
  /** The JSON of the answer last kept under `name`; none where none was, or it was kept at another version. */
  readonly loaded: (name: HeldKeptName) => Effect.Effect<string | undefined>;
  /** Keeps `json` under `name` as the latest of its read, letting go of that read's answers past the newest `bound.entries`, and of `name`'s own where `json` comes to more than `bound.characters`. */
  readonly kept: (name: HeldKeptName, json: string, bound: HeldKeptBound) => Effect.Effect<void>;
  /** Lets go of what `name`'s read kept for its key, as a thing deleted or refused for good asks. */
  readonly forgotten: (name: Omit<HeldKeptName, "version">) => Effect.Effect<void>;
  /** Each time Instant surfaces turns on; none where the host hears none. */
  readonly turnedOn?: TurnedOn | undefined;
  /** Whether every answer kept here is drawn only while Instant surfaces is on (`heldKeptDrawnWhen`). */
  readonly behindExperiment?: boolean | undefined;
  /** The JSON kept under `name` whether or not it is drawn now (`heldKeptDrawnWhen`), as a read that rewrites part of a kept answer reads it, noting no load (as the web's store notes one to tell an answer from after another tab let the key go); none takes `loaded`. */
  readonly stored?: ((name: HeldKeptName) => Effect.Effect<string | undefined>) | undefined;
}

/** What a held read keeps of its answers, and how a kept one is laid back (`heldSlice`'s `kept`). */
export interface HeldKept<Key, Rows> {
  /** The rows last kept for `key`, as a window draws them before the service answers; none where none were. */
  readonly loaded: (key: Key) => Effect.Effect<Rows | undefined>;
  /** Keeps `rows` as `key`'s latest answer. */
  readonly keep: (key: Key, rows: Rows) => Effect.Effect<void>;
  /** Lets go of what was kept for `key`, as a thing deleted or refused for good asks. */
  readonly forget: (key: Key) => Effect.Effect<void>;
  /**
   * Whether other windows keep the same keys to the same store, as the
   * web's tabs share the settings file, so each answer is kept at once in
   * the order it was answered and nothing as a window lets it go, which
   * would lay one window's earlier answer over another's later one; none
   * keeps at most every few seconds (`heldSlice`).
   */
  readonly shared?: boolean | undefined;
  /** Each time Instant surfaces turns on, as its store hears it; none where it hears none. Note that it and `behindExperiment` are required, so a wrapper that builds a read's keeping by hand carries them on (`turningOf`) or says it hears none (`NO_TURNING`), rather than dropping them unseen. */
  readonly turnedOn: TurnedOn | undefined;
  /**
   * Whether its kept answers are drawn only while Instant surfaces is on,
   * in its store or for its keys (`gatedKept`), so a window's hold taken
   * while it read as off, before the account's workspaces stood, lays the
   * kept answer once it turns on (`heldSlice`).
   */
  readonly behindExperiment: boolean | undefined;
}

/**
 * What a held read declares it keeps across a launch (`heldSlice`'s and
 * `heldFetch`'s `kept`): its answers in a store, or nothing, and why
 * (`@repo/sync`'s `NOT_KEPT`). Note that the declaration is required, so a
 * new read that says neither fails to typecheck.
 */
export type HeldKeeping<Key, Rows> = HeldKept<Key, Rows> | Ephemeral;

/** How a read's kept answers hear Instant surfaces turn on, and whether they are drawn behind it. */
type Turning = Pick<HeldKept<never, never>, "turnedOn" | "behindExperiment">;

/** How `kept` hears Instant surfaces turn on, and whether its answers are drawn behind it, for a read wrapping it to carry on as its own. */
export function turningOf(kept: Partial<Turning>): Turning {
  return { turnedOn: kept.turnedOn, behindExperiment: kept.behindExperiment };
}

/** What a read keeping its answers apart from any store spreads, as one held in memory or in the settings file does: it hears Instant surfaces turn on nowhere, and nothing it keeps is drawn behind it. */
export const NO_TURNING: Turning = {
  turnedOn: undefined,
  behindExperiment: undefined,
};

/** The declaration of a read the platform keeps no store for, as a browser tab keeps none of the held reads. */
export const NOT_STORED: Ephemeral = ephemeral(NOT_KEPT.NO_STORE);

/** Whether a workspace experiment is on: in the workspace named, or in any of the account's where none is named, as an account-wide read asks. */
export type ExperimentOn = (workspaceId?: string) => boolean;

/**
 * `kept` drawn and written only while `on` says so for a key, as a read
 * kept behind an experiment is: while it is off, nothing kept is laid back
 * and nothing is written, so the read stands as it did before it was kept.
 * Note that a copy is let go whether or not it is on, so a delete or a
 * refusal never leaves one to draw once it is turned on.
 */
export function gatedKept<Key, Rows>(
  kept: HeldKeeping<Key, Rows>,
  on: (key: Key) => boolean,
): HeldKeeping<Key, Rows> {
  if ("ephemeral" in kept) return kept;

  return {
    loaded: (key) => Effect.suspend(() => (on(key) ? kept.loaded(key) : Effect.undefined)),
    keep: (key, rows) => Effect.suspend(() => (on(key) ? kept.keep(key, rows) : Effect.void)),
    forget: kept.forget,
    shared: kept.shared,
    turnedOn: kept.turnedOn,
    behindExperiment: true,
  };
}

/** How much of one read a store keeps: its newest `entries` keys, each answer at most `characters` of JSON, one past it not kept. */
interface HeldKeptBound {
  readonly entries: number;
  readonly characters: number;
}

/** The most one kept answer may come to, in characters of JSON, where its read names no room of its own; a read trims its answer to fit, and one past it is not kept. */
export const HELD_KEPT_CHARACTERS_EACH = 256 * 1024;

/** The most every kept answer may come to together, in characters of JSON, the oldest kept let go first past it. */
export const HELD_KEPT_CHARACTERS = 16 * 1024 * 1024;

/** A `held_read` row as the driver answers it. */
const keptRowSchema = Schema.Struct({ version: Schema.Number, json: Schema.String });

const decodeKeptRows = Schema.decodeUnknownSync(Schema.Array(keptRowSchema));

/** A `held_read` row's place and size, as the total's trim reads them, newest kept first. */
const sizedRowSchema = Schema.Struct({
  read: Schema.String,
  key: Schema.String,
  size: Schema.Number,
});

const decodeSizedRows = Schema.decodeUnknownSync(Schema.Array(sizedRowSchema));

/** Runs `step` on the database, logging a failure rather than failing, since a held read runs on from the service without its kept answer. */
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

/**
 * The held reads' kept answers over the account's open database, each
 * read's most recently kept first. Note that a key kept again takes its
 * place as the newest, so the oldest-kept keys are let go first, past its
 * read's `entries` and past `HELD_KEPT_CHARACTERS` across every read; and
 * that the size is the JSON's length in characters, as the engine holds it.
 */
export function localHeldKept(connection: LocalDatabaseConnection): HeldKeptStore {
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
    kept: ({ read, version, key }, json, { entries, characters }) =>
      Effect.flatMap(Clock.currentTimeMillis, (at) =>
        tried(() => {
          // Note that an answer past the bound lets go of the one kept before it, which would otherwise be drawn after a launch as though it were the latest.
          if (json.length > characters) {
            connection.prepare("DELETE FROM held_read WHERE read = ? AND key = ?").run(read, key);

            return;
          }

          connection
            .prepare(
              "INSERT OR REPLACE INTO held_read (read, key, version, at, json) VALUES (?, ?, ?, ?, ?)",
            )
            .run(read, key, version, at, json);
          connection
            .prepare(
              "DELETE FROM held_read WHERE read = ? AND key NOT IN (SELECT key FROM held_read WHERE read = ? ORDER BY at DESC LIMIT ?)",
            )
            .run(read, read, entries);

          const sized = decodeSizedRows(
            connection
              .prepare("SELECT read, key, length(json) AS size FROM held_read ORDER BY at DESC")
              .all(),
          );

          const dropped = connection.prepare("DELETE FROM held_read WHERE read = ? AND key = ?");
          let total = 0;

          for (const row of sized) {
            total += row.size;

            if (total > HELD_KEPT_CHARACTERS) dropped.run(row.read, row.key);
          }
        }, undefined),
      ),
    forgotten: ({ read, key }) =>
      tried(() => {
        connection.prepare("DELETE FROM held_read WHERE read = ? AND key = ?").run(read, key);
      }, undefined),
  };
}

/**
 * `store` with its kept answers drawn only while `drawn` holds, as the
 * browser tab's are only where its experiment is on; a load while it does
 * not answers none, so the read waits on the service as it did before
 * anything was kept. Note that what is kept and let go goes on either way,
 * since nothing draws it until a load does.
 */
export function heldKeptDrawnWhen(store: HeldKeptStore, drawn: () => boolean): HeldKeptStore {
  return {
    loaded: (name) => Effect.suspend(() => (drawn() ? store.loaded(name) : Effect.undefined)),
    kept: store.kept,
    forgotten: store.forgotten,
    turnedOn: store.turnedOn,
    behindExperiment: true,
    stored: store.stored ?? store.loaded,
  };
}

/**
 * A held read kept in `store` under `read` at `version`: each key as
 * `keyOf` names it, each answer as `keptOf` trims it to what is kept and
 * `schema` writes it as JSON, the most recently kept `entries` keys of
 * them, and a kept one laid back as `rowsOf` reads it. A kept answer that no
 * longer decodes is none, as one never kept is, since a window then draws
 * the service's answer as it did before anything was kept.
 */
export function keptHeld<Key, Rows, Kept>(
  store: HeldKeptStore,
  options: {
    readonly read: string;
    readonly version: number;
    readonly entries: number;
    /** The most one of its answers may come to, in characters of JSON; none takes `HELD_KEPT_CHARACTERS_EACH`. */
    readonly characters?: number | undefined;
    readonly keyOf: (key: Key) => string;
    readonly schema: Schema.Codec<Kept, unknown>;
    readonly keptOf: (rows: Rows) => Kept;
    readonly rowsOf: (kept: Kept) => Rows;
  },
): HeldKept<Key, Rows> {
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
    // Note that an answer that would not encode is left unkept, as a write that fails is.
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
    turnedOn: store.turnedOn,
    behindExperiment: store.behindExperiment,
  };
}

/**
 * A held read keyed by two ids kept in `store` by the first (`outerOf`),
 * each entry a record of the answers under it by the second (`innerOf`), so
 * no key is built of two ids. Note that a keep reads its entry and writes it
 * back with the one answer changed, one at a time, so two answers under one
 * entry kept at once never drop each other; that each entry keeps its `each`
 * most recently kept answers; and that an entry left with none is let go.
 * Where a read names the most one answer may come to (`characters`), one
 * past it, counted with its key, is not kept and lets go of the one kept
 * under its key before it, as `keptHeld` lets go of one, so an entry never
 * comes to more than `each` of them and one large answer never costs the
 * others under its entry their place.
 */
export function keptNested<Key, Rows>(
  store: HeldKeptStore,
  options: {
    readonly read: string;
    readonly version: number;
    readonly entries: number;
    readonly each: number;
    /** The most one answer may come to, in characters of JSON with its key; none bounds only the entry, by `HELD_KEPT_CHARACTERS_EACH`. */
    readonly characters?: number | undefined;
    readonly outerOf: (key: Key) => string;
    readonly innerOf: (key: Key) => string;
    readonly schema: Schema.Codec<Rows, unknown>;
  },
): HeldKept<Key, Rows> {
  const { characters } = options;
  const encode = Schema.encodeOption(Schema.fromJsonString(options.schema));

  /** Whether `rows` fit under `inner` as one answer of its entry: its key, its JSON, and the colon and comma between them. */
  const fits = (inner: string, rows: Rows) =>
    characters === undefined ||
    Option.match(encode(rows), {
      onNone: () => false,
      onSome: (json) => JSON.stringify(inner).length + json.length + 2 <= characters,
    });

  const byOuterOf = (over: HeldKeptStore) =>
    keptHeld(over, {
      read: options.read,
      version: options.version,
      entries: options.entries,
      // Note that the entry's own braces are the 2 past its answers.
      characters: characters === undefined ? undefined : options.each * characters + 2,
      keyOf: (outer: string) => outer,
      schema: Schema.Record(Schema.String, options.schema),
      keptOf: (answers: Readonly<Record<string, Rows>>) => answers,
      rowsOf: (answers): Readonly<Record<string, Rows>> => answers,
    });

  const byOuter = byOuterOf(store);
  // Note that a keep reads the entry it rewrites past any gate on drawing it, so answers kept while none is drawn never drop each other.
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
    ...turningOf(byOuter),
  };
}
