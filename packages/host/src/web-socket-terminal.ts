import type {
  OpenTerminalSocket,
  TerminalSocketArrival,
  TerminalSocketOpening,
} from "@repo/features/relay-socket";
import { type Cause, Effect, Latch, Predicate, Queue, Stream } from "effect";

const NORMAL_CLOSE = 1000;

type OpenSocket = Extract<TerminalSocketOpening, { readonly socket: unknown }>["socket"];

export type ConnectWebSocket = (
  url: string,
  headers: Readonly<Record<string, string>>,
) => WebSocket;

function arrivalOf(event: MessageEvent<string | ArrayBuffer>): TerminalSocketArrival {
  const { data } = event;

  return Predicate.isString(data) ? { text: data } : { bytes: new Uint8Array(data) };
}

export function openTerminalSocketOver(connect: ConnectWebSocket): OpenTerminalSocket {
  return (url, headers) =>
    Effect.gen(function* () {
      const arrivals = yield* Queue.unbounded<TerminalSocketArrival, Cause.Done>();
      const flowing = yield* Latch.make(true);

      const socket = yield* Effect.acquireRelease(
        Effect.sync(() => {
          const opened = connect(url, headers);
          opened.binaryType = "arraybuffer";
          opened.addEventListener("message", (event) => {
            Queue.offerUnsafe(arrivals, arrivalOf(event));
          });
          opened.addEventListener("close", (event) => {
            Queue.offerUnsafe(arrivals, { close: event.code });
            Queue.endUnsafe(arrivals);
          });

          return opened;
        }),
        (opened) => Effect.sync(() => opened.close(NORMAL_CLOSE)),
      );

      const open: OpenSocket = {
        arrivals: Stream.mapEffect(Stream.fromQueue(arrivals), (arrival) =>
          Effect.as(flowing.await, arrival),
        ),
        send: (frame) =>
          Effect.sync(() => {
            if (socket.readyState !== WebSocket.OPEN) return;
            socket.send("bytes" in frame ? new Uint8Array(frame.bytes) : frame.text);
          }),
        pause: Effect.asVoid(flowing.close),
        resume: Effect.asVoid(flowing.open),
      };

      return yield* Effect.callback<TerminalSocketOpening>((resume) => {
        if (socket.readyState === WebSocket.OPEN) {
          resume(Effect.succeed({ socket: open }));

          return;
        }

        if (socket.readyState === WebSocket.CLOSED) {
          resume(Effect.succeed({ unreachable: true }));

          return;
        }

        let settled = false;

        const settle = (opening: TerminalSocketOpening) => {
          if (settled) return;
          settled = true;
          resume(Effect.succeed(opening));
        };

        socket.addEventListener("open", () => settle({ socket: open }), { once: true });
        socket.addEventListener("close", () => settle({ unreachable: true }), { once: true });
      });
    });
}
