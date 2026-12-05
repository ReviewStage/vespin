import { Clock, Duration, Effect, Option, Queue, Stream } from "effect";
import type { LaunchContext, LaunchOutcome } from "./launch.js";
import { RUNNER_CONTROL, RUNNER_END, RUNNER_WARM, type RunnerEnd } from "./protocol.js";

export const LOOP_SIGNAL = {
  LINE: "line",
  INPUT_CLOSED: "input_closed",
} as const;

type LoopSignal =
  | { readonly kind: typeof LOOP_SIGNAL.LINE; readonly text: string }
  | { readonly kind: typeof LOOP_SIGNAL.INPUT_CLOSED };

export interface Heard {
  at: number;
  readonly calls: Set<string>;
}

interface ControlLoop<Signal, E, R> {
  readonly signals: Queue.Dequeue<Signal>;
  readonly config: { readonly warmForMs?: number | undefined };
  readonly warm: () => boolean;
  readonly take: (signal: Signal) => Effect.Effect<LaunchOutcome | undefined, E, R>;
}

export const monotonicMillis = Effect.map(Clock.monotonicTimeNanos, (nanos) =>
  Number(nanos / 1_000_000n),
);

export function ended(end: RunnerEnd, failure = ""): LaunchOutcome {
  return { end, failure };
}

export function forwardLines(
  context: Pick<LaunchContext<unknown>, "lines">,
  signals: Queue.Enqueue<LoopSignal>,
) {
  return Stream.fromQueue(context.lines).pipe(
    Stream.runForEach((text) => Queue.offer(signals, { kind: LOOP_SIGNAL.LINE, text })),
    Effect.andThen(Queue.offer(signals, { kind: LOOP_SIGNAL.INPUT_CLOSED })),
    Effect.forkScoped,
  );
}

export const controlLoop = Effect.fnUntraced(function* <Signal, E, R>(
  loop: ControlLoop<Signal, E, R>,
) {
  const window = Duration.millis(loop.config.warmForMs ?? RUNNER_WARM.IDLE_CAP_MS);

  for (;;) {
    const next = loop.warm()
      ? yield* Queue.take(loop.signals).pipe(Effect.timeoutOption(window))
      : Option.some(yield* Queue.take(loop.signals));

    if (Option.isNone(next)) return ended(RUNNER_END.IDLED);
    const done = yield* loop.take(next.value);

    if (done !== undefined) return done;
  }
});

export const watchSilence = Effect.fnUntraced(function* <Signal>(
  heard: Heard,
  silenceMs: number,
  signals: Queue.Enqueue<Signal>,
  silent: Signal,
  what: string,
) {
  for (;;) {
    const quiet = (yield* monotonicMillis) - heard.at;

    if (quiet >= silenceMs && heard.calls.size === 0) break;

    const wait = heard.calls.size > 0 ? silenceMs : silenceMs - quiet;

    yield* Effect.sleep(Duration.millis(wait));
  }

  yield* Effect.logWarning(`agent-runner: ${what} went silent`);
  yield* Queue.offer(signals, silent);
});

export function awaitCancel<Signal>(signals: Queue.Enqueue<Signal>, unanswered: Signal) {
  return Effect.sleep(Duration.millis(RUNNER_CONTROL.ANSWER_MS)).pipe(
    Effect.andThen(Queue.offer(signals, unanswered)),
    Effect.forkScoped,
  );
}

export function cancelUnanswered(turn: { current: boolean; stopping: boolean }) {
  return turn.current && turn.stopping ? ended(RUNNER_END.STOPPED) : undefined;
}

export function wentSilent(turn: { current: boolean; stopping: boolean }, detail: string) {
  return turn.current && !turn.stopping ? ended(RUNNER_END.FAILED, detail) : undefined;
}
