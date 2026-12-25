import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import { Duration, Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";
import {
  bearerCredential,
  failureWords,
  listMcpTools,
  MCP_DIALECT,
  MCP_TOOLS_FAILURE,
} from "./mcp-tools.js";

const URL = "https://mcp.example.test/mcp";
const TOKEN = "xoxp-account-bearer";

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
    const failure = yield* listMcpTools(URL, bearerCredential(TOKEN)).pipe(
      Effect.provide(refusingServer(400, -32600, `no access for ${TOKEN}`)),
      Effect.flip,
    );

    assert.equal(failure.reason, MCP_TOOLS_FAILURE.REJECTED);
    assert.equal(failure.serverMessage, undefined);
  }),
);

it.effect("a server message that echoes part of the bearer is dropped whole", () =>
  Effect.gen(function* () {
    const failure = yield* listMcpTools(URL, bearerCredential(TOKEN)).pipe(
      Effect.provide(refusingServer(400, -32600, `token ${TOKEN.slice(0, 14)}… is not allowed`)),
      Effect.flip,
    );

    assert.equal(failure.serverMessage, undefined);
  }),
);

const down = (status: number, headers: Record<string, string> = {}) =>
  fakeHttpClientLayer(() => new Response("down", { status, headers }));

const FAILED_CALLS = [
  {
    name: "a rate limit with Retry-After",
    server: down(429, { "retry-after": "30" }),
    words: "rate limited the call (HTTP 429); wait 30s before retrying",
  },
  {
    name: "a rate limit without Retry-After",
    server: down(429),
    words: "rate limited the call (HTTP 429); wait before retrying",
  },
  {
    name: "a rate limit answered as an RPC error",
    server: refusingServer(429, -32000, "slow down"),
    dialects: [MCP_DIALECT.SESSION],
    words: "rate limited the call (HTTP 429): slow down; wait before retrying",
  },
  { name: "a server error", server: down(502), words: "answered HTTP 502" },
  {
    name: "a server error with Retry-After",
    server: down(503, { "retry-after": "5" }),
    words: "answered HTTP 503; wait 5s before retrying",
  },
  {
    name: "a network error",
    server: fakeHttpClientLayer(() => {
      throw new Error("connection reset");
    }),
    words: "was unreachable",
  },
].flatMap(({ dialects = Object.values(MCP_DIALECT), ...failed }) =>
  dialects.map((dialect) => ({ ...failed, dialect })),
);

it.effect.each(FAILED_CALLS)("$name says so in a $dialect call", ({ server, dialect, words }) =>
  Effect.gen(function* () {
    const failure = yield* listMcpTools(URL, bearerCredential(TOKEN), dialect).pipe(
      Effect.provide(server),
      Effect.flip,
    );

    assert.equal(failureWords(failure), words);
  }),
);

it.effect("a server that never answers timed out rather than being unreachable", () =>
  Effect.gen(function* () {
    const calling = yield* listMcpTools(URL, bearerCredential(TOKEN)).pipe(
      Effect.provide(fakeHttpClientLayer(() => new Promise<Response>(() => undefined))),
      Effect.flip,
      Effect.forkChild,
    );

    yield* TestClock.adjust(Duration.seconds(10));
    const failure = yield* Fiber.join(calling);

    assert.equal(failure.reason, MCP_TOOLS_FAILURE.TIMED_OUT);
    assert.equal(failureWords(failure), "timed out");
  }),
);
