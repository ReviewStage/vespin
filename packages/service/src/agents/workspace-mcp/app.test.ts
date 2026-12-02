import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import { Database } from "@repo/database/core/query";
import { createAgent, recordAgentRunnerToken } from "@repo/database/models/agent-store";
import { claimRuntimeSession } from "@repo/database/models/recorded-session";
import { member, organization, user } from "@repo/database/schemas/auth";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { getTestDB, startTask } from "@repo/database/testing";
import { AGENT_PAYER } from "@repo/features/agent-wire";
import { INBOX_TOOL } from "@repo/features/inbox-wire";
import { PAGE_SANDBOX_ORIGIN } from "@repo/features/page-frame";
import { memorySandbox } from "@repo/sandbox/testing";
import type { WireBoundaryInput } from "@repo/wire";
import { and, eq } from "drizzle-orm";
import { Clock, Effect, Layer, Option, Redacted } from "effect";
import { type HttpClient, HttpRouter } from "effect/http";
import { SqlClient } from "effect/sql";
import { HostedEnvironment, type HostedEnvironmentValues } from "../../environment.js";
import { HOSTED_HTTP_STATUS } from "../../http/http.js";
import type { IntegrationConnect } from "../../integrations/integration-connect.js";
import {
  beginIntegrationSignIn,
  completeIntegrationSignIn,
} from "../../integrations/integration-store.js";
import { INTEGRATION } from "../../integrations/integrations.js";
import { PageLinks } from "../../pages/page-links.js";
import { modelCatalogOf } from "../../providers/model-catalog.js";
import { SlackBot, slackBotOver } from "../../slack/slack-bot.js";
import { noSandboxBrowserLayer } from "../../testing/agent-browser-fake.js";
import { memoryBlobStore } from "../../testing/blob-store-fake.js";
import { NO_GITHUB } from "../../testing/github-app-fake.js";
import {
  CONNECTOR_ASKED_NOTHING,
  firstIntegrationAccount,
  integrationConnectOf,
} from "../../testing/integration-connect.js";
import {
  LINEAR_AND_NOTION_CONNECT,
  linearServer,
  linearTokenOf,
} from "../../testing/integration-mcp-fake.js";
import { SentryApp, sentryAppService } from "../../triggers/sentry/sentry-app-config.js";
import type { InboxSandboxDoor } from "../coder-host/inbox-image.js";
import { AgentSandbox } from "../terminal/agent-sandbox.js";
import {
  WORKSPACE_INTEGRATION_MCP_PATH,
  WORKSPACE_MCP_PATH,
  type WorkspaceMcpAgentSandbox,
  type WorkspaceMcpBrowser,
  workspaceMcpApp,
} from "./app.js";
import { admitRunnerBearer, runnerTokenDigest } from "./bearer.js";

/** What every case runs over: the store, and sandboxes kept in memory. */
/** The Blob store every attachment the suite keeps stands in. */
const blobs = memoryBlobStore();

const SUITE = Layer.mergeAll(getTestDB(), memorySandbox().layer, blobs.layer);

/**
 * Our MCP server, answered by its group the way a function answers it,
 * over a real dialect, and driven by the MCP SDK's own client, the one a
 * harness speaks: a runner's bearer admits its agent's conversation, the
 * server lists `inbox_list_threads` and runs it through the coder host's inbox door
 * as the agent's starter, the door the tool catalog names for it, and a wrong bearer, a missing one, and a retired
 * one are each refused before anything is read. Synthetic accounts and
 * words throughout.
 *
 * The SDK is pinned at the version the pinned Agent SDK resolves its MCP
 * peer to (`@anthropic-ai/claude-agent-sdk@0.3.304`'s `^1.29.0`), so a
 * client upgrade that stops speaking to this server fails here.
 */

const ORIGIN = "https://app.test";

/** A deployment that names nothing of its environment: nothing to reach, no keys. */
const NO_ENVIRONMENT: HostedEnvironmentValues = {
  posthogPersonalApiKey: undefined,
  posthogProjectId: undefined,
  posthogApiHost: undefined,
  posthogProjectApiKey: undefined,
  posthogIngestHost: undefined,
  cronSecret: undefined,
  githubWebhookSecret: undefined,
  providerKeyEncryptionKeys: undefined,
  titleAnthropicApiKey: undefined,
  previewApiKeys: {},
};

/** The integrations this deployment set up: none, so a turn is handed GitHub alone, as the App offers it. */
const NO_INTEGRATIONS = integrationConnectOf(() => ({
  ...CONNECTOR_ASKED_NOTHING,
  configured: false,
}));

/** A deployment with no page sandbox, as a Preview is, whose shared port's link is its sandbox's own route. */
const NO_PAGE_SANDBOX = Layer.succeed(PageLinks, { sandbox: undefined });

/** A deployment with the page sandbox, whose shared port's link is the agent's members-only preview host. */
const PAGE_SANDBOX = Layer.succeed(PageLinks, {
  sandbox: {
    origin: PAGE_SANDBOX_ORIGIN,
    key: Redacted.make("synthetic-preview-key-for-tests-only-00000"),
    appOrigins: [ORIGIN],
  },
});

/** The services the doors run against, over the test's database: GitHub, the catalog, and Linear none of them reach. */
const doorServices = Effect.gen(function* () {
  return Layer.mergeAll(
    memorySandbox().layer,
    blobs.layer,
    Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
    Layer.succeed(Database, yield* Database),
    Layer.succeed(Clock.Clock, yield* Clock.Clock),
    NO_GITHUB,
    modelCatalogOf([]),
    NO_INTEGRATIONS,
    Layer.succeed(HostedEnvironment, NO_ENVIRONMENT),
    Layer.succeed(SentryApp, sentryAppService(undefined, [])),
    Layer.succeed(SlackBot, slackBotOver(undefined)),
    NO_PAGE_SANDBOX,
  );
});

/** A sandbox no call opens: a tool that reads no file never asks for it. */
const NO_SANDBOX: InboxSandboxDoor = () => Promise.reject(new Error("the sandbox was opened"));

/** An agent's sandbox whose every ask dies: a tool that touches no port never asks it. */
const NO_AGENT_SANDBOX: WorkspaceMcpAgentSandbox = Layer.mock(AgentSandbox)({});

/** An agent's sandbox that shares one port at a time by a link named for its session, the port shared kept by session; its every other ask dies. */
function sharingSandbox() {
  const shared = new Map<string, number>();

  const layer = Layer.mock(AgentSandbox)({
    share: (sessionId, port) =>
      Effect.sync(() => {
        shared.set(sessionId, port);

        return `https://${sessionId}-${port}.sandbox.test`;
      }),
    unshare: (sessionId) => Effect.sync(() => void shared.delete(sessionId)),
  });

  return { layer, shared };
}

/** The server's group over the test's database, the sandbox door, the browser, the agent's sandbox, and the page links given, and any services that stand in for the ones given, as a fetch a client is handed. */
const standingOver = (
  sandbox: InboxSandboxDoor = NO_SANDBOX,
  instead?: Layer.Layer<IntegrationConnect | HttpClient.HttpClient>,
  browser: WorkspaceMcpBrowser = noSandboxBrowserLayer,
  agentSandbox: WorkspaceMcpAgentSandbox = NO_AGENT_SANDBOX,
  pageLinks: Layer.Layer<PageLinks> = NO_PAGE_SANDBOX,
) =>
  Effect.gen(function* () {
    const base = Layer.merge(yield* doorServices, pageLinks);
    const services = instead === undefined ? base : Layer.merge(base, instead);

    const web = HttpRouter.toWebHandler(
      workspaceMcpApp({ sandbox: () => ({ files: sandbox }), browser, agentSandbox }).pipe(
        HttpRouter.provideRequest(services),
      ),
      { disableLogger: true },
    );

    yield* Effect.addFinalizer(() => Effect.promise(() => web.dispose()));

    return (input: string | URL | Request, init?: RequestInit) =>
      web.handler(new Request(input, init));
  });

const standing = standingOver();

/** A Claude Code agent started on a task, with a runner's bearer recorded for its conversation. */
const agentWithBearer = Effect.gen(function* () {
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

  return {
    userId,
    taskId: task.id,
    agentId: agent.id,
    organizationId: agent.organizationId,
    conversationId: agent.conversationId,
    bearer,
  };
});

/** An SDK client connected under the bearer to the server at the path given, our own unless another is named. */
function connected(
  fetch: typeof globalThis.fetch,
  bearer: string,
  path: string = WORKSPACE_MCP_PATH,
) {
  return Effect.promise(async () => {
    const client = new Client({ name: "runner-test", version: "1.0.0" });

    const transport = new StreamableHTTPClientTransport(new URL(`${ORIGIN}${path}`), {
      fetch,
      requestInit: { headers: { authorization: `Bearer ${bearer}` } },
    });

    // SAFETY: the SDK's transport is its own `Transport`; its optional members are typed without `undefined`, which this repository's `exactOptionalPropertyTypes` reads strictly.
    await client.connect(transport as Transport);

    return client;
  });
}

/** One raw JSON-RPC POST, as a client that is no SDK's sends it. */
function post(
  fetch: typeof globalThis.fetch,
  bearer: string | undefined,
  body: WireBoundaryInput,
  extra: Readonly<Record<string, string>> = {},
) {
  return Effect.promise(async () => {
    const headers = new Headers(extra);
    headers.set("content-type", "application/json");
    headers.set("accept", "application/json, text/event-stream");

    if (bearer !== undefined) headers.set("authorization", `Bearer ${bearer}`);

    const response = await fetch(`${ORIGIN}${WORKSPACE_MCP_PATH}`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });

    const text = await response.text();

    return { status: response.status, body: text.length > 0 ? JSON.parse(text) : undefined };
  });
}

/** A repository's setup script as the cloud setup tools answer it. */
interface Setup {
  readonly repository: string;
  readonly script: string;
}

/** A repository's run actions as the cloud setup tools answer them. */
interface RunActions {
  readonly repository: string;
  readonly actions: readonly { readonly command: string }[];
}

/** A tool's result as the server answers it, its first block's JSON. */
function firstJson<Called extends object>(called: Called) {
  // SAFETY: every result but a picture's is one text block (`app.ts`'s `toolResult`).
  const [content] = (called as { content: readonly { type: string; text: string }[] }).content;

  return JSON.parse(content?.text ?? "null");
}

const initialize = (protocolVersion: string) => ({
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: { protocolVersion, capabilities: {}, clientInfo: { name: "raw", version: "1" } },
});

it.layer(SUITE)("Vespin's MCP server", (it) => {
  it.effect("a wrong bearer, and a request with none, are refused before anything is read", () =>
    Effect.gen(function* () {
      const fetch = yield* standing;
      yield* agentWithBearer;

      const wrong = yield* post(
        fetch,
        randomBytes(32).toString("base64url"),
        initialize("2025-06-18"),
      );

      const none = yield* post(fetch, undefined, initialize("2025-06-18"));
      const sdk = yield* Effect.exit(connected(fetch, "not-the-bearer"));

      assert.equal(wrong.status, HOSTED_HTTP_STATUS.UNAUTHORIZED);
      assert.equal(none.status, HOSTED_HTTP_STATUS.UNAUTHORIZED);
      assert.equal(sdk._tag, "Failure");
    }),
  );

  it.effect("a bearer retired from the agent's conversation is refused from then on", () =>
    Effect.gen(function* () {
      const fetch = yield* standing;
      const agent = yield* agentWithBearer;

      const before = yield* post(fetch, agent.bearer, {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: INBOX_TOOL.LIST, arguments: { of: { agentId: agent.agentId } } },
      });

      yield* recordAgentRunnerToken(agent.userId, agent.agentId, null);

      const after = yield* post(fetch, agent.bearer, {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: INBOX_TOOL.LIST, arguments: { of: { agentId: agent.agentId } } },
      });

      assert.equal(before.status, HOSTED_HTTP_STATUS.OK);
      assert.equal(before.body.result.isError, false);
      assert.equal(after.status, HOSTED_HTTP_STATUS.UNAUTHORIZED);
    }),
  );

  it.effect(
    "edit_sandbox_setup and edit_run_action save the agent's own repository's setup script and run action for a starter who manages its workspace, and refuse one who is only a member",
    () =>
      Effect.gen(function* () {
        const fetch = yield* standing;
        const agent = yield* agentWithBearer;
        const client = yield* connected(fetch, agent.bearer);

        const save = (script: string) =>
          Effect.promise(() =>
            client.callTool({ name: "edit_sandbox_setup", arguments: { target: "setup", script } }),
          );

        const saved = yield* save("pnpm install");

        const addAction = (label: string) =>
          Effect.promise(() =>
            client.callTool({
              name: "edit_run_action",
              arguments: { edit: { operation: "add", label, command: "pnpm dev" } },
            }),
          );

        const added = yield* addAction("Dev server");

        yield* Database.use((db) =>
          db
            .update(member)
            .set({ role: "member" })
            .where(
              and(eq(member.organizationId, agent.organizationId), eq(member.userId, agent.userId)),
            ),
        );

        const refused = yield* save("rm -rf node_modules");

        const actionRefused = yield* addAction("Another");

        const read = yield* Effect.promise(() =>
          client.callTool({ name: "read_sandbox_setup", arguments: {} }),
        );

        yield* Effect.promise(() => client.close());

        assert.deepEqual(
          firstJson(saved).setups.map((each: Setup) => ({
            repository: each.repository,
            script: each.script,
          })),
          [{ repository: "acme/relay", script: "pnpm install" }],
        );
        assert.deepEqual(
          firstJson(added).runActions.map((list: RunActions) => ({
            repository: list.repository,
            commands: list.actions.map((action) => action.command),
          })),
          [{ repository: "acme/relay", commands: ["pnpm dev"] }],
        );
        assert.deepEqual([refused.isError, actionRefused.isError], [true, true]);
        assert.match(firstJson(refused).reason, /neither/u);
        assert.match(firstJson(actionRefused).reason, /neither/u);
        assert.deepEqual(
          [
            firstJson(read).setups.map((each: Setup) => each.script),
            firstJson(read).runActions.map((list: RunActions) => list.actions.length),
          ],
          [["pnpm install"], [1]],
        );
      }),
  );

  it.effect(
    "each integration is a server of its own, listing its provider's tools and forwarding a call on the member's own grant, and one not connected refusing as requiring sign-in",
    () =>
      Effect.gen(function* () {
        const agent = yield* agentWithBearer;
        yield* beginIntegrationSignIn(
          agent.userId,
          firstIntegrationAccount(agent.userId, "linear"),
          `state-${agent.userId}`,
        );
        yield* completeIntegrationSignIn(agent.userId, "linear", `state-${agent.userId}`);
        const heard = { calls: [], bearers: [] };

        const fetch = yield* standingOver(
          NO_SANDBOX,
          Layer.merge(LINEAR_AND_NOTION_CONNECT, linearServer(linearTokenOf(agent.userId), heard)),
        );

        const linear = yield* connected(
          fetch,
          agent.bearer,
          `${WORKSPACE_INTEGRATION_MCP_PATH}/linear`,
        );

        const notion = yield* connected(
          fetch,
          agent.bearer,
          `${WORKSPACE_INTEGRATION_MCP_PATH}/notion`,
        );

        const linearTools = yield* Effect.promise(() => linear.listTools());
        const drawn = yield* Effect.promise(() => linear.callTool({ name: "draw", arguments: {} }));

        const failed = yield* Effect.promise(() =>
          linear.callTool({ name: "fail", arguments: {} }),
        );

        const notionTools = yield* Effect.promise(() => notion.listTools());

        const unsigned = yield* Effect.promise(() =>
          notion.callTool({ name: "notion-search", arguments: {} }),
        );

        yield* Effect.promise(() => Promise.all([linear.close(), notion.close()]));

        assert.equal(linear.getServerVersion()?.name, "linear");
        assert.equal(linear.getInstructions(), INTEGRATION.linear.DESCRIPTION);
        assert.deepEqual(
          linearTools.tools.map((tool) => tool.name),
          ["list_issues", "create_issue", "fail", "draw", "attach"],
        );
        assert.equal(drawn.isError, undefined);
        assert.deepEqual(drawn.content, [
          { type: "text", text: "A chart:" },
          { type: "image", data: "iVBORw0KGgo=", mimeType: "image/png" },
        ]);
        assert.equal(failed.isError, true);
        assert.deepEqual(notionTools.tools, []);
        assert.equal(unsigned.isError, true);
        assert.deepEqual(
          [firstJson(unsigned).connection, firstJson(unsigned).requiresSignIn],
          ["notion", true],
        );
      }),
  );

  it.effect(
    "an integration server refuses a request without the runner's bearer, and a path that names no integration is not found",
    () =>
      Effect.gen(function* () {
        const agent = yield* agentWithBearer;
        const fetch = yield* standing;

        const ask = (path: string, bearer: string | undefined) =>
          Effect.promise(() =>
            fetch(`${ORIGIN}${path}`, {
              method: "POST",
              headers: {
                "content-type": "application/json",
                accept: "application/json, text/event-stream",
                ...(bearer !== undefined && { authorization: `Bearer ${bearer}` }),
              },
              body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
            }),
          );

        const unbearered = yield* ask(`${WORKSPACE_INTEGRATION_MCP_PATH}/linear`, undefined);
        const unknown = yield* ask(`${WORKSPACE_INTEGRATION_MCP_PATH}/luke`, agent.bearer);

        assert.equal(unbearered.status, 401);
        assert.equal(unknown.status, 404);
      }),
  );

  it.effect(
    "share_port shares a port of the agent's own sandbox at its members-only preview host, never the sandbox's route, and null stops sharing",
    () =>
      Effect.gen(function* () {
        const agent = yield* agentWithBearer;
        const admitted = Option.getOrThrow(yield* admitRunnerBearer(agent.bearer));
        const sessionId = `wrun_${randomUUID()}`;
        const now = new Date(yield* Clock.currentTimeMillis);
        yield* claimRuntimeSession(admitted.target, sessionId, now);
        const sandbox = sharingSandbox();

        const fetch = yield* standingOver(
          NO_SANDBOX,
          undefined,
          undefined,
          sandbox.layer,
          PAGE_SANDBOX,
        );

        const client = yield* connected(fetch, agent.bearer);

        const share = yield* Effect.promise(() =>
          client.callTool({ name: "share_port", arguments: { port: 3000 } }),
        );

        const sharedThen = [...sandbox.shared];

        const stop = yield* Effect.promise(() =>
          client.callTool({ name: "share_port", arguments: { port: null } }),
        );

        yield* Effect.promise(() => client.close());

        // The agent's preview host is its workspace's slug, its task's number, and its id's head, under the page sandbox's domain.
        const [workspace] = yield* (yield* Database)
          .select({ slug: organization.slug })
          .from(organization)
          .where(eq(organization.id, agent.organizationId));

        const host = `${workspace?.slug}-1-${agent.agentId.slice(0, 6)}.vespin.page`;
        assert.deepEqual(firstJson(share), {
          status: "accepted",
          port: 3000,
          url: `https://${host}/`,
        });
        assert.deepEqual(sharedThen, [[sessionId, 3000]]);
        assert.deepEqual(firstJson(stop), { status: "accepted", shared: null });
        assert.deepEqual([...sandbox.shared], []);
      }),
  );
});
