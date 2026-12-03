import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { it } from "@effect/vitest";
import { Effect, Fiber, Redacted } from "effect";
import { TestClock } from "effect/testing";
import { eagerToolsOf, runAgyMcpRelay } from "./agy-mcp.js";

/**
 * The stdio relay agy runs for each of our MCP servers: what agy writes goes
 * to the server under the runner's bearer through the MCP SDK's transports,
 * and what the server answers comes back to agy as a line. Synthetic bearer
 * and server.
 */

const SERVER = "https://app.test/api/agents/mcp";

const BEARER = "relay-bearer-for-tests";

/** Our MCP endpoint as the relay reaches it: a notification taken, a call refused, anything else answered. */
function fakeServer(authorizations: (string | null)[]) {
  return async (_url: string | URL, init?: RequestInit): Promise<Response> => {
    if (init?.method !== "POST") return new Response(null, { status: 405 });
    authorizations.push(new Headers(init.headers).get("authorization"));
    const asked = JSON.parse(String(init.body));

    if (asked.id === undefined) return new Response(null, { status: 202 });

    if (asked.method === "tools/call") return new Response(null, { status: 503 });

    return Response.json({ jsonrpc: "2.0", id: asked.id, result: { tools: [] } });
  };
}

it.effect(
  "passes each line agy writes to the server under the bearer, answering a request with the server's answer and a refused one with an error",
  () =>
    Effect.gen(function* () {
      const authorizations: (string | null)[] = [];
      const stdin = new PassThrough();
      const stdout = new PassThrough();
      const written: string[] = [];

      // Note that both requests are answered, the notification not, so two lines are all agy is owed.
      const answered = new Promise<void>((done) => {
        stdout.on("data", (chunk) => {
          written.push(...String(chunk).split("\n").filter(Boolean));

          if (written.length >= 2) done();
        });
      });

      const relay = yield* runAgyMcpRelay(
        SERVER,
        Redacted.make(BEARER),
        { stdin, stdout },
        fakeServer(authorizations),
      ).pipe(Effect.forkChild);

      stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" })}\n`);
      stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
      stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call" })}\n`);
      yield* Effect.promise(() => answered);
      stdin.end();
      yield* Fiber.join(relay);

      assert.deepEqual(authorizations, [
        `Bearer ${BEARER}`,
        `Bearer ${BEARER}`,
        `Bearer ${BEARER}`,
      ]);

      const answers = written
        .map((line) => JSON.parse(line))
        .sort((one, other) => one.id - other.id);

      assert.deepEqual(answers, [
        { jsonrpc: "2.0", id: 1, result: { tools: [] } },
        {
          jsonrpc: "2.0",
          id: 2,
          error: { code: -32603, message: "The service refused this request (503)" },
        },
      ]);
    }),
);

it.effect("starts agy with every tool lazy where the server stalls on its tools/list", () =>
  Effect.gen(function* () {
    const stalled = () => new Promise<Response>(() => undefined);

    const listing = yield* eagerToolsOf(SERVER, Redacted.make(BEARER), stalled).pipe(
      Effect.forkChild,
    );

    // Note that the listing is bounded at ten seconds, past which agy's launch goes on.
    yield* TestClock.adjust("10 seconds");

    assert.deepEqual(yield* Fiber.join(listing), []);
  }),
);
