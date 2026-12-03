import type { WireBoundaryInput } from "@repo/wire";
import { type Cause, Effect, Option, Queue, Schema, Scope } from "effect";

interface AskedProcess<Request> {
  readonly send: (message: Request) => void;
  readonly kill: () => void;
}

interface AskedProcessListeners {
  readonly onMessage: (message: WireBoundaryInput) => void;
  readonly onExit: () => void;
}

export type SpawnAskedProcess<Request> = (
  listeners: AskedProcessListeners,
) => AskedProcess<Request>;

export interface StandingProcess<Request> {
  readonly child: AskedProcess<Request>;
  readonly answers: Queue.Queue<WireBoundaryInput, Cause.Done>;
  readonly scope: Scope.Closeable;
  readonly exited: () => boolean;
}

export function spawnInto<Request>(
  parent: Scope.Scope,
  spawn: SpawnAskedProcess<Request>,
): Effect.Effect<StandingProcess<Request>> {
  return Effect.gen(function* () {
    const scope = yield* Scope.fork(parent);
    const answers = yield* Queue.unbounded<WireBoundaryInput, Cause.Done>();
    let exited = false;

    const child = yield* Effect.acquireRelease(
      Effect.sync(() =>
        spawn({
          onMessage: (message) => {
            Queue.offerUnsafe(answers, message);
          },
          onExit: () => {
            exited = true;
            Queue.endUnsafe(answers);
          },
        }),
      ),
      (spawned) => Effect.sync(() => spawned.kill()),
    ).pipe(Scope.provide(scope));

    return { child, answers, scope, exited: () => exited };
  });
}

export function answerFor<Answer extends { readonly id: number }>(
  answers: Queue.Queue<WireBoundaryInput, Cause.Done>,
  id: number,
  schema: Schema.Decoder<Answer>,
): Effect.Effect<Answer | undefined> {
  return Effect.matchEffect(Queue.take(answers), {
    onFailure: () => Effect.succeed(undefined),
    onSuccess: (message) => {
      const answer = Schema.decodeUnknownOption(schema)(message);

      if (Option.isNone(answer)) return Effect.succeed(undefined);

      return answer.value.id === id ? Effect.succeed(answer.value) : answerFor(answers, id, schema);
    },
  });
}
