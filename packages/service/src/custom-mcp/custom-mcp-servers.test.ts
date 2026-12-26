import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { Database } from "@repo/database/core/query";
import { type MemberDatabase, memberDb } from "@repo/database/core/scoped-db";
import { parseKeyRing } from "@repo/database/models/provider-key-seal";
import { user } from "@repo/database/schemas/auth";
import { getTestDB } from "@repo/database/testing";
import {
  CUSTOM_MCP_ADD_FAILURE,
  CUSTOM_MCP_AUTH,
  CUSTOM_MCP_STATUS,
} from "@repo/features/custom-mcp-wire";
import { INTEGRATION_LANDING_STATUS } from "@repo/features/integration-wire";
import { fakeHttpClientLayer, noNetwork } from "@repo/wire/testing";
import { Effect, Layer, Logger, Result } from "effect";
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
  updateCustomMcpServer,
} from "./custom-mcp-servers.js";
import { DRAFT_REFUSAL, runDraftMcpServer } from "./draft-tool.js";

const ring = Result.getOrThrow(parseKeyRing(AGENT_KEY_RING));

const SERVER_URL = "https://93.184.215.14/mcp";

const KEY = "fixture-key";

const ORIGIN = "https://vespin.example.test";

const SERVICE = `${ORIGIN}/api/account/custom-mcp-servers`;

const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const id = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });

  return id;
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

function memberCall(member: string) {
  return { caller: { kind: AGENT_CALLER.MEMBER, userId: member, workspaceId: "", clientId: "" } };
}

const namesAndStatuses = (db: MemberDatabase) =>
  Effect.map(listCustomMcpServersAnswer(ring, db), ({ servers }) =>
    servers.map(({ name, status }) => ({ name, status })),
  );

const MOVED_URL = "https://93.184.215.14/v2/mcp";

const ROTATED = "rotated-key";

const ROTATED_URL = "https://93.184.215.14/v3/mcp";

const KEYS_TAKEN: ReadonlyMap<string, readonly string[]> = new Map([
  [SERVER_URL, [KEY]],
  [MOVED_URL, [KEY, ROTATED]],
  [ROTATED_URL, [ROTATED]],
]);

const movingServer = fakeHttpClientLayer(async (url, init) => {
  const key = new Headers(init.headers).get("x-api-key") ?? "";

  return KEYS_TAKEN.get(url)?.includes(key)
    ? mcpAnswer(url, init, url === MOVED_URL ? TOOLS.slice(0, 1) : TOOLS)
    : new Response("unauthorized", { status: 401 });
});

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
      const db = yield* memberDb(member);

      assert.deepEqual(yield* addCustomMcpServer(ring, db, withKey("tracker", "wrong"), SERVICE), {
        added: false,
        reason: CUSTOM_MCP_ADD_FAILURE.REFUSED,
      });
      assert.deepEqual(yield* listCustomMcpServersAnswer(ring, db), { servers: [] });

      const added = yield* addCustomMcpServer(ring, db, withKey("tracker", KEY), SERVICE);

      assert.equal(added.added, true);
      assert.deepEqual(
        (yield* listCustomMcpServersAnswer(ring, db)).servers.map(({ name, url, auth, tools }) => ({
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
      const db = yield* memberDb(member);

      const added = yield* addCustomMcpServer(ring, db, withKey("wide", KEY), SERVICE);

      assert.equal(added.added, true);
      assert.deepEqual(
        (yield* listCustomMcpServersAnswer(ring, db)).servers.map(({ name, tools }) => ({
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
      const db = yield* memberDb(member);

      for (const url of ["https://10.0.0.7/mcp", "https://[::1]/mcp", "http://93.184.215.14/mcp"]) {
        assert.deepEqual(
          yield* addCustomMcpServer(
            ring,
            db,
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
        const db = yield* memberDb(member);
        const stranger = yield* openAccount;

        const added = yield* addCustomMcpServer(
          ring,
          db,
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

        const callback = { state: firstState, code: "fixture-code", issuer: null, error: null };

        assert.equal(
          yield* settleCustomMcpSignIn(ring, { ...callback, browserAccount: stranger }),
          INTEGRATION_LANDING_STATUS.NOT_PERMITTED,
        );
        assert.deepEqual(
          (yield* listCustomMcpServersAnswer(ring, db)).servers.map(({ status, tools }) => ({
            status,
            tools,
          })),
          [{ status: CUSTOM_MCP_STATUS.SIGN_IN, tools: 0 }],
        );

        assert.deepEqual(
          yield* signInCustomMcpServer(ring, yield* memberDb(stranger), "tracker", SERVICE),
          {
            started: false,
            reason: CUSTOM_MCP_ADD_FAILURE.NO_SIGN_IN,
          },
        );

        const again = yield* signInCustomMcpServer(ring, db, "tracker", SERVICE);
        const state = new URL(again.started ? again.signInUrl : "").searchParams.get("state");
        const own = { ...callback, state, browserAccount: member };

        assert.equal(yield* settleCustomMcpSignIn(ring, own), INTEGRATION_LANDING_STATUS.CONNECTED);
        assert.equal(yield* settleCustomMcpSignIn(ring, own), INTEGRATION_LANDING_STATUS.EXPIRED);

        assert.deepEqual(yield* signInCustomMcpServer(ring, db, "tracker", SERVICE), {
          started: false,
          reason: CUSTOM_MCP_ADD_FAILURE.NO_SIGN_IN,
        });
        assert.deepEqual(
          (yield* listCustomMcpServersAnswer(ring, db)).servers.map(({ status, tools }) => ({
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
        const db = yield* memberDb(member);

        const added = yield* addCustomMcpServer(
          ring,
          db,
          { name: "tracker", url: SERVER_URL, auth: CUSTOM_MCP_AUTH.OAUTH },
          SERVICE,
        );

        const state = new URL(added.added ? (added.signInUrl ?? "") : "").searchParams.get("state");
        const code = "refused-fixture-code";

        assert.equal(
          yield* settleCustomMcpSignIn(ring, {
            browserAccount: member,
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
      const db = yield* memberDb(member);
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
      assert.deepEqual(yield* namesAndStatuses(db), [
        { name: "tracker", status: CUSTOM_MCP_STATUS.DRAFT },
      ]);
    }).pipe(Effect.provide(noNetwork)),
  );

  it.effect("a member's add under a draft's name replaces their own draft and no one else's", () =>
    Effect.gen(function* () {
      const member = yield* openAccount;
      const db = yield* memberDb(member);
      const other = yield* openAccount;
      yield* runDraftMcpServer(memberCall(member), { name: "tracker", url: SERVER_URL });
      yield* runDraftMcpServer(memberCall(other), { name: "tracker", url: SERVER_URL });

      const added = yield* addCustomMcpServer(ring, db, withKey("tracker", KEY), SERVICE);

      assert.equal(added.added, true);
      assert.deepEqual(yield* namesAndStatuses(db), [
        { name: "tracker", status: CUSTOM_MCP_STATUS.CONNECTED },
      ]);
      assert.deepEqual(yield* namesAndStatuses(yield* memberDb(other)), [
        { name: "tracker", status: CUSTOM_MCP_STATUS.DRAFT },
      ]);
    }).pipe(Effect.provide(keyedServer)),
  );

  it.effect("refuses an OAuth authorization endpoint that is not https", () =>
    Effect.gen(function* () {
      const member = yield* openAccount;
      const db = yield* memberDb(member);

      const added = yield* addCustomMcpServer(
        ring,
        db,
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
    "an edit keeps a header value left blank, takes a new one, and never answers either",
    () =>
      Effect.gen(function* () {
        const member = yield* openAccount;
        const db = yield* memberDb(member);
        yield* addCustomMcpServer(ring, db, withKey("tracker", KEY), SERVICE);

        const edit = {
          server: "tracker",
          name: "tracker",
          url: MOVED_URL,
          auth: CUSTOM_MCP_AUTH.HEADER,
          headerName: "X-API-Key",
        } as const;

        const moved = yield* updateCustomMcpServer(ring, db, edit, SERVICE);

        expect(moved).toMatchObject({
          updated: true,
          servers: [{ url: MOVED_URL, tools: 1, headerName: "x-api-key" }],
        });

        const refused = yield* updateCustomMcpServer(
          ring,
          db,
          { ...edit, headerValue: "wrong" },
          SERVICE,
        );

        expect(refused).toEqual({ updated: false, reason: CUSTOM_MCP_ADD_FAILURE.REFUSED });

        const back = yield* updateCustomMcpServer(ring, db, { ...edit, url: SERVER_URL }, SERVICE);

        expect(back).toMatchObject({ updated: true, servers: [{ url: SERVER_URL, tools: 2 }] });

        const rotated = yield* updateCustomMcpServer(
          ring,
          db,
          { ...edit, headerValue: ROTATED },
          SERVICE,
        );

        const kept = yield* updateCustomMcpServer(ring, db, { ...edit, url: ROTATED_URL }, SERVICE);

        expect(kept).toMatchObject({ updated: true, servers: [{ url: ROTATED_URL, tools: 2 }] });
        expect(JSON.stringify([moved, rotated, kept])).not.toMatch(
          new RegExp(`${KEY}|${ROTATED}`, "u"),
        );
      }).pipe(Effect.provide(movingServer)),
  );

  it.effect("an edit moves a server to no name its member already holds", () =>
    Effect.gen(function* () {
      const member = yield* openAccount;
      const db = yield* memberDb(member);
      yield* addCustomMcpServer(ring, db, withKey("tracker", KEY), SERVICE);
      yield* addCustomMcpServer(ring, db, withKey("docs", KEY), SERVICE);

      const edit = { server: "docs", name: "tracker" };

      expect(yield* updateCustomMcpServer(ring, db, edit, SERVICE)).toEqual({
        updated: false,
        reason: CUSTOM_MCP_ADD_FAILURE.NAME_TAKEN,
      });

      const renamed = yield* updateCustomMcpServer(ring, db, { ...edit, name: "wiki" }, SERVICE);

      expect(renamed).toMatchObject({
        updated: true,
        servers: [
          { name: "tracker", tools: 2 },
          { name: "wiki", tools: 2 },
        ],
      });
    }).pipe(Effect.provide(keyedServer)),
  );

  it.effect("no member edits another's server", () =>
    Effect.gen(function* () {
      const member = yield* openAccount;
      const db = yield* memberDb(member);
      const stranger = yield* openAccount;
      yield* addCustomMcpServer(ring, db, withKey("tracker", KEY), SERVICE);
      const before = yield* listCustomMcpServersAnswer(ring, db);

      expect(
        yield* updateCustomMcpServer(
          ring,
          yield* memberDb(stranger),
          { server: "tracker", name: "taken", url: SERVER_URL, auth: CUSTOM_MCP_AUTH.NONE },
          SERVICE,
        ),
      ).toEqual({ updated: false, reason: CUSTOM_MCP_ADD_FAILURE.GONE });
      expect(yield* listCustomMcpServersAnswer(ring, db)).toEqual(before);
    }).pipe(Effect.provide(keyedServer)),
  );

  it.effect(
    "an OAuth server stays signed in through a rename and signs in again on a new client",
    () =>
      Effect.gen(function* () {
        const member = yield* openAccount;
        const db = yield* memberDb(member);
        const client = { id: "own-client", secret: "own-secret" };

        const added = yield* addCustomMcpServer(
          ring,
          db,
          { name: "wiki", url: SERVER_URL, auth: CUSTOM_MCP_AUTH.OAUTH, client },
          SERVICE,
        );

        const state = new URL(added.added ? (added.signInUrl ?? "") : "").searchParams.get("state");

        yield* settleCustomMcpSignIn(ring, {
          browserAccount: member,
          state,
          code: "fixture-code",
          issuer: null,
          error: null,
        });

        const renamed = yield* updateCustomMcpServer(
          ring,
          db,
          { server: "wiki", name: "tracker" },
          SERVICE,
        );

        expect(renamed).toMatchObject({
          updated: true,
          servers: [
            {
              name: "tracker",
              status: CUSTOM_MCP_STATUS.CONNECTED,
              tools: 2,
              client: { id: client.id, secretSaved: true },
            },
          ],
        });
        expect(renamed).not.toHaveProperty("signInUrl");
        expect(JSON.stringify(renamed)).not.toContain(client.secret);

        const reclient = yield* updateCustomMcpServer(
          ring,
          db,
          {
            server: "tracker",
            name: "tracker",
            url: SERVER_URL,
            auth: CUSTOM_MCP_AUTH.OAUTH,
            client: { id: "other-client" },
          },
          SERVICE,
        );

        expect(reclient).toMatchObject({
          updated: true,
          signInUrl: expect.stringContaining("/begin?state="),
          servers: [
            {
              status: CUSTOM_MCP_STATUS.SIGN_IN,
              tools: 0,
              client: { id: "other-client", secretSaved: false },
            },
          ],
        });
      }).pipe(Effect.provide(oauthServer)),
  );

  it.effect("an edit sends a saved header value to no other origin", () => {
    const sent: string[] = [];

    return Effect.gen(function* () {
      const member = yield* openAccount;
      const db = yield* memberDb(member);
      yield* addCustomMcpServer(ring, db, withKey("tracker", KEY), SERVICE);
      sent.length = 0;

      const edit = {
        server: "tracker",
        name: "tracker",
        auth: CUSTOM_MCP_AUTH.HEADER,
        headerName: "X-API-Key",
      } as const;

      for (const url of ["https://93.184.215.16/mcp", "https://93.184.215.14:8443/mcp"]) {
        expect(yield* updateCustomMcpServer(ring, db, { ...edit, url }, SERVICE)).toEqual({
          updated: false,
          reason: CUSTOM_MCP_ADD_FAILURE.REFUSED,
        });
      }

      expect(sent).toEqual([]);
    }).pipe(
      Effect.provide(
        fakeHttpClientLayer(async (url, init) => {
          sent.push(url);

          return mcpAnswer(url, init);
        }),
      ),
    );
  });

  it.effect("an edit keeps a saved client secret for no other origin", () =>
    Effect.gen(function* () {
      const member = yield* openAccount;
      const db = yield* memberDb(member);
      const client = { id: "own-client", secret: "own-secret" };
      const oauth = { name: "tracker", auth: CUSTOM_MCP_AUTH.OAUTH } as const;

      yield* addCustomMcpServer(ring, db, { ...oauth, url: SERVER_URL, client }, SERVICE);

      const edit = { ...oauth, server: "tracker", client: { id: client.id } };

      expect(
        yield* updateCustomMcpServer(ring, db, { ...edit, url: SERVER_URL }, SERVICE),
      ).toMatchObject({ servers: [{ client: { id: client.id, secretSaved: true } }] });
      expect(
        yield* updateCustomMcpServer(ring, db, { ...edit, url: `${ISSUER}/mcp` }, SERVICE),
      ).toMatchObject({
        servers: [{ url: `${ISSUER}/mcp`, client: { id: client.id, secretSaved: false } }],
      });
    }).pipe(Effect.provide(oauthServer)),
  );
});
