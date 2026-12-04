import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { Database } from "@repo/database/core/query";
import { createAgent, recordAgentRunnerToken } from "@repo/database/models/agent-store";
import { addCustomMcpServer } from "@repo/database/models/custom-mcp-server-store";
import { parseKeyRing } from "@repo/database/models/provider-key-seal";
import { setWorkspaceExperiment } from "@repo/database/models/workspace-experiment-store";
import { user } from "@repo/database/schemas/auth";
import { messages } from "@repo/database/schemas/storage";
import { CONVERSATION_RUNTIME, MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import {
  getTestDB,
  joinWorkspace,
  openRunningTurn,
  openWorkspace,
  startTask,
} from "@repo/database/testing";
import { AGENT_KIND, AGENT_PAYER } from "@repo/features/agent-wire";
import { CUSTOM_MCP_AUTH, CUSTOM_MCP_STATUS } from "@repo/features/custom-mcp-wire";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { EXPERIMENT } from "@repo/settings";
import { MESSAGE_ROLE } from "@repo/wire";
import { DateTime, Effect, Layer, Logger, Option, Result } from "effect";
import { admitRunnerBearer, runnerTokenDigest } from "../agents/workspace-mcp/bearer.js";
import { sealCredential } from "../custom-mcp/custom-mcp-credential.js";
import { MemberServerFetch } from "../custom-mcp/public-fetch.js";
import { AGENT_KEY_RING } from "../testing/agent-credentials.js";
import { NO_GITHUB } from "../testing/github-app-fake.js";
import { firstIntegrationAccount } from "../testing/integration-connect.js";
import {
  type Heard,
  LINEAR_AND_NOTION_CONNECT,
  linearServer,
  linearTokenOf,
} from "../testing/integration-mcp-fake.js";
import { LOCAL_AGENT_ENVIRONMENT } from "../testing/local-agent.js";
import { callConnectionTool, listConnectionTools } from "./connection-door.js";
import { beginIntegrationSignIn, completeIntegrationSignIn } from "./integration-store.js";
import { integrationUnavailable } from "./integration-token.js";

/** What every case runs over: the store, and sandboxes kept in memory. */
const SUITE = Layer.merge(getTestDB(), memorySandbox().layer);

/**
 * A native agent's integration servers, listed and called through their
 * door over the real store on PGlite, against Linear's MCP server as a
 * fake standing at its own address (`../testing/integration-mcp-fake.ts`),
 * which admits only the bearer Connect issued the member. Linear and Notion
 * are set up on this deployment, the rest are not, and GitHub is offered as
 * the App is.
 * The member connected Linear and not Notion. Every line the door logs is
 * kept, so a test can say no token was written anywhere it should not be.
 */

const LINEAR = INTEGRATION_PROVIDER.LINEAR;

/** A Claude Code agent on a task of a member who connected Linear, admitted on its runner's bearer. */
const memberWithLinear = Effect.gen(function* () {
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
  yield* beginIntegrationSignIn(userId, firstIntegrationAccount(userId, LINEAR), `state-${userId}`);
  assert.equal(yield* completeIntegrationSignIn(userId, LINEAR, `state-${userId}`), true);
  const admitted = Option.getOrThrow(yield* admitRunnerBearer(bearer));

  return { userId, agentId: agent.id, workspaceId: agent.organizationId, admitted, bearer };
});

/**
 * A Manager of an owner who connected Linear, admitted on its runner's bearer, and its turn
 * under way opened by Dean, a member of the workspace who connected nothing.
 */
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

/** The door's services: the store, the fake Connect, GitHub as the App, and Linear's server; every line logged is kept. */
/** One line a member wrote into the member's agent's conversation, at `seq`. */
const memberLine = (member: Effect.Success<typeof memberWithLinear>, seq: number, by: string) =>
  Effect.gen(function* () {
    const db = yield* Database;
    yield* db.insert(messages).values({
      userId: member.userId,
      conversationId: member.admitted.target.conversationId,
      seq,
      clientId: randomUUID(),
      role: MESSAGE_ROLE.USER,
      parts: [],
      placedAt: yield* DateTime.nowAsDate,
      sender: MESSAGE_SENDER.MEMBER,
      senderUserId: by,
    });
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

/** A member's own server, written as a public address, admitting `x-api-key: TRACKER_KEY` alone. */
const TRACKER = "https://93.184.215.14/mcp";

/** A key minted for the run, which the fake server admits alone. */
const TRACKER_KEY = randomBytes(16).toString("hex");

/** The member's server: the MCP SDK's own, listing `search` and answering it, the keys it was sent kept in `heard`. */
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

function hearing(): Heard {
  return { calls: [], bearers: [] };
}

it.layer(SUITE)("the integrations' door", (it) => {
  it.effect(
    "a call is refused while a teammate's message is the newest to the agent, and goes through once its starter writes again",
    () =>
      Effect.gen(function* () {
        const member = yield* memberWithLinear;
        const db = yield* Database;
        const teammate = `user-${randomUUID()}`;
        yield* db
          .insert(user)
          .values({ id: teammate, name: "Dana", email: `${teammate}@app.test` });
        const heard = hearing();
        const services = doorServices(linearTokenOf(member.userId), heard, []);

        const call = callConnectionTool(member.admitted, LINEAR, "list_issues", {}).pipe(
          Effect.provide(services),
        );

        yield* memberLine(member, 100, teammate);
        const led = yield* call;
        yield* memberLine(member, 101, member.userId);
        const own = yield* call;

        assert.ok(Result.isFailure(led));
        assert.equal(led.failure.connection, LINEAR);
        assert.deepEqual(heard.calls, [{ name: "list_issues", arguments: {} }]);
        assert.ok(Result.isSuccess(own));
      }),
  );

  it.effect("a Manager's call in a turn a teammate opened runs on the teammate's own grant", () =>
    Effect.gen(function* () {
      const { dean, admitted } = yield* managerAskedByDean;
      yield* beginIntegrationSignIn(dean, firstIntegrationAccount(dean, LINEAR), `state-${dean}`);
      assert.equal(yield* completeIntegrationSignIn(dean, LINEAR, `state-${dean}`), true);
      const heard = hearing();

      const called = yield* callConnectionTool(admitted, LINEAR, "list_issues", {}).pipe(
        Effect.provide(doorServices(linearTokenOf(dean), heard, [])),
      );

      assert.ok(Result.isSuccess(called));
      assert.deepEqual(heard.calls, [{ name: "list_issues", arguments: {} }]);
    }),
  );

  it.effect(
    "a Manager's call in a turn a teammate opened who has not connected the integration is refused, never run on the owner's grant",
    () =>
      Effect.gen(function* () {
        const { owner, admitted } = yield* managerAskedByDean;
        const heard = hearing();

        const called = yield* callConnectionTool(admitted, LINEAR, "list_issues", {}).pipe(
          Effect.provide(doorServices(linearTokenOf(owner), heard, [])),
        );

        assert.deepEqual(
          called,
          Result.fail({
            status: "rejected",
            error: integrationUnavailable(LINEAR).NOT_CONNECTED,
            connection: LINEAR,
            requiresSignIn: true,
          }),
        );
        assert.deepEqual(heard.bearers, []);
      }),
  );

  it.effect(
    "a provider that refuses the grant, echoing it, is refused in words and log lines that carry no token",
    () =>
      Effect.gen(function* () {
        const member = yield* memberWithLinear;
        const token = linearTokenOf(member.userId);
        const logged: string[] = [];
        // Linear's server here admits another bearer, so it refuses the member's, echoing it.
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
    "a member's own server is called with its header at the service, and only while the experiment is on in the agent's workspace",
    () =>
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

        const off = yield* callConnectionTool(member.admitted, "tracker", "search", {}).pipe(
          Effect.provide(services),
        );

        assert.deepEqual(
          off,
          Result.fail({
            status: "rejected",
            error: 'Connection "tracker" is not available to this agent.',
          }),
        );

        yield* setWorkspaceExperiment({
          organizationId: member.workspaceId,
          experiment: EXPERIMENT.CUSTOM_MCP_SERVERS,
          on: true,
          by: member.userId,
        });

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

        // The experiment turned off again in the agent's workspace takes the server away from its agent.
        yield* setWorkspaceExperiment({
          organizationId: member.workspaceId,
          experiment: EXPERIMENT.CUSTOM_MCP_SERVERS,
          on: false,
          by: member.userId,
        });

        const offAgain = yield* callConnectionTool(member.admitted, "tracker", "search", {}).pipe(
          Effect.provide(services),
        );

        assert.deepEqual(offAgain, off);
      }),
  );
  it.effect(
    "a Manager's turn a teammate opened lists none of the owner's own servers to the teammate",
    () =>
      Effect.gen(function* () {
        const { owner, workspace, admitted } = yield* managerAskedByDean;
        const ring = Result.getOrThrow(parseKeyRing(AGENT_KEY_RING));
        const serverId = randomUUID();
        const header = { kind: CUSTOM_MCP_AUTH.HEADER, header: "x-api-key", value: TRACKER_KEY };

        yield* addCustomMcpServer({
          id: serverId,
          userId: owner,
          name: "tracker",
          url: TRACKER,
          auth: CUSTOM_MCP_AUTH.HEADER,
          status: CUSTOM_MCP_STATUS.CONNECTED,
          sealed: sealCredential(ring, { userId: owner, serverId }, header),
          tools: [{ name: "search", inputSchema: { type: "object" } }],
          at: new Date(0),
        });
        yield* setWorkspaceExperiment({
          organizationId: workspace,
          experiment: EXPERIMENT.CUSTOM_MCP_SERVERS,
          on: true,
          by: owner,
        });

        const listed = yield* listConnectionTools(admitted, "tracker").pipe(
          Effect.provide(doorServices(linearTokenOf(owner), hearing(), [])),
        );

        assert.deepEqual(listed, []);
      }),
  );
});
