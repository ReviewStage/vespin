import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import { Effect, Fiber, Redacted, Stream } from "effect";
import { TestClock } from "effect/testing";
import { eagerToolsOf, runAgyMcpRelay } from "./agy-mcp.js";

/**
 * The stdio relay agy runs for each of our MCP servers: what agy writes goes
 * to the server under the runner's bearer, and what the server answers comes
 * back to agy as a line. Synthetic bearer and server.
 */

const SERVER = "https://app.test/api/agents/mcp";

const BEARER = "relay-bearer-for-tests";

it.effect(
  "posts each line under the bearer and answers a request's line, a notification none, and a server that fails with an error to the request",
  () =>
    Effect.gen(function* () {
      const posted: { readonly authorization: string | null; readonly body: string }[] = [];

      const server = fakeHttpClientLayer((_url, init) => {
        const body = String(init.body);
        posted.push({ authorization: new Headers(init.headers).get("authorization"), body });
        const asked = JSON.parse(body);

        if (asked.method === "tools/call") return new Response(null, { status: 503 });

        return Response.json({ jsonrpc: "2.0", id: asked.id, result: { tools: [] } });
      });

      const written: string[] = [];

      yield* runAgyMcpRelay(
        SERVER,
        Redacted.make(BEARER),
        Stream.make(
          JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
          JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
          JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: {} }),
        ),
        (line) => Effect.sync(() => void written.push(line)),
      ).pipe(Effect.provide(server));

      assert.deepEqual(
        posted.map((each) => each.authorization),
        [`Bearer ${BEARER}`, `Bearer ${BEARER}`, `Bearer ${BEARER}`],
      );
      assert.deepEqual(
        written.map((line) => JSON.parse(line)).sort((one, other) => one.id - other.id),
        [
          { jsonrpc: "2.0", id: 1, result: { tools: [] } },
          {
            jsonrpc: "2.0",
            id: 2,
            error: { code: -32603, message: "The service answered 503" },
          },
        ],
      );
    }),
);

it.effect("starts agy with every tool lazy where the server stalls on its tools/list", () =>
  Effect.gen(function* () {
    const stalled = fakeHttpClientLayer(() => new Promise<Response>(() => undefined));

    const listing = yield* eagerToolsOf(SERVER, Redacted.make(BEARER)).pipe(
      Effect.provide(stalled),
      Effect.forkChild,
    );

    // Note that the listing is bounded at ten seconds, past which agy's launch goes on.
    yield* TestClock.adjust("10 seconds");

    assert.deepEqual(yield* Fiber.join(listing), []);
  }),
);
