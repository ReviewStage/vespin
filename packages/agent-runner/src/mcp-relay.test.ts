import { it } from "@effect/vitest";
import { InMemoryTransport, type JSONRPCMessage } from "@modelcontextprotocol/client";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import { Effect, Redacted } from "effect";
import { expect } from "vitest";
import { openMcpRelay } from "./mcp-relay.js";

const authorizations = new Set<string | null>();

const service = fakeHttpClientLayer(async (_url, init) => {
  if (init.method !== "POST") return new Response(null, { status: 405 });
  authorizations.add(new Headers(init.headers).get("authorization"));
  const asked = JSON.parse(String(init.body));

  switch (asked.method) {
    case "tools/list":
      return Response.json({
        jsonrpc: "2.0",
        id: asked.id,
        result: { tools: [], _meta: { a: 1 } },
      });
    case "refused":
      return new Response(null, { status: 503 });
    case "garbled":
      return Response.json({ hello: "world" });
    case "unreachable":
      throw new Error("connection reset");
    default:
      return new Response(null, { status: 202 });
  }
});

it.effect(
  "relays the CLI's messages under the bearer, answering each request with the service's answer or why there is none",
  () =>
    Effect.gen(function* () {
      const relay = yield* openMcpRelay(
        "team",
        "https://app.test/runner/mcp",
        Redacted.make("bearer"),
      );

      const [cli, local] = InMemoryTransport.createLinkedPair();
      const answers = new Map<unknown, JSONRPCMessage>();
      const asked = ["tools/list", "refused", "garbled", "unreachable"];

      const answered = new Promise<void>((done) => {
        cli.onmessage = (message) => {
          answers.set("id" in message ? message.id : undefined, message);

          if (answers.size === asked.length) done();
        };
      });

      yield* Effect.promise(() => relay.instance.connect(local));
      yield* Effect.promise(async () => {
        await cli.start();
        await cli.send({ jsonrpc: "2.0", method: "notifications/initialized" });

        for (const method of asked) await cli.send({ jsonrpc: "2.0", id: method, method });
        await answered;
      });

      const failure = (id: string, message: string) => ({
        jsonrpc: "2.0",
        id,
        error: { code: -32603, message },
      });

      expect([...authorizations]).toEqual(["Bearer bearer"]);
      expect(Object.fromEntries(answers)).toEqual({
        "tools/list": {
          jsonrpc: "2.0",
          id: "tools/list",
          result: { tools: [], _meta: { a: 1 } },
        },
        refused: failure("refused", "The service answered 503"),
        garbled: failure("garbled", "The service's answer was no JSON-RPC"),
        unreachable: failure("unreachable", "Service unreachable"),
      });
    }).pipe(Effect.scoped, Effect.provide(service)),
);
