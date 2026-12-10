import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import { Effect, Redacted } from "effect";
import { openCursorTools } from "./cursor-tools.js";
import { MCP_STARTUP, type McpServer } from "./mcp-servers.js";
import { MCP_SERVER, RUNNER_ENV } from "./protocol.js";

const OURS_URL = "https://app.test/runner/mcp";

const INTEGRATION_URL = "https://app.test/runner/mcp/integration";

const LONG = "d".repeat(6_500);

function serverAt(name: string, url: string): McpServer {
  return {
    name,
    url,
    bearerVariable: RUNNER_ENV.BEARER,
    toolTimeoutSeconds: 30,
    startup: MCP_STARTUP.REQUIRED,
  };
}

const answering = fakeHttpClientLayer(async (url, init) => {
  const body = JSON.parse(String(init.body));

  const result =
    body.method === "initialize"
      ? { protocolVersion: "2025-06-18", capabilities: {} }
      : { tools: [{ name: url === OURS_URL ? "chat_send" : "pump", description: LONG }] };

  return new Response(JSON.stringify({ jsonrpc: "2.0", id: body.id, result }));
});

it.effect("hands Cursor an integration's tools with clipped descriptions, and its own whole", () =>
  Effect.gen(function* () {
    const tools = yield* openCursorTools(
      [serverAt(MCP_SERVER, OURS_URL), serverAt("pumpgtm", INTEGRATION_URL)],
      Redacted.make("bearer"),
    );

    yield* tools.ready;
    const handed = Object.values(tools.current()).map((tool) => tool.description?.length ?? 0);

    assert.deepEqual(
      handed.map((length) => length >= LONG.length),
      [true, false],
    );
    assert.ok(handed.every((length) => length > 0));
  }).pipe(Effect.scoped, Effect.provide(answering)),
);
