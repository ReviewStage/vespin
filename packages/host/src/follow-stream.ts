import { defineMetric, METRIC_KIND, SyncTelemetry } from "@repo/sync";
import { cappedExponential } from "@repo/wire/effect";
import { Data, Duration, Effect, Schedule } from "effect";

const STREAM_REOPEN = {
  FIRST: Duration.seconds(1),
  LONGEST: Duration.seconds(30),
} as const;

const REOPEN_BACKOFF = cappedExponential(STREAM_REOPEN.FIRST, STREAM_REOPEN.LONGEST);

const STREAM_UNHEARD = { UNOPENED: "unopened", BROKEN: "broken", ENDED: "ended" } as const;

type StreamUnheardKind = (typeof STREAM_UNHEARD)[keyof typeof STREAM_UNHEARD];

const STREAM_FAILURES = defineMetric({
  kind: METRIC_KIND.COUNTER,
  name: "sync.stream.failures",
  attributes: { kind: [STREAM_UNHEARD.UNOPENED, STREAM_UNHEARD.BROKEN, STREAM_UNHEARD.ENDED] },
});

class StreamUnheard extends Data.TaggedError("StreamUnheard")<{
  readonly kind: StreamUnheardKind;
}> {}

const counted = ({ kind }: StreamUnheard): Effect.Effect<void> =>
  Effect.map(SyncTelemetry, (telemetry) => telemetry.count(STREAM_FAILURES, 1, { kind }));

export type OpenedStream<View> = AsyncIteratorObject<View, unknown, unknown>;

function letGo<View>(stream: OpenedStream<View>): Effect.Effect<void> {
  return Effect.sync(() => {
    stream.return?.(undefined).catch(() => undefined);
  });
}

function readOnce<View>(
  open: () => Promise<OpenedStream<View>>,
  take: (view: View) => void,
): Effect.Effect<void, StreamUnheard> {
  return Effect.scoped(
    Effect.gen(function* () {
      const stream = yield* Effect.acquireRelease(
        Effect.tryPromise({
          try: open,
          catch: () => new StreamUnheard({ kind: STREAM_UNHEARD.UNOPENED }),
        }),
        letGo,
      ).pipe(Effect.tapError(counted));

      let heard = false;

      const next = Effect.tryPromise({
        try: () => stream.next(),
        catch: () => new StreamUnheard({ kind: STREAM_UNHEARD.BROKEN }),
      }).pipe(
        Effect.flatMap((word) => {
          if (word.done === true)
            return Effect.fail(new StreamUnheard({ kind: STREAM_UNHEARD.ENDED }));

          return Effect.sync(() => {
            heard = true;
            take(word.value);
          });
        }),
      );

      yield* Effect.forever(next).pipe(
        Effect.tapError(counted),
        Effect.catch((unheard) => (heard ? Effect.void : Effect.fail(unheard))),
      );
    }),
  );
}

export function followStream<View>(
  open: () => Promise<OpenedStream<View>>,
  take: (view: View) => void,
): Effect.Effect<void> {
  return readOnce(open, take).pipe(
    Effect.retry({ schedule: REOPEN_BACKOFF }),
    Effect.repeat({ schedule: Schedule.spaced(STREAM_REOPEN.FIRST) }),
    Effect.ignore,
  );
}
