import { createServer } from "node:http";
import type { AddressInfo, Socket } from "node:net";
import { it } from "@effect/vitest";
import { Effect, Stream } from "effect";
import OpenAI from "openai";
import { expect } from "vitest";
import { type WebSocket, WebSocketServer } from "ws";
import { attachSideband } from "./live-sideband.js";

const KEY = "synthetic-live-key";

const SCREEN_PIXELS = "c2NyZWVuLXBpeGVscw==";

const RESERVED_OPCODE_FRAME = Buffer.from([0x83, 0x00]);

const liveServer = (joined: (socket: WebSocket, raw: Socket) => void, refusal?: number) =>
  Effect.acquireRelease(
    Effect.promise(async () => {
      const asked: { url: string | undefined; authorization: string | undefined }[] = [];
      const server = createServer();
      const sockets = new WebSocketServer({ noServer: true });
      server.on("upgrade", (request, socket, head) => {
        asked.push({ url: request.url, authorization: request.headers.authorization });

        if (refusal !== undefined) {
          socket.end(`HTTP/1.1 ${refusal} Refused\r\nContent-Length: 0\r\n\r\n`);

          return;
        }

        // SAFETY: a plain HTTP server upgrades the TCP socket the request came on.
        sockets.handleUpgrade(request, socket, head, (open) => joined(open, socket as Socket));
      });
      await new Promise<void>((resolve) => {
        server.listen(0, "127.0.0.1", resolve);
      });
      // SAFETY: a server listening on a TCP port answers its address as an AddressInfo.
      const { port } = server.address() as AddressInfo;

      return { asked, server, client: clientOn(port) };
    }),
    ({ server }) => Effect.sync(() => server.close()),
  );

function clientOn(port: number): OpenAI {
  return new OpenAI({ apiKey: KEY, baseURL: `http://127.0.0.1:${port}/v1`, logLevel: "off" });
}

it.live(
  "a sideband attaches with the call's key, hears what is replayed as it opens without the camera frames, and sends",
  () =>
    Effect.gen(function* () {
      const { asked, client } = yield* liveServer((socket) => {
        for (const [index, type] of [
          "session.input_transcript.delta",
          "session.delegation.video.delta",
          "error",
          "session.output_transcript.delta",
        ].entries()) {
          socket.send(
            JSON.stringify({
              type,
              event_id: `event_${index}`,
              delta: SCREEN_PIXELS,
              error: { type: "invalid_request_error", code: null, message: "Refused." },
            }),
          );
        }

        socket.on("message", (sent) => {
          socket.send(JSON.stringify({ type: "echoed", event_id: String(sent) }));
          socket.close();
        });
      });

      const sideband = yield* attachSideband(client, "live_test");
      yield* sideband.send({ type: "session.close" });
      const events = yield* Stream.runCollect(sideband.events);

      expect(asked).toEqual([
        { url: "/v1/live/sessions/live_test/attach", authorization: `Bearer ${KEY}` },
      ]);
      expect(Array.from(events, (event) => event.eventId)).toEqual([
        "event_0",
        "event_3",
        JSON.stringify({ type: "session.close" }),
      ]);
    }).pipe(Effect.scoped),
);

it.live.each(["reset", "malformed frame"] as const)(
  "a sideband dropped by a %s ends its events, and a send while it closes or after is passed over",
  (drop) =>
    Effect.gen(function* () {
      const { client } = yield* liveServer((socket, raw) => {
        socket.send(JSON.stringify({ type: "session.resumed", event_id: "event_0" }), () => {
          if (drop === "reset") raw.resetAndDestroy();
          else raw.write(RESERVED_OPCODE_FRAME);
        });
      });

      const sideband = yield* attachSideband(client, "live_test");
      const close = sideband.send({ type: "session.close" });

      const events = yield* sideband.events.pipe(
        Stream.tap(() => close),
        Stream.runCollect,
      );

      yield* close;

      expect(Array.from(events, (event) => event.eventId)).toEqual(["event_0"]);
    }).pipe(Effect.scoped),
);

it.live("a refused attach fails with the status OpenAI answered", () =>
  Effect.gen(function* () {
    const { client } = yield* liveServer(() => undefined, 404);

    expect(yield* Effect.flip(attachSideband(client, "live_gone"))).toMatchObject({ status: 404 });
  }).pipe(Effect.scoped),
);
