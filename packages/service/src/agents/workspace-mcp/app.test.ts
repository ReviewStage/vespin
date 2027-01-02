import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import { Database } from "@repo/database/core/query";
import { Redis } from "@repo/database/core/redis";
import { memberDb } from "@repo/database/core/scoped-db";
import { createAgent, recordAgentRunnerToken } from "@repo/database/models/agent-store";
import { readManagerChatPage } from "@repo/database/models/manager-chat-messages";
import { parseKeyRing } from "@repo/database/models/provider-key-seal";
import {
  linkSlackInstallation,
  saveSlackBotToken,
} from "@repo/database/models/slack-installation-store";
import { agentTable } from "@repo/database/schemas/agent";
import { member, user } from "@repo/database/schemas/auth";
import { conversations } from "@repo/database/schemas/storage";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { getTestDB, openManagerAgent, startTask } from "@repo/database/testing";
import { AGENT_TOOL, RETIRED_TOOL } from "@repo/features/agent-tools";
import { AGENT_PAYER } from "@repo/features/agent-wire";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { INBOX_ASK, INBOX_TOOL } from "@repo/features/inbox-wire";
import { COMPUTER_ACTION } from "@repo/features/machine-command-wire";
import { encodeMention, MENTION_KIND } from "@repo/features/mention-link";
import { PAGE_SANDBOX_ORIGIN } from "@repo/features/page-frame";
import { RECORDING_FAILURE } from "@repo/features/recording-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { Viewer, type WireBoundaryInput } from "@repo/wire";
import { and, eq } from "drizzle-orm";
import { Cause, Clock, Effect, ErrorReporter, Layer, Option, Redacted, Result } from "effect";
import { type HttpClient, HttpRouter } from "effect/http";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { vi } from "vitest";
import { ACTION_RESULT_STATUS } from "../../core.js";
import { DiscordServer, discordServerOver } from "../../discord/discord-server.js";
import { HostedEnvironment } from "../../environment.js";
import { HOSTED_HTTP_STATUS } from "../../http/http.js";
import { taskInboxItems } from "../../inbox/inbox-store.js";
import type { IntegrationConnect } from "../../integrations/integration-connect.js";
import { PageLinks } from "../../pages/page-links.js";
import { modelCatalogOf } from "../../providers/model-catalog.js";
import { SlackApp, slackAppService } from "../../slack/slack-app.js";
import { SlackBot, type SlackWebApi, slackBotOver } from "../../slack/slack-bot.js";
import { noSandboxBrowserLayer } from "../../testing/agent-browser-fake.js";
import { AGENT_KEY_RING } from "../../testing/agent-credentials.js";
import { SIZED_PNG } from "../../testing/agents-app-support.js";
import { memoryBlobStore } from "../../testing/blob-store-fake.js";
import { NO_GITHUB } from "../../testing/github-app-fake.js";
import { noHostedEnvironment } from "../../testing/hosted-environment.js";
import {
  CONNECTOR_ASKED_NOTHING,
  integrationConnectOf,
} from "../../testing/integration-connect.js";
import { LinearApp, linearAppService } from "../../triggers/linear/linear-app-config.js";
import { SentryApp, sentryAppService } from "../../triggers/sentry/sentry-app-config.js";
import type { RecordingStart } from "../browser/sandbox-recorder.js";
import type { InboxSandboxDoor } from "../coder-host/inbox-image.js";
import {
  type DesktopPoint,
  SandboxDesktop,
  type SandboxDesktopService,
} from "../desktop/sandbox-desktop.js";
import type { SandboxRecordingRead } from "../sandbox-recording-read.js";
import { AgentSandbox } from "../terminal/agent-sandbox.js";
import { TOOL_CATALOG } from "../tool-catalog/catalog.js";
import {
  WORKSPACE_GATEWAY_MCP_PATH,
  WORKSPACE_INTEGRATION_MCP_PATH,
  WORKSPACE_MCP_PATH,
  type WorkspaceMcpAgentSandbox,
  type WorkspaceMcpBrowser,
  type WorkspaceMcpDesktop,
  workspaceMcpApp,
} from "./app.js";
import { runnerTokenDigest } from "./bearer.js";

const blobs = memoryBlobStore();

const SUITE = Layer.mergeAll(getTestDB(), memorySandbox().layer, blobs.layer);

const ORIGIN = "https://app.test";

const NO_INTEGRATIONS = integrationConnectOf(() => ({
  ...CONNECTOR_ASKED_NOTHING,
  configured: false,
}));

const NO_SLACK = Layer.succeed(SlackBot, slackBotOver(undefined));

const NO_PAGE_SANDBOX = Layer.succeed(PageLinks, { sandbox: undefined });

const PAGE_SANDBOX = Layer.succeed(PageLinks, {
  sandbox: {
    origin: PAGE_SANDBOX_ORIGIN,
    key: Redacted.make("synthetic-page-link-key-for-tests-only-0000"),
    appOrigins: [ORIGIN],
  },
});

const doorServices = Effect.gen(function* () {
  return Layer.mergeAll(
    memorySandbox().layer,
    blobs.layer,
    Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
    Layer.succeed(Redis, yield* Redis),
    Layer.succeed(Database, yield* Database),
    Layer.succeed(Clock.Clock, yield* Clock.Clock),
    NO_GITHUB,
    modelCatalogOf([]),
    NO_INTEGRATIONS,
    Layer.succeed(HostedEnvironment, noHostedEnvironment),
    Layer.succeed(LinearApp, linearAppService(undefined, [])),
    Layer.succeed(SentryApp, sentryAppService(undefined, [])),
    Layer.succeed(SlackApp, slackAppService(undefined, [])),
    Layer.succeed(DiscordServer, discordServerOver(undefined)),
    NO_PAGE_SANDBOX,
  );
});

const NO_SANDBOX: InboxSandboxDoor = () => Promise.reject(new Error("the sandbox was opened"));

const NO_AGENT_SANDBOX: WorkspaceMcpAgentSandbox = Layer.mock(AgentSandbox)({});

const NO_DESKTOP: WorkspaceMcpDesktop = Layer.mock(SandboxDesktop)({});

const SANDBOX_SESSION = "wrun_desktop_fixture";

const HELLO_WINDOW = { id: "0x00a00003", pid: 4242, wmClass: "hello.Hello", title: "Hello" };

const HELLO_BOUNDS = { x: 100, y: 50, width: 400, height: 300 };

interface DesktopRecorderFake {
  readonly start?: RecordingStart;
  readonly stop?: SandboxRecordingRead;
}

function desktopFake(recorder: DesktopRecorderFake = {}) {
  const clicks: { readonly session: string; readonly at: DesktopPoint }[] = [];
  const touched: string[] = [];

  const touch = (verb: string) => Effect.sync(() => void touched.push(verb));

  const service: SandboxDesktopService = {
    ensure: () => Effect.die("the fake desktop stands without ensure"),
    listWindows: () => Effect.as(touch("windows"), [HELLO_WINDOW]),
    screenshot: () => Effect.as(touch("shot"), { png: SIZED_PNG, bounds: HELLO_BOUNDS }),
    activate: () => touch("activate"),
    moveMouse: () => touch("move"),
    click: (session, at) => Effect.sync(() => void clicks.push({ session, at })),
    mouseButton: () => touch("button"),
    scroll: () => touch("scroll"),
    typeText: () => touch("type"),
    pressKey: () => touch("key"),
    startRecording: () =>
      Effect.as(touch("record"), recorder.start ?? { ok: true, running: false }),
    markRecording: (_session, mark) =>
      Effect.as(touch("mark"), { ok: true as const, mark: { ...mark, timeMs: 0 } }),
    stopRecording: () =>
      Effect.as(touch("stop"), recorder.stop ?? { ok: false, reason: RECORDING_FAILURE.NONE }),
  };

  return { layer: Layer.succeed(SandboxDesktop, service), clicks, touched };
}

const standingOver = (
  sandbox: InboxSandboxDoor = NO_SANDBOX,
  instead?: Layer.Layer<IntegrationConnect | HttpClient.HttpClient> | Layer.Layer<never>,
  browser: WorkspaceMcpBrowser = noSandboxBrowserLayer,
  agentSandbox: WorkspaceMcpAgentSandbox = NO_AGENT_SANDBOX,
  pageLinks: Layer.Layer<PageLinks> = NO_PAGE_SANDBOX,
  desktop: WorkspaceMcpDesktop = NO_DESKTOP,
  slackBot: Layer.Layer<SlackBot> = NO_SLACK,
) =>
  Effect.gen(function* () {
    const base = Layer.mergeAll(yield* doorServices, pageLinks, slackBot);
    const services = instead === undefined ? base : Layer.merge(base, instead);

    const web = HttpRouter.toWebHandler(
      workspaceMcpApp({
        sandbox: () => sandbox,
        browser,
        agentSandbox,
        desktop,
      }).pipe(HttpRouter.provideRequest(services)),
      { disableLogger: true },
    );

    yield* Effect.addFinalizer(() => Effect.promise(() => web.dispose()));

    return (input: string | URL | Request, init?: RequestInit) =>
      web.handler(new Request(input, init));
  });

const standing = standingOver();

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

function cloudAgentWith(desktop: WorkspaceMcpDesktop, instead?: Layer.Layer<never>) {
  return Effect.gen(function* () {
    const fetch = yield* standingOver(undefined, instead, undefined, undefined, undefined, desktop);

    const agent = yield* agentWithBearer;

    yield* Database.use((db) =>
      db
        .update(conversations)
        .set({ runtimeSessionId: SANDBOX_SESSION })
        .where(eq(conversations.id, agent.conversationId)),
    );

    return yield* connected(fetch, agent.bearer);
  });
}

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

interface Setup {
  readonly repository: string;
  readonly script: string;
}

interface RunActions {
  readonly repository: string;
  readonly actions: readonly { readonly command: string }[];
}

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

  it.effect.each([
    { access: GITHUB_ACCESS.TOKEN, scoped: true },
    { access: GITHUB_ACCESS.APP, scoped: false },
  ])(
    "a call by an agent on $access access carries an Agent viewer of its task and token scope",
    ({ access, scoped }) =>
      Effect.gen(function* () {
        const fetch = yield* standing;
        const agent = yield* agentWithBearer;

        yield* Database.use((db) =>
          db
            .update(agentTable)
            .set({ githubAccess: access, repository: "Acme/Relay" })
            .where(eq(agentTable.id, agent.agentId)),
        );

        const tool = TOOL_CATALOG.get(AGENT_TOOL.LIST_MODELS);
        assert.ok(tool);

        const run = yield* Effect.acquireRelease(
          Effect.sync(() => vi.spyOn(tool, "run")),
          (spy) => Effect.sync(() => spy.mockRestore()),
        );

        const client = yield* connected(fetch, agent.bearer);
        yield* Effect.promise(() => client.callTool({ name: tool.name, arguments: {} }));
        yield* Effect.promise(() => client.close());

        assert.deepEqual(
          run.mock.calls.map(([, , { viewer }]) => viewer),
          [
            Option.some(
              Viewer.cases.Agent.make({
                agentId: agent.agentId,
                userId: agent.userId,
                scope: {
                  taskId: agent.taskId,
                  repository: scoped ? { ownerId: agent.userId, repository: "acme/relay" } : null,
                },
                side: {
                  soleReader: null,
                  seesPrivate: false,
                  privateManagerId: null,
                },
              }),
            ),
          ],
        );
      }),
  );

  it.effect("an inbox_post retried, after its first call or beside it, keeps one message", () =>
    Effect.gen(function* () {
      const fetch = yield* standing;
      const agent = yield* agentWithBearer;

      const person = encodeMention(
        { kind: MENTION_KIND.PERSON, userId: agent.userId },
        { workspace: "acme", repository: null },
      );

      const ask = {
        key: "base",
        to: `[@Ada](${person})`,
        title: "Which base?",
        body: "Rebase onto main?",
        ask: { type: INBOX_ASK.ANSWER },
      };

      const note = { key: "base", body: "The rebase is clean." };
      const beside = { key: "base", body: "The tests pass." };

      const call = (input: WireBoundaryInput) =>
        post(fetch, agent.bearer, {
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name: INBOX_TOOL.POST, arguments: input },
        });

      const twice = (input: WireBoundaryInput) =>
        Effect.all([call(input), call(input)], { concurrency: "unbounded" });

      const asked = [...(yield* twice(ask)), yield* call(ask)];
      yield* TestClock.adjust("1 second");
      const noted = [yield* call(note), yield* call(note)];
      yield* TestClock.adjust("1 second");
      const paired = yield* twice(beside);

      for (const { body } of [...asked, ...noted, ...paired]) {
        assert.equal(body.result.isError, false, JSON.stringify(body));
        assert.equal(firstJson(body.result).status, ACTION_RESULT_STATUS.ACCEPTED);
      }

      const items = yield* taskInboxItems(yield* memberDb(agent.userId), agent.taskId);

      assert.deepEqual(
        items.map((item) => item.thread?.map((message) => message.text)),
        [[ask.body, note.body, beside.body]],
      );
    }),
  );

  it.effect(
    "share_port is offered, or named by another tool, to an agent only where the deployment has preview links",
    () =>
      Effect.gen(function* () {
        const agent = yield* agentWithBearer;

        const offersShare = (pageLinks: Layer.Layer<PageLinks>) =>
          Effect.gen(function* () {
            const fetch = yield* standingOver(
              NO_SANDBOX,
              undefined,
              noSandboxBrowserLayer,
              NO_AGENT_SANDBOX,
              pageLinks,
            );

            const client = yield* connected(fetch, agent.bearer);
            const { tools } = yield* Effect.promise(() => client.listTools());

            return tools.some(
              (tool) =>
                tool.name === AGENT_TOOL.SHARE_PORT ||
                tool.description?.includes(AGENT_TOOL.SHARE_PORT) === true,
            );
          });

        assert.deepEqual(
          [yield* offersShare(NO_PAGE_SANDBOX), yield* offersShare(PAGE_SANDBOX)],
          [false, true],
        );
      }),
  );

  it.effect(
    "edit_sandbox_setup and edit_run_action save the agent's own repository's setup script and run action for a starter who manages its workspace, and are neither offered to nor run for one who is only a member",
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

        const offered = yield* Effect.promise(() => client.listTools());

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
        assert.deepEqual(
          ["read_sandbox_setup", "edit_sandbox_setup", "edit_run_action"].filter((name) =>
            offered.tools.some((tool) => tool.name === name),
          ),
          ["read_sandbox_setup"],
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
    "save_automation is listed in place of create_automation and update_automation, and both old names still make and change an automation through it",
    () =>
      Effect.gen(function* () {
        const fetch = yield* standing;
        const agent = yield* agentWithBearer;
        const client = yield* connected(fetch, agent.bearer);
        const { tools } = yield* Effect.promise(() => client.listTools());

        const call = (name: string, input: Parameters<Client["callTool"]>[0]["arguments"]) =>
          Effect.map(
            Effect.promise(() => client.callTool({ name, arguments: input })),
            (called) => firstJson(called),
          );

        const made = yield* call(RETIRED_TOOL.CREATE_AUTOMATION, {
          name: "Weekly check",
          prompt: "Check the week.",
          trigger: { kind: "schedule", cron: "0 9 * * 1", timezone: "Europe/London" },
          agentId: agent.agentId,
          repositories: [],
          scope: "personal",
          archiveSuccessful: false,
        });

        const changed = yield* call(RETIRED_TOOL.UPDATE_AUTOMATION, {
          automationId: made.automation.id,
          prompt: "Check the month.",
        });

        yield* Effect.promise(() => client.close());

        assert.deepEqual(
          [
            AGENT_TOOL.SAVE_AUTOMATION,
            RETIRED_TOOL.CREATE_AUTOMATION,
            RETIRED_TOOL.UPDATE_AUTOMATION,
          ].filter((name) => tools.some((tool) => tool.name === name)),
          [AGENT_TOOL.SAVE_AUTOMATION],
        );
        assert.deepEqual(
          [made.created, changed.created, changed.automation.id],
          [true, false, made.automation.id],
        );
        assert.deepEqual(
          [changed.automation.name, changed.automation.prompt, changed.automation.trigger],
          [
            "Weekly check",
            "Check the month.",
            { kind: "schedule", cron: "0 9 * * 1", timezone: "Europe/London" },
          ],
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
    "the connections gateway lists search_tools and call_tool, always loaded, and refuses a connection the agent was not handed",
    () =>
      Effect.gen(function* () {
        const agent = yield* agentWithBearer;
        const fetch = yield* standing;
        const client = yield* connected(fetch, agent.bearer, WORKSPACE_GATEWAY_MCP_PATH);

        const listed = yield* Effect.promise(() => client.listTools());

        const searched = yield* Effect.promise(() =>
          client.callTool({ name: "search_tools", arguments: { query: "create a deployment" } }),
        );

        const called = yield* Effect.promise(() =>
          client.callTool({
            name: "call_tool",
            arguments: { server: "vercel", tool: "create_deployment", arguments: {} },
          }),
        );

        yield* Effect.promise(() => client.close());

        assert.deepEqual(
          listed.tools.map((tool) => [tool.name, tool._meta?.["anthropic/alwaysLoad"]]),
          [
            ["search_tools", true],
            ["call_tool", true],
          ],
        );
        assert.deepEqual(firstJson(searched).tools, []);
        assert.equal(called.isError, true);
        assert.match(firstJson(called).error, /No connection named "vercel"/);
      }),
  );

  it.effect(
    "a cloud agent's computer clicks on its own sandbox's desktop by default, at the window's origin plus the screenshot's point",
    () =>
      Effect.gen(function* () {
        const desktop = desktopFake();
        const client = yield* cloudAgentWith(desktop.layer);

        const clicked = yield* Effect.promise(() =>
          client.callTool({
            name: AGENT_TOOL.COMPUTER,
            arguments: { action: COMPUTER_ACTION.CLICK, app: "hello", target: { x: 10, y: 20 } },
          }),
        );

        yield* Effect.promise(() => client.close());

        assert.equal(clicked.isError, false);
        assert.deepEqual(desktop.clicks, [{ session: SANDBOX_SESSION, at: { x: 110, y: 70 } }]);
        assert.equal(firstJson(clicked).done, COMPUTER_ACTION.CLICK);
      }),
  );

  it.effect("a tool that dies is answered as failed and its defect reported once", () =>
    Effect.gen(function* () {
      const defect = new TypeError("the desktop broke");
      const reported: unknown[] = [];

      const reporting = ErrorReporter.layer([
        ErrorReporter.make(({ cause }) => reported.push(Cause.squash(cause))),
      ]);

      const client = yield* cloudAgentWith(
        Layer.mock(SandboxDesktop)({
          ensure: () => Effect.die(defect),
          listWindows: () => Effect.die(defect),
        }),
        reporting,
      );

      const failed = yield* Effect.promise(() =>
        client.callTool({
          name: AGENT_TOOL.COMPUTER,
          arguments: { action: COMPUTER_ACTION.CLICK, app: "hello", target: { x: 10, y: 20 } },
        }),
      );

      yield* Effect.promise(() => client.close());

      expect(failed.isError).toBe(true);
      expect(reported).toEqual([defect]);
    }),
  );

  it.effect("the sandbox's desktop refuses a point that rounds past the window's edge", () =>
    Effect.gen(function* () {
      const desktop = desktopFake();
      const client = yield* cloudAgentWith(desktop.layer);

      const refused = yield* Effect.promise(() =>
        client.callTool({
          name: AGENT_TOOL.COMPUTER,
          arguments: {
            action: COMPUTER_ACTION.CLICK,
            app: "hello",
            target: { x: HELLO_BOUNDS.width - 0.25, y: 20 },
          },
        }),
      );

      yield* Effect.promise(() => client.close());

      assert.equal(refused.isError, true);
      assert.deepEqual(desktop.clicks, []);
    }),
  );

  it.effect.each([
    {
      called: "record while one runs",
      recorder: { start: { ok: true, running: true } },
      arguments: { action: COMPUTER_ACTION.RECORD, app: "hello" },
      reason: /already runs/u,
    },
    {
      called: "stop_recording with none running",
      recorder: {},
      arguments: { action: COMPUTER_ACTION.STOP_RECORDING },
      reason: /no recording runs/u,
    },
  ] as const)("the sandbox's desktop refuses $called", ({ recorder, arguments: called, reason }) =>
    Effect.gen(function* () {
      const desktop = desktopFake(recorder);
      const client = yield* cloudAgentWith(desktop.layer);

      const refused = yield* Effect.promise(() =>
        client.callTool({ name: AGENT_TOOL.COMPUTER, arguments: called }),
      );

      yield* Effect.promise(() => client.close());

      assert.equal(refused.isError, true);
      assert.match(firstJson(refused).reason, reason);
    }),
  );

  it.effect("the sandbox's desktop refuses an element number and points to x and y", () =>
    Effect.gen(function* () {
      const desktop = desktopFake();
      const client = yield* cloudAgentWith(desktop.layer);

      const refused = yield* Effect.promise(() =>
        client.callTool({
          name: AGENT_TOOL.COMPUTER,
          arguments: {
            action: COMPUTER_ACTION.CLICK,
            app: "hello",
            target: { element_index: 3 },
          },
        }),
      );

      yield* Effect.promise(() => client.close());

      assert.equal(refused.isError, true);
      assert.match(firstJson(refused).reason, /x and y/u);
      assert.deepEqual([desktop.clicks, desktop.touched], [[], []]);
    }),
  );

  it.effect(
    "chat_send reads a lone thread_ts as thread and ignores an old replaces, and refuses thread_ts beside thread or another unknown key",
    () =>
      Effect.gen(function* () {
        const fetch = yield* standing;
        const { userId } = yield* agentWithBearer;
        const manager = yield* openManagerAgent(userId);
        const bearer = randomBytes(32).toString("base64url");
        yield* recordAgentRunnerToken(userId, manager.id, runnerTokenDigest(bearer));
        const client = yield* connected(fetch, bearer);

        const send = (text: string, place: Readonly<Record<string, string>>) =>
          Effect.promise(() =>
            client.callTool({
              name: AGENT_TOOL.SEND_TO_USER,
              arguments: { text, intent: "quiet", ...place },
            }),
          );

        const chat = Effect.flatMap(memberDb(userId), (db) =>
          readManagerChatPage(db, manager.id, { limit: 10 }),
        );

        const topLevel = yield* send("On it.", { thread_ts: "new" });
        assert.equal(topLevel.isError, false, JSON.stringify(topLevel));
        const [root] = yield* chat;
        assert.ok(root);
        const reply = yield* send("Done.", { thread_ts: root.id, replaces: root.id });
        assert.equal(reply.isError, false, JSON.stringify(reply));

        const both = yield* send("Twice.", { thread: "new", thread_ts: root.id });
        const unknown = yield* send("Odd.", { thread_ts: "new", channel: "C1" });
        const { tools } = yield* Effect.promise(() => client.listTools());
        const lines = yield* chat;
        yield* Effect.promise(() => client.close());

        assert.equal(both.isError, true);
        assert.match(firstJson(both).reason, /pass thread alone.*leave thread_ts out/u);
        assert.equal(unknown.isError, true);
        assert.match(firstJson(unknown).reason, /`chat_send` takes no `channel`/u);
        assert.deepEqual(
          new Map(lines.map((line) => [line.text, line.threadRoot])),
          new Map([
            ["On it.", null],
            ["Done.", root.id],
          ]),
        );

        const schema = tools.find((tool) => tool.name === AGENT_TOOL.SEND_TO_USER)?.inputSchema;
        assert.ok(schema?.properties?.thread);
        assert.equal(schema.properties.thread_ts, undefined);
        assert.equal(schema.properties.replaces, undefined);
      }),
  );

  it.effect("send_slack_message with thread_ts is refused by name and posts nothing to Slack", () =>
    Effect.gen(function* () {
      const posted: string[] = [];

      const slack: SlackWebApi = (method) =>
        Effect.sync(() => {
          if (method === "chat.postMessage") posted.push(method);

          return {
            ok: true,
            team_id: "T1",
            team: "Team",
            user_id: "UBOT",
            channels: [{ id: "C1", name: "release", is_member: true }],
            channel: "C1",
            ts: "1700000000.000001",
          };
        });

      const fetch = yield* standingOver(
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        Layer.succeed(SlackBot, slackBotOver(slack)),
      );

      const agent = yield* agentWithBearer;
      const { organizationId, userId } = agent;
      const team = { organizationId, teamId: "T1" };

      yield* linkSlackInstallation({
        ...team,
        teamName: "Team",
        teamUrl: "https://team.slack.com/",
        userId,
      });
      yield* saveSlackBotToken(Result.getOrThrow(parseKeyRing(AGENT_KEY_RING)), {
        ...team,
        token: Redacted.make("synthetic-bot-token"),
        botUserId: "UBOT",
        botId: "B1",
        appId: "A1",
        scopes: ["chat:write"],
        enterpriseId: null,
        isEnterpriseInstall: false,
      });
      const client = yield* connected(fetch, agent.bearer);

      const send = (thread: Readonly<Record<string, string>>) =>
        Effect.promise(() =>
          client.callTool({
            name: AGENT_TOOL.SEND_SLACK_MESSAGE,
            arguments: { channel: "C1", text: "Shipped.", ...thread },
          }),
        );

      const refused = yield* send({ thread_ts: "1700000000.000000" });
      const postedByRefused = posted.length;
      const sent = yield* send({ thread: "1700000000.000000" });
      yield* Effect.promise(() => client.close());

      assert.equal(refused.isError, true);
      assert.match(
        firstJson(refused).reason,
        /`send_slack_message` takes no `thread_ts`; it takes `text`, `channel`, `member`, `thread`/u,
      );
      assert.equal(postedByRefused, 0);
      assert.equal(sent.isError, false, JSON.stringify(sent));
      assert.equal(posted.length, 1);
    }),
  );
});
