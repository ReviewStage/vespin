import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { Database } from "@repo/database/core/query";
import { parseKeyRing } from "@repo/database/models/provider-key-seal";
import { setWorkspaceExperiment } from "@repo/database/models/workspace-experiment-store";
import { user } from "@repo/database/schemas/auth";
import { getTestDB, openWorkspace } from "@repo/database/testing";
import { CUSTOM_MCP_ADD_FAILURE, CUSTOM_MCP_AUTH } from "@repo/features/custom-mcp-wire";
import { EXPERIMENT } from "@repo/settings";
import { fakeHttpClientLayer, noNetwork } from "@repo/wire/testing";
import { Effect, Result } from "effect";
import { AGENT_KEY_RING } from "../testing/agent-credentials.js";
import { addCustomMcpServer, listCustomMcpServersAnswer } from "./custom-mcp-servers.js";

/**
 * A member's own MCP server is saved only once it answered with its tools:
 * a server that refuses the header saves nothing and says so, the
 * experiment off or an address no public host stands at sends nothing at
 * all, and a server that admits the header is saved with its tools.
 *
 * Synthetic accounts and a fake server throughout.
 */

const ring = Result.getOrThrow(parseKeyRing(AGENT_KEY_RING));

/** A public address written as one, so nothing is looked up. */
const URL = "https://93.184.215.14/mcp";

const KEY = "fixture-key";

const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const id = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });

  return id;
});

const openWithExperiment = Effect.gen(function* () {
  const member = yield* openAccount;
  const organizationId = yield* openWorkspace(member);
  yield* setWorkspaceExperiment({
    organizationId,
    experiment: EXPERIMENT.CUSTOM_MCP_SERVERS,
    on: true,
    by: member,
  });

  return member;
});

/** The member's server: the MCP SDK's own, admitting `x-api-key: KEY` alone and listing two tools; anything else answers 401. */
const keyedServer = fakeHttpClientLayer(async (url, init) => {
  if (url !== URL) return new Response("not found", { status: 404 });

  if (new Headers(init.headers).get("x-api-key") !== KEY) {
    return new Response("unauthorized", { status: 401 });
  }

  const server = new Server({ name: "fixture", version: "1.0.0" }, { capabilities: { tools: {} } });

  server.setRequestHandler(ListToolsRequestSchema, () => ({
    tools: [
      { name: "search", inputSchema: { type: "object" } },
      { name: "fetch", inputSchema: { type: "object" } },
    ],
  }));
  const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
  await server.connect(transport);

  return transport.handleRequest(new Request(url, init));
});

function withKey(name: string, headerValue: string) {
  return {
    name,
    url: URL,
    auth: CUSTOM_MCP_AUTH.HEADER,
    headerName: "X-API-Key",
    headerValue,
  } as const;
}

it.layer(getTestDB())("a member's own MCP server", (it) => {
  it.effect("is saved only once it lists its tools under the header it was given", () =>
    Effect.gen(function* () {
      const member = yield* openWithExperiment;

      assert.deepEqual(yield* addCustomMcpServer(ring, member, withKey("tracker", "wrong")), {
        added: false,
        reason: CUSTOM_MCP_ADD_FAILURE.REFUSED,
      });
      assert.deepEqual(yield* listCustomMcpServersAnswer(member), { servers: [] });

      const added = yield* addCustomMcpServer(ring, member, withKey("tracker", KEY));

      assert.equal(added.added, true);
      assert.deepEqual(
        (yield* listCustomMcpServersAnswer(member)).servers.map(({ name, url, auth, tools }) => ({
          name,
          url,
          auth,
          tools,
        })),
        [{ name: "tracker", url: URL, auth: CUSTOM_MCP_AUTH.HEADER, tools: 2 }],
      );
    }).pipe(Effect.provide(keyedServer)),
  );

  it.effect("sends nothing with the experiment off or to an address that is not public", () =>
    Effect.gen(function* () {
      const outside = yield* openAccount;
      const member = yield* openWithExperiment;

      assert.deepEqual(yield* addCustomMcpServer(ring, outside, withKey("tracker", KEY)), {
        added: false,
        reason: CUSTOM_MCP_ADD_FAILURE.EXPERIMENT_OFF,
      });

      for (const url of ["https://10.0.0.7/mcp", "https://[::1]/mcp", "http://93.184.215.14/mcp"]) {
        assert.deepEqual(
          yield* addCustomMcpServer(ring, member, {
            name: "internal",
            url,
            auth: CUSTOM_MCP_AUTH.NONE,
          }),
          { added: false, reason: CUSTOM_MCP_ADD_FAILURE.BLOCKED_ADDRESS },
        );
      }
    }).pipe(Effect.provide(noNetwork)),
  );
});
