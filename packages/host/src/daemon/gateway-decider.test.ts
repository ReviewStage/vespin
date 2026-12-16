import { connect, createServer, type Server } from "node:net";
import { describe, expect, it } from "@effect/vitest";
import { Effect, Predicate } from "effect";
import { gatewayDecider } from "./gateway-decider.js";

const MACHINE = "agent-a";

const SAID = "hello";

const listeningEcho = Effect.acquireRelease(
  Effect.callback<Server>((resume) => {
    const server = createServer((socket) => socket.pipe(socket));
    server.listen({ host: "127.0.0.1", port: 0 }, () => resume(Effect.succeed(server)));
  }),
  (server) => Effect.sync(() => server.close()),
);

const portOf = (server: Server) => {
  const address = server.address();

  return address === null || Predicate.isString(address) ? 0 : address.port;
};

const preludeOf = (token: string, address: readonly number[], port: number) => {
  const head = Buffer.alloc(75);
  Buffer.from("SMOLMEG2").copy(head, 0);
  Buffer.from(token, "hex").copy(head, 8);
  head.writeUInt8(4, 72);
  head.writeUInt16BE(port, 73);
  const length = Buffer.alloc(2);
  length.writeUInt16BE(SAID.length);

  return Buffer.concat([head, Buffer.from(address), length, Buffer.from(SAID)]);
};

const flowAnswer = (decider: string, prelude: Buffer) =>
  Effect.callback<Buffer>((resume) => {
    const [host = "", port = "0"] = decider.split(":");
    const socket = connect({ host, port: Number(port) });
    let heard = Buffer.alloc(0);

    socket.on("data", (chunk: Buffer) => {
      heard = Buffer.concat([heard, chunk]);

      if (heard[0] === 1 || heard.length > SAID.length) socket.destroy();
    });
    socket.on("close", () => resume(Effect.succeed(heard)));
    socket.write(prelude);
  });

describe("gatewayDecider", () => {
  it.effect(
    "carries a VM's flow to the http loopback gateway the service handed its command, across a restart, and denies any other until the VM is deleted",
    () =>
      Effect.gen(function* () {
        const gateway = portOf(yield* listeningEcho);
        const decider = yield* gatewayDecider;
        const { address, token } = yield* decider.interceptorFor(MACHINE);
        const unhanded = { OPENAI_BASE_URL: `http://127.0.0.1:${gateway - 1}/v1` };

        expect(yield* decider.envFor(MACHINE, unhanded)).toEqual(unhanded);

        const env = yield* decider.envFor(MACHINE, {
          ANTHROPIC_BASE_URL: `http://127.0.0.1:${gateway}/v1`,
          OPENAI_BASE_URL: "https://gateway.example.com/v1",
          APP_RUNNER_GATEWAY: "handed",
        });

        expect(env).toEqual({
          ANTHROPIC_BASE_URL: `http://192.0.2.1:${gateway}/v1`,
          OPENAI_BASE_URL: "https://gateway.example.com/v1",
          APP_RUNNER_GATEWAY: "handed",
        });

        yield* decider.interceptorFor(MACHINE);
        const carried = yield* flowAnswer(address, preludeOf(token, [192, 0, 2, 1], gateway));
        expect(carried.toString("latin1")).toBe(`\u0002${SAID}`);

        const elsewhere = yield* flowAnswer(
          address,
          preludeOf(token, [192, 0, 2, 1], gateway === 1 ? 2 : gateway - 1),
        );

        expect([...elsewhere]).toEqual([1]);

        yield* decider.forget(MACHINE);
        const forgotten = yield* flowAnswer(address, preludeOf(token, [192, 0, 2, 1], gateway));

        expect([...forgotten]).toEqual([1]);
      }).pipe(Effect.scoped),
  );
});
