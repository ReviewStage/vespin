import { readFileSync } from "node:fs";
import { Clock, Duration, Effect, Option, Queue, Stream } from "effect";
import type { LaunchContext, LaunchOutcome } from "./launch.js";
import {
  type ContentBlock,
  type ResolvedContentBlock,
  RUNNER_CONTROL,
  RUNNER_END,
  RUNNER_WARM,
  type RunnerEnd,
} from "./protocol.js";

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

export interface Outgoing {
  readonly lines: readonly string[];
  readonly text: string;
  readonly images: readonly { readonly data: string; readonly mimeType: string }[];
}

export function detailOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

export function resolveContentBlocks(
  content: readonly ContentBlock[],
): readonly ResolvedContentBlock[] {
  return content.map((block): ResolvedContentBlock => {
    if (block.type === "text") return block;

    if (block.source.type === "base64") return { type: "image", source: block.source };

    try {
      const data = readFileSync(block.source.path).toString("base64");

      return {
        type: "image",
        source: { type: "base64", media_type: block.source.media_type, data },
      };
    } catch {
      return {
        type: "text",
        text: `[an image (${block.source.media_type}) at ${block.source.path} could not be read]`,
      };
    }
  });
}

export function outgoingOf(lineId: string, content: readonly ContentBlock[]): Outgoing {
  const resolved = resolveContentBlocks(content);

  return {
    lines: [lineId],
    text: resolved.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("\n\n"),
    images: resolved.flatMap((block) =>
      block.type === "image"
        ? [{ data: block.source.data, mimeType: block.source.media_type }]
        : [],
    ),
  };
}

export function merged(messages: readonly Outgoing[]): Outgoing {
  return {
    lines: messages.flatMap((message) => message.lines),
    text: messages.flatMap((message) => (message.text === "" ? [] : [message.text])).join("\n\n"),
    images: messages.flatMap((message) => message.images),
  };
}

export const INSTRUCTIONS_OPENING = "<coder_instructions>\n";

export function withInstructions(instructions: string, text: string): string {
  return `${INSTRUCTIONS_OPENING}${instructions}\n</coder_instructions>\n\n${text}`;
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
