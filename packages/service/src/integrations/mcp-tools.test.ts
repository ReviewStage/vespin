import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import { Effect } from "effect";
import { bearerCredential, listMcpTools, MCP_TOOLS_FAILURE } from "./mcp-tools.js";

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
