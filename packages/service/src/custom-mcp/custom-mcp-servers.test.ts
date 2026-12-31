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
  listCustomMcpServers as listServerRows,
} from "@repo/database/models/custom-mcp-server-store";
import { parseKeyRing } from "@repo/database/models/provider-key-seal";
import { personalWorkspace } from "@repo/database/schemas/personal-workspace";
import { getTestDB, openAccount as openTestAccount, openWorkspace } from "@repo/database/testing";
import {
  CUSTOM_MCP_ADD_FAILURE,
  CUSTOM_MCP_AUTH,
  CUSTOM_MCP_STATUS,
  customMcpServersAnswerSchema,
} from "@repo/features/custom-mcp-wire";
import { INBOX_ASK, INBOX_STATUS, SETUP_CARD } from "@repo/features/inbox-wire";
import { INTEGRATION_LANDING_STATUS } from "@repo/features/integration-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { SETTINGS_PAGE } from "@repo/settings";
import type { WireBoundaryInput } from "@repo/wire";
import { fakeHttpClientLayer, noNetwork } from "@repo/wire/testing";
import { Context, Effect, Layer, Logger, Option, Result, Schema } from "effect";
import { FetchHttpClient, HttpRouter } from "effect/http";
import { SqlClient } from "effect/sql";
import { AGENT_CALLER } from "../agents/agent-tools.js";
import { HostedEnvironment } from "../environment.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import type { WebServices } from "../runtime.js";
import { AGENT_KEY_RING } from "../testing/agent-credentials.js";
import { openInbox } from "../testing/agents-app-support.js";
import { hostedFetchAsClient } from "../testing/hosted-client.js";
import { noHostedEnvironment } from "../testing/hosted-environment.js";
import { hostedAnswer } from "../testing/hosted-route.js";
import { customMcpApp, customMcpClientMetadataApp } from "./custom-mcp-app.js";
import { ClientMetadataOrigins } from "./custom-mcp-oauth.js";
import { customMcpProcedures } from "./custom-mcp-procedures.js";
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
import { MemberServerFetch } from "./public-fetch.js";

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

const CLIENT_METADATA_URL = `${SERVICE}/client-metadata`;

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

interface ClientRegistration {
  readonly registration_endpoint?: string;
  readonly client_id_metadata_document_supported?: boolean;
}

const DYNAMIC_REGISTRATION: ClientRegistration = { registration_endpoint: `${ISSUER}/register` };

const METADATA_DOCUMENT: ClientRegistration = { client_id_metadata_document_supported: true };

const oauthFetchWith =
  (
    authorizationEndpoint: string,
    registration: ClientRegistration = DYNAMIC_REGISTRATION,
  ): typeof globalThis.fetch =>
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
        ...registration,
        response_types_supported: ["code"],
        code_challenge_methods_supported: ["S256"],
      });
    }

    if (url.href === `${ISSUER}/register` && registration === DYNAMIC_REGISTRATION) {
      return Response.json({ client_id: "registered-client", redirect_uris: [] }, { status: 201 });
    }

    if (url.href === `${ISSUER}/token`) {
      const form = new URLSearchParams(String(init.body));

      const known =
        registration === DYNAMIC_REGISTRATION || form.get("client_id") === CLIENT_METADATA_URL;

      return known && form.get("code") === "fixture-code"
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

const LOCAL_ORIGINS = ["http://localhost:5173", "https://localhost:5173"];

const ownOrigins = Layer.succeed(ClientMetadataOrigins, new Set([ORIGIN, ...LOCAL_ORIGINS]));

const metadataDocumentServer = Layer.mergeAll(
  ownOrigins,
  FetchHttpClient.layer,
  Layer.succeed(FetchHttpClient.Fetch, oauthFetchWith(`${ISSUER}/authorize`, METADATA_DOCUMENT)),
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

function memberCall({ userId, organizationId }: CustomMcpOwner) {
  return {
    caller: { kind: AGENT_CALLER.MEMBER, userId, workspaceId: organizationId, clientId: "" },
  };
}

const namesAndStatuses = (member: CustomMcpOwner) =>
  Effect.map(listCustomMcpServersAnswer(ring, member), ({ servers }) =>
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

const memberServerFetch: typeof globalThis.fetch = (input, init = {}) => {
  const url = input instanceof Request ? input.url : String(input);

  return url === SERVER_URL && new Headers(init.headers).get("x-api-key") === KEY
    ? mcpAnswer(url, init)
    : oauthFetchWith(`${ISSUER}/authorize`)(input, init);
};

const setupCardsOpened = Effect.gen(function* () {
  const { owner, task, post, read, run } = yield* openInbox();

  const cardPosted = (key: string, name?: string, url = SERVER_URL) =>
    Effect.map(
      post({
        key,
        title: "Add an MCP server",
        body: "Add the server.",
        ask: {
          type: INBOX_ASK.SETUP,
          card: SETUP_CARD.HAND_OFF,
          key: SETTINGS_PAGE.CONNECTED_ACCOUNTS,
          title: "Add an MCP server",
          ...(name === undefined ? undefined : { subject: name, proposal: { name, url } }),
        },
        needsReply: false,
      }),
      (asked) => Result.getOrThrow(asked).id,
    );

  const cards = {
    tracker: yield* cardPosted("add-tracker", "tracker"),
    docs: yield* cardPosted("add-docs", "docs", MOVED_URL),
    unnamed: yield* cardPosted("add-any"),
  };

  const openCards = Effect.map(read(), ({ items }) =>
    Object.entries(cards)
      .filter(([, id]) => items.find((each) => each.id === id)?.status === INBOX_STATUS.OPEN)
      .map(([card]) => card),
  );

  const services = (yield* run(Effect.context<WebServices>())).pipe(
    Context.add(HostedEnvironment, {
      ...noHostedEnvironment,
      providerKeyEncryptionKeys: AGENT_KEY_RING,
    }),
    Context.add(MemberServerFetch, memberServerFetch),
  );

  const pages = HttpRouter.toWebHandler(
    customMcpApp({ resolveSessionUserId: () => Effect.succeedSome(owner) }).pipe(
      HttpRouter.provideRequest(Layer.succeedContext(services)),
    ),
    { disableLogger: true },
  );

  yield* Effect.addFinalizer(() => Effect.promise(() => pages.dispose()));

  const sent = (path: string, body: WireBoundaryInput) =>
    Effect.gen(function* () {
      const response = yield* Effect.promise(() =>
        hostedFetchAsClient({ customMcpServers: procedures })(
          new Request(`${SERVICE}${path}`, {
            method: "POST",
            headers: { authorization: `Bearer ${owner}`, "content-type": "application/json" },
            body: JSON.stringify(body),
          }),
          services,
        ),
      );

      assert.equal(response.status, HOSTED_HTTP_STATUS.OK);

      return yield* Schema.decodeUnknownEffect(
        Schema.Struct({ signInUrl: Schema.optionalKey(Schema.String) }),
      )(yield* Effect.promise(() => response.json()));
    });

  const calledBack = (signInUrl: string | undefined, code: string) => {
    const url = new URL(`${SERVICE}/connected`);
    url.searchParams.set("state", new URL(signInUrl ?? "").searchParams.get("state") ?? "");
    url.searchParams.set("code", code);

    return Effect.promise(() =>
      pages.handler(new Request(url, { headers: { cookie: "session=fixture" } })),
    );
  };

  return { workspaceId: task.workspaceId, openCards, sent, calledBack };
});

it.layer(getTestDB())("a member's own MCP server", (it) => {
  it.effect(
    "a server saved with its key settles the card proposing it and the one naming none, and no other server's",
    () =>
      Effect.gen(function* () {
        const { workspaceId, openCards, sent } = yield* setupCardsOpened;
        assert.deepEqual(yield* openCards, ["tracker", "docs", "unnamed"]);

        yield* sent("", { ...withKey("tracker", KEY), workspaceId });

        assert.deepEqual(yield* openCards, ["docs"]);
      }),
  );

  it.effect(
    "an OAuth server settles its card once its sign-in finishes, not when it is saved",
    () =>
      Effect.gen(function* () {
        const { workspaceId, openCards, sent, calledBack } = yield* setupCardsOpened;

        const oauth = {
          name: "tracker",
          url: SERVER_URL,
          auth: CUSTOM_MCP_AUTH.OAUTH,
          workspaceId,
        };

        const all = ["tracker", "docs", "unnamed"];

        const added = yield* sent("", oauth);
        assert.deepEqual(yield* openCards, all);

        yield* calledBack(added.signInUrl, "refused-code");
        assert.deepEqual(yield* openCards, all);

        const again = yield* sent("/sign-in", { name: "tracker", workspaceId });
        assert.deepEqual(yield* openCards, all);

        yield* calledBack(again.signInUrl, "fixture-code");
        assert.deepEqual(yield* openCards, ["docs"]);
      }),
  );

  it.effect("a proposed server saved under another name settles its card by its address", () =>
    Effect.gen(function* () {
      const { workspaceId, openCards, sent } = yield* setupCardsOpened;

      yield* sent("", { ...withKey("my-tracker", KEY), workspaceId });

      assert.deepEqual(yield* openCards, ["docs"]);
    }),
  );

  it.effect("an OAuth server edited to a key before its sign-in settles its card", () =>
    Effect.gen(function* () {
      const { workspaceId, openCards, sent } = yield* setupCardsOpened;
      const oauth = { name: "tracker", url: SERVER_URL, auth: CUSTOM_MCP_AUTH.OAUTH, workspaceId };

      yield* sent("", oauth);
      yield* sent("/update", { ...withKey("tracker", KEY), server: "tracker", workspaceId });

      assert.deepEqual(yield* openCards, ["docs"]);
    }),
  );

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
      assert.deepEqual(yield* listCustomMcpServersAnswer(ring, member), { servers: [] });

      const added = yield* addCustomMcpServer(ring, member, withKey("tracker", KEY), SERVICE);

      assert.equal(added.added, true);
      assert.deepEqual(
        (yield* listCustomMcpServersAnswer(ring, member)).servers.map(
          ({ name, url, auth, tools }) => ({
            name,
            url,
            auth,
            tools,
          }),
        ),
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
        (yield* listCustomMcpServersAnswer(ring, member)).servers.map(({ name, tools }) => ({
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
          (yield* listCustomMcpServersAnswer(ring, member)).servers.map(({ status, tools }) => ({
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
          (yield* listCustomMcpServersAnswer(ring, member)).servers.map(({ status, tools }) => ({
            status,
            tools,
          })),
          [{ status: CUSTOM_MCP_STATUS.CONNECTED, tools: 2 }],
        );
      }).pipe(Effect.provide(oauthServer)),
  );

  it.effect("signs in under its hosted metadata document where no client can be registered", () =>
    Effect.gen(function* () {
      const member = yield* openAccount;
      const oauth = { name: "events", url: SERVER_URL, auth: CUSTOM_MCP_AUTH.OAUTH } as const;
      const added = yield* addCustomMcpServer(ring, member, oauth, SERVICE);
      const state = new URL(added.added ? (added.signInUrl ?? "") : "").searchParams.get("state");
      const target = yield* customMcpBeginTarget(ring, state, member.userId);

      const signIn = new URL(target.to === CUSTOM_MCP_BEGIN_TO.AUTHORIZATION ? target.url : "");

      expect(signIn.searchParams.get("client_id")).toBe(CLIENT_METADATA_URL);
      expect(signIn.searchParams.get("redirect_uri")).toBe(`${SERVICE}/connected`);

      expect(
        yield* settleCustomMcpSignIn(ring, {
          browserAccount: member.userId,
          state,
          code: "fixture-code",
          issuer: ISSUER,
          error: null,
        }),
      ).toBe(INTEGRATION_LANDING_STATUS.CONNECTED);
    }).pipe(Effect.provide(metadataDocumentServer)),
  );

  it.effect("a member's own client id stands where a metadata document is taken", () =>
    Effect.gen(function* () {
      const member = yield* openAccount;

      const added = yield* addCustomMcpServer(
        ring,
        member,
        {
          name: "events",
          url: SERVER_URL,
          auth: CUSTOM_MCP_AUTH.OAUTH,
          client: { id: "own-client" },
        },
        SERVICE,
      );

      const state = new URL(added.added ? (added.signInUrl ?? "") : "").searchParams.get("state");
      const target = yield* customMcpBeginTarget(ring, state, member.userId);
      const signIn = new URL(target.to === CUSTOM_MCP_BEGIN_TO.AUTHORIZATION ? target.url : "");

      expect(signIn.searchParams.get("client_id")).toBe("own-client");
    }).pipe(Effect.provide(metadataDocumentServer)),
  );

  it.effect("names no metadata document an authorization server could not fetch", () =>
    Effect.gen(function* () {
      const member = yield* openAccount;

      for (const service of [...LOCAL_ORIGINS, "https://elsewhere.example.test"]) {
        expect(
          yield* addCustomMcpServer(
            ring,
            member,
            { name: "events", url: SERVER_URL, auth: CUSTOM_MCP_AUTH.OAUTH },
            service,
          ),
        ).toEqual({ added: false, reason: CUSTOM_MCP_ADD_FAILURE.NO_SIGN_IN });
      }
    }).pipe(Effect.provide(metadataDocumentServer)),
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

      const [kept] = yield* listServerRows(member);

      assert.equal(drafted.status, "accepted");
      assert.ok(kept);
      assert.deepEqual(drafted.draft, { id: kept.id, name: "tracker", url: SERVER_URL });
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
    "an edit keeps a header value left blank, takes a new one, and never answers either",
    () =>
      Effect.gen(function* () {
        const member = yield* openAccount;
        yield* addCustomMcpServer(ring, member, withKey("tracker", KEY), SERVICE);

        const edit = {
          server: "tracker",
          name: "tracker",
          url: MOVED_URL,
          auth: CUSTOM_MCP_AUTH.HEADER,
          headerName: "X-API-Key",
        } as const;

        const moved = yield* updateCustomMcpServer(ring, member, edit, SERVICE);

        expect(moved).toMatchObject({
          updated: true,
          servers: [{ url: MOVED_URL, tools: 1, headerName: "x-api-key" }],
        });

        const refused = yield* updateCustomMcpServer(
          ring,
          member,
          { ...edit, headerValue: "wrong" },
          SERVICE,
        );

        expect(refused).toEqual({ updated: false, reason: CUSTOM_MCP_ADD_FAILURE.REFUSED });

        const back = yield* updateCustomMcpServer(
          ring,
          member,
          { ...edit, url: SERVER_URL },
          SERVICE,
        );

        expect(back).toMatchObject({ updated: true, servers: [{ url: SERVER_URL, tools: 2 }] });

        const rotated = yield* updateCustomMcpServer(
          ring,
          member,
          { ...edit, headerValue: ROTATED },
          SERVICE,
        );

        const kept = yield* updateCustomMcpServer(
          ring,
          member,
          { ...edit, url: ROTATED_URL },
          SERVICE,
        );

        expect(kept).toMatchObject({ updated: true, servers: [{ url: ROTATED_URL, tools: 2 }] });
        expect(JSON.stringify([moved, rotated, kept])).not.toMatch(
          new RegExp(`${KEY}|${ROTATED}`, "u"),
        );
      }).pipe(Effect.provide(movingServer)),
  );

  it.effect("an edit moves a server to no name its member already holds", () =>
    Effect.gen(function* () {
      const member = yield* openAccount;
      yield* addCustomMcpServer(ring, member, withKey("tracker", KEY), SERVICE);
      yield* addCustomMcpServer(ring, member, withKey("docs", KEY), SERVICE);

      const edit = { server: "docs", name: "tracker" };

      expect(yield* updateCustomMcpServer(ring, member, edit, SERVICE)).toEqual({
        updated: false,
        reason: CUSTOM_MCP_ADD_FAILURE.NAME_TAKEN,
      });

      const renamed = yield* updateCustomMcpServer(
        ring,
        member,
        { ...edit, name: "wiki" },
        SERVICE,
      );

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
      const stranger = yield* openAccount;
      yield* addCustomMcpServer(ring, member, withKey("tracker", KEY), SERVICE);
      const before = yield* listCustomMcpServersAnswer(ring, member);

      expect(
        yield* updateCustomMcpServer(
          ring,
          stranger,
          { server: "tracker", name: "taken", url: SERVER_URL, auth: CUSTOM_MCP_AUTH.NONE },
          SERVICE,
        ),
      ).toEqual({ updated: false, reason: CUSTOM_MCP_ADD_FAILURE.GONE });
      expect(yield* listCustomMcpServersAnswer(ring, member)).toEqual(before);
    }).pipe(Effect.provide(keyedServer)),
  );

  it.effect(
    "an OAuth server stays signed in through a rename and signs in again on a new client",
    () =>
      Effect.gen(function* () {
        const member = yield* openAccount;
        const client = { id: "own-client", secret: "own-secret" };

        const added = yield* addCustomMcpServer(
          ring,
          member,
          { name: "wiki", url: SERVER_URL, auth: CUSTOM_MCP_AUTH.OAUTH, client },
          SERVICE,
        );

        const state = new URL(added.added ? (added.signInUrl ?? "") : "").searchParams.get("state");

        yield* settleCustomMcpSignIn(ring, {
          browserAccount: member.userId,
          state,
          code: "fixture-code",
          issuer: null,
          error: null,
        });

        const renamed = yield* updateCustomMcpServer(
          ring,
          member,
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
          member,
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
      yield* addCustomMcpServer(ring, member, withKey("tracker", KEY), SERVICE);
      sent.length = 0;

      const edit = {
        server: "tracker",
        name: "tracker",
        auth: CUSTOM_MCP_AUTH.HEADER,
        headerName: "X-API-Key",
      } as const;

      for (const url of ["https://93.184.215.16/mcp", "https://93.184.215.14:8443/mcp"]) {
        expect(yield* updateCustomMcpServer(ring, member, { ...edit, url }, SERVICE)).toEqual({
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
      const client = { id: "own-client", secret: "own-secret" };
      const oauth = { name: "tracker", auth: CUSTOM_MCP_AUTH.OAUTH } as const;

      yield* addCustomMcpServer(ring, member, { ...oauth, url: SERVER_URL, client }, SERVICE);

      const edit = { ...oauth, server: "tracker", client: { id: client.id } };

      expect(
        yield* updateCustomMcpServer(ring, member, { ...edit, url: SERVER_URL }, SERVICE),
      ).toMatchObject({ servers: [{ client: { id: client.id, secretSaved: true } }] });
      expect(
        yield* updateCustomMcpServer(ring, member, { ...edit, url: `${ISSUER}/mcp` }, SERVICE),
      ).toMatchObject({
        servers: [{ url: `${ISSUER}/mcp`, client: { id: client.id, secretSaved: false } }],
      });
    }).pipe(Effect.provide(oauthServer)),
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
          yield* addServerRow(
            { organizationId, userId },
            {
              id: randomUUID(),
              name,
              url: SERVER_URL,
              auth: CUSTOM_MCP_AUTH.NONE,
              status: CUSTOM_MCP_STATUS.CONNECTED,
              sealed: undefined,
              tools: [],
              at: new Date(0),
            },
          );
        }

        const listed = (query: string) =>
          Effect.gen(function* () {
            const services = Layer.mergeAll(
              Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
              Layer.succeed(Database, db),
              Layer.succeed(HostedEnvironment, noHostedEnvironment),
            );

            const response = yield* hostedAnswer(
              { customMcpServers: procedures },
              services,
              new Request(new URL(`${SERVICE}${query}`), {
                headers: { authorization: `Bearer ${userId}` },
              }),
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

  it.effect("a server copied to another workspace keeps its credential through an edit there", () =>
    Effect.gen(function* () {
      const member = yield* openAccount;
      const elsewhere = { ...member, organizationId: yield* openWorkspace(member.userId) };
      yield* addCustomMcpServer(ring, member, withKey("tracker", KEY), SERVICE);
      const client = yield* SqlClient.SqlClient;
      yield* client`insert into custom_mcp_server (id, user_id, organization_id, name, url, auth, status, key_version, sealed_data_key, sealed_credential, sealed_server_id, tools, tools_listed_at) select gen_random_uuid(), user_id, ${elsewhere.organizationId}, name, url, auth, status, key_version, sealed_data_key, sealed_credential, sealed_server_id, tools, tools_listed_at from custom_mcp_server where organization_id = ${member.organizationId}`;

      const edit = {
        server: "tracker",
        name: "tracker",
        url: SERVER_URL,
        auth: CUSTOM_MCP_AUTH.HEADER,
        headerName: "X-API-Key",
      } as const;

      for (const _again of [1, 2]) {
        expect(yield* updateCustomMcpServer(ring, elsewhere, edit, SERVICE)).toMatchObject({
          updated: true,
          servers: [{ name: "tracker", tools: 2, headerName: "x-api-key" }],
        });
      }
    }).pipe(Effect.provide(keyedServer)),
  );
});

it("serves its client metadata document at its own origins alone", async () => {
  const { handler, dispose } = HttpRouter.toWebHandler(
    customMcpClientMetadataApp().pipe(HttpRouter.provideRequest(ownOrigins)),
    { disableLogger: true },
  );

  try {
    const served = await handler(new Request(CLIENT_METADATA_URL));

    expect(served.status).toBe(HOSTED_HTTP_STATUS.OK);
    expect(served.headers.get("content-type")).toContain("application/json");
    expect(served.headers.get("cache-control")).toBe("public, max-age=3600");
    expect(await served.json()).toEqual({
      client_id: CLIENT_METADATA_URL,
      client_name: PRODUCT_NAME,
      redirect_uris: [`${SERVICE}/connected`],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    });

    const { pathname } = new URL(CLIENT_METADATA_URL);
    const foreign = await handler(new Request(new URL(pathname, "https://evil.example")));

    expect(foreign.status).toBe(HOSTED_HTTP_STATUS.NOT_FOUND);
  } finally {
    await dispose();
  }
});
