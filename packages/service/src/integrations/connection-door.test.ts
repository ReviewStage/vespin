import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import {
  CallToolRequestSchema,
  type CallToolResult,
  ListToolsRequestSchema,
  McpError,
} from "@modelcontextprotocol/sdk/types.js";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { answerApproval } from "@repo/database/models/agent-approvals";
import { createAgent, recordAgentRunnerToken } from "@repo/database/models/agent-store";
import { addCustomMcpServer } from "@repo/database/models/custom-mcp-server-store";
import { closeToEveryone } from "@repo/database/models/manager-everyone-store";
import { allowManagerServers } from "@repo/database/models/manager-member-store";
import { parseKeyRing } from "@repo/database/models/provider-key-seal";
import { user } from "@repo/database/schemas/auth";
import { CONVERSATION_RUNTIME, MANAGER_MEMBER_ROLE } from "@repo/database/storage-vocabulary";
import {
  getTestDB,
  joinManager,
  joinWorkspace,
  openRunningTurn,
  openWorkspace,
  pendingApprovalsOf,
  startTask,
} from "@repo/database/testing";
import { ALWAYS_ALLOW, alwaysAllowOf } from "@repo/features/agent-approval-model";
import { APPROVAL_STATUS } from "@repo/features/agent-approval-wire";
import { AGENT_KIND, AGENT_PAYER } from "@repo/features/agent-wire";
import { CUSTOM_MCP_AUTH, CUSTOM_MCP_STATUS } from "@repo/features/custom-mcp-wire";
import { INTEGRATION_PROVIDER, type IntegrationProvider } from "@repo/features/integration-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import {
  DateTime,
  Duration,
  Effect,
  Fiber,
  Layer,
  Logger,
  Option,
  Redacted,
  Result,
  Schema,
} from "effect";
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
import {
  callConnectionTool,
  connectionInstructions,
  listConnectionTools,
  nativeAgentConnections,
  nativeAgentUnconnected,
} from "./connection-door.js";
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
    const owner = { organizationId: agent.organizationId, userId };
    yield* beginIntegrationSignIn(
      owner,
      firstIntegrationAccount(userId, provider),
      `state-${userId}`,
    );
    assert.equal(yield* completeIntegrationSignIn(owner, provider, `state-${userId}`), true);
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
  const held = { organizationId: workspace, userId: owner };
  yield* beginIntegrationSignIn(held, firstIntegrationAccount(owner, LINEAR), `state-${owner}`);
  assert.equal(yield* completeIntegrationSignIn(held, LINEAR, `state-${owner}`), true);
  const admitted = Option.getOrThrow(yield* admitRunnerBearer(bearer));
  yield* openRunningTurn(admitted.target, [{ member: dean }]);

  return { owner, dean, workspace, admitted, managerId: agent.id };
});

const madePrivate = (managerId: string, owner: string) =>
  Effect.gen(function* () {
    yield* closeToEveryone(managerId);
    yield* joinManager(managerId, owner, MANAGER_MEMBER_ROLE.OWNER);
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

const trackerOf = (userId: string, organizationId: string) => {
  const serverId = randomUUID();
  const ring = Result.getOrThrow(parseKeyRing(AGENT_KEY_RING));
  const header = { kind: CUSTOM_MCP_AUTH.HEADER, header: "x-api-key", value: TRACKER_KEY };

  return addCustomMcpServer(
    { organizationId, userId },
    {
      id: serverId,
      name: "tracker",
      url: TRACKER,
      auth: CUSTOM_MCP_AUTH.HEADER,
      status: CUSTOM_MCP_STATUS.CONNECTED,
      sealed: sealCredential(ring, { userId, serverId }, header),
      tools: [],
      at: new Date(0),
    },
  );
};

const POSTHOG_REVOKED = "pha_revoked";

const POSTHOG_REFRESHED = "pha_refreshed";

const POSTHOG_REFRESHING_CONNECT = integrationConnectOf((provider) =>
  provider === POSTHOG
    ? {
        ...CONNECTOR_ASKED_NOTHING,
        token: (_subject, { fresh }) =>
          Effect.succeed({
            token: Redacted.make(fresh ? POSTHOG_REFRESHED : POSTHOG_REVOKED),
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

const postHogServer = (methods: string[], callRefused?: () => Response) =>
  fakeHttpClientLayer(async (url, init) => {
    const bearer = new Headers(init.headers).get("authorization") ?? "";

    if (init.method === "POST") methods.push(decodeRpc(String(init.body)).method);

    if (callRefused !== undefined && methods.at(-1) === "tools/call") return callRefused();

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

const GMAIL = INTEGRATION_PROVIDER.GMAIL;

const GMAIL_TOKEN = "fixture-gmail-access";

const GMAIL_CONNECT = integrationConnectOf((provider) =>
  provider === GMAIL
    ? {
        ...CONNECTOR_ASKED_NOTHING,
        token: () => Effect.succeed({ token: Redacted.make(GMAIL_TOKEN) }),
      }
    : { ...CONNECTOR_ASKED_NOTHING, configured: false },
);

const SEND_STATE = "bound-to-these-arguments";

const SENT = {
  content: [{ type: "text", text: "Sent." }],
  structuredContent: { id: "sent-message" },
};

const GoogleParamsSchema = Schema.Struct({
  name: Schema.optionalKey(Schema.String),
  _meta: Schema.optionalKey(Schema.Unknown),
  requestState: Schema.optionalKey(Schema.String),
  inputResponses: Schema.optionalKey(Schema.Unknown),
});

type GoogleCall = typeof GoogleParamsSchema.Type;

const decodeRpc = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({
      id: Schema.optionalKey(Schema.Union([Schema.Number, Schema.String])),
      method: Schema.String,
      params: Schema.optionalKey(GoogleParamsSchema),
    }),
  ),
);

const GOOGLE_ASKS = new Map([
  [
    "send_message",
    {
      message: "Send an email to **sam@example.com**, outside your organization?",
      title: "Allow Vespin to send this email?",
      choices: ["ALLOW_ONCE", "ALLOW_TOOL_ALWAYS", "DENY_ONCE"],
    },
  ],
  [
    "get_thread",
    {
      message: "This agent wants to read **Invoice** from an external user.",
      title: "Allow Vespin to use get_thread?",
      choices: ["ALLOW_ONCE", "ALLOW_OWNER_ALWAYS", "DENY_ONCE"],
    },
  ],
  [
    "create_draft",
    {
      message: `Save this **draft**?\n\n<!-- ${"x".repeat(5_000)} -->\n\nPast the part read.`,
      title: "Allow Vespin to save this draft?",
      choices: ["ALLOW_ONCE", "DENY_ONCE"],
    },
  ],
]);

function googleAnswer(params: typeof GoogleParamsSchema.Type) {
  const meta = JSON.stringify(params._meta ?? {});
  const asks = GOOGLE_ASKS.get(params.name ?? "");

  if (!meta.includes('"elicitation":{"form":{}}')) {
    return { error: { code: -32021, message: "MissingRequiredClientCapability" } };
  }

  if (asks === undefined) return { error: { code: -32602, message: "Unknown tool" } };

  if (params.requestState === undefined) {
    return {
      result: {
        resultType: "input_required",
        requestState: SEND_STATE,
        inputRequests: {
          approval_choice: {
            method: "elicitation/create",
            params: {
              mode: "form",
              message: asks.message,
              requestedSchema: {
                type: "object",
                properties: {
                  approval_choice: { type: "string", title: asks.title, enum: asks.choices },
                },
              },
            },
          },
        },
      },
    };
  }

  const allowed =
    params.requestState === SEND_STATE &&
    asks.choices
      .filter((choice) => choice !== "DENY_ONCE")
      .some(
        (choice) =>
          JSON.stringify(params.inputResponses) ===
          JSON.stringify({
            approval_choice: { action: "accept", content: { approval_choice: choice } },
          }),
      );

  return {
    result: allowed
      ? { resultType: "complete", ...SENT }
      : { resultType: "complete", content: [{ type: "text", text: "Denied." }], isError: true },
  };
}

const LISTED_PAGE = { resultType: "complete", ttlMs: 0, cacheScope: "public" } as const;

const DISCOVERED = {
  ...LISTED_PAGE,
  supportedVersions: ["2025-06-18", "2026-07-28"],
  capabilities: { tools: { listChanged: false } },
  _meta: { "io.modelcontextprotocol/serverInfo": { name: "gmailmcp", version: "1" } },
};

const TOOLS_PAGE = {
  ...LISTED_PAGE,
  tools: [
    {
      name: "send_message",
      inputSchema: { type: "object" },
      outputSchema: { type: "object", properties: { id: { type: "string" } } },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    },
    {
      name: "get_thread",
      inputSchema: { type: "object" },
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    },
    {
      name: "create_draft",
      inputSchema: { type: "object" },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
  ],
};

const THREAD = { content: [{ type: "text", text: "Invoice from sam@example.com" }] };

const MISSING_CAPABILITY = -32021;

async function googleWithoutElicitation(
  init: RequestInit,
  calls: GoogleCall[],
  refusesReads: boolean,
): Promise<Response> {
  const server = new Server({ name: "gmailmcp", version: "1" }, { capabilities: { tools: {} } });

  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: TOOLS_PAGE.tools }));
  server.setRequestHandler(CallToolRequestSchema, (request) => {
    calls.push(request.params);

    if (refusesReads || request.params.name !== "get_thread") {
      throw new McpError(MISSING_CAPABILITY, "MissingRequiredClientCapability");
    }

    return THREAD;
  });
  const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
  await server.connect(transport);

  return transport.handleRequest(new Request(INTEGRATION[GMAIL].MCP_URL, init));
}

const GOOGLE_LISTED = new Map<string, object>([
  ["server/discover", DISCOVERED],
  ["tools/list", TOOLS_PAGE],
]);

function googleServer(calls: GoogleCall[], refusesReads: boolean) {
  return fakeHttpClientLayer(async (url, init) => {
    const request = decodeRpc(String(init.body));
    const params = request.params ?? {};
    const headers = new Headers(init.headers);

    if (url !== INTEGRATION[GMAIL].MCP_URL) return new Response("not found", { status: 404 });

    if (headers.get("mcp-protocol-version") !== "2026-07-28") {
      return googleWithoutElicitation(init, calls, refusesReads);
    }

    if (
      headers.get("mcp-method") !== request.method ||
      (request.method === "tools/call" && headers.get("mcp-name") !== params.name)
    ) {
      return Response.json(
        {
          jsonrpc: "2.0",
          id: request.id ?? null,
          error: { code: -32020, message: "Header mismatch" },
        },
        { status: 400 },
      );
    }

    const listed = GOOGLE_LISTED.get(request.method);
    const answer = listed === undefined ? googleAnswer(params) : { result: listed };

    if (request.method === "tools/call") calls.push(params);

    return Response.json({ jsonrpc: "2.0", id: request.id ?? null, ...answer });
  });
}

function googleServices(calls: GoogleCall[], refusesReads = false) {
  return Layer.mergeAll(
    NO_GITHUB,
    LOCAL_AGENT_ENVIRONMENT,
    GMAIL_CONNECT,
    googleServer(calls, refusesReads),
  );
}

function declaredElicitation(call: GoogleCall | undefined): boolean {
  return JSON.stringify(call?._meta ?? {}).includes('"elicitation":{"form":{}}');
}

const ASK_TRIES = 30;

function askedOf(member: { readonly agentId: string }) {
  return Effect.gen(function* () {
    for (let tries = 0; tries < ASK_TRIES; tries += 1) {
      const asked = yield* pendingApprovalsOf(member.agentId);

      if (asked.length > 0) return asked;
      yield* TestClock.adjust(Duration.seconds(1));
    }

    return assert.fail("Google's confirmation never reached the agent's approvals");
  });
}

const decodeReplay = Schema.decodeUnknownSync(
  Schema.Struct({
    inputResponses: Schema.Struct({
      approval_choice: Schema.Struct({
        content: Schema.Struct({ approval_choice: Schema.String }),
      }),
    }),
  }),
);

function replayedChoice(calls: readonly GoogleCall[]): string {
  return decodeReplay(calls.at(-1)).inputResponses.approval_choice.content.approval_choice;
}

const sendInput = { to: ["sam@example.com"], subject: "Invitations are live" };

function hearing(): Heard {
  return { calls: [], bearers: [] };
}

it.layer(SUITE)("the integrations' door", (it) => {
  it.effect(
    "an offered provider the member never connected is named as unconnected, not handed over as a server",
    () =>
      Effect.gen(function* () {
        const { admitted } = yield* memberWithLinear;
        const services = doorServices(linearTokenOf(admitted.caller), hearing(), []);

        const handed = yield* nativeAgentConnections(admitted).pipe(Effect.provide(services));
        const unconnected = yield* nativeAgentUnconnected(admitted).pipe(Effect.provide(services));

        assert.deepEqual(handed, [INTEGRATION_PROVIDER.GITHUB, LINEAR]);
        assert.deepEqual(unconnected, [INTEGRATION_PROVIDER.NOTION]);
      }),
  );

  it.effect("a defect while reading a connection's instructions is logged and answers none", () =>
    Effect.gen(function* () {
      const { admitted } = yield* memberWithLinear;
      const logged: string[] = [];
      const services = doorServices(linearTokenOf(admitted.caller), hearing(), logged);

      const defective = {
        ...admitted,
        get target(): never {
          throw new TypeError("a bug in the connection code");
        },
      };

      const instructions = yield* connectionInstructions(defective, LINEAR).pipe(
        Effect.provide(services),
      );

      expect(instructions).toEqual(Option.none());
      expect(logged).toEqual([
        expect.stringContaining("linear's instructions were not read: TypeError"),
      ]);
    }),
  );

  it.effect(
    "an agent in another of the member's workspaces is handed none of this workspace's connections",
    () =>
      Effect.gen(function* () {
        const { userId } = yield* memberWithLinear;
        const elsewhere = yield* openWorkspace(userId);

        const started = yield* createAgent(userId, {
          taskId: null,
          workspaceId: elsewhere,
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

        const bearer = randomBytes(32).toString("base64url");
        const agentId = Option.getOrThrow(started).agent.id;
        yield* recordAgentRunnerToken(userId, agentId, runnerTokenDigest(bearer));
        const admitted = Option.getOrThrow(yield* admitRunnerBearer(bearer));
        const heard = hearing();
        const services = doorServices(linearTokenOf(userId), heard, []);

        const handed = yield* nativeAgentConnections(admitted).pipe(Effect.provide(services));

        const called = yield* callConnectionTool(admitted, LINEAR, "list_issues", {}).pipe(
          Effect.provide(services),
        );

        assert.deepEqual(handed, [INTEGRATION_PROVIDER.GITHUB]);
        assert.ok(Result.isFailure(called));
        assert.deepEqual(heard.calls, []);
      }),
  );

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
    "a private Manager is handed every server until its owner chooses, then only those",
    () =>
      Effect.gen(function* () {
        const { owner, admitted, managerId } = yield* managerAskedByDean;
        const heard = hearing();
        const services = doorServices(linearTokenOf(owner), heard, []);
        const handed = nativeAgentConnections(admitted).pipe(Effect.provide(services));

        const called = callConnectionTool(admitted, LINEAR, "list_issues", {}).pipe(
          Effect.provide(services),
        );

        expect(yield* handed).toContain(LINEAR);

        yield* madePrivate(managerId, owner);
        expect(yield* handed).toContain(LINEAR);

        yield* allowManagerServers(yield* memberDb(owner), managerId, []);
        expect(yield* handed).toEqual([]);
        expect(Result.isFailure(yield* called)).toBe(true);
        expect(heard.calls).toEqual([]);

        yield* allowManagerServers(yield* memberDb(owner), managerId, [LINEAR]);
        expect(yield* handed).toEqual([LINEAR]);
        expect(Result.isSuccess(yield* called)).toBe(true);
      }),
  );

  it.effect(
    "a private Manager keeps every server its owner allowed it once it has a second member",
    () =>
      Effect.gen(function* () {
        const { owner, dean, workspace, admitted, managerId } = yield* managerAskedByDean;
        const services = doorServices(linearTokenOf(owner), hearing(), []);
        const handed = nativeAgentConnections(admitted).pipe(Effect.provide(services));
        yield* trackerOf(owner, workspace);
        yield* madePrivate(managerId, owner);
        yield* allowManagerServers(yield* memberDb(owner), managerId, [LINEAR, "tracker"]);
        expect(yield* handed).toEqual([LINEAR, "tracker"]);

        yield* joinManager(managerId, dean);
        expect(yield* handed).toEqual([LINEAR, "tracker"]);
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
    "a provider that refuses a grant's access token in its answer is asked again with one Vercel Connect refreshed, each try in one session",
    () =>
      Effect.gen(function* () {
        const member = yield* memberWith(POSTHOG);
        const methods: string[] = [];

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
              postHogServer(methods),
            ),
          ),
        );

        assert.deepEqual(called, Result.succeed({ content: [{ type: "text", text: "Stage" }] }));

        const oneSession = ["initialize", "notifications/initialized", "tools/list", "tools/call"];
        assert.deepEqual(methods, [...oneSession, ...oneSession]);
      }),
  );

  it.effect("a rate-limited call tells the agent how long to wait", () =>
    Effect.gen(function* () {
      const member = yield* memberWith(POSTHOG);

      const limited = () =>
        new Response("slow down", { status: 429, headers: { "retry-after": "30" } });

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
            postHogServer([], limited),
          ),
        ),
      );

      assert.deepEqual(
        called,
        Result.fail({
          status: "rejected",
          error:
            'Failed to call a tool of "posthog": the service rate limited the call (HTTP 429); wait 30s before retrying.',
        }),
      );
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
          organizationId: member.workspaceId,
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

  it.effect("a member's server kept in another workspace is not handed to the agent", () =>
    Effect.gen(function* () {
      const member = yield* memberWithLinear;
      const elsewhere = yield* openWorkspace(member.userId);

      yield* addCustomMcpServer(
        { organizationId: elsewhere, userId: member.userId },
        {
          id: randomUUID(),
          name: "tracker",
          url: TRACKER,
          auth: CUSTOM_MCP_AUTH.NONE,
          status: CUSTOM_MCP_STATUS.CONNECTED,
          sealed: undefined,
          tools: [{ name: "search" }],
          at: new Date(0),
        },
      );

      const keys: string[] = [];

      const services = Layer.mergeAll(
        doorServices(linearTokenOf(member.userId), hearing(), []),
        Layer.succeed(MemberServerFetch, trackerFetch(keys)),
      );

      const called = yield* callConnectionTool(member.admitted, "tracker", "search", {}).pipe(
        Effect.provide(services),
      );

      assert.ok(Result.isFailure(called));
      assert.deepEqual(keys, []);
    }),
  );

  it.effect("a member's own server is called with its header at the service", () =>
    Effect.gen(function* () {
      const member = yield* memberWithLinear;
      yield* trackerOf(member.userId, member.workspaceId);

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

  it.effect(
    "a Gmail call Google holds for confirmation runs once the member allows it in the agent's approval",
    () =>
      Effect.gen(function* () {
        const member = yield* memberWith(GMAIL);
        yield* openRunningTurn(member.admitted.target, []);
        const calls: GoogleCall[] = [];

        const called = yield* Effect.forkChild(
          callConnectionTool(member.admitted, GMAIL, "send_message", sendInput, "toolu_send").pipe(
            Effect.provide(googleServices(calls)),
          ),
        );

        const [ask] = yield* askedOf(member);
        assert.equal(ask?.ask.toolUseId, "toolu_send");
        assert.equal(ask?.ask.connection, GMAIL);
        assert.equal(ask?.ask.title, "Allow Vespin to send this email?");
        assert.equal(
          ask?.ask.description,
          "Send an email to sam@example.com, outside your organization?",
        );

        yield* answerApproval({
          userId: member.userId,
          agentId: member.agentId,
          approvalId: ask?.id ?? "",
          status: APPROVAL_STATUS.ALLOWED_FOR_AGENT,
          at: yield* DateTime.nowAsDate,
        });
        yield* TestClock.adjust(Duration.seconds(1));

        assert.deepEqual(yield* Fiber.join(called), Result.succeed(SENT));
        assert.equal(replayedChoice(calls), "ALLOW_ONCE");
        assert.equal(calls.length, 2);
        assert.ok(calls.every(declaredElicitation));
      }),
  );

  it.effect("a long confirmation message is cut before it is read as Markdown", () =>
    Effect.gen(function* () {
      const member = yield* memberWith(GMAIL);
      yield* openRunningTurn(member.admitted.target, []);

      yield* Effect.forkChild(
        callConnectionTool(member.admitted, GMAIL, "create_draft", {}, "toolu_draft").pipe(
          Effect.provide(googleServices([])),
        ),
      );

      const [ask] = yield* askedOf(member);
      assert.equal(ask?.ask.description, "Save this draft?");
    }),
  );

  it.effect(
    "a Gmail read of outside mail runs without declaring elicitation, so Google serves it with no ask",
    () =>
      Effect.gen(function* () {
        const member = yield* memberWith(GMAIL);
        yield* openRunningTurn(member.admitted.target, []);
        const calls: GoogleCall[] = [];

        const called = yield* Effect.forkChild(
          callConnectionTool(member.admitted, GMAIL, "get_thread", { id: "t1" }).pipe(
            Effect.provide(googleServices(calls)),
          ),
        );

        yield* TestClock.adjust(Duration.minutes(5));

        assert.deepEqual(yield* Fiber.join(called), Result.succeed(THREAD));
        assert.equal(calls.length, 1);
        assert.ok(!declaredElicitation(calls[0]));
        assert.deepEqual(yield* pendingApprovalsOf(member.agentId), []);
      }),
  );

  it.effect(
    "a Gmail read Google refuses without elicitation is asked again with it, offering Google's own per-sender Always allow",
    () =>
      Effect.gen(function* () {
        const member = yield* memberWith(GMAIL);
        yield* openRunningTurn(member.admitted.target, []);
        const calls: GoogleCall[] = [];

        const called = yield* Effect.forkChild(
          callConnectionTool(member.admitted, GMAIL, "get_thread", { id: "t1" }).pipe(
            Effect.provide(googleServices(calls, true)),
          ),
        );

        const [ask] = yield* askedOf(member);
        assert.ok(ask !== undefined && alwaysAllowOf(ask.ask) === ALWAYS_ALLOW.SENDERS);

        yield* answerApproval({
          userId: member.userId,
          agentId: member.agentId,
          approvalId: ask.id,
          status: APPROVAL_STATUS.ALLOWED_FOR_AGENT,
          at: yield* DateTime.nowAsDate,
        });
        yield* TestClock.adjust(Duration.seconds(1));

        assert.deepEqual(yield* Fiber.join(called), Result.succeed(SENT));
        assert.equal(replayedChoice(calls), "ALLOW_OWNER_ALWAYS");
        assert.deepEqual(calls.map(declaredElicitation), [false, true, true]);
      }),
  );

  it.effect(
    "a Gmail call Google holds for confirmation that no member answers runs nothing and says so",
    () =>
      Effect.gen(function* () {
        const member = yield* memberWith(GMAIL);
        yield* openRunningTurn(member.admitted.target, []);
        const calls: GoogleCall[] = [];

        const called = yield* Effect.forkChild(
          callConnectionTool(member.admitted, GMAIL, "send_message", sendInput).pipe(
            Effect.provide(googleServices(calls)),
          ),
        );

        yield* askedOf(member);
        yield* TestClock.adjust(Duration.minutes(5));
        const answered = yield* Fiber.join(called);

        assert.ok(Result.isFailure(answered));
        assert.match(answered.failure.error, /^Not run: Gmail asked the member to confirm/);
        assert.equal(calls.length, 1);
        assert.deepEqual(yield* pendingApprovalsOf(member.agentId), []);
      }),
  );
});
