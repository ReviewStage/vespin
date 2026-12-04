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
import {
  CUSTOM_MCP_ADD_FAILURE,
  CUSTOM_MCP_AUTH,
  CUSTOM_MCP_STATUS,
} from "@repo/features/custom-mcp-wire";
import { INTEGRATION_LANDING_STATUS } from "@repo/features/integration-wire";
import { EXPERIMENT } from "@repo/settings";
import { fakeHttpClientLayer, noNetwork } from "@repo/wire/testing";
import { Effect, Layer, Result } from "effect";
import { FetchHttpClient } from "effect/http";
import { AGENT_CALLER } from "../agents/agent-tools.js";
import { AGENT_KEY_RING } from "../testing/agent-credentials.js";
import {
  addCustomMcpServer,
  CUSTOM_MCP_BEGIN_TO,
  customMcpBeginTarget,
  listCustomMcpServersAnswer,
  settleCustomMcpSignIn,
  signInCustomMcpServer,
} from "./custom-mcp-servers.js";
import { DRAFT_REFUSAL, runDraftMcpServer } from "./draft-tool.js";

/**
 * A member's own MCP server is saved only once it answered with its tools:
 * a server that refuses the header saves nothing and says so, the
 * experiment off or an address no public host stands at sends nothing at
 * all, and a server that admits the header is saved with its tools. An
 * OAuth server is saved waiting on the member's sign-in, registered with
 * its authorization server, and connected with its tools once the code the
 * browser brings back is traded for a grant, once.
 *
 * Synthetic accounts and a fake server throughout.
 */

const ring = Result.getOrThrow(parseKeyRing(AGENT_KEY_RING));

/** A public address written as one, so nothing is looked up. */
const SERVER_URL = "https://93.184.215.14/mcp";

const KEY = "fixture-key";

const ORIGIN = "https://vespin.example.test";

/** The address the service was asked at. */
const SERVICE = `${ORIGIN}/api/account/custom-mcp-servers`;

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

/** The tools every fixture server lists. */
const TOOLS = [
  { name: "search", inputSchema: { type: "object" } },
  { name: "fetch", inputSchema: { type: "object" } },
];

/** The MCP SDK's own server listing `TOOLS`, answering the request. */
async function mcpAnswer(url: string, init: RequestInit): Promise<Response> {
  const server = new Server({ name: "fixture", version: "1.0.0" }, { capabilities: { tools: {} } });

  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: TOOLS }));
  const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
  await server.connect(transport);

  return transport.handleRequest(new Request(url, init));
}

/** The authorization server an OAuth fixture server names, written as a public address. */
const ISSUER = "https://93.184.215.15";

const GRANTED = "granted-access-token";

/**
 * An OAuth fixture: the server publishes its authorization server, which
 * registers a client, takes the fixture code at its token endpoint, and
 * issues `GRANTED`, the one bearer the server lists its tools to.
 */
const oauthFetch: typeof globalThis.fetch = async (input, init = {}) => {
  const url = new URL(input instanceof Request ? input.url : input);

  if (url.href === `https://93.184.215.14/.well-known/oauth-protected-resource/mcp`) {
    return Response.json({ resource: SERVER_URL, authorization_servers: [ISSUER] });
  }

  if (url.href === `${ISSUER}/.well-known/oauth-authorization-server`) {
    return Response.json({
      issuer: ISSUER,
      authorization_endpoint: `${ISSUER}/authorize`,
      token_endpoint: `${ISSUER}/token`,
      registration_endpoint: `${ISSUER}/register`,
      response_types_supported: ["code"],
      code_challenge_methods_supported: ["S256"],
    });
  }

  if (url.href === `${ISSUER}/register`) {
    return Response.json({ client_id: "registered-client", redirect_uris: [] }, { status: 201 });
  }

  if (url.href === `${ISSUER}/token`) {
    const form = new URLSearchParams(String(init.body));

    return form.get("code") === "fixture-code"
      ? Response.json({ access_token: GRANTED, token_type: "Bearer", refresh_token: "refresh" })
      : Response.json({ error: "invalid_grant" }, { status: 400 });
  }

  if (
    url.href === SERVER_URL &&
    new Headers(init.headers).get("authorization") === `Bearer ${GRANTED}`
  ) {
    return mcpAnswer(url.href, init);
  }

  if (url.href === SERVER_URL) return new Response("unauthorized", { status: 401 });

  return new Response("not found", { status: 404 });
};

const oauthServer = Layer.mergeAll(
  FetchHttpClient.layer,
  Layer.succeed(FetchHttpClient.Fetch, oauthFetch),
);

/** The member's server: the MCP SDK's own, admitting `x-api-key: KEY` alone and listing two tools; anything else answers 401. */
const keyedServer = fakeHttpClientLayer(async (url, init) => {
  if (url !== SERVER_URL) return new Response("not found", { status: 404 });

  if (new Headers(init.headers).get("x-api-key") !== KEY) {
    return new Response("unauthorized", { status: 401 });
  }

  return mcpAnswer(url, init);
});

/** A tool call made for the member, as their own agent's would be. */
function memberCall(member: string) {
  return { caller: { kind: AGENT_CALLER.MEMBER, userId: member, workspaceId: "", clientId: "" } };
}

/** The member's servers by name and where each stands. */
const namesAndStatuses = (member: string) =>
  Effect.map(listCustomMcpServersAnswer(member), ({ servers }) =>
    servers.map(({ name, status }) => ({ name, status })),
  );

function withKey(name: string, headerValue: string) {
  return {
    name,
    url: SERVER_URL,
    auth: CUSTOM_MCP_AUTH.HEADER,
    headerName: "X-API-Key",
    headerValue,
  } as const;
}

it.layer(getTestDB())("a member's own MCP server", (it) => {
  it.effect("is saved only once it lists its tools under the header it was given", () =>
    Effect.gen(function* () {
      const member = yield* openWithExperiment;

      assert.deepEqual(
        yield* addCustomMcpServer(ring, member, withKey("tracker", "wrong"), SERVICE),
        {
          added: false,
          reason: CUSTOM_MCP_ADD_FAILURE.REFUSED,
        },
      );
      assert.deepEqual(yield* listCustomMcpServersAnswer(member), { servers: [] });

      const added = yield* addCustomMcpServer(ring, member, withKey("tracker", KEY), SERVICE);

      assert.equal(added.added, true);
      assert.deepEqual(
        (yield* listCustomMcpServersAnswer(member)).servers.map(({ name, url, auth, tools }) => ({
          name,
          url,
          auth,
          tools,
        })),
        [{ name: "tracker", url: SERVER_URL, auth: CUSTOM_MCP_AUTH.HEADER, tools: 2 }],
      );
    }).pipe(Effect.provide(keyedServer)),
  );

  it.effect("sends nothing with the experiment off or to an address that is not public", () =>
    Effect.gen(function* () {
      const outside = yield* openAccount;
      const member = yield* openWithExperiment;

      assert.deepEqual(yield* addCustomMcpServer(ring, outside, withKey("tracker", KEY), SERVICE), {
        added: false,
        reason: CUSTOM_MCP_ADD_FAILURE.EXPERIMENT_OFF,
      });

      for (const url of ["https://10.0.0.7/mcp", "https://[::1]/mcp", "http://93.184.215.14/mcp"]) {
        assert.deepEqual(
          yield* addCustomMcpServer(
            ring,
            member,
            {
              name: "internal",
              url,
              auth: CUSTOM_MCP_AUTH.NONE,
            },
            SERVICE,
          ),
          { added: false, reason: CUSTOM_MCP_ADD_FAILURE.BLOCKED_ADDRESS },
        );
      }
    }).pipe(Effect.provide(noNetwork)),
  );

  it.effect(
    "connects an OAuth server once its own member's browser brings the code back, and no one else's",
    () =>
      Effect.gen(function* () {
        const member = yield* openWithExperiment;
        const stranger = yield* openWithExperiment;

        const added = yield* addCustomMcpServer(
          ring,
          member,
          { name: "tracker", url: SERVER_URL, auth: CUSTOM_MCP_AUTH.OAUTH },
          SERVICE,
        );

        const begun = new URL(added.added ? (added.signInUrl ?? "") : "");
        const firstState = begun.searchParams.get("state");
        assert.equal(
          `${begun.origin}${begun.pathname}`,
          `${ORIGIN}/api/account/custom-mcp-servers/begin`,
        );

        // The begin step sends a browser signed in to no one through the sign-in page, and another member's to a refusal.
        assert.deepEqual(yield* customMcpBeginTarget(ring, firstState, undefined), {
          to: CUSTOM_MCP_BEGIN_TO.SIGN_IN,
        });
        assert.deepEqual(yield* customMcpBeginTarget(ring, firstState, stranger), {
          to: CUSTOM_MCP_BEGIN_TO.LANDING,
          status: INTEGRATION_LANDING_STATUS.NOT_PERMITTED,
        });

        const authorization = yield* customMcpBeginTarget(ring, firstState, member);

        const signIn = new URL(
          authorization.to === CUSTOM_MCP_BEGIN_TO.AUTHORIZATION ? authorization.url : "",
        );

        assert.equal(`${signIn.origin}${signIn.pathname}`, `${ISSUER}/authorize`);
        assert.equal(signIn.searchParams.get("client_id"), "registered-client");
        assert.equal(
          signIn.searchParams.get("redirect_uri"),
          `${ORIGIN}/api/account/custom-mcp-servers/connected`,
        );

        // A forwarded authorization address brought back by another member's browser connects nothing, and ends that sign-in.
        const callback = { state: firstState, code: "fixture-code", issuer: null, error: null };

        assert.equal(
          yield* settleCustomMcpSignIn(ring, { ...callback, browserAccount: stranger }),
          INTEGRATION_LANDING_STATUS.NOT_PERMITTED,
        );
        assert.deepEqual(
          (yield* listCustomMcpServersAnswer(member)).servers.map(({ status, tools }) => ({
            status,
            tools,
          })),
          [{ status: CUSTOM_MCP_STATUS.SIGN_IN, tools: 0 }],
        );

        // Another member asking to sign in under the same name starts nothing on this member's server.
        assert.deepEqual(yield* signInCustomMcpServer(ring, stranger, "tracker", SERVICE), {
          started: false,
          reason: CUSTOM_MCP_ADD_FAILURE.NO_SIGN_IN,
        });

        const again = yield* signInCustomMcpServer(ring, member, "tracker", SERVICE);
        const state = new URL(again.started ? again.signInUrl : "").searchParams.get("state");
        const own = { ...callback, state, browserAccount: member };

        assert.equal(yield* settleCustomMcpSignIn(ring, own), INTEGRATION_LANDING_STATUS.CONNECTED);
        assert.equal(yield* settleCustomMcpSignIn(ring, own), INTEGRATION_LANDING_STATUS.EXPIRED);

        // A connected server's grant stands: no sign-in begins over it.
        assert.deepEqual(yield* signInCustomMcpServer(ring, member, "tracker", SERVICE), {
          started: false,
          reason: CUSTOM_MCP_ADD_FAILURE.NO_SIGN_IN,
        });
        assert.deepEqual(
          (yield* listCustomMcpServersAnswer(member)).servers.map(({ status, tools }) => ({
            status,
            tools,
          })),
          [{ status: CUSTOM_MCP_STATUS.CONNECTED, tools: 2 }],
        );
      }).pipe(Effect.provide(oauthServer)),
  );
  it.effect("an agent's draft is kept once, at a public address alone", () =>
    Effect.gen(function* () {
      const member = yield* openWithExperiment;
      const call = memberCall(member);

      const drafted = yield* runDraftMcpServer(call, { name: "tracker", url: SERVER_URL });
      const again = yield* runDraftMcpServer(call, { name: "tracker", url: SERVER_URL });

      const internal = yield* runDraftMcpServer(call, {
        name: "wiki",
        url: "https://10.0.0.7/mcp",
      });

      assert.equal(drafted.status, "accepted");
      assert.deepEqual(again, { status: "rejected", reason: DRAFT_REFUSAL.TAKEN });
      assert.deepEqual(internal, { status: "rejected", reason: DRAFT_REFUSAL.PRIVATE });
      assert.deepEqual(yield* namesAndStatuses(member), [
        { name: "tracker", status: CUSTOM_MCP_STATUS.DRAFT },
      ]);
    }).pipe(Effect.provide(noNetwork)),
  );

  it.effect("a member's add under a draft's name replaces their own draft and no one else's", () =>
    Effect.gen(function* () {
      const member = yield* openWithExperiment;
      const other = yield* openWithExperiment;
      yield* runDraftMcpServer(memberCall(member), { name: "tracker", url: SERVER_URL });
      yield* runDraftMcpServer(memberCall(other), { name: "tracker", url: SERVER_URL });

      const added = yield* addCustomMcpServer(ring, member, withKey("tracker", KEY), SERVICE);

      assert.equal(added.added, true);
      assert.deepEqual(yield* namesAndStatuses(member), [
        { name: "tracker", status: CUSTOM_MCP_STATUS.CONNECTED },
      ]);
      assert.deepEqual(yield* namesAndStatuses(other), [
        { name: "tracker", status: CUSTOM_MCP_STATUS.DRAFT },
      ]);
    }).pipe(Effect.provide(keyedServer)),
  );
});
