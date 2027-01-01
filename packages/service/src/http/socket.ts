import { type Cause, Deferred, Effect, Option, Queue, type Scope, Stream } from "effect";
import * as Socket from "effect/socket/Socket";
import { WebSocket } from "ws";

export const SOCKET_CLOSE_CODE = {
  NORMAL: 1000,
  GOING_AWAY: 1001,
  POLICY_VIOLATION: 1008,
} as const;

export type VoiceFrame = { readonly text: string } | { readonly bytes: Uint8Array };

export interface VoiceSocket {
  readonly next: Effect.Effect<Option.Option<VoiceFrame>>;
  readonly frames: Stream.Stream<VoiceFrame>;
  readonly send: (frame: VoiceFrame) => Effect.Effect<void>;
  readonly close: (code: number, reason?: string | undefined) => Effect.Effect<void>;
}

export function voiceSocket(
  socket: WebSocket,
  dropped: Effect.Effect<void> = Effect.void,
): Effect.Effect<VoiceSocket, never, Scope.Scope> {
  return Effect.gen(function* () {
    const platform = yield* Socket.fromWebSocket(
      Effect.acquireRelease(
        // SAFETY: `ws`'s socket is the WebSocket this reads; the DOM interface is the only name TypeScript has for it.
        Effect.succeed(socket as WebSocket & globalThis.WebSocket),
        (open) => Effect.sync(() => open.close()),
      ),
      { openTimeout: 0 },
    );

    const inbound = yield* Queue.make<VoiceFrame, Cause.Done>();
    const writer = yield* platform.writer;
    const standing = yield* Deferred.make<void>();
    let reading = false;

    const receive = (data: Uint8Array | string): void => {
      Queue.offerUnsafe(inbound, data instanceof Uint8Array ? { bytes: data } : { text: data });
    };

    yield* Effect.forkScoped(
      Effect.ensuring(
        Effect.ignore(
          Effect.scoped(
            Effect.gen(function* () {
              const reader = yield* platform.reader;
              reading = true;
              Deferred.doneUnsafe(standing, Effect.void);

              while (true) {
                const batch = yield* reader.pull;

                for (const data of batch) {
                  receive(data);
                }
              }
            }),
          ),
        ),
        Effect.andThen(
          Effect.sync(() => {
            reading = false;
            Deferred.doneUnsafe(standing, Effect.void);
          }),
          Queue.end(inbound),
        ),
      ),
    );
    yield* Deferred.await(standing);

    const send = (chunk: string | Uint8Array): Effect.Effect<void> =>
      Effect.suspend(() =>
        reading && socket.readyState === WebSocket.OPEN
          ? Effect.catch(writer.write(chunk), () => dropped)
          : dropped,
      );

    return {
      next: Queue.take(inbound).pipe(
        Effect.map((frame): Option.Option<VoiceFrame> => Option.some(frame)),
        Effect.catchTag("Done", () => Effect.succeed(Option.none<VoiceFrame>())),
      ),
      frames: Stream.fromQueue(inbound),
      send: (frame) => send("text" in frame ? frame.text : frame.bytes),
      close: (code, reason) =>
        Effect.suspend(() =>
          reading ? Effect.ignore(writer.write(new Socket.CloseEvent(code, reason))) : Effect.void,
        ),
    };
  });
}
