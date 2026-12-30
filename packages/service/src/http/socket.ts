import { type Cause, Effect, Option, Predicate, Queue, type Scope, Stream } from "effect";
import * as Socket from "effect/socket/Socket";
import type { WebSocket } from "ws";

export const SOCKET_CLOSE_CODE = {
  NORMAL: 1000,
  GOING_AWAY: 1001,
  POLICY_VIOLATION: 1008,
} as const;

const INBOUND_FRAMES = 16;

export type VoiceFrame = { readonly text: string } | { readonly bytes: Uint8Array };

export interface VoiceSocket {
  readonly next: Effect.Effect<Option.Option<VoiceFrame>>;
  readonly frames: Stream.Stream<VoiceFrame>;
  readonly send: (frame: VoiceFrame) => Effect.Effect<void, Socket.SocketError>;
  readonly close: (code: number, reason?: string | undefined) => Effect.Effect<void>;
}

export function voiceSocket(socket: WebSocket): Effect.Effect<VoiceSocket, never, Scope.Scope> {
  return Effect.gen(function* () {
    const platform = yield* Socket.fromWebSocket(
      Effect.acquireRelease(
        // SAFETY: `ws`'s socket is the WebSocket this reads; the DOM interface is the only name TypeScript has for it.
        Effect.succeed(socket as WebSocket & globalThis.WebSocket),
        (open) => Effect.sync(() => open.close()),
      ),
      { openTimeout: 0 },
    );

    const inbound = yield* Queue.bounded<VoiceFrame, Cause.Done>(INBOUND_FRAMES);

    const read = Effect.scoped(
      Effect.gen(function* () {
        const reader = yield* platform.reader;

        while (true) {
          const batch = yield* reader.pull;
          yield* Queue.offerAll(
            inbound,
            batch.map(
              (data): VoiceFrame => (Predicate.isString(data) ? { text: data } : { bytes: data }),
            ),
          );
        }
      }),
    );

    yield* Effect.forkScoped(Effect.ensuring(Effect.ignore(read), Queue.end(inbound)), {
      startImmediately: true,
    });

    return {
      next: Queue.take(inbound).pipe(
        Effect.map((frame): Option.Option<VoiceFrame> => Option.some(frame)),
        Effect.catchTag("Done", () => Effect.succeed(Option.none<VoiceFrame>())),
      ),
      frames: Stream.fromQueue(inbound),
      send: (frame) =>
        Effect.callback((resume) => {
          socket.send("text" in frame ? frame.text : frame.bytes, (cause) =>
            resume(
              cause
                ? Effect.fail(
                    new Socket.SocketError({ reason: new Socket.SocketWriteError({ cause }) }),
                  )
                : Effect.void,
            ),
          );
        }),
      close: (code, reason) => Effect.sync(() => socket.close(code, reason)),
    };
  });
}
