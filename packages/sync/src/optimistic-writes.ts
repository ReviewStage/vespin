import { Deferred, Effect, Equal, Exit, FiberSet, type Scope } from "effect";
import { v7 as uuidv7 } from "uuid";
import type {
  BesideChange,
  Confirmation,
  PoolOptions,
  Refused,
  RowKind,
  WriteDeclaration,
  Written,
} from "./entity-pool.js";
import { SyncTelemetry, type SyncTelemetrySink } from "./telemetry.js";

export const ROW_GONE: unique symbol = Symbol("the row is gone");

interface Standing<Change> {
  readonly keys: readonly string[];
  change: Change;
}

interface Turn {
  readonly reached: Deferred.Deferred<void>;
  readonly dropped: Deferred.Deferred<void>;
}

export interface MovedRow<Row> {
  readonly key: string;
  readonly was: Row | undefined;
  readonly now: Row | undefined;
}

export interface Holder<Change> {
  readonly shows: (key: string) => boolean;
  readonly confirmation: () => Confirmation | undefined;
  readonly take: (keys: readonly string[], change: Change) => Effect.Effect<void>;
}

export interface OptimisticRows<Row extends object, Change> {
  readonly kind: Pick<RowKind<Row, Change>, "drawn">;
  readonly getByKeys: (keys: readonly string[]) => ReadonlyMap<string, Row>;
  standing: readonly Standing<Change>[];
  readonly lastWrites: Map<string, Turn>;
  readonly moved: (moved: readonly MovedRow<Row>[]) => void;
  readonly redrawing: (
    keys: readonly string[],
  ) => (moved: readonly string[]) => Effect.Effect<void>;
  readonly adopted: (keys: readonly string[]) => void;
  readonly unadopted: (keys: readonly string[]) => void;
  readonly holders: (keys: readonly string[]) => readonly Holder<Change>[];
  readonly confirmers: (
    keys: readonly string[],
    earlier: Effect.Effect<void>,
  ) => Effect.Effect<readonly Holder<Change>[]>;
  readonly take: (keys: readonly string[], change: Change) => Effect.Effect<void>;
  readonly accepted: () => Effect.Effect<void>;
  readonly eased: () => void;
}

export interface PoolWrites {
  readonly options: PoolOptions | undefined;
  readonly telemetry: SyncTelemetrySink;
  readonly confirming: FiberSet.FiberSet<void>;
  reset: Deferred.Deferred<void>;
}

export function poolWrites(
  options: PoolOptions | undefined,
): Effect.Effect<PoolWrites, never, Scope.Scope> {
  return Effect.gen(function* () {
    return {
      options,
      telemetry: yield* SyncTelemetry,
      confirming: yield* FiberSet.make<void>(),
      reset: Deferred.makeUnsafe<void>(),
    };
  });
}

export function drawnOver<Row extends object, Change>(
  rows: Pick<OptimisticRows<Row, Change>, "kind" | "standing">,
  key: string,
  base: Row | undefined,
  before?: Standing<Change>,
): Row | undefined {
  let row = base;

  for (const write of rows.standing) {
    if (write === before) break;

    if (!write.keys.includes(key)) continue;
    const drawn = rows.kind.drawn(write.change, row);

    if (drawn === ROW_GONE) row = undefined;
    else if (drawn !== undefined) row = drawn;
  }

  return row;
}

export function pendingOf<Row extends object, Change>(
  rows: OptimisticRows<Row, Change>,
): ReadonlyMap<string, Row | typeof ROW_GONE> {
  const pending = new Map<string, Row | typeof ROW_GONE>();

  const keys = [...new Set(rows.standing.flatMap((write) => write.keys))];
  const base = rows.getByKeys(keys);

  for (const key of keys) {
    const drawn = drawnOver(rows, key, base.get(key));

    if (drawn !== undefined) pending.set(key, drawn);
    else if (base.has(key)) pending.set(key, ROW_GONE);
  }

  return pending;
}

export function standingOver<Row extends object, Change>(
  rows: OptimisticRows<Row, Change>,
  key: string,
): boolean {
  return rows.standing.some((write) => write.keys.includes(key));
}

export function movedBy<Row extends object, Change>(
  rows: OptimisticRows<Row, Change>,
  keys: readonly string[],
  step: () => void,
): Effect.Effect<void> {
  const drawnNow = () => {
    const base = rows.getByKeys(keys);

    return keys.map(
      (key) => [drawnOver(rows, key, base.get(key)), standingOver(rows, key)] as const,
    );
  };

  const before = drawnNow();
  const redraw = rows.redrawing(keys);
  step();
  const after = drawnNow();

  const moved = keys.flatMap((key, at): MovedRow<Row>[] =>
    Equal.equals(before[at], after[at]) ? [] : [{ key, was: before[at]?.[0], now: after[at]?.[0] }],
  );

  if (moved.length === 0) return Effect.void;
  rows.moved(moved);

  return redraw(moved.map(({ key }) => key));
}

function awaitEach(
  turns: readonly Turn[],
  of: (turn: Turn) => Deferred.Deferred<void>,
): Effect.Effect<void> {
  return Effect.forEach(turns, (turn) => Deferred.await(of(turn)), { discard: true });
}

function movesShown<Row extends object, Change>(
  rows: OptimisticRows<Row, Change>,
  holder: Holder<Change>,
  write: Standing<Change>,
): boolean {
  const base = rows.getByKeys(write.keys);

  return write.keys.some((key) => {
    if (!holder.shows(key)) return false;
    const synced = base.get(key);

    if (synced === undefined) return true;

    return (
      rows.kind.drawn(write.change, synced) !== undefined ||
      rows.kind.drawn(write.change, drawnOver(rows, key, synced, write)) !== undefined
    );
  });
}

function confirmedOn<Row extends object, Change, Answer>(
  rows: OptimisticRows<Row, Change>,
  holder: Holder<Change>,
  write: Standing<Change>,
  written: Written<Change, Answer>,
  earlier: Effect.Effect<void>,
): Effect.Effect<void> {
  const wait = holder.confirmation();
  const taken = holder.take(write.keys, written.taken ?? write.change);

  if (wait !== undefined && written.txid !== undefined && movesShown(rows, holder, write)) {
    return Effect.flatMap(wait(written.txid), (arrived) => (arrived ? Effect.void : taken));
  }

  if (written.carried === undefined) return taken;

  return Effect.andThen(written.carried, Effect.andThen(earlier, taken));
}

type RowsOf = <Row extends object, Change>(
  kind: RowKind<Row, Change>,
) => Effect.Effect<OptimisticRows<Row, Change>>;

interface LaidBeside<Answer> {
  readonly keys: readonly string[];
  readonly lastWrites: Map<string, Turn>;
  readonly lay: Effect.Effect<void>;
  readonly unlay: Effect.Effect<void>;
  readonly confirmed: (answer: Answer) => Effect.Effect<void>;
}

function laidBeside<Row extends object, Change, Input, Answer>(
  rows: OptimisticRows<Row, Change>,
  beside: BesideChange<Row, Change, Input, Answer>,
  input: Input,
): LaidBeside<Answer> {
  const keys = [...new Set(beside.keys(input))];
  const write: Standing<Change> = { keys, change: beside.change(input) };
  const laid = { now: false };

  return {
    keys,
    lastWrites: rows.lastWrites,
    lay: Effect.suspend(() => {
      laid.now = true;

      return movedBy(rows, keys, () => {
        rows.standing = [...rows.standing, write];
        rows.adopted(keys);
      });
    }),
    unlay: Effect.suspend(() => {
      if (!laid.now) return Effect.void;
      laid.now = false;

      return movedBy(rows, keys, () => {
        rows.standing = rows.standing.filter((each) => each !== write);
        rows.unadopted(keys);
      });
    }),
    confirmed: (answer) =>
      Effect.gen(function* () {
        if (beside.settled === true) return;

        yield* Effect.forEach(
          rows.holders(keys),
          (holder) =>
            confirmedOn(
              rows,
              holder,
              write,
              { answer, txid: beside.confirmedBy(answer) },
              Effect.void,
            ),
          { concurrency: "unbounded", discard: true },
        );
        yield* rows.accepted();
      }),
  };
}

export function written<Row extends object, Change, Input, Answer>(
  rows: OptimisticRows<Row, Change>,
  writes: PoolWrites,
  declaration: WriteDeclaration<Row, Change, Input, Answer>,
  input: Input,
  rowsOf: RowsOf,
): Effect.Effect<Answer> {
  const interrupted = { undo: Effect.void };

  return Effect.gen(function* () {
    const { options, reset } = writes;
    const key = (options?.mintKey ?? uuidv7)();
    const departed = () => Deferred.isDoneUnsafe(reset);

    const untilReset = (step: Effect.Effect<void>) =>
      Effect.suspend(() =>
        departed() ? Effect.void : Effect.raceFirst(step, Deferred.await(reset)),
      );

    const askedAs = options?.holder?.();
    const stillAsked = () => !departed() && options?.holder?.() === askedAs;

    const keys = [...new Set(declaration.keys(input))];
    const write: Standing<Change> = { keys, change: declaration.change(input) };

    const besides = yield* Effect.forEach(declaration.beside?.(input) ?? [], (each) =>
      each((beside) =>
        Effect.map(rowsOf(beside.kind), (besideRows) => laidBeside(besideRows, beside, input)),
      ),
    );

    const turnsOn = [
      { keys, lastWrites: rows.lastWrites },
      ...besides.map((beside) => ({ keys: beside.keys, lastWrites: beside.lastWrites })),
    ];

    const before = [
      ...new Set(
        turnsOn.flatMap(({ keys, lastWrites }) => keys.flatMap((key) => lastWrites.get(key) ?? [])),
      ),
    ];

    const turn: Turn = {
      reached: yield* Deferred.make<void>(),
      dropped: yield* Deferred.make<void>(),
    };

    for (const { keys, lastWrites } of turnsOn) for (const key of keys) lastWrites.set(key, turn);

    const settlingBefore = Effect.suspend(() =>
      awaitEach(
        before.filter((each) => Deferred.isDoneUnsafe(each.reached)),
        (each) => each.dropped,
      ),
    );

    const drop = Effect.suspend(() => {
      for (const { keys, lastWrites } of turnsOn) {
        for (const key of keys) if (lastWrites.get(key) === turn) lastWrites.delete(key);
      }

      const moved = Effect.andThen(
        movedBy(rows, keys, () => {
          rows.standing = rows.standing.filter((each) => each !== write);
          rows.unadopted(keys);
        }),
        Effect.forEach(besides, (beside) => beside.unlay, { discard: true }),
      );

      return Effect.andThen(moved, Effect.sync(rows.eased));
    }).pipe(
      Effect.ensuring(
        Effect.andThen(
          Deferred.succeed(turn.reached, undefined),
          Deferred.succeed(turn.dropped, undefined),
        ),
      ),
    );

    interrupted.undo = drop;

    const sent = Effect.gen(function* () {
      yield* movedBy(rows, keys, () => {
        rows.standing = [...rows.standing, write];
        rows.adopted(keys);
      });
      yield* Effect.forEach(besides, (beside) => beside.lay, { discard: true });
      yield* awaitEach(before, (each) => each.reached);

      if (!stillAsked()) return yield* Effect.interrupt;

      return yield* declaration.send(input, { key });
    });

    const settled = (kept: Written<Change, Answer>) =>
      untilReset(
        Effect.gen(function* () {
          const { standsAs } = kept;

          if (kept.settled !== true && standsAs !== undefined) {
            yield* movedBy(rows, keys, () => {
              write.change = standsAs;
            });
          }

          const besideSettled = Effect.forEach(
            besides,
            (beside) => Effect.andThen(beside.confirmed(kept.answer), beside.unlay),
            { concurrency: "unbounded", discard: true },
          );

          const ownSettled = Effect.gen(function* () {
            if (kept.settled === true) return Effect.void;

            yield* Effect.forEach(
              yield* rows.confirmers(keys, settlingBefore),
              (holder) =>
                confirmedOn(
                  rows,
                  holder,
                  write,
                  kept,
                  awaitEach(before, (each) => each.dropped),
                ),
              { concurrency: "unbounded", discard: true },
            );

            return rows.accepted();
          });

          const [accepted] = yield* Effect.all([ownSettled, besideSettled], {
            concurrency: "unbounded",
          });

          yield* awaitEach(before, (each) => each.dropped);
          yield* accepted;
        }),
      ).pipe(Effect.ensuring(drop));

    const takenBack = (refused: Refused<Answer, Change>) =>
      untilReset(
        Effect.gen(function* () {
          const { taken } = refused;

          if (taken !== undefined) {
            yield* rows.take(keys, taken);
            yield* rows.accepted();
          }
        }),
      ).pipe(Effect.ensuring(drop));

    return yield* Effect.uninterruptibleMask((restore) =>
      Effect.gen(function* () {
        interrupted.undo = Effect.void;

        const answered = yield* Effect.onExit(restore(sent), (exit) =>
          Exit.isSuccess(exit) ? Effect.void : drop,
        );

        if ("refused" in answered) {
          yield* takenBack(answered);

          return answered.refused;
        }

        yield* FiberSet.run(writes.confirming, settled(answered));

        return answered.answer;
      }).pipe(Effect.ensuring(Deferred.succeed(turn.reached, undefined))),
    );
  }).pipe(Effect.onInterrupt(() => Effect.suspend(() => interrupted.undo)));
}
