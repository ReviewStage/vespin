import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import {
  CallToolRequestSchema,
  type CallToolResult,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { Database } from "@repo/database/core/query";
import { createAgent, recordAgentRunnerToken } from "@repo/database/models/agent-store";
import { addCustomMcpServer } from "@repo/database/models/custom-mcp-server-store";
import { parseKeyRing } from "@repo/database/models/provider-key-seal";
import { user } from "@repo/database/schemas/auth";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import {
  getTestDB,
  joinWorkspace,
  openRunningTurn,
  openWorkspace,
  startTask,
} from "@repo/database/testing";
import { AGENT_KIND, AGENT_PAYER } from "@repo/features/agent-wire";
import { CUSTOM_MCP_AUTH, CUSTOM_MCP_STATUS } from "@repo/features/custom-mcp-wire";
import { INTEGRATION_PROVIDER, type IntegrationProvider } from "@repo/features/integration-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import { DateTime, Duration, Effect, Layer, Logger, Option, Redacted, Result } from "effect";
import { TestClock } from "effect/testing";
import { admitRunnerBearer, runnerTokenDigest } from "../agents/workspace-mcp/bearer.js";
import { sealCredential } from "../custom-mcp/custom-mcp-credential.js";
import { MemberServerFetch } from "../custom-mcp/public-fetch.js";
import { AGENT_KEY_RING } from "../testing/agent-credentials.js";
import { NO_GITHUB } from "../testing/github-app-fake.js";
import {
  CONNECTOR_ASKED_NOTHING,
  firstIntegrationAccount,
  integrationConnectOf,
} from "../testing/integration-connect.js";
import {
  type Heard,
  LINEAR_AND_NOTION_CONNECT,
  linearServer,
  linearTokenOf,
} from "../testing/integration-mcp-fake.js";
import { LOCAL_AGENT_ENVIRONMENT } from "../testing/local-agent.js";
import { callConnectionTool, listConnectionTools } from "./connection-door.js";
import { beginIntegrationSignIn, completeIntegrationSignIn } from "./integration-store.js";
import { INTEGRATION_GRANT_HOLDER } from "./integration-token.js";
import { storeTools } from "./integration-tool-store.js";
import { INTEGRATION } from "./integrations.js";

const SUITE = Layer.merge(getTestDB(), memorySandbox().layer);

const LINEAR = INTEGRATION_PROVIDER.LINEAR;

const POSTHOG = INTEGRATION_PROVIDER.POSTHOG;

const memberWith = (provider: IntegrationProvider) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const userId = `user-${randomUUID()}`;
    yield* db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` });
    const task = yield* startTask(userId, { name: "Teammate invitations" });

    const started = yield* createAgent(userId, {
      taskId: task.id,
      idempotencyKey: randomUUID(),
      model: "anthropic/claude-opus-5.5",
      effort: "high",
      repository: "acme/relay",
      descriptionSnapshot: "# Teammate invitations\n",
      prompt: null,
      runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
      payer: AGENT_PAYER.CLAUDE_SUBSCRIPTION,
    });

    const agent = Option.getOrThrow(started).agent;
    const bearer = randomBytes(32).toString("base64url");
    yield* recordAgentRunnerToken(userId, agent.id, runnerTokenDigest(bearer));
    yield* beginIntegrationSignIn(
      userId,
      firstIntegrationAccount(userId, provider),
      `state-${userId}`,
    );
    assert.equal(yield* completeIntegrationSignIn(userId, provider, `state-${userId}`), true);
    const admitted = Option.getOrThrow(yield* admitRunnerBearer(bearer));

    return { userId, agentId: agent.id, workspaceId: agent.organizationId, admitted, bearer };
  });

const memberWithLinear = memberWith(LINEAR);

const managerAskedByDean = Effect.gen(function* () {
  const db = yield* Database;
  const owner = `user-${randomUUID()}`;
  const dean = `user-${randomUUID()}`;

  yield* db.insert(user).values([
    { id: owner, name: "Owner", email: `${owner}@app.test` },
    { id: dean, name: "Dean", email: `${dean}@app.test` },
  ]);

  const workspace = yield* openWorkspace(owner);
  yield* joinWorkspace(workspace, dean);

  const started = yield* createAgent(owner, {
    taskId: null,
    workspaceId: workspace,
    idempotencyKey: randomUUID(),
    model: "anthropic/claude-opus-5.5",
    effort: "high",
    repository: null,
    descriptionSnapshot: null,
    prompt: null,
    runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
    payer: AGENT_PAYER.CLAUDE_SUBSCRIPTION,
    kind: AGENT_KIND.MANAGER,
  });

  const agent = Option.getOrThrow(started).agent;
  const bearer = randomBytes(32).toString("base64url");
  yield* recordAgentRunnerToken(owner, agent.id, runnerTokenDigest(bearer));
  yield* beginIntegrationSignIn(owner, firstIntegrationAccount(owner, LINEAR), `state-${owner}`);
  assert.equal(yield* completeIntegrationSignIn(owner, LINEAR, `state-${owner}`), true);
  const admitted = Option.getOrThrow(yield* admitRunnerBearer(bearer));
  yield* openRunningTurn(admitted.target, [{ member: dean }]);

  return { owner, dean, workspace, admitted };
});

function doorServices(bearer: string, heard: Heard, logged: string[]) {
  return Layer.mergeAll(
    NO_GITHUB,
    LOCAL_AGENT_ENVIRONMENT,
    LINEAR_AND_NOTION_CONNECT,
    linearServer(bearer, heard),
    Logger.layer([Logger.make(({ message }) => logged.push(JSON.stringify(message)))]),
  );
}

const TRACKER = "https://93.184.215.14/mcp";

const TRACKER_KEY = randomBytes(16).toString("hex");

function trackerFetch(heard: string[]): typeof globalThis.fetch {
  return async (input, init = {}) => {
    const key = new Headers(init.headers).get("x-api-key") ?? "";
    heard.push(key);

    if (String(input) !== TRACKER || key !== TRACKER_KEY) {
      return new Response("unauthorized", { status: 401 });
    }

    const server = new Server(
      { name: "tracker", version: "1.0.0" },
      { capabilities: { tools: {} } },
    );

    server.setRequestHandler(ListToolsRequestSchema, () => ({
      tools: [{ name: "search", inputSchema: { type: "object" } }],
    }));
    server.setRequestHandler(CallToolRequestSchema, () => ({
      content: [{ type: "text", text: "found" }],
    }));
    const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
    await server.connect(transport);

    return transport.handleRequest(new Request(TRACKER, init));
  };
}

const POSTHOG_REVOKED = "pha_revoked";

const POSTHOG_REFRESHED = "pha_refreshed";

const POSTHOG_REFRESHING_CONNECT = integrationConnectOf((provider) =>
  provider === POSTHOG
    ? {
        ...CONNECTOR_ASKED_NOTHING,
        token: (_subject, { fresh }) =>
          Effect.succeed({
            token: Redacted.make(fresh ? POSTHOG_REFRESHED : POSTHOG_REVOKED),
            expiresAt: Infinity,
          }),
      }
    : { ...CONNECTOR_ASKED_NOTHING, configured: false },
);

function postHogAnswer(bearer: string): CallToolResult {
  return bearer === `Bearer ${POSTHOG_REFRESHED}`
    ? { content: [{ type: "text", text: "Stage" }] }
    : {
        content: [
          {
            type: "text",
            text: "[organization-get]: INVALID_API_KEY: Verify your API key and account access.",
          },
        ],
        isError: true,
      };
}

const postHogServer = fakeHttpClientLayer(async (url, init) => {
  const bearer = new Headers(init.headers).get("authorization") ?? "";

  const server = new Server(
    { name: "posthog-fake", version: "1.0.0" },
    { capabilities: { tools: {} } },
  );

  server.setRequestHandler(ListToolsRequestSchema, () => ({
    tools: [{ name: "organization-get", inputSchema: { type: "object" } }],
  }));
  server.setRequestHandler(CallToolRequestSchema, () => postHogAnswer(bearer));
  const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
  await server.connect(transport);

  return url === INTEGRATION[POSTHOG].MCP_URL
    ? transport.handleRequest(new Request(url, init))
    : new Response("not found", { status: 404 });
});

function hearing(): Heard {
  return { calls: [], bearers: [] };
}

it.layer(SUITE)("the integrations' door", (it) => {
  it.effect(
    "a Manager's call in a turn a teammate opened runs on its starter's own grant, the teammate connecting nothing",
    () =>
      Effect.gen(function* () {
        const { owner, admitted } = yield* managerAskedByDean;
        const heard = hearing();

        const called = yield* callConnectionTool(admitted, LINEAR, "list_issues", {}).pipe(
          Effect.provide(doorServices(linearTokenOf(owner), heard, [])),
        );

        assert.ok(Result.isSuccess(called), JSON.stringify(called));
        assert.deepEqual(heard.calls, [{ name: "list_issues", arguments: {} }]);
      }),
  );

  it.effect(
    "a provider that refuses the grant, echoing it, is refused in words and log lines that carry no token",
    () =>
      Effect.gen(function* () {
        const member = yield* memberWithLinear;
        const token = linearTokenOf(member.userId);
        const logged: string[] = [];
        const services = doorServices("another-bearer", hearing(), logged);

        const listed = yield* listConnectionTools(member.admitted, LINEAR).pipe(
          Effect.provide(services),
        );

        const called = yield* callConnectionTool(member.admitted, LINEAR, "list_issues", {}).pipe(
          Effect.provide(services),
        );

        assert.deepEqual(listed, []);
        assert.deepEqual(
          called,
          Result.fail({
            status: "rejected",
            error:
              'Authorization failed for "linear": the service refused the connection\'s credential.',
          }),
        );

        for (const said of [JSON.stringify(called), ...logged]) {
          assert.ok(!said.includes(token), said);
          assert.ok(!said.includes(token.slice(0, 16)), said);
        }
      }),
  );

  it.effect(
    "a provider that refuses a grant's access token in its answer is asked again with one Vercel Connect refreshed",
    () =>
      Effect.gen(function* () {
        const member = yield* memberWith(POSTHOG);

        const called = yield* callConnectionTool(
          member.admitted,
          POSTHOG,
          "organization-get",
          {},
        ).pipe(
          Effect.provide(
            Layer.mergeAll(
              NO_GITHUB,
              LOCAL_AGENT_ENVIRONMENT,
              POSTHOG_REFRESHING_CONNECT,
              postHogServer,
            ),
          ),
        );

        assert.deepEqual(called, Result.succeed({ content: [{ type: "text", text: "Stage" }] }));
      }),
  );

  it.effect.each([
    {
      name: "a provider that cannot be reached answers them rather than none",
      provider: fakeHttpClientLayer(async () => new Response("down", { status: 503 })),
      expected: ["list_issues", "create_issue"],
    },
    {
      name: "a provider that refuses the grant's credential answers none",
      provider: linearServer("another-bearer", hearing()),
      expected: [],
    },
  ])("once the tools kept on a grant went stale, $name", ({ provider, expected }) =>
    Effect.gen(function* () {
      const member = yield* memberWithLinear;

      yield* storeTools(
        {
          holder: INTEGRATION_GRANT_HOLDER.ACCOUNT,
          provider: LINEAR,
          userId: member.userId,
          connectionName: LINEAR,
          connectSubject: member.userId,
        },
        [{ name: "list_issues" }, { name: "create_issue" }],
        yield* DateTime.nowAsDate,
      );
      yield* TestClock.adjust(Duration.days(8));

      const listed = yield* listConnectionTools(member.admitted, LINEAR).pipe(
        Effect.provide(
          Layer.mergeAll(NO_GITHUB, LOCAL_AGENT_ENVIRONMENT, LINEAR_AND_NOTION_CONNECT, provider),
        ),
      );

      assert.deepEqual(
        listed.map((tool) => tool.name),
        expected,
      );
    }),
  );

  it.effect("a member's own server is called with its header at the service", () =>
    Effect.gen(function* () {
      const member = yield* memberWithLinear;
      const ring = Result.getOrThrow(parseKeyRing(AGENT_KEY_RING));
      const serverId = randomUUID();
      const owner = { userId: member.userId, serverId };
      const header = { kind: CUSTOM_MCP_AUTH.HEADER, header: "x-api-key", value: TRACKER_KEY };

      yield* addCustomMcpServer({
        id: serverId,
        userId: member.userId,
        name: "tracker",
        url: TRACKER,
        auth: CUSTOM_MCP_AUTH.HEADER,
        status: CUSTOM_MCP_STATUS.CONNECTED,
        sealed: sealCredential(ring, owner, header),
        tools: [],
        at: new Date(0),
      });

      const keys: string[] = [];

      const services = Layer.mergeAll(
        doorServices(linearTokenOf(member.userId), hearing(), []),
        Layer.succeed(MemberServerFetch, trackerFetch(keys)),
      );

      const called = yield* callConnectionTool(member.admitted, "tracker", "search", {}).pipe(
        Effect.provide(services),
      );

      const listed = yield* listConnectionTools(member.admitted, "tracker").pipe(
        Effect.provide(services),
      );

      assert.deepEqual(called, Result.succeed({ content: [{ type: "text", text: "found" }] }));
      assert.deepEqual(
        listed.map((tool) => tool.name),
        ["search"],
      );
      assert.ok(keys.length > 0 && keys.every((key) => key === TRACKER_KEY));
    }),
  );
});
