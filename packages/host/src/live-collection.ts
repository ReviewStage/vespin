import { type FailureFacts, sameFailureFacts } from "@repo/features/failure-facts";
import type { LiveRead } from "@repo/features/live-wire";
import {
  type EntityPool,
  type FieldChange,
  keptOf,
  type ROW_GONE,
  type RowCollection,
  type RowKind,
  rowOf,
  syncedCollection,
} from "@repo/sync";
import type { WithoutVirtualProps } from "@tanstack/db";
import {
  Clock,
  Deferred,
  Duration,
  Effect,
  Equal,
  Exit,
  FiberMap,
  MutableHashMap,
  Option,
  Predicate,
  Queue,
  type Scope,
  Stream,
} from "effect";
import type { ReadonlyRecord } from "effect/Record";
import {
  type AppHostRead,
  type AppHostReads,
  type HOST_READ_SLICE,
  type HostReadKeyPath,
  type HostReadSlice,
  type KEYS_ON,
  type LiveReadSlices,
  UNREAD,
} from "./app-state.js";
import type { LiveReadEvent } from "./contract/index.js";
import type { HeldKeeping } from "./held-kept.js";
import { TX_WAIT_TIMEOUT } from "./live-follow.js";
import { LiveReadGathering, type LiveReadHandle } from "./live-read-hub.js";

export function rowsOf<Row extends object>(collection: {
  readonly toArray: readonly Row[];
}): WithoutVirtualProps<Row>[] {
  return collection.toArray.map((stored) => rowOf<WithoutVirtualProps<Row>, Row>(stored));
}

export function drawnAtEdges(
  draw: (at: number) => number | undefined,
): Effect.Effect<Effect.Effect<void>, never, Scope.Scope> {
  return Effect.gen(function* () {
    const edges = yield* Queue.sliding<number | undefined>(1);

    const drawn = Effect.flatMap(Clock.currentTimeMillis, (at) =>
      Effect.asVoid(Queue.offer(edges, draw(at))),
    );

    yield* Effect.forkScoped(
      Stream.fromQueue(edges).pipe(
        Stream.switchMap((edge) =>
          edge === undefined
            ? Stream.empty
            : Stream.fromEffect(
                Effect.flatMap(Clock.currentTimeMillis, (now) =>
                  Effect.sleep(Duration.millis(Math.max(0, edge - now))),
                ),
              ),
        ),
        Stream.runForEach(() => drawn),
      ),
    );

    return drawn;
  });
}

export const DRAW_TICK = Duration.millis(250);

export interface TickDrawn {
  readonly drawn: Effect.Effect<void>;
  readonly soon: Effect.Effect<void>;
}

export function drawnPerTick(
  draw: Effect.Effect<void>,
): Effect.Effect<TickDrawn, never, Scope.Scope> {
  return Effect.map(Effect.scope, (scope) => {
    let due = false;
    let armed = false;

    const drawn = Effect.suspend(() => {
      due = false;

      return draw;
    });

    const ticked = Effect.suspend(() => {
      armed = false;

      return due ? drawn : Effect.void;
    });

    const soon = Effect.suspend(() => {
      due = true;

      if (armed) return Effect.void;
      armed = true;

      return Effect.asVoid(Effect.forkIn(Effect.delay(ticked, DRAW_TICK), scope));
    });

    return { drawn, soon };
  });
}

export interface AnsweredCollection<Row extends object, Key extends string> {
  readonly collection: RowCollection<Row, Key>;
  readonly answer: (rows: readonly Row[]) => readonly Key[];
}

export function answeredCollection<Row extends object, Key extends string>(options: {
  readonly getKey: (row: Row) => Key;
}): Effect.Effect<AnsweredCollection<Row, Key>, never, Scope.Scope> {
  return Effect.gen(function* () {
    const synced = yield* syncedCollection(options.getKey);
    const { collection, take } = synced;

    return {
      collection,
      answer: (rows: readonly Row[]) =>
        take(new Map(rows.map((row) => [options.getKey(row), row]))),
    };
  });
}

export interface Standings<Value> {
  readonly get: (key: string) => Value | undefined;
  readonly stand: (key: string) => (value: Value) => Effect.Effect<void, never, Scope.Scope>;
}

export function standings<Value>(): Standings<Value> {
  const held = new Map<string, Value>();

  return {
    get: (key) => held.get(key),
    stand: (key) => (value) =>
      Effect.acquireRelease(
        Effect.sync(() => {
          held.set(key, value);
        }),
        () =>
          Effect.sync(() => {
            if (held.get(key) === value) held.delete(key);
          }),
      ),
  };
}

export interface CarriedWaits<Row> {
  readonly answered: Effect.Effect<void>;
  readonly carried: (until: (rows: readonly Row[]) => boolean) => Effect.Effect<void>;
}

export function carriedWaits<Row>(
  answered: () => readonly Row[],
): Effect.Effect<CarriedWaits<Row>, never, Scope.Scope> {
  return Effect.gen(function* () {
    const waits = new Map<Deferred.Deferred<void>, (rows: readonly Row[]) => boolean>();
    let open = true;

    const settle = (all: boolean) => {
      const rows = answered();

      for (const [settled, until] of waits) {
        if (!all && !until(rows)) continue;
        waits.delete(settled);
        Deferred.doneUnsafe(settled, Effect.void);
      }
    };

    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        open = false;
        settle(true);
      }),
    );

    const carried = (until: (rows: readonly Row[]) => boolean) =>
      Effect.suspend(() => {
        if (!open || until(answered())) return Effect.void;
        const settled = Deferred.makeUnsafe<void>();
        waits.set(settled, until);

        return Deferred.await(settled).pipe(
          Effect.timeoutOption(TX_WAIT_TIMEOUT),
          Effect.flatMap((arrived) =>
            Option.isSome(arrived)
              ? Effect.void
              : Effect.logWarning("live-collection: a write's rows did not arrive on its read"),
          ),
          Effect.ensuring(Effect.sync(() => waits.delete(settled))),
        );
      });

    return { answered: Effect.sync(() => settle(false)), carried };
  });
}

interface RowWritten<Row, Answer> {
  readonly answer: Answer;
  readonly txid: string | undefined;
  readonly fields?: Partial<Row> | typeof ROW_GONE;
}

interface RowRefused<Answer> {
  readonly refused: Answer;
}

export type RowWrite<Row> = <Answer>(
  key: string,
  change: (row: Row) => Partial<Row> | typeof ROW_GONE,
  written: Effect.Effect<RowWritten<Row, Answer> | RowRefused<Answer>>,
) => Effect.Effect<Answer>;

export function rowWriteOn<Row extends object>(
  pool: EntityPool,
  kind: RowKind<Row, FieldChange<Row>>,
): RowWrite<Row> {
  return (key, change, written) =>
    pool.write(
      {
        kind,
        keys: () => [key],
        change: () => change,
        send: () =>
          Effect.map(written, (result) => {
            if ("refused" in result) return result;
            const { answer, txid, fields } = result;

            return {
              answer,
              txid,
              ...(fields === undefined ? undefined : { taken: () => fields }),
            };
          }),
      },
      undefined,
    );
}

type AccountRead = (userId: string) => Effect.Effect<void>;

export interface AccountReads<Name extends string> {
  readonly open: (name: Name, read: AccountRead) => Effect.Effect<void>;
  readonly reopen: (name: Name, read: AccountRead) => Effect.Effect<void>;
  readonly end: Effect.Effect<void>;
}

export function accountReads<Name extends string>(
  accountId: () => string | undefined,
  ended: Effect.Effect<void>,
): Effect.Effect<AccountReads<Name>, never, Scope.Scope> {
  return Effect.map(FiberMap.make<Name>(), (reads) => {
    let session: string | undefined;

    const end = Effect.suspend(() => {
      if (session === undefined) return Effect.void;
      session = undefined;

      return Effect.andThen(FiberMap.clear(reads), ended);
    });

    const run = (name: Name, read: AccountRead, onlyIfMissing: boolean) =>
      Effect.gen(function* () {
        const userId = accountId();

        if (userId !== session) yield* end;

        if (userId === undefined) return;
        session = userId;
        yield* FiberMap.run(reads, name, read(userId), { onlyIfMissing });
      });

    return {
      open: (name, read) => run(name, read, true),
      reopen: (name, read) => run(name, read, false),
      end,
    };
  });
}

export const RECENT_READS = 32;

const RECENT_FOLLOWED = 8;

const RECENT_BYTES = 8 * 1024 * 1024;

const RECENT_BUDGET: HeldBudget = {
  reads: RECENT_READS,
  bytes: RECENT_BYTES,
  bytesEach: RECENT_BYTES / 4,
};

interface LetGo<Key> {
  readonly paused: (key: Key) => Effect.Effect<void>;
  readonly pause: boolean;
  readonly kept: (recent: readonly Key[]) => readonly Key[];
}

interface HeldReads<Key> {
  readonly hold: (key: Key) => Effect.Effect<void, never, Scope.Scope>;
  readonly held: (key: Key) => boolean;
  readonly reopen: (key: Key) => Effect.Effect<void>;
  readonly reopenHeld: Effect.Effect<void>;
  readonly drop: (which: (key: Key) => boolean) => Effect.Effect<void>;
  readonly end: Effect.Effect<void>;
}

function heldReads<Key>(
  read: (key: Key) => Effect.Effect<void>,
  closed: (key: Key) => Effect.Effect<void>,
  ended: Effect.Effect<void>,
  letGo: LetGo<Key>,
): Effect.Effect<HeldReads<Key>, never, Scope.Scope> {
  return Effect.gen(function* () {
    const fibers = yield* FiberMap.make<Key>();
    const holders = MutableHashMap.empty<Key, number>();
    let recent: Key[] = [];
    const holdersOf = (key: Key) => Option.getOrElse(MutableHashMap.get(holders, key), () => 0);
    const notRecent = (key: Key) => recent.filter((other) => !Equal.equals(other, key));
    const close = (key: Key) => Effect.andThen(FiberMap.remove(fibers, key), closed(key));

    const release = (key: Key) =>
      Effect.gen(function* () {
        const left = holdersOf(key) - 1;

        if (left > 0) {
          MutableHashMap.set(holders, key, left);

          return;
        }

        MutableHashMap.remove(holders, key);
        recent = [...notRecent(key), key];

        if (letGo.pause) yield* FiberMap.remove(fibers, key);
        const kept = letGo.kept(recent);

        for (const gone of recent) {
          if (!kept.some((other) => Equal.equals(other, gone))) yield* close(gone);
        }

        recent = [...kept];

        for (const paused of recent.slice(0, -RECENT_FOLLOWED)) {
          yield* FiberMap.remove(fibers, paused);
          yield* letGo.paused(paused);
        }
      });

    const recentlyFollowed = (key: Key) =>
      !letGo.pause && recent.slice(-RECENT_FOLLOWED).some((other) => Equal.equals(other, key));

    return {
      hold: (key) =>
        Effect.gen(function* () {
          MutableHashMap.set(holders, key, holdersOf(key) + 1);
          recent = notRecent(key);
          yield* FiberMap.run(fibers, key, read(key), { onlyIfMissing: true });
          yield* Effect.addFinalizer(() => release(key));
        }),
      held: (key) => holdersOf(key) > 0,
      reopen: (key) =>
        Effect.suspend(() =>
          holdersOf(key) > 0 || recentlyFollowed(key)
            ? FiberMap.run(fibers, key, read(key))
            : Effect.void,
        ),
      reopenHeld: Effect.suspend(() =>
        Effect.forEach(
          [...MutableHashMap.keys(holders)],
          (key) => FiberMap.run(fibers, key, read(key)),
          { discard: true },
        ),
      ),
      drop: (which) =>
        Effect.suspend(() => {
          const gone = recent.filter(which);
          recent = recent.filter((key) => !which(key));

          return Effect.forEach(gone, close, { discard: true });
        }),
      end: Effect.suspend(() => {
        recent = [];

        return Effect.andThen(FiberMap.clear(fibers), ended);
      }),
    };
  });
}

export type SliceKeyed = {
  [Slice in HostReadSlice &
    LiveRead]: (typeof HOST_READ_SLICE)[Slice]["on"] extends typeof KEYS_ON.SLICE ? Slice : never;
}[HostReadSlice & LiveRead];

export interface HeldAnswers<Rows> {
  readonly answered: (rows: Rows, confirmed?: () => Rows) => void;
  readonly unanswered: (cause?: FailureFacts) => void;
  readonly retried: () => void;
  readonly rows: () => Rows | undefined;
  readonly redrawn: (rows: Rows) => void;
  readonly painted: (rows: Rows) => void;
  readonly refused: (cause: FailureFacts) => void;
  readonly kept: () => boolean;
}

export interface HeldKeyRead extends LiveReadEvent {
  readonly subscribe: (listener: () => void) => () => void;
}

export interface HeldSlice<Key> {
  readonly live: (key: Key) => HeldKeyRead;
  readonly hold: HeldReads<Key>["hold"];
  readonly held: HeldReads<Key>["held"];
  readonly retry: (key: Key) => Effect.Effect<void>;
  readonly open: Effect.Effect<void>;
  readonly drop: HeldReads<Key>["drop"];
  readonly end: Effect.Effect<void>;
}

export interface HeldKeys<Key, Rows> {
  readonly readKey: (key: Key) => AppHostRead<Rows> | undefined;
  readonly subscribeKey: (key: Key, listener: () => void) => () => void;
}

export interface HeldBudget {
  readonly reads: number;
  readonly bytes: number;
  readonly bytesEach: number;
}

export interface KeptRead<Rows = unknown> {
  readonly path: readonly string[];
  readonly rows: Effect.Effect<Rows | undefined>;
}

export interface HeldRows<Key, Rows> {
  readonly now: (key: Key) => KeptRead<Rows>;
  readonly rowsOf: (key: Key) => Rows | undefined;
  readonly lay: (key: Key, rows: Rows) => void;
  readonly paged: (key: Key, step: (rows: Rows | undefined) => Rows | undefined) => boolean;
  readonly forget: (key: Key) => Effect.Effect<void>;
  readonly unserve: (key: Key) => void;
}

export function withKeyLaid<Read extends object>(
  keyed: SliceLevel,
  path: readonly string[],
  read: Read | undefined,
) {
  const [id, ...below] = path;

  if (id === undefined) return keyed;

  if (below.length > 0) {
    const level = Object.hasOwn(keyed, id) ? keyed[id] : undefined;

    const laid: SliceLevel = withKeyLaid(isSliceLevel(level) ? level : {}, below, read);

    return { ...keyed, [id]: laid };
  }

  return read === undefined
    ? Object.fromEntries(Object.entries(keyed).filter(([key]) => key !== id))
    : { ...keyed, [id]: read };
}

export type SliceLevel = ReadonlyRecord<string, unknown>;

function isSliceLevel(value: unknown): value is SliceLevel {
  return Predicate.isObjectOrArray(value);
}

export function readAt<Level extends object>(
  keyed: Level,
  path: readonly string[],
): AppHostRead<unknown> | undefined {
  let level: unknown = keyed;

  for (const id of path) {
    level = isSliceLevel(level) && Object.hasOwn(level, id) ? level[id] : undefined;
  }

  // SAFETY: what a held slice holds at a key's whole path is that key's read (`HostReadKeyPath`).
  return level as AppHostRead<unknown> | undefined;
}

interface PathListening {
  readonly path: readonly string[];
  readonly entries: Set<{ readonly listener: () => void }>;
  read: AppHostRead<unknown> | undefined;
}

interface PathListeners {
  readonly subscribe: (path: readonly string[], listener: () => void) => () => void;
  readonly laid: (path: readonly string[]) => void;
  readonly replaced: () => void;
}

function pathListeners(
  readNow: (path: readonly string[]) => AppHostRead<unknown> | undefined,
): PathListeners {
  const listening = new Map<string, PathListening>();

  const wake = (at: PathListening) => {
    const read = readNow(at.path);

    if (read === at.read) return;
    at.read = read;

    for (const { listener } of [...at.entries]) listener();
  };

  return {
    subscribe: (path, listener) => {
      const key = JSON.stringify(path);
      const at = listening.get(key) ?? { path, entries: new Set(), read: readNow(path) };
      const entry = { listener };
      listening.set(key, at);
      at.entries.add(entry);

      return () => {
        at.entries.delete(entry);

        if (at.entries.size === 0 && listening.get(key) === at) listening.delete(key);
      };
    },
    laid: (path) => {
      if (listening.size === 0) return;
      const at = listening.get(JSON.stringify(path));

      if (at !== undefined) wake(at);
    },
    replaced: () => {
      for (const at of [...listening.values()]) wake(at);
    },
  };
}

interface ToldReads<Slice extends SliceKeyed, Key> {
  readonly tell: (slice: LiveReadSlices[Slice]) => void;
  readonly live: (key: Key) => HeldKeyRead;
}

export function toldReads<Slice extends SliceKeyed, Key>(options: {
  readonly slice: Slice;
  readonly empty: LiveReadSlices[Slice];
  readonly path: (key: Key) => HostReadKeyPath<Slice>;
  readonly tell: (slice: LiveReadSlices[Slice]) => void;
}): Effect.Effect<ToldReads<Slice, Key>> {
  return Effect.gen(function* () {
    let told = options.empty;
    const listeners = pathListeners((path) => readAt(told, path));

    (yield* LiveReadGathering)(options.slice, {
      // SAFETY: what a key's path holds is that key's read (`HostReadKeyPath`), whose rows are its slice's.
      readKey: (path) => readAt(told, path) as AppHostRead<AppHostReads[Slice]> | undefined,
      subscribeKey: listeners.subscribe,
    });

    return {
      tell: (slice) => {
        told = slice;
        options.tell(slice);
        listeners.replaced();
      },
      live: (key) => {
        const path = options.path(key);

        return {
          slice: options.slice,
          get read() {
            return readAt(told, path);
          },
          subscribe: (listener) => listeners.subscribe(path, listener),
        };
      },
    };
  });
}

const encoder = new TextEncoder();

const KEEP_EVERY = Duration.seconds(10);

export function heldSlice<Slice extends SliceKeyed, Key>(options: {
  readonly slice: Slice;
  readonly empty: LiveReadSlices[Slice];
  readonly path: (key: Key) => HostReadKeyPath<Slice>;
  readonly gate: () => boolean;
  readonly follow: (key: Key, answers: HeldAnswers<AppHostReads[Slice]>) => Effect.Effect<void>;
  readonly tell: (slice: LiveReadSlices[Slice]) => void;
  readonly pause?: boolean;
  readonly budget?: HeldBudget;
  readonly kept: HeldKeeping<Key, AppHostReads[Slice]>;
  readonly denied?: ((rows: AppHostReads[Slice]) => boolean) | undefined;
  readonly keptFails?: boolean | undefined;
  readonly now?: (key: Key) => Effect.Effect<AppHostReads[Slice] | undefined> | undefined;
}): Effect.Effect<
  HeldSlice<Key> & HeldRows<Key, AppHostReads[Slice]> & HeldKeys<Key, AppHostReads[Slice]>,
  never,
  Scope.Scope
> {
  return Effect.gen(function* () {
    let held = options.empty;
    const listeners = pathListeners((path) => readAt(held, path));
    const keptAnswers = keptOf(options.kept);
    const keeping = yield* Queue.unbounded<{ readonly key: Key; readonly forget: boolean }>();
    const settling = yield* FiberMap.make<Key>();
    const forgotten = MutableHashMap.empty<Key, true>();
    const sizes = MutableHashMap.empty<Key, number>();
    const served = MutableHashMap.empty<Key, AppHostReads[Slice]>();

    const lay = (key: Key, read: AppHostRead<AppHostReads[Slice]> | undefined) => {
      const path = options.path(key);
      // SAFETY: a read laid at a key's path keeps the slice's own shape, which that path is declared by.
      held = withKeyLaid(held, path, read) as LiveReadSlices[Slice];
      MutableHashMap.remove(sizes, key);
      options.tell(held);
      listeners.laid(path);
    };

    const readOf = (key: Key) => readAt(held, options.path(key));

    const keys: LiveReadHandle<Slice> = {
      // SAFETY: what a key's path holds is that key's read (`HostReadKeyPath`), whose rows are its slice's.
      readKey: (path) => readAt(held, path) as AppHostRead<AppHostReads[Slice]> | undefined,
      subscribeKey: listeners.subscribe,
    };

    (yield* LiveReadGathering)(options.slice, keys);

    const keepNow = (key: Key) =>
      Effect.suspend(() => {
        const rows = Option.getOrUndefined(MutableHashMap.get(served, key));

        if (
          keptAnswers === undefined ||
          rows === undefined ||
          readOf(key)?.kept === true ||
          MutableHashMap.has(forgotten, key)
        ) {
          return Effect.void;
        }

        return options.denied?.(rows) === true ? Effect.void : keptAnswers.keep(key, rows);
      });

    const forgetNow = (key: Key) =>
      keptAnswers === undefined
        ? Effect.void
        : Effect.andThen(FiberMap.remove(settling, key), keptAnswers.forget(key));

    if (keptAnswers !== undefined) {
      yield* Effect.forkScoped(
        Effect.forever(
          Effect.flatMap(Queue.take(keeping), ({ key, forget }) => {
            if (forget) return forgetNow(key);

            return keptAnswers.shared === true
              ? keepNow(key)
              : FiberMap.run(settling, key, Effect.delay(keepNow(key), KEEP_EVERY), {
                  onlyIfMissing: true,
                });
          }),
        ),
      );
    }

    const relay = (key: Key, rows: AppHostReads[Slice]) => {
      const read = readOf(key);

      lay(key, read?.kept === true ? { ...read, rows } : { rows });
    };

    const answers = (key: Key): HeldAnswers<AppHostReads[Slice]> => ({
      answered: (rows, confirmedRows) => {
        MutableHashMap.set(
          served,
          key,
          keptAnswers !== undefined && confirmedRows !== undefined ? confirmedRows() : rows,
        );
        lay(key, { rows });

        if (keptAnswers !== undefined) {
          Queue.offerUnsafe(keeping, { key, forget: options.denied?.(rows) === true });
        }
      },
      redrawn: (rows) => relay(key, rows),
      painted: (rows) => lay(key, { rows, kept: true }),
      refused: (cause) => {
        MutableHashMap.remove(served, key);
        lay(key, { failed: true, cause });

        if (keptAnswers !== undefined) Queue.offerUnsafe(keeping, { key, forget: true });
      },
      kept: () => readOf(key)?.kept === true,
      unanswered: (cause) => {
        const read = readOf(key);
        const repeated = read?.failed === true && sameFailureFacts(read.cause, cause);

        if (read?.rows === undefined && !repeated) {
          lay(key, cause === undefined ? { failed: true } : { failed: true, cause });
        }

        // SAFETY: what a key's path holds is that key's read (`HostReadKeyPath`), whose rows are its slice's.
        const rows = read?.rows as AppHostReads[Slice] | undefined;

        if (
          options.keptFails === true &&
          rows !== undefined &&
          read?.kept === true &&
          read.failed !== true
        ) {
          lay(
            key,
            cause === undefined
              ? { rows, kept: true, failed: true }
              : { rows, kept: true, failed: true, cause },
          );
        }
      },
      retried: () => {
        const read = readOf(key);

        if (read?.failed !== true) return;
        // SAFETY: what a key's path holds is that key's read (`HostReadKeyPath`), whose rows are its slice's.
        const rows = read.rows as AppHostReads[Slice] | undefined;

        if (rows === undefined) lay(key, UNREAD);
        else lay(key, { rows, kept: true });
      },
      // SAFETY: what a key's path holds is that key's read (`HostReadKeyPath`), whose rows are its slice's.
      rows: () => readOf(key)?.rows as AppHostReads[Slice] | undefined,
    });

    const sizeOf = (key: Key) =>
      Option.getOrElse(MutableHashMap.get(sizes, key), () => {
        const size = encoder.encode(JSON.stringify(readOf(key) ?? null)).byteLength;
        MutableHashMap.set(sizes, key, size);

        return size;
      });

    const budget = options.budget ?? RECENT_BUDGET;

    const kept = (recent: readonly Key[]): readonly Key[] => {
      const keeping: Key[] = [];
      let bytes = 0;

      for (const key of recent.toReversed()) {
        const size = sizeOf(key);

        if (size > budget.bytesEach) continue;

        if (keeping.length >= budget.reads || bytes + size > budget.bytes) break;
        keeping.push(key);
        bytes += size;
      }

      return keeping.toReversed();
    };

    const loadingKept = MutableHashMap.empty<
      Key,
      { readonly generation: number; readonly loaded: Deferred.Deferred<boolean> }
    >();

    let generation = 0;

    const loadKept = (
      key: Key,
      restore: <A, E, R>(self: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>,
    ) => {
      const from = generation;
      const loaded = Deferred.makeUnsafe<boolean>();
      MutableHashMap.set(loadingKept, key, { generation: from, loaded });

      return restore(
        Effect.gen(function* () {
          if (keptAnswers === undefined) return;
          const rows = yield* keptAnswers.loaded(key);

          if (
            rows !== undefined &&
            generation === from &&
            readOf(key)?.rows === undefined &&
            !MutableHashMap.has(forgotten, key)
          ) {
            lay(key, { rows, kept: true });
          }
        }),
      ).pipe(
        Effect.onExit((exit) =>
          Effect.sync(() => {
            const standing = Option.getOrUndefined(MutableHashMap.get(loadingKept, key));

            if (standing?.loaded === loaded) MutableHashMap.remove(loadingKept, key);
            Deferred.doneUnsafe(
              loaded,
              Effect.succeed(Exit.isSuccess(exit) && generation === from),
            );
          }),
        ),
      );
    };

    const layKept = (key: Key): Effect.Effect<void> =>
      Effect.uninterruptibleMask((restore) =>
        Effect.suspend(() => {
          if (keptAnswers === undefined || readOf(key)?.rows !== undefined) return Effect.void;
          const loading = Option.getOrUndefined(MutableHashMap.get(loadingKept, key));

          if (loading === undefined || loading.generation !== generation) {
            return loadKept(key, restore);
          }

          return restore(
            Effect.flatMap(Deferred.await(loading.loaded), (finished) =>
              finished ? Effect.void : layKept(key),
            ),
          );
        }),
      );

    const reads = yield* heldReads<Key>(
      (key) =>
        Effect.suspend(() => (options.gate() ? options.follow(key, answers(key)) : Effect.void)),
      (key) =>
        Effect.sync(() => {
          MutableHashMap.remove(served, key);
          lay(key, undefined);
        }),
      Effect.sync(() => {
        generation += 1;
        MutableHashMap.clear(sizes);
        MutableHashMap.clear(served);
        held = options.empty;
        options.tell(held);
        listeners.replaced();
      }),
      {
        pause: options.pause === true,
        kept,
        paused: (key) =>
          Effect.sync(() => {
            const rows = answers(key).rows();

            if (rows !== undefined && readOf(key)?.kept !== true) lay(key, { rows, kept: true });
          }),
      },
    );

    return {
      hold: (key) =>
        Effect.gen(function* () {
          if (keptAnswers === undefined) return yield* reads.hold(key);
          yield* layKept(key);
          yield* reads.hold(key);
          yield* Effect.addFinalizer(() =>
            Effect.andThen(
              FiberMap.remove(settling, key),
              keptAnswers.shared === true ? Effect.void : keepNow(key),
            ),
          );
        }),
      held: reads.held,
      live: (key) => {
        const path = options.path(key);

        return {
          slice: options.slice,
          get read() {
            return keys.readKey(path);
          },
          subscribe: (listener) => keys.subscribeKey(path, listener),
        };
      },
      readKey: (key) => keys.readKey(options.path(key)),
      subscribeKey: (key, listener) => keys.subscribeKey(options.path(key), listener),
      now: (key) => ({
        path: options.path(key),
        rows: Effect.suspend(() => {
          if (!options.gate() || MutableHashMap.has(forgotten, key)) return Effect.undefined;
          const read = readOf(key);

          if (read !== undefined) return Effect.succeed(answers(key).rows());

          return options.now?.(key) ?? keptAnswers?.loaded(key) ?? Effect.undefined;
        }),
      }),
      retry: (key) => Effect.andThen(Effect.sync(answers(key).retried), reads.reopen(key)),
      rowsOf: (key) => answers(key).rows(),
      lay: (key, rows) => {
        relay(key, rows);
      },
      paged: (key, step) => {
        const rows = step(answers(key).rows());

        if (rows === undefined) return false;
        const was = Option.getOrUndefined(MutableHashMap.get(served, key));
        const answered = was === undefined ? undefined : step(was);

        if (answered !== undefined) MutableHashMap.set(served, key, answered);
        relay(key, rows);

        if (keptAnswers !== undefined && answered !== undefined) {
          Queue.offerUnsafe(keeping, { key, forget: false });
        }

        return true;
      },
      forget: (key) =>
        Effect.andThen(
          Effect.andThen(
            Effect.sync(() => {
              MutableHashMap.set(forgotten, key, true);
              MutableHashMap.remove(served, key);
              lay(key, undefined);
            }),
            forgetNow(key),
          ),
          reads.drop((other) => Equal.equals(other, key)),
        ),
      unserve: (key) => void MutableHashMap.remove(served, key),
      open: reads.reopenHeld,
      drop: reads.drop,
      end: reads.end,
    };
  });
}
