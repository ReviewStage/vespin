import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { it } from "@effect/vitest";
import { Effect, Fiber, Option } from "effect";
import { WebSocket, WebSocketServer } from "ws";
import { voiceSocket } from "./socket.js";

const FRAME_BYTES = 64 * 1024;

const FRAMES = 512;

const STALLED_TURNS = 50;

const frameOf = (index: number) => String(index).padEnd(FRAME_BYTES, ".");

const indexOf = (text: string) => Number.parseInt(text, 10);

const connected = Effect.gen(function* () {
  const server = yield* Effect.acquireRelease(
    Effect.promise(async () => {
      const standing = new WebSocketServer({ port: 0, host: "127.0.0.1" });
      await once(standing, "listening");

      return standing;
    }),
    (standing) =>
      Effect.sync(() => {
        for (const client of standing.clients) client.terminate();
        standing.close();
      }),
  );

  // SAFETY: a listening TCP server answers its bound address as AddressInfo, never a pipe path.
  const { port } = server.address() as AddressInfo;

  const peer = yield* Effect.acquireRelease(
    Effect.sync(() => new WebSocket(`ws://127.0.0.1:${port}`)),
    (open) => Effect.sync(() => open.terminate()),
  );

  const [[webSocket]] = yield* Effect.promise(() =>
    Promise.all([
      once(server, "connection").then(([accepted]: WebSocket[]) => {
        assert.ok(accepted);
        accepted.pause();

        return [accepted] as const;
      }),
      once(peer, "open"),
    ]),
  );

  return { peer, webSocket };
});

const settled = (stalled: () => boolean, finished: () => boolean) =>
  Effect.promise(async () => {
    for (let turns = 0; turns < STALLED_TURNS && !finished(); turns = stalled() ? turns + 1 : 0) {
      await new Promise((done) => setImmediate(done));
    }
  });

it.live("a peer whose frames nobody takes stops being read until they are taken", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const { peer, webSocket } = yield* connected;
      let read = 0;
      webSocket.on("message", () => {
        read += 1;
      });
      const socket = yield* voiceSocket(webSocket);

      for (let index = 0; index < FRAMES; index += 1) peer.send(frameOf(index));
      yield* settled(
        () => webSocket.isPaused,
        () => read === FRAMES,
      );

      assert.ok(read < FRAMES, `${read} of ${FRAMES} frames were read with none taken`);
      assert.ok(peer.bufferedAmount > 0, "the rest wait at the peer");

      for (let index = 0; index < FRAMES; index += 1) {
        const frame = Option.getOrThrow(yield* socket.next);
        assert.equal("text" in frame ? indexOf(frame.text) : undefined, index);
      }
    }),
  ),
);

it.live("a send waits for a peer that does not drain, and fails once the peer is gone", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const { peer, webSocket } = yield* connected;
      const received: number[] = [];
      peer.on("message", (data) => received.push(indexOf(String(data))));
      peer.pause();
      const socket = yield* voiceSocket(webSocket);
      let sent = 0;

      const sending = yield* Effect.forkScoped(
        Effect.gen(function* () {
          while (sent < FRAMES) {
            yield* socket.send({ text: frameOf(sent) });
            sent += 1;
          }
        }),
      );

      yield* settled(
        () => webSocket.bufferedAmount > 0,
        () => sent === FRAMES,
      );

      assert.ok(sent < FRAMES, `${sent} of ${FRAMES} sends finished with none drained`);
      assert.ok(webSocket.bufferedAmount < 2 * FRAME_BYTES, "only the waiting frame is held");

      peer.resume();
      yield* Fiber.join(sending);
      yield* socket.send({ text: frameOf(FRAMES) });

      while (received.length <= FRAMES) yield* Effect.promise(() => once(peer, "message"));
      assert.deepEqual(
        received,
        Array.from({ length: FRAMES + 1 }, (_, index) => index),
      );

      peer.terminate();
      assert.ok(Option.isNone(yield* socket.next));
      const failure = yield* Effect.flip(socket.send({ text: "late" }));
      assert.equal(failure.reason._tag, "SocketWriteError");
    }),
  ),
);
