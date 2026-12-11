import { connect, createServer, type Server } from "node:net";
import { describe, expect, it } from "@effect/vitest";
import { Effect, Schema } from "effect";
import { gatewayRelay } from "./gateway-relay.js";

const LOOPBACK = "127.0.0.1";

const ANY_PORT = { start: 0, end: 0 } as const;

const decodeListening = Schema.decodeUnknownSync(Schema.Struct({ port: Schema.Int }));

const echoOrigin = Effect.acquireRelease(
  Effect.callback<{ readonly server: Server; readonly port: number }>((resume) => {
    const server = createServer((socket) => socket.pipe(socket));
    server.listen({ host: LOOPBACK, port: 0 }, () =>
      resume(Effect.succeed({ server, port: decodeListening(server.address()).port })),
    );
  }),
  ({ server }) => Effect.sync(() => server.close()),
);

const echoed = (port: number, sent: string) =>
  Effect.callback<string>((resume) => {
    const socket = connect({ host: LOOPBACK, port }, () => socket.write(sent));
    let heard = "";
    socket.on("data", (chunk: Buffer) => {
      heard += chunk.toString("utf8");

      if (heard.length >= sent.length) {
        socket.destroy();
        resume(Effect.succeed(heard));
      }
    });
    socket.on("error", (cause) => resume(Effect.die(cause)));
  });

describe("gatewayRelay", () => {
  it.effect("carries a bound port's bytes to its origin, keeping one port per origin", () =>
    Effect.gen(function* () {
      const origin = yield* echoOrigin;
      const relay = yield* gatewayRelay(ANY_PORT);
      const port = yield* relay.portOf({ host: LOOPBACK, port: origin.port });

      expect(yield* relay.portOf({ host: LOOPBACK, port: origin.port })).toBe(port);
      expect(yield* echoed(port, "POST /v1/messages HTTP/1.1\r\n\r\n")).toBe(
        "POST /v1/messages HTTP/1.1\r\n\r\n",
      );
    }).pipe(Effect.scoped),
  );
});
