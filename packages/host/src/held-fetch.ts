import type { FailureFacts } from "@repo/features/failure-facts";
import {
  Deferred,
  type Duration,
  Effect,
  FiberHandle,
  MutableHashMap,
  Option,
  Queue,
  Result,
  Schedule,
  type Scope,
  Stream,
} from "effect";
import type { AppHostReads, HostReadKeyPath, LiveReadSlices } from "./app-state.js";
import type { HeldKeeping } from "./held-kept.js";
import {
  type HeldAnswers,
  type HeldKeyRead,
  type HeldRows,
  type HeldSlice,
  heldSlice,
  type KeptRead,
  type SliceKeyed,
} from "./live-collection.js";
import type { WindowFocus } from "./window-focus.js";

interface FetchLoop<Rows> {
  readonly answers: HeldAnswers<Rows>;
  readonly again: Queue.Queue<void>;
  waiting: Deferred.Deferred<void>[];
  asking: boolean;
  overtaken: boolean;
}

export interface HeldFetch<Key, Rows> {
  readonly live: (key: Key) => HeldKeyRead;
  readonly hold: (key: Key) => Effect.Effect<void, never, Scope.Scope>;
  readonly retry: (key: Key) => Effect.Effect<void>;
  readonly wake: (named: (key: Key) => boolean) => Effect.Effect<void>;
  readonly reread: (named: (key: Key) => boolean) => Effect.Effect<void>;
  readonly answered: (key: Key, rows: Rows) => Effect.Effect<void>;
  readonly now: (key: Key) => KeptRead<Rows>;
  readonly rowsOf: (key: Key) => Rows | undefined;
  readonly paged: (key: Key, step: (rows: Rows | undefined) => Rows | undefined) => boolean;
  readonly forget: (key: Key, refusal?: FailureFacts) => Effect.Effect<void>;
  readonly unserve: (key: Key) => void;
  readonly open: Effect.Effect<void>;
  readonly end: Effect.Effect<void>;
}

const landed = (waiting: readonly Deferred.Deferred<void>[]) =>
  Effect.forEach(waiting, (each) => Deferred.succeed(each, undefined), { discard: true });

export function unfetched(
  cause: FailureFacts | undefined,
): Effect.Effect<Option.Option<never>, FailureFacts> {
  return cause === undefined ? Effect.succeed(Option.none()) : Effect.fail(cause);
}

export function heldFetch<Slice extends SliceKeyed, Key>(options: {
  readonly slice: Slice;
  readonly empty: LiveReadSlices[Slice];
  readonly path: (key: Key) => HostReadKeyPath<Slice>;
  readonly gate: () => boolean;
  readonly focus: Pick<WindowFocus, "heard">;
  readonly fetch: (
    key: Key,
    held: AppHostReads[Slice] | undefined,
  ) => Effect.Effect<Option.Option<AppHostReads[Slice]>, FailureFacts>;
  readonly landing?: (
    key: Key,
    answer: AppHostReads[Slice],
    held: AppHostReads[Slice] | undefined,
  ) => AppHostReads[Slice] | undefined;
  readonly every?: Duration.Input;
  readonly kept: HeldKeeping<Key, AppHostReads[Slice]>;
  readonly denied?: ((rows: AppHostReads[Slice]) => boolean) | undefined;
  readonly keptFails?: boolean | undefined;
  readonly refuses?: ((cause: FailureFacts) => boolean) | undefined;
  readonly tell: (slice: LiveReadSlices[Slice]) => void;
}): Effect.Effect<HeldFetch<Key, AppHostReads[Slice]>, never, Scope.Scope> {
  return Effect.gen(function* () {
    type Rows = AppHostReads[Slice];

    const loops = MutableHashMap.empty<Key, FetchLoop<Rows>>();

    const askAgain = (key: Key) =>
      Option.match(MutableHashMap.get(loops, key), {
        onNone: () => Effect.void,
        onSome: (loop) => Effect.asVoid(Queue.offer(loop.again, undefined)),
      });

    const follow = (key: Key, answers: HeldAnswers<Rows>): Effect.Effect<void> =>
      Effect.scoped(
        Effect.gen(function* () {
          const loop: FetchLoop<Rows> = {
            answers,
            again: yield* Queue.sliding<void>(1),
            waiting: [],
            asking: false,
            overtaken: false,
          };

          MutableHashMap.set(loops, key, loop);
          yield* Effect.addFinalizer(() =>
            Effect.suspend(() => {
              if (Option.getOrUndefined(MutableHashMap.get(loops, key)) === loop) {
                MutableHashMap.remove(loops, key);
              }

              return landed(loop.waiting);
            }),
          );

          const ask = Effect.suspend(() => {
            const landing = loop.waiting;
            loop.waiting = [];
            loop.asking = true;
            loop.overtaken = false;

            return Effect.gen(function* () {
              const fetched = yield* Effect.result(options.fetch(key, answers.rows()));
              loop.asking = false;
              const asked = Result.getOrElse(fetched, () => Option.none<AppHostReads[Slice]>());
              const { landing } = options;

              const rows =
                landing === undefined
                  ? asked
                  : Option.flatMap(asked, (answer) =>
                      Option.fromUndefinedOr(landing(key, answer, answers.rows())),
                    );

              if (loop.overtaken) loop.overtaken = false;
              else if (Option.isSome(rows)) answers.answered(rows.value);
              else if (Result.isFailure(fetched) && options.refuses?.(fetched.failure) === true) {
                answers.refused(fetched.failure);
              } else answers.unanswered(Result.isFailure(fetched) ? fetched.failure : undefined);
            }).pipe(Effect.ensuring(landed(landing)));
          });

          const ticks: Stream.Stream<unknown> =
            options.every === undefined
              ? Stream.empty
              : Stream.fromSchedule(Schedule.spaced(options.every)).pipe(
                  Stream.filter(() => slice.held(key)),
                );

          yield* Stream.make(undefined).pipe(
            Stream.concat(Stream.merge(Stream.fromQueue(loop.again), ticks)),
            Stream.runForEach(() => ask),
          );
        }),
      );

    const slice: HeldSlice<Key> & HeldRows<Key, Rows> = yield* heldSlice<Slice, Key>({
      slice: options.slice,
      empty: options.empty,
      path: options.path,
      gate: options.gate,
      follow,
      tell: options.tell,
      kept: options.kept,
      denied: options.denied,
      keptFails: options.keptFails,
    });

    const heldKeys = (named: (key: Key) => boolean) =>
      [...MutableHashMap.keys(loops)].filter((key) => slice.held(key) && named(key));

    const wake = (named: (key: Key) => boolean) =>
      Effect.suspend(() => Effect.forEach(heldKeys(named), askAgain, { discard: true }));

    const retry = (key: Key) =>
      Effect.suspend(() => {
        const loop = Option.getOrUndefined(MutableHashMap.get(loops, key));

        if (loop === undefined) return Effect.void;

        return Effect.gen(function* () {
          const asked = yield* Deferred.make<void>();
          loop.waiting.push(asked);
          loop.answers.retried();
          yield* Queue.offer(loop.again, undefined);
          yield* Deferred.await(asked);
        });
      });

    yield* Effect.forkScoped(Stream.runForEach(yield* options.focus.heard, () => wake(() => true)));

    return {
      live: slice.live,
      hold: (key) =>
        Effect.gen(function* () {
          const again = !slice.held(key) && MutableHashMap.has(loops, key);
          yield* slice.hold(key);

          if (again) yield* askAgain(key);
        }),
      retry,
      wake,
      reread: (named) =>
        Effect.suspend(() =>
          Effect.forEach(heldKeys(named), retry, { concurrency: "unbounded", discard: true }),
        ),
      answered: (key, rows) =>
        Effect.sync(() => {
          const loop = Option.getOrUndefined(MutableHashMap.get(loops, key));

          if (loop === undefined) return;
          loop.answers.answered(rows);

          if (loop.asking) loop.overtaken = true;
        }),
      now: slice.now,
      rowsOf: slice.rowsOf,
      paged: slice.paged,
      forget: (key, refusal) =>
        Effect.andThen(
          Effect.sync(() => {
            const loop = Option.getOrUndefined(MutableHashMap.get(loops, key));

            if (loop?.asking === true) loop.overtaken = true;
          }),
          Effect.andThen(
            slice.forget(key),
            Effect.sync(() => {
              const loop = Option.getOrUndefined(MutableHashMap.get(loops, key));

              if (refusal !== undefined && loop !== undefined && slice.held(key)) {
                loop.answers.refused(refusal);
              }
            }),
          ),
        ),
      unserve: slice.unserve,
      open: slice.open,
      end: slice.end,
    };
  });
}

export function accountLive(
  read: Pick<HeldFetch<string, unknown>, "live">,
  accountId: () => string | undefined,
): HeldKeyRead | undefined {
  const userId = accountId();

  return userId === undefined ? undefined : read.live(userId);
}

export interface AccountHeld {
  readonly hold: Effect.Effect<void, never, Scope.Scope>;
  readonly open: Effect.Effect<void>;
}

export function accountHeld(
  read: Pick<HeldFetch<string, unknown>, "hold">,
  accountId: () => string | undefined,
): Effect.Effect<AccountHeld, never, Scope.Scope> {
  return Effect.gen(function* () {
    const hold = yield* FiberHandle.make<void>();
    let held = false;
    let holders = 0;

    const take = Effect.suspend(() => {
      const userId = accountId();

      return userId === undefined
        ? FiberHandle.clear(hold)
        : FiberHandle.run(hold, Effect.scoped(Effect.andThen(read.hold(userId), Effect.never)));
    });

    const follow = Effect.suspend(() => {
      held = true;

      return take;
    });

    const unfollow = Effect.suspend(() => {
      held = false;

      return FiberHandle.clear(hold);
    });

    return {
      hold: Effect.acquireRelease(
        Effect.suspend(() => {
          holders += 1;

          return holders === 1 ? follow : Effect.void;
        }),
        () =>
          Effect.suspend(() => {
            holders -= 1;

            return holders === 0 ? unfollow : Effect.void;
          }),
      ),
      open: Effect.suspend(() => (held ? take : Effect.void)),
    };
  });
}
