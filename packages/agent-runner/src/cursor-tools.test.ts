import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import { Effect, Redacted } from "effect";
import { openCursorTools } from "./cursor-tools.js";
import { MCP_STARTUP, type McpServer } from "./mcp-servers.js";
import { MCP_SERVER, mcpToolName, RUNNER_ENV } from "./protocol.js";

const OURS_URL = "https://app.test/runner/mcp";

const INTEGRATION_URL = "https://app.test/runner/mcp/integration";

const PAGED_URL = "https://app.test/runner/mcp/paged";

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

function callAnswer(ask: string, id: number): Response {
  switch (ask) {
    case "answered":
      return Response.json({
        jsonrpc: "2.0",
        id,
        result: {
          content: [
            { type: "text", text: "Sent." },
            { type: "resource_link", uri: "https://app.test/a", name: "a" },
          ],
          structuredContent: { id: "m1" },
        },
      });
    case "refused":
      return Response.json({
        jsonrpc: "2.0",
        id,
        error: { code: -32602, message: "Unknown tool" },
      });
    default:
      return new Response(null, { status: 503 });
  }
}

const answering = fakeHttpClientLayer(async (url, init) => {
  if (init.method !== "POST") return new Response(null, { status: 405 });
  const body = JSON.parse(String(init.body));

  if (body.id === undefined) return new Response(null, { status: 202 });

  if (body.method === "tools/call") return callAnswer(body.params.arguments.ask, body.id);

  if (url === PAGED_URL && body.method === "tools/list") {
    const page = Number(body.params?.cursor ?? 1);

    return Response.json({
      jsonrpc: "2.0",
      id: body.id,
      result: {
        tools: [{ name: `page_${page}`, inputSchema: { type: "object" } }],
        ...(page < 3 ? { nextCursor: String(page + 1) } : undefined),
      },
    });
  }

  const result =
    body.method === "initialize"
      ? {
          protocolVersion: body.params.protocolVersion,
          capabilities: { tools: {} },
          serverInfo: { name: "team", version: "1" },
        }
      : {
          tools: [
            {
              name: url === OURS_URL ? "chat_send" : "pump",
              description: LONG,
              inputSchema: { type: "object" },
              outputSchema: { type: "object", required: ["sent"] },
            },
          ],
        };

  return Response.json({ jsonrpc: "2.0", id: body.id, result });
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

it.effect("answers Cursor's call with the server's result, or says why there is none", () =>
  Effect.gen(function* () {
    const tools = yield* openCursorTools([serverAt(MCP_SERVER, OURS_URL)], Redacted.make("bearer"));
    yield* tools.ready;
    const [tool] = Object.values(tools.current());

    const call = (ask: string) =>
      Effect.promise(async () => tool?.execute({ ask }, { toolCallId: ask }));

    assert.deepEqual(yield* call("answered"), {
      content: [
        { type: "text", text: "Sent." },
        {
          type: "text",
          text: JSON.stringify({ name: "a", uri: "https://app.test/a", type: "resource_link" }),
        },
      ],
      isError: false,
      structuredContent: { id: "m1" },
    });
    assert.deepEqual(yield* call("refused"), {
      content: [{ type: "text", text: "chat_send answered no result the runner could read" }],
      isError: true,
    });
    assert.deepEqual(yield* call("down"), {
      content: [{ type: "text", text: "chat_send could not be reached" }],
      isError: true,
    });
  }).pipe(Effect.scoped, Effect.provide(answering)),
);

it.effect("hands Cursor the tools of every page a server lists", () =>
  Effect.gen(function* () {
    const tools = yield* openCursorTools([serverAt("paged", PAGED_URL)], Redacted.make("bearer"));
    yield* tools.ready;

    assert.deepEqual(
      Object.keys(tools.current()),
      ["page_1", "page_2", "page_3"].map((name) => mcpToolName("paged", name)),
    );
  }).pipe(Effect.scoped, Effect.provide(answering)),
);
