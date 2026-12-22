import { createServer, type Server } from "node:http";
import { connect } from "node:net";
import { describe, expect, it } from "@effect/vitest";
import { Effect, Predicate } from "effect";
import { gatewayDecider } from "./gateway-decider.js";

const MACHINE = "agent-a";

const askedOf = (gateway: number, body: string, connection: string) =>
  [
    "POST /v1/responses HTTP/1.1",
    `Host: 192.0.2.1:${gateway}`,
    `Connection: ${connection}`,
    `Content-Length: ${body.length}`,
    "",
    body,
  ].join("\r\n");

const listeningGateway = Effect.acquireRelease(
  Effect.callback<Server>((resume) => {
    const server = createServer((request, response) => {
      response.write(`[${request.headers.host} ${request.url} `);
      request.on("data", (chunk: Buffer) => response.write(chunk));
      request.on("end", () => response.end("]"));
    });

    server.listen({ host: "127.0.0.1", port: 0 }, () => resume(Effect.succeed(server)));
  }),
  (server) => Effect.sync(() => server.close()),
);

const portOf = (server: Server) => {
  const address = server.address();

  return address === null || Predicate.isString(address) ? 0 : address.port;
};

const preludeOf = (token: string, address: readonly number[], port: number, said = "") => {
  const head = Buffer.alloc(75);
  Buffer.from("SMOLMEG2").copy(head, 0);
  Buffer.from(token, "hex").copy(head, 8);
  head.writeUInt8(4, 72);
  head.writeUInt16BE(port, 73);
  const length = Buffer.alloc(2);
  length.writeUInt16BE(said.length);

  return Buffer.concat([head, Buffer.from(address), length, Buffer.from(said)]);
};

const flowAnswer = (decider: string, prelude: Buffer) =>
  Effect.callback<Buffer>((resume) => {
    const [host = "", port = "0"] = decider.split(":");
    const socket = connect({ host, port: Number(port) });
    let heard = Buffer.alloc(0);

    socket.on("data", (chunk: Buffer) => {
      heard = Buffer.concat([heard, chunk]);
    });
    socket.on("close", () => resume(Effect.succeed(heard)));
    socket.write(prelude);
  });

describe("gatewayDecider", () => {
  it.effect(
    "carries a VM's flow to the http loopback gateway the service handed its command, each request under the gateway's own Host, across a restart, and denies any other until the VM is deleted",
    () =>
      Effect.gen(function* () {
        const gateway = portOf(yield* listeningGateway);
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
        const said = askedOf(gateway, "first", "keep-alive") + askedOf(gateway, "second", "close");
        const carried = yield* flowAnswer(address, preludeOf(token, [192, 0, 2, 1], gateway, said));
        expect(carried[0]).toBe(2);
        const heard = carried.toString("latin1").replace(/\r\n[0-9a-f]+\r\n/gu, "");
        expect(heard).toContain(`[127.0.0.1:${gateway} /v1/responses first]`);
        expect(heard).toContain(`[127.0.0.1:${gateway} /v1/responses second]`);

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
