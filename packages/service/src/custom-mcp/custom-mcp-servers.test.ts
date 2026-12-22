import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { Database } from "@repo/database/core/query";
import {
  addCustomMcpServer as addServerRow,
  type CustomMcpOwner,
} from "@repo/database/models/custom-mcp-server-store";
import { parseKeyRing } from "@repo/database/models/provider-key-seal";
import { personalWorkspace } from "@repo/database/schemas/personal-workspace";
import { getTestDB, openAccount as openTestAccount, openWorkspace } from "@repo/database/testing";
import { HOSTED_SERVICE_PATH } from "@repo/features";
import {
  CUSTOM_MCP_ADD_FAILURE,
  CUSTOM_MCP_AUTH,
  CUSTOM_MCP_STATUS,
  customMcpServersAnswerSchema,
} from "@repo/features/custom-mcp-wire";
import { INTEGRATION_LANDING_STATUS } from "@repo/features/integration-wire";
import { fakeHttpClientLayer, noNetwork } from "@repo/wire/testing";
import { Effect, Layer, Logger, Option, Result, Schema } from "effect";
import { FetchHttpClient } from "effect/http";
import { SqlClient } from "effect/sql";
import { AGENT_CALLER } from "../agents/agent-tools.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { AGENT_KEY_RING } from "../testing/agent-credentials.js";
import { hostedAnswer } from "../testing/hosted-route.js";
import { customMcpProcedures } from "./custom-mcp-procedures.js";
import {
  addCustomMcpServer,
  CUSTOM_MCP_BEGIN_TO,
  customMcpBeginTarget,
  listCustomMcpServersAnswer,
  settleCustomMcpSignIn,
  signInCustomMcpServer,
} from "./custom-mcp-servers.js";
import { DRAFT_REFUSAL, runDraftMcpServer } from "./draft-tool.js";

const ring = Result.getOrThrow(parseKeyRing(AGENT_KEY_RING));

const procedures = customMcpProcedures({
  resolveUserId: (incoming) =>
    Effect.succeed(
      Option.fromNullishOr(incoming.headers.get("authorization")?.replace("Bearer ", "")),
    ),
});

const SERVER_URL = "https://93.184.215.14/mcp";

const KEY = "fixture-key";

const ORIGIN = "https://vespin.example.test";

const SERVICE = `${ORIGIN}/api/account/custom-mcp-servers`;

const openAccount = Effect.gen(function* () {
  const userId = yield* openTestAccount;

  return { organizationId: yield* openWorkspace(userId), userId };
});

const TOOLS = [
  { name: "search", inputSchema: { type: "object" } },
  { name: "fetch", inputSchema: { type: "object" } },
];

const WIDE_TOOLS = Array.from({ length: 92 }, (_, at) => ({
  name: `tool_${at}`,
  description: "d".repeat(6_500),
  inputSchema: { type: "object" },
}));

async function mcpAnswer(
  url: string,
  init: RequestInit,
  tools: readonly object[] = TOOLS,
): Promise<Response> {
  const server = new Server({ name: "fixture", version: "1.0.0" }, { capabilities: { tools: {} } });

  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: [...tools] }));
  const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
  await server.connect(transport);

  return transport.handleRequest(new Request(url, init));
}

const ISSUER = "https://93.184.215.15";

const GRANTED = "granted-access-token";

const oauthFetchWith =
  (authorizationEndpoint: string): typeof globalThis.fetch =>
  async (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : input);

    if (url.href === `https://93.184.215.14/.well-known/oauth-protected-resource/mcp`) {
      return Response.json({ resource: SERVER_URL, authorization_servers: [ISSUER] });
    }

    if (url.href === `${ISSUER}/.well-known/oauth-authorization-server`) {
      return Response.json({
        issuer: ISSUER,
        authorization_endpoint: authorizationEndpoint,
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
  Layer.succeed(FetchHttpClient.Fetch, oauthFetchWith(`${ISSUER}/authorize`)),
);

const keyedServerListing = (tools: readonly object[]) =>
  fakeHttpClientLayer(async (url, init) => {
    if (url !== SERVER_URL) return new Response("not found", { status: 404 });

    if (new Headers(init.headers).get("x-api-key") !== KEY) {
      return new Response("unauthorized", { status: 401 });
    }

    return mcpAnswer(url, init, tools);
  });

const keyedServer = keyedServerListing(TOOLS);

function memberCall(member: CustomMcpOwner) {
  return {
    caller: {
      kind: AGENT_CALLER.MEMBER,
      userId: member.userId,
      workspaceId: member.organizationId,
      clientId: "",
    },
  };
}

const namesAndStatuses = (member: CustomMcpOwner) =>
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
      const member = yield* openAccount;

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

  it.effect("keeps a server whose tools run past half a megabyte when listed", () =>
    Effect.gen(function* () {
      const member = yield* openAccount;

      const added = yield* addCustomMcpServer(ring, member, withKey("wide", KEY), SERVICE);

      assert.equal(added.added, true);
      assert.deepEqual(
        (yield* listCustomMcpServersAnswer(member)).servers.map(({ name, tools }) => ({
          name,
          tools,
        })),
        [{ name: "wide", tools: 92 }],
      );
    }).pipe(Effect.provide(keyedServerListing(WIDE_TOOLS))),
  );

  it.effect("sends nothing to an address that is not public", () =>
    Effect.gen(function* () {
      const member = yield* openAccount;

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
        const member = yield* openAccount;
        const stranger = yield* openAccount;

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

        assert.deepEqual(yield* customMcpBeginTarget(ring, firstState, undefined), {
          to: CUSTOM_MCP_BEGIN_TO.SIGN_IN,
        });
        assert.deepEqual(yield* customMcpBeginTarget(ring, firstState, stranger.userId), {
          to: CUSTOM_MCP_BEGIN_TO.LANDING,
          status: INTEGRATION_LANDING_STATUS.NOT_PERMITTED,
        });

        const authorization = yield* customMcpBeginTarget(ring, firstState, member.userId);

        const signIn = new URL(
          authorization.to === CUSTOM_MCP_BEGIN_TO.AUTHORIZATION ? authorization.url : "",
        );

        assert.equal(`${signIn.origin}${signIn.pathname}`, `${ISSUER}/authorize`);
        assert.equal(signIn.searchParams.get("client_id"), "registered-client");
        assert.equal(
          signIn.searchParams.get("redirect_uri"),
          `${ORIGIN}/api/account/custom-mcp-servers/connected`,
        );

        const callback = { state: firstState, code: "fixture-code", issuer: null, error: null };

        assert.equal(
          yield* settleCustomMcpSignIn(ring, { ...callback, browserAccount: stranger.userId }),
          INTEGRATION_LANDING_STATUS.NOT_PERMITTED,
        );
        assert.deepEqual(
          (yield* listCustomMcpServersAnswer(member)).servers.map(({ status, tools }) => ({
            status,
            tools,
          })),
          [{ status: CUSTOM_MCP_STATUS.SIGN_IN, tools: 0 }],
        );

        assert.deepEqual(yield* signInCustomMcpServer(ring, stranger, "tracker", SERVICE), {
          started: false,
          reason: CUSTOM_MCP_ADD_FAILURE.NO_SIGN_IN,
        });

        const again = yield* signInCustomMcpServer(ring, member, "tracker", SERVICE);
        const state = new URL(again.started ? again.signInUrl : "").searchParams.get("state");
        const own = { ...callback, state, browserAccount: member.userId };

        assert.equal(yield* settleCustomMcpSignIn(ring, own), INTEGRATION_LANDING_STATUS.CONNECTED);
        assert.equal(yield* settleCustomMcpSignIn(ring, own), INTEGRATION_LANDING_STATUS.EXPIRED);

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
  it.effect(
    "logs why a refused code did not connect, naming neither the code nor the state",
    () => {
      const logged: string[] = [];

      return Effect.gen(function* () {
        const member = yield* openAccount;

        const added = yield* addCustomMcpServer(
          ring,
          member,
          { name: "tracker", url: SERVER_URL, auth: CUSTOM_MCP_AUTH.OAUTH },
          SERVICE,
        );

        const state = new URL(added.added ? (added.signInUrl ?? "") : "").searchParams.get("state");
        const code = "refused-fixture-code";

        assert.equal(
          yield* settleCustomMcpSignIn(ring, {
            browserAccount: member.userId,
            state,
            code,
            issuer: null,
            error: null,
          }),
          INTEGRATION_LANDING_STATUS.NOT_COMPLETED,
        );

        const warning = logged.find((line) => line.includes("token-exchange"));
        assert.ok(warning?.includes("invalid_grant"));
        assert.ok(warning?.includes('"serverHost":"93.184.215.14"'));
        assert.ok(logged.every((line) => !line.includes(code) && !line.includes(state ?? "")));
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            oauthServer,
            Logger.layer([Logger.make(({ message }) => logged.push(JSON.stringify(message)))]),
          ),
        ),
      );
    },
  );

  it.effect("an agent's draft is kept once, at a public address alone", () =>
    Effect.gen(function* () {
      const member = yield* openAccount;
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
      const member = yield* openAccount;
      const other = yield* openAccount;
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

  it.effect("refuses an OAuth authorization endpoint that is not https", () =>
    Effect.gen(function* () {
      const member = yield* openAccount;

      const added = yield* addCustomMcpServer(
        ring,
        member,
        { name: "tracker", url: SERVER_URL, auth: CUSTOM_MCP_AUTH.OAUTH },
        SERVICE,
      );

      expect(added).toEqual({ added: false, reason: CUSTOM_MCP_ADD_FAILURE.NO_SIGN_IN });
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          FetchHttpClient.layer,
          Layer.succeed(FetchHttpClient.Fetch, oauthFetchWith("http://93.184.215.15/authorize")),
        ),
      ),
    ),
  );

  it.effect(
    "a list naming no workspace reads the member's home one, and naming another's is refused",
    () =>
      Effect.gen(function* () {
        const { organizationId: personal, userId } = yield* openAccount;
        const db = yield* Database;
        yield* db
          .insert(personalWorkspace)
          .values({ userId, organizationId: personal, createdAt: new Date(0) });
        const team = yield* openWorkspace(userId);
        const strangers = (yield* openAccount).organizationId;

        for (const [organizationId, name] of [
          [personal, "notes"],
          [team, "tracker"],
        ] as const) {
          yield* addServerRow({
            id: randomUUID(),
            organizationId,
            userId,
            name,
            url: SERVER_URL,
            auth: CUSTOM_MCP_AUTH.NONE,
            status: CUSTOM_MCP_STATUS.CONNECTED,
            sealed: undefined,
            tools: [],
            at: new Date(0),
          });
        }

        const listed = (query: string) =>
          Effect.gen(function* () {
            const services = Layer.mergeAll(
              Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
              Layer.succeed(Database, db),
            );

            const response = yield* hostedAnswer(
              { customMcpServers: procedures },
              services,
              new Request(
                new URL(`${HOSTED_SERVICE_PATH.ACCOUNT_CUSTOM_MCP_SERVERS}${query}`, ORIGIN),
                {
                  headers: { authorization: `Bearer ${userId}` },
                },
              ),
            );

            if (response.status !== HOSTED_HTTP_STATUS.OK) return { status: response.status };

            const answer = yield* Schema.decodeUnknownEffect(customMcpServersAnswerSchema)(
              yield* Effect.promise(() => response.json()),
            );

            return { status: response.status, names: answer.servers.map((each) => each.name) };
          }).pipe(Effect.orDie);

        const home = yield* listed("");
        const named = yield* listed(`?workspaceId=${personal}`);
        const refused = yield* listed(`?workspaceId=${strangers}`);

        assert.deepEqual(home, { status: HOSTED_HTTP_STATUS.OK, names: ["tracker"] });
        assert.deepEqual(named, { status: HOSTED_HTTP_STATUS.OK, names: ["notes"] });
        assert.deepEqual(refused, { status: HOSTED_HTTP_STATUS.NOT_FOUND });
      }),
  );
});
