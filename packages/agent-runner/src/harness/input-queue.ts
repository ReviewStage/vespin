import { type Cause, Effect, Option, Queue, Schema, Stream } from "effect";
import type { EventSink } from "../events.js";
import { RunnerFailed } from "../launch.js";
import {
  type CheckoutSnapshot,
  INPUT_LINE,
  type InputLine,
  InputLineSchema,
  RUNNER_EVENT,
  RunnerConfigSchema,
} from "../protocol.js";

export type InputLines = Queue.Dequeue<string, Cause.Done>;

export type LineOf<Type extends InputLine["type"]> = Extract<InputLine, { type: Type }>;

const decodeConfig = Schema.decodeUnknownOption(Schema.fromJsonString(RunnerConfigSchema));
const decodeLine = Schema.decodeUnknownOption(Schema.fromJsonString(InputLineSchema));

export const LOOP_SIGNAL = {
  LINE: "line",
  INPUT_CLOSED: "input_closed",
} as const;

type LoopSignal =
  | { readonly kind: typeof LOOP_SIGNAL.LINE; readonly text: string }
  | { readonly kind: typeof LOOP_SIGNAL.INPUT_CLOSED };

export const takeConfig = Effect.fnUntraced(function* (incoming: InputLines) {
  const handedOn: string[] = [];

  for (;;) {
    const text = yield* Queue.take(incoming).pipe(
      Effect.mapError(() => new RunnerFailed({ detail: "the lines ended before the config line" })),
    );

    const config = decodeConfig(text);

    if (Option.isSome(config)) return { config: config.value, handedOn };

    if (Option.isNone(decodeLine(text))) {
      return yield* new RunnerFailed({ detail: "the config line is not a runner config" });
    }

    handedOn.push(text);
  }
});

export function forwardLines(lines: InputLines, signals: Queue.Enqueue<LoopSignal>) {
  return Stream.fromQueue(lines).pipe(
    Stream.runForEach((text) => Queue.offer(signals, { kind: LOOP_SIGNAL.LINE, text })),
    Effect.andThen(Queue.offer(signals, { kind: LOOP_SIGNAL.INPUT_CLOSED })),
    Effect.forkScoped,
  );
}

interface LineHandlers<Done, E, R> {
  readonly firstSequence: number;
  readonly message: (
    line: LineOf<typeof INPUT_LINE.MESSAGE>,
  ) => Effect.Effect<Done | undefined, E, R>;
  readonly stop: Effect.Effect<Done | undefined, E, R>;
  readonly retire: Effect.Effect<Done | undefined, E, R>;
  readonly warm: Effect.Effect<void, E, R>;
  readonly approval: (line: LineOf<typeof INPUT_LINE.APPROVAL>) => Effect.Effect<void, E, R>;
  readonly model: (line: LineOf<typeof INPUT_LINE.MODEL>) => Effect.Effect<void, E, R>;
}

export const takeInputLine = Effect.fn("agent-runner/takeInputLine")(function* <Done, E, R>(
  text: string,
  handlers: LineHandlers<Done, E, R>,
): Effect.fn.Return<Done | undefined, E, R> {
  const line = decodeLine(text);

  if (Option.isNone(line)) {
    yield* Effect.logWarning("agent-runner: skipped a stdin line it could not read");

    return undefined;
  }

  const value = line.value;

  switch (value.type) {
    case INPUT_LINE.MESSAGE:
      return yield* handlers.message(value);
    case INPUT_LINE.STOP:
      if (value.launch !== undefined && value.launch !== handlers.firstSequence) {
        yield* Effect.logWarning("agent-runner: skipped a stop for another launch");

        return undefined;
      }

      return yield* handlers.stop;
    case INPUT_LINE.RETIRE: {
      const retired = yield* handlers.retire;

      if (retired === undefined) {
        yield* Effect.logWarning("agent-runner: skipped a retire for a launch at work");
      }

      return retired;
    }

    case INPUT_LINE.WARM:
      yield* handlers.warm;

      return undefined;
    case INPUT_LINE.APPROVAL:
      yield* handlers.approval(value);

      return undefined;
    case INPUT_LINE.MODEL:
      yield* handlers.model(value);

      return undefined;
  }
});

export interface MessageQueue<Message> {
  readonly isEmpty: () => boolean;
  readonly hold: (message: Message) => void;
  readonly holdFirst: (message: Message) => void;
  readonly takeAll: () => readonly Message[];
  readonly accept: (
    lines: readonly string[],
    snapshot: CheckoutSnapshot | undefined,
  ) => Effect.Effect<void>;
}

export function messageQueue<Message>(sink: Pick<EventSink, "emit">): MessageQueue<Message> {
  let waiting: Message[] = [];
  const accepted = new Set<string>();

  return {
    isEmpty: () => waiting.length === 0,
    hold: (message) => void waiting.push(message),
    holdFirst: (message) => void waiting.unshift(message),
    takeAll: () => {
      const taken = waiting;
      waiting = [];

      return taken;
    },
    accept: Effect.fnUntraced(function* (lines, snapshot) {
      for (const uuid of lines) {
        if (accepted.has(uuid)) continue;
        accepted.add(uuid);
        const opening = uuid === lines[0] ? snapshot : undefined;
        yield* sink.emit({
          type: RUNNER_EVENT.ACCEPTED,
          uuid,
          ...(opening === undefined ? undefined : { snapshot: opening }),
        });
      }
    }),
  };
}
