import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import type { WireRecord } from "@repo/wire";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import { Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";
import { callMcpTool, listMcpTools, MCP_TOOLS_FAILURE } from "./mcp-tools.js";

/**
 * What the tools read keeps of a provider's MCP server's refusal: never a
 * message that could carry the account's bearer.
 */

const URL = "https://mcp.example.test/mcp";
const TOKEN = "xoxp-account-bearer";

/** A server that answers every request with `status` and a JSON-RPC error of `code` and `message`. */
function refusingServer(status: number, code: number, message: string) {
  return fakeHttpClientLayer(
    () =>
      new Response(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code, message } }), {
        status,
        headers: { "content-type": "application/json" },
      }),
  );
}

it.effect("a server message that carries the bearer is dropped whole", () =>
  Effect.gen(function* () {
    const failure = yield* listMcpTools(URL, TOKEN).pipe(
      Effect.provide(refusingServer(400, -32600, `no access for ${TOKEN}`)),
      Effect.flip,
    );

    assert.equal(failure.reason, MCP_TOOLS_FAILURE.REJECTED);
    assert.equal(failure.serverMessage, undefined);
  }),
);

it.effect("a server message that echoes part of the bearer is dropped whole", () =>
  Effect.gen(function* () {
    const failure = yield* listMcpTools(URL, TOKEN).pipe(
      Effect.provide(refusingServer(400, -32600, `token ${TOKEN.slice(0, 14)}… is not allowed`)),
      Effect.flip,
    );

    assert.equal(failure.serverMessage, undefined);
  }),
);

/**
 * A server that answers MCP's handshake, lists one tool `read`, and refuses
 * its first `refusals` `tools/call`s with 429 and `retryAfter`, as GitHub's MCP server
 * does to one account's burst of parallel calls.
 */
function rateLimitingServer(retryAfter: string, refusals: number) {
  let calls = 0;

  const answer = (id: number, result: WireRecord) =>
    new Response(JSON.stringify({ jsonrpc: "2.0", id, result }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });

  return fakeHttpClientLayer((_url, init) => {
    if (init.method !== "POST") return new Response(null, { status: 204 });
    const { id, method }: { id: number; method: string } = JSON.parse(String(init.body));

    switch (method) {
      case "initialize":
        return answer(id, { protocolVersion: "2025-06-18", capabilities: {} });
      case "tools/list":
        return answer(id, { tools: [{ name: "read" }] });
      case "tools/call":
        calls += 1;

        return calls <= refusals
          ? new Response("rate limit exceeded", {
              status: 429,
              headers: { "retry-after": retryAfter },
            })
          : answer(id, { content: [{ type: "text", text: "read" }] });
      default:
        return new Response(null, { status: 202 });
    }
  });
}

it.effect("a call the server refuses with 429 is sent again after its Retry-After", () =>
  Effect.gen(function* () {
    const call = yield* callMcpTool(URL, TOKEN, "read", {}).pipe(
      Effect.provide(rateLimitingServer("2", 1)),
      Effect.forkChild,
    );

    yield* TestClock.adjust("10 seconds");
    const answered = yield* Fiber.join(call);

    assert.equal(answered.called, true);
  }),
);

it.effect("a 429 asking a longer wait than is kept to fails as rate-limited, naming its wait", () =>
  Effect.gen(function* () {
    const failure = yield* callMcpTool(URL, TOKEN, "read", {}).pipe(
      Effect.provide(rateLimitingServer("90", Number.POSITIVE_INFINITY)),
      Effect.flip,
    );

    assert.equal(failure.reason, MCP_TOOLS_FAILURE.RATE_LIMITED);
    assert.equal(failure.retryAfterSeconds, 90);
  }),
);
