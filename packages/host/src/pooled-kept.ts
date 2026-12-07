import { failureKind, reportUnexpected } from "@repo/runtime/effect";
import {
  type EntityPool,
  ephemeral,
  type HeldRows,
  NOT_KEPT,
  type RowCollection,
  type RowKind,
} from "@repo/sync";
import { Cause, Effect, type Order, Scope, Semaphore } from "effect";
import type { HeldKeeping, HeldKept } from "./held-kept.js";

export function pooledOrElse(
  unread: string,
): <Value>(pooled: Effect.Effect<Value>, beside: Effect.Effect<Value>) => Effect.Effect<Value> {
  return (pooled, beside) =>
    Effect.catchCause(pooled, (cause) =>
      Cause.hasInterruptsOnly(cause)
        ? Effect.failCause(cause)
        : Effect.andThen(
            reportUnexpected(unread, { cause: failureKind(Cause.squash(cause)) }),
            beside,
          ),
    );
}

export function switchedKept<Key, Rows>(
  on: () => boolean,
  pooled: HeldKept<Key, Rows>,
  kept: HeldKeeping<Key, Rows>,
): HeldKeeping<Key, Rows> {
  const legacy = "ephemeral" in kept ? undefined : kept;

  return {
    loaded: (key) =>
      Effect.suspend(() => (on() ? pooled.loaded(key) : (legacy?.loaded(key) ?? Effect.undefined))),
    keep: (key, rows) =>
      Effect.suspend(() =>
        on() ? pooled.keep(key, rows) : (legacy?.keep(key, rows) ?? Effect.void),
      ),
    forget: (key) =>
      Effect.suspend(() => (on() ? pooled.forget(key) : (legacy?.forget(key) ?? Effect.void))),
  };
}

interface QueriedRows<Found> {
  readonly toArray: readonly Found[];
  readonly preload: () => Promise<void>;
  readonly cleanup: () => Promise<void>;
}

export function preloadedRows<Found>(
  made: () => QueriedRows<Found>,
): Effect.Effect<readonly Found[]> {
  return Effect.scoped(
    Effect.gen(function* () {
      const query = yield* Effect.acquireRelease(Effect.sync(made), (each) =>
        Effect.promise(() => each.cleanup()),
      );

      yield* Effect.promise(() => query.preload());

      return query.toArray;
    }),
  );
}

interface PooledSet<Key, Row extends object, Change, Line> {
  readonly kind: RowKind<Row, Change>;
  readonly unread: string;
  readonly onDisk: (
    collection: RowCollection<Row, string>,
    key: Key,
  ) => Effect.Effect<readonly Row[]>;
  readonly stored: (key: Key, line: Line) => Row;
  readonly line: (row: Row) => Line;
  readonly order: Order.Order<Row>;
  readonly latest?: (key: Key) => readonly Line[] | undefined;
  readonly owned?: (
    collection: RowCollection<Row, string>,
    key: Key,
  ) => Effect.Effect<readonly Row[]>;
}

interface Stood<Row extends object, Change> {
  readonly collection: RowCollection<Row, string>;
  readonly rows: HeldRows<Row, Change>;
}

function standingOn<Row extends object, Change>(
  pool: EntityPool,
  kind: RowKind<Row, Change>,
): Effect.Effect<Effect.Effect<Stood<Row, Change>>, never, Scope.Scope> {
  return Effect.gen(function* () {
    const scope = yield* Effect.scope;
    const turns = yield* Semaphore.make(1);
    let stood: Stood<Row, Change> | undefined;

    return turns.withPermits(1)(
      Effect.gen(function* () {
        const collection = yield* pool.collection(kind);

        if (stood?.collection === collection) return stood;

        const rows = yield* Scope.provide(scope)(
          pool.stand(kind, {
            redraw: () => Effect.void,
            confirmation: () => undefined,
            kept: ephemeral(NOT_KEPT.POOL),
            owns: true,
          }),
        );

        stood = { collection, rows };

        return stood;
      }),
    );
  });
}

function besideOf<Key, Line>(beside: HeldKeeping<Key, readonly Line[]>) {
  const kept = "ephemeral" in beside ? undefined : beside;

  return {
    loaded: (key: Key) => kept?.loaded(key) ?? Effect.undefined,
    keep: (key: Key, lines: readonly Line[]) => kept?.keep(key, lines) ?? Effect.void,
    forget: (key: Key) => kept?.forget(key) ?? Effect.void,
  };
}

export function pooledSets<Key, Row extends object, Change, Line>(
  pool: EntityPool,
  set: PooledSet<Key, Row, Change, Line>,
  kept: HeldKeeping<Key, readonly Line[]>,
): Effect.Effect<HeldKept<Key, readonly Line[]>, never, Scope.Scope> {
  return Effect.gen(function* () {
    const standing = yield* standingOn(pool, set.kind);
    const writes = yield* Semaphore.make(1);
    const orElse = pooledOrElse(set.unread);
    const beside = besideOf(kept);
    const onDisk = () => pool.standing(set.kind)?.onDisk === true;

    const onDiskOf = (key: Key) =>
      Effect.flatMap(standing, ({ collection }) => set.onDisk(collection, key));

    const goneOf = (found: readonly Row[], held: readonly Row[]) => {
      const kept = new Set(held.map((row) => set.kind.key(row)));

      return found.flatMap((row) => (kept.has(set.kind.key(row)) ? [] : [set.kind.key(row)]));
    };

    const pooled = (key: Key) =>
      Effect.gen(function* () {
        yield* standing;

        if (!onDisk()) return undefined;
        const found = yield* onDiskOf(key);

        return found.length === 0 ? undefined : found.toSorted(set.order).map(set.line);
      });

    const pooledKeep = (key: Key, lines: readonly Line[]) =>
      Effect.gen(function* () {
        const { rows } = yield* standing;

        if (!onDisk()) return yield* beside.keep(key, lines);
        const found = yield* onDiskOf(key);
        const stored = (set.latest?.(key) ?? lines).map((line) => set.stored(key, line));
        yield* rows.answer(stored, { gone: goneOf(found, stored) });
        yield* beside.forget(key);
      });

    const pooledForget = (key: Key) =>
      Effect.gen(function* () {
        const { rows } = yield* standing;

        if (!onDisk()) return;
        const { collection } = yield* standing;
        const gone = goneOf(yield* (set.owned ?? set.onDisk)(collection, key), []);

        if (gone.length > 0) yield* rows.answer([], { gone });
      });

    return {
      loaded: (key) =>
        orElse(
          Effect.flatMap(pooled(key), (lines) =>
            lines !== undefined ? Effect.succeed(lines) : beside.loaded(key),
          ),
          beside.loaded(key),
        ),
      keep: (key, lines) =>
        writes.withPermits(1)(orElse(pooledKeep(key, lines), beside.keep(key, lines))),
      forget: (key) =>
        writes.withPermits(1)(
          Effect.andThen(orElse(pooledForget(key), Effect.void), beside.forget(key)),
        ),
    };
  });
}
