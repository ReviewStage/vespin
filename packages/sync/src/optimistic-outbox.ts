import {
  Clock,
  Deferred,
  Effect,
  Equal,
  Exit,
  FiberSet,
  PubSub,
  Result,
  Schema,
  type Scope,
  Semaphore,
} from "effect";
import { v7 as uuidv7 } from "uuid";
import type {
  AnyWrite,
  BesideChange,
  Confirmation,
  PoolOptions,
  QueuedEntry,
  QueuedWrite,
  Refused,
  RowKind,
  WriteDeclaration,
  Written,
} from "./entity-pool.js";
import {
  DEAD_LETTER,
  deadLettered,
  depthMoved,
  writeCoalesced,
  writeTiming,
} from "./outbox-metrics.js";
import { QUEUED_WRITE_REPLAYED_FOR_MS } from "./replay-age.js";
import { SentSendTrace } from "./send-trace.js";
import { SyncTelemetry, type SyncTelemetrySink } from "./telemetry.js";

export const ROW_GONE: unique symbol = Symbol("the row is gone");

export const QUEUE_BOUND = 200;

interface Standing<Change> {
  readonly keys: readonly string[];
  change: Change;
  readonly laidBack: boolean;
  readonly early?: { now: boolean };
}

interface Turn {
  readonly answered: Deferred.Deferred<void>;
  readonly reached: Deferred.Deferred<void>;
  readonly dropped: Deferred.Deferred<void>;
  before: readonly Turn[];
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

const RETRIED = {
  KEPT: "kept",
  REFUSED: DEAD_LETTER.REFUSED,
  TOLD: "told",
  UNANSWERED: "unanswered",
  LET_GO: "let-go",
  LAPSED: DEAD_LETTER.LAPSED,
  BEHIND: "behind",
} as const;

type Retried = (typeof RETRIED)[keyof typeof RETRIED];

interface Waiting {
  entry: QueuedEntry;
  readonly keys: readonly string[];
  readonly turn: Turn;
  readonly retried: Effect.Effect<Retried>;
  readonly letGo: Effect.Effect<void>;
  readonly joined: (next: Pick<QueuedEntry, "input">) => Joined | undefined;
}

interface Joined {
  readonly redrawn: Effect.Effect<void>;
  readonly answered: Effect.Effect<unknown>;
}

interface Queue {
  readonly options: PoolOptions | undefined;
  readonly telemetry: SyncTelemetrySink;
  readonly confirming: FiberSet.FiberSet<void>;
  readonly lock: Semaphore.Semaphore;
  readonly moves: PubSub.PubSub<void>;
  waiting: readonly Waiting[];
  reset: Deferred.Deferred<void>;
}

function joinedBy<Row extends object, Change>(
  rows: OptimisticRows<Row, Change>,
  queue: Queue,
  name: string,
  keys: readonly string[],
): Waiting | undefined {
  return queue.waiting.findLast(
    (each) =>
      each.entry.name === name &&
      each.keys.length === keys.length &&
      keys.every((key) => each.keys.includes(key) && rows.lastWrites.get(key) === each.turn),
  );
}

export function madeQueue(
  options: PoolOptions | undefined,
): Effect.Effect<Queue, never, Scope.Scope> {
  return Effect.gen(function* () {
    return {
      options,
      telemetry: yield* SyncTelemetry,
      confirming: yield* FiberSet.make<void>(),
      lock: yield* Semaphore.make(1),
      moves: yield* PubSub.unbounded<void>(),
      waiting: [],
      reset: Deferred.makeUnsafe<void>(),
    };
  });
}

function movedTo(queue: Queue, waiting: readonly Waiting[]): Effect.Effect<void> {
  return Effect.suspend(() => {
    const moved = waiting.length !== queue.waiting.length;
    queue.waiting = waiting;

    if (moved) depthMoved(queue.telemetry, waiting.length);

    return Effect.asVoid(PubSub.publish(queue.moves, undefined));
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

function dependsOn(turn: Turn, on: Turn): boolean {
  const seen = new Set<Turn>();
  const left = [...turn.before];

  for (let each = left.pop(); each !== undefined; each = left.pop()) {
    if (each === on) return true;

    if (seen.has(each)) continue;
    seen.add(each);
    left.push(...each.before);
  }

  return false;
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

  if (wait !== undefined && written.txid !== undefined && movesShown(rows, holder, write)) {
    return wait(written.txid);
  }

  const taken = holder.take(write.keys, written.taken ?? write.change);

  if (written.carried === undefined) return taken;

  return Effect.andThen(written.carried, Effect.andThen(earlier, taken));
}

function lapsed(queue: Queue, entry: QueuedEntry): Effect.Effect<boolean> {
  const replayedForMs = queue.options?.replayedForMs ?? QUEUED_WRITE_REPLAYED_FOR_MS;

  return Effect.map(Clock.currentTimeMillis, (now) => now - entry.laidAt >= replayedForMs);
}

function lapsedAtRestore(queue: Queue, entry: QueuedEntry): Effect.Effect<void> {
  const outbox = queue.options?.store?.outbox;
  const removed = outbox === undefined ? Effect.void : outbox.removed(entry);

  return removed.pipe(
    Effect.andThen(deadLettered(queue.telemetry, entry, DEAD_LETTER.LAPSED)),
    Effect.andThen(queue.options?.replayRefused ?? Effect.void),
  );
}

export function resent(queue: Queue): Effect.Effect<void> {
  return queue.lock.withPermits(1)(
    Effect.gen(function* () {
      for (;;) {
        const next = queue.waiting[0];

        if (next === undefined) return;
        const retried = yield* next.retried;

        if (retried === RETRIED.UNANSWERED) return;

        if (retried === RETRIED.BEHIND) {
          if (queue.waiting[0] === next) return;
          continue;
        }

        yield* movedTo(
          queue,
          queue.waiting.filter((each) => each !== next),
        );

        if (retried === RETRIED.REFUSED || retried === RETRIED.LAPSED) {
          yield* deadLettered(queue.telemetry, next.entry, retried);
          yield* queue.options?.replayRefused ?? Effect.void;
        }
      }
    }),
  );
}

export function letGoQueued(queue: Queue): Effect.Effect<void> {
  return Effect.suspend(() => {
    const waiting = queue.waiting;

    if (waiting.length === 0) return Effect.void;

    return Effect.andThen(
      movedTo(queue, []),
      Effect.forEach(waiting, (each) => each.letGo, { discard: true }),
    );
  });
}

type RowsOf = <Row extends object, Change>(
  kind: RowKind<Row, Change>,
) => Effect.Effect<OptimisticRows<Row, Change>>;

interface LaidBeside<Input, Answer> {
  readonly keys: readonly string[];
  readonly lastWrites: Map<string, Turn>;
  readonly lay: Effect.Effect<void>;
  readonly unlay: Effect.Effect<void>;
  readonly redrawn: (input: Input) => Effect.Effect<void>;
  readonly confirmed: (answer: Answer) => Effect.Effect<void>;
}

function withStanding<Change>(
  standing: readonly Standing<Change>[],
  write: Standing<Change>,
): Standing<Change>[] {
  const fresh = write.laidBack ? standing.findIndex((each) => each.early?.now === true) : -1;

  return fresh === -1
    ? [...standing, write]
    : [...standing.slice(0, fresh), write, ...standing.slice(fresh)];
}

function laidBeside<Row extends object, Change, Input, Answer>(
  rows: OptimisticRows<Row, Change>,
  beside: BesideChange<Row, Change, Input, Answer>,
  input: Input,
  laidBack: boolean,
  early: { now: boolean },
): LaidBeside<Input, Answer> {
  const keys = [...new Set(beside.keys(input))];
  const write: Standing<Change> = { keys, change: beside.change(input), laidBack, early };
  const laid = { now: false };

  return {
    keys,
    lastWrites: rows.lastWrites,
    lay: Effect.suspend(() => {
      if (laid.now) return Effect.void;
      laid.now = true;

      return movedBy(rows, keys, () => {
        rows.standing = withStanding(rows.standing, write);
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
    redrawn: (next) =>
      movedBy(rows, keys, () => {
        write.change = beside.change(next);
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
  queue: Queue,
  declaration: WriteDeclaration<Row, Change, Input, Answer>,
  input: Input,
  rowsOf: RowsOf,
  restored?: QueuedEntry,
): Effect.Effect<Answer> {
  const interrupted = { undo: Effect.void };

  return Effect.gen(function* () {
    const { reset } = queue;
    const trace = restored === undefined ? yield* SentSendTrace : restored.trace;
    const key = restored?.key ?? (queue.options?.mintKey ?? uuidv7)();
    const departed = () => Deferred.isDoneUnsafe(reset);

    const untilReset = (step: Effect.Effect<void>) =>
      Effect.suspend(() =>
        departed() ? Effect.void : Effect.raceFirst(step, Deferred.await(reset)),
      );

    const keys = [...new Set(declaration.keys(input))];
    const plan = declaration.queue;

    const timing = writeTiming(
      queue.telemetry,
      plan?.name,
      restored === undefined ? yield* Clock.monotonicTimeNanos : undefined,
    );

    const asked =
      restored === undefined && plan?.coalesced !== undefined
        ? Result.getOrUndefined(Schema.encodeResult(plan.input)(input))
        : undefined;

    const current = { input };
    const stood = restored === undefined ? queue.options?.store?.stood : undefined;
    const early = { now: stood !== undefined };

    const besides = yield* Effect.forEach(declaration.beside?.(input) ?? [], (each) =>
      each((beside) =>
        Effect.map(rowsOf(beside.kind), (besideRows) =>
          laidBeside(besideRows, beside, input, restored !== undefined, early),
        ),
      ),
    );

    const write: Standing<Change> = {
      keys,
      change: declaration.change(input),
      laidBack: restored !== undefined,
      early,
    };

    const shown = { now: false };

    const drawnOn = Effect.suspend(() => {
      if (shown.now) return Effect.void;
      shown.now = true;

      return Effect.andThen(
        movedBy(rows, keys, () => {
          rows.standing = withStanding(rows.standing, write);
          rows.adopted(keys);
        }),
        Effect.forEach(besides, (beside) => beside.lay, { discard: true }),
      );
    });

    const undrawn = Effect.suspend(() => {
      if (!shown.now) return Effect.void;
      shown.now = false;

      return Effect.andThen(
        movedBy(rows, keys, () => {
          rows.standing = rows.standing.filter((each) => each !== write);
          rows.unadopted(keys);
        }),
        Effect.forEach(besides, (beside) => beside.unlay, { discard: true }),
      );
    });

    if (stood !== undefined) {
      interrupted.undo = undrawn;
      yield* drawnOn;
      yield* stood;
      early.now = false;
    }

    const joined = yield* Effect.uninterruptible(
      Effect.suspend(() => {
        const joining =
          plan === undefined || asked === undefined
            ? undefined
            : joinedBy(rows, queue, plan.name, keys)?.joined({ input: asked });

        if (joining === undefined) return Effect.undefined;
        interrupted.undo = Effect.void;

        return Effect.as(Effect.andThen(joining.redrawn, undrawn), joining);
      }),
    );

    if (joined !== undefined) {
      // SAFETY: a waiting write is joined only by a write of its own declaration, named alike, so it answers that declaration's answer.
      return yield* joined.answered as Effect.Effect<Answer>;
    }

    const askedAs = queue.options?.holder?.();
    const stillAsked = () => !departed() && queue.options?.holder?.() === askedAs;

    const laidAt = restored?.laidAt ?? (yield* Clock.currentTimeMillis);

    const entry =
      plan === undefined || queue.options === undefined
        ? undefined
        : Result.getOrUndefined(
            Result.map(Schema.encodeResult(plan.input)(input), (kept) => ({
              name: plan.name,
              key,
              input: kept,
              laidAt,
            })),
          );

    const outbox = queue.options?.store?.outbox;
    const out = { kept: false };

    const keep = Effect.suspend(() => {
      if (outbox === undefined || entry === undefined) return Effect.void;
      out.kept = true;

      return restored === undefined ? outbox.added(entry) : Effect.void;
    });

    const unkeep = Effect.suspend(() => {
      if (outbox === undefined || entry === undefined || !out.kept) return Effect.void;

      return Effect.andThen(
        outbox.removed(entry),
        Effect.sync(() => {
          out.kept = false;
        }),
      );
    });

    if (stood !== undefined) interrupted.undo = Effect.andThen(undrawn, unkeep);
    yield* keep;

    const turnsOn = [
      { keys, lastWrites: rows.lastWrites },
      ...besides.map((beside) => ({ keys: beside.keys, lastWrites: beside.lastWrites })),
    ];

    const before = [
      ...new Set(
        turnsOn.flatMap(({ keys, lastWrites }) => keys.flatMap((key) => lastWrites.get(key) ?? [])),
      ),
    ];

    const heard = yield* Deferred.make<Answer>();

    const turn: Turn = {
      answered: yield* Deferred.make<void>(),
      reached: yield* Deferred.make<void>(),
      dropped: yield* Deferred.make<void>(),
      before,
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

      turn.before = [];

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

    if (restored === undefined) {
      interrupted.undo = Effect.andThen(drop, unkeep).pipe(
        Effect.ensuring(Deferred.succeed(turn.answered, undefined)),
      );
    }

    const joinable = { now: false, letGo: false, sent: restored !== undefined };

    const attempt = (waited: boolean) =>
      Effect.suspend(() => {
        const again = joinable.sent;
        joinable.now = false;
        joinable.sent = true;

        const send = declaration.send(current.input, {
          key,
          waited,
          resending: timing.sending(true),
        });

        return Effect.andThen(timing.sending(again), send).pipe(
          Effect.provideService(SentSendTrace, trace),
          Effect.tap((answered) => ("refused" in answered ? Effect.void : timing.acked)),
        );
      });

    const sent = Effect.gen(function* () {
      yield* drawnOn;
      yield* awaitEach(before, (each) => (entry === undefined ? each.reached : each.answered));

      if (!stillAsked()) return yield* Effect.interrupt;

      if (plan !== undefined && entry !== undefined && behindWaiting()) {
        return { behind: { plan, entry } } as const;
      }

      return yield* attempt(false);
    });

    const answeredNow = Deferred.succeed(turn.answered, undefined);
    const reachedNow = Deferred.succeed(turn.reached, undefined);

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
            yield* timing.reconciled;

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

    const answeredAhead = Effect.scoped(
      Effect.gen(function* () {
        const moved = yield* PubSub.subscribe(queue.moves);

        for (;;) {
          if (behindWaiting()) return false;

          const answered = yield* Effect.raceFirst(
            Effect.as(
              awaitEach(before, (each) => each.answered),
              true,
            ),
            Effect.as(PubSub.take(moved), false),
          );

          if (answered) return !behindWaiting();
        }
      }),
    );

    const waits = (kept: QueuedEntry, meanwhile: Answer) =>
      Effect.suspend(() => {
        const letGo = Effect.andThen(
          Effect.andThen(
            Effect.sync(() => {
              joinable.now = false;
              joinable.letGo = true;
            }),
            Effect.andThen(drop, unkeep),
          ),
          Deferred.succeed(heard, meanwhile),
        );

        joinable.now = true;

        const waiting: Waiting = {
          entry: kept,
          keys,
          turn,
          retried: Effect.gen(function* () {
            if (!(yield* answeredAhead)) return RETRIED.BEHIND;

            if (!stillAsked()) {
              yield* letGo;

              return RETRIED.LET_GO;
            }

            if (yield* lapsed(queue, kept)) {
              yield* letGo;

              return RETRIED.LAPSED;
            }

            const answered = yield* attempt(true);

            if ("refused" in answered) {
              if (answered.unanswered === true) {
                joinable.now = true;

                return RETRIED.UNANSWERED;
              }

              yield* takenBack(answered);
              yield* unkeep;
              yield* Deferred.succeed(heard, answered.refused);

              return plan?.holds?.(input) === true && restored === undefined
                ? RETRIED.TOLD
                : RETRIED.REFUSED;
            }

            yield* reachedNow;
            yield* unkeep;
            yield* FiberSet.run(queue.confirming, settled(answered));
            yield* Deferred.succeed(heard, answered.answer);

            return RETRIED.KEPT;
          }),
          letGo,
          joined: (next) => {
            const coalesced = plan?.coalesced;

            if (plan === undefined || coalesced === undefined || !joinable.now || !stillAsked()) {
              return undefined;
            }

            const asked = Result.getOrUndefined(Schema.decodeUnknownResult(plan.input)(next.input));

            if (asked === undefined) return undefined;
            const merged = coalesced(current.input, asked, { sent: joinable.sent });

            if (merged === undefined) return undefined;
            const encoded = Result.getOrUndefined(Schema.encodeResult(plan.input)(merged));

            if (encoded === undefined) return undefined;
            current.input = merged;
            waiting.entry = { ...kept, input: encoded };
            writeCoalesced(queue.telemetry, plan.name);

            return {
              redrawn: Effect.gen(function* () {
                yield* Effect.uninterruptible(
                  Effect.suspend(() =>
                    outbox !== undefined && out.kept ? outbox.replaced(waiting.entry) : Effect.void,
                  ),
                );
                yield* movedBy(rows, keys, () => {
                  write.change = declaration.change(current.input);
                });
                yield* Effect.forEach(besides, (beside) => beside.redrawn(current.input), {
                  discard: true,
                });
                yield* movedTo(queue, queue.waiting);
              }),
              answered: Effect.gen(function* () {
                if (plan.holds?.(asked) !== true) return plan.queued(asked);
                const answer = yield* Deferred.await(heard);

                return joinable.letGo ? plan.queued(asked) : answer;
              }),
            };
          },
        };

        const ahead = queue.waiting.findIndex((each) => dependsOn(each.turn, turn));

        return movedTo(
          queue,
          ahead === -1 ? [...queue.waiting, waiting] : queue.waiting.toSpliced(ahead, 0, waiting),
        );
      });

    const room = () => queue.waiting.length < QUEUE_BOUND;
    const behindWaiting = () => queue.waiting.some((each) => dependsOn(turn, each.turn));

    return yield* Effect.uninterruptibleMask((restore) =>
      Effect.gen(function* () {
        interrupted.undo = Effect.void;

        const heardAs = (waiting: QueuedWrite<Input, Answer>) =>
          waiting.holds?.(input) === true && restored === undefined
            ? restore(Deferred.await(heard))
            : Effect.succeed(waiting.queued(input));

        if (
          plan !== undefined &&
          entry !== undefined &&
          (restored !== undefined || behindWaiting() || room())
        ) {
          if (restored !== undefined || queue.waiting.length > 0) {
            yield* drawnOn;
            yield* answeredNow;
            yield* waits(entry, plan.queued(input));

            if (restored === undefined) yield* FiberSet.run(queue.confirming, resent(queue));

            return yield* heardAs(plan);
          }
        }

        const laid = { now: false };

        return yield* Effect.gen(function* () {
          const answered = yield* Effect.onExit(restore(sent), (exit) =>
            Exit.isSuccess(exit) ? Effect.void : Effect.andThen(drop, unkeep),
          );

          if ("behind" in answered) {
            const { plan: waiting, entry: kept } = answered.behind;
            yield* waits(kept, waiting.queued(input));
            laid.now = true;
            yield* answeredNow;
            yield* FiberSet.run(queue.confirming, resent(queue));

            return yield* heardAs(waiting);
          }

          if ("refused" in answered) {
            if (
              answered.unanswered === true &&
              plan !== undefined &&
              entry !== undefined &&
              stillAsked()
            ) {
              if (room()) {
                yield* waits(entry, plan.queued(input));
                laid.now = true;
                yield* answeredNow;

                return yield* heardAs(plan);
              }

              yield* deadLettered(queue.telemetry, entry, DEAD_LETTER.OVERFLOW);
            }

            yield* takenBack(answered);
            yield* unkeep;

            return answered.refused;
          }

          yield* unkeep;
          yield* FiberSet.run(queue.confirming, settled(answered));

          return answered.answer;
        }).pipe(
          Effect.ensuring(
            Effect.andThen(
              answeredNow,
              Effect.suspend(() => (laid.now ? Effect.void : reachedNow)),
            ),
          ),
        );
      }),
    );
  }).pipe(Effect.onInterrupt(() => Effect.suspend(() => interrupted.undo)));
}

export function requeued(
  queue: Queue,
  entries: readonly QueuedEntry[],
  writes: readonly AnyWrite[],
  rowsOf: RowsOf,
): Effect.Effect<void> {
  const outbox = queue.options?.store?.outbox;

  const rewritten = <Row extends object, Change, Input, Answer>(
    declaration: WriteDeclaration<Row, Change, Input, Answer>,
    input: Input,
    entry: QueuedEntry,
  ): Effect.Effect<void> =>
    Effect.flatMap(lapsed(queue, entry), (gone) =>
      gone
        ? lapsedAtRestore(queue, entry)
        : Effect.asVoid(
            Effect.flatMap(rowsOf(declaration.kind), (rows) =>
              written(rows, queue, declaration, input, rowsOf, entry),
            ),
          ),
    );

  const byName = new Map(
    writes.flatMap((each) =>
      each((declaration) =>
        declaration.queue === undefined ? [] : [[declaration.queue.name, each] as const],
      ),
    ),
  );

  return Effect.forEach(
    entries,
    (entry) => {
      const named = byName.get(entry.name);
      const dropped = outbox === undefined ? Effect.void : outbox.removed(entry);

      if (named === undefined) return dropped;

      return named((declaration) => {
        const plan = declaration.queue;

        if (plan === undefined) return dropped;
        const input = Result.getOrUndefined(Schema.decodeUnknownResult(plan.input)(entry.input));

        return input === undefined ? dropped : rewritten(declaration, input, entry);
      });
    },
    { discard: true },
  );
}
