import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import { Database } from "@repo/database/core/query";
import { writeAccountPreferences } from "@repo/database/models/account-store";
import { listAgentBrowserTabs } from "@repo/database/models/agent-browser-tabs";
import { createAgent, recordAgentRunnerToken } from "@repo/database/models/agent-store";
import { DESCRIPTION_ATTACHMENT_KEEP } from "@repo/database/models/description-attachments";
import {
  readManagerChatPage,
  writeManagerChatMessage,
} from "@repo/database/models/manager-chat-messages";
import { parseKeyRing } from "@repo/database/models/provider-key-seal";
import { claimRuntimeSession } from "@repo/database/models/recorded-session";
import {
  linkSlackInstallation,
  saveSlackBotToken,
} from "@repo/database/models/slack-installation-store";
import { createTask } from "@repo/database/models/task-store";
import { agentTable } from "@repo/database/schemas/agent";
import { member, organization, user } from "@repo/database/schemas/auth";
import { inboxItem } from "@repo/database/schemas/inbox";
import { conversations, messages, turns } from "@repo/database/schemas/storage";
import { task as taskTable } from "@repo/database/schemas/task";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import {
  experimentInTestWorkspace,
  getTestDB,
  openWorkspace,
  startTask,
} from "@repo/database/testing";
import { AGENT_KIND, AGENT_MACHINE, AGENT_PAYER, type AgentKind } from "@repo/features/agent-wire";
import { BROWSER_AGENT_ACTION } from "@repo/features/browser-agent-actions";
import { descriptionAttachmentAddress } from "@repo/features/description-attachment-link";
import { INBOX_TOOL } from "@repo/features/inbox-wire";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { encodeMention, MENTION_KIND } from "@repo/features/mention-link";
import { PAGE_SANDBOX_ORIGIN } from "@repo/features/page-frame";
import { PICTURE_MEDIA_TYPE, PICTURE_TYPE, type Picture } from "@repo/features/picture-wire";
import { TASK_STATUS } from "@repo/features/task-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { EXPERIMENT } from "@repo/settings";
import {
  TURN_ORIGIN,
  TURN_STATUS,
  type UnparsedWireValue,
  unparsedWire,
  type WireBoundaryInput,
} from "@repo/wire";
import { webmBytes } from "@repo/wire/testing";
import { and, eq } from "drizzle-orm";
import { Clock, Effect, Layer, Option, Redacted, Result } from "effect";
import { Base64 } from "effect/encoding";
import { type HttpClient, HttpRouter } from "effect/http";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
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
import { keepDescriptionFileBytes } from "../../storage/attachment-keeps.js";
import type { CommentToolName } from "../../tasks/comment-tools.js";
import { PICTURE_LOOK_REFUSAL, pictureNotLooked } from "../../tasks/picture-look.js";
import {
  agentBrowserTestLayer,
  fakeCdpPeer,
  noSandboxBrowserLayer,
} from "../../testing/agent-browser-fake.js";
import { memoryBlobStore } from "../../testing/blob-store-fake.js";
import { experimentWordsIn } from "../../testing/experiment-words.js";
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
import { BROWSER_TOOL_REFUSAL } from "../browser/browser-tool.js";
import {
  type AgentDoorSeams,
  runAgentComment,
  runAgentEditDescription,
  runAgentLookAtPicture,
  runAgentOpenPullRequest,
  runAgentPostPullRequestEvidence,
  runAgentShowMedia,
  runAgentShowPage,
} from "../coder-host/agent-doors.js";
import { DESCRIPTION_EDIT_REFUSAL } from "../coder-host/description-edit.js";
import { postToInbox } from "../coder-host/inbox.js";
import { runAgentInbox } from "../coder-host/inbox-door.js";
import type { InboxSandboxDoor } from "../coder-host/inbox-image.js";
import { runComputerTool } from "../computer-tool.js";
import type { AdmittedConversation } from "../sessions/admitted-conversation.js";
import { AgentSandbox } from "../terminal/agent-sandbox.js";
import {
  isServedTool,
  listedTool,
  refusedByDoor,
  TOOL_CATALOG,
  type WorkspaceMcpServices,
} from "../tool-catalog/catalog.js";
import { GATES, TOOL_GATE, type ToolGate } from "../tool-catalog/gates.js";
import {
  WORKSPACE_INTEGRATION_MCP_PATH,
  WORKSPACE_MCP_PATH,
  WORKSPACE_MCP_PROTOCOL_VERSIONS,
  type WorkspaceMcpAgentSandbox,
  type WorkspaceMcpBrowser,
  workspaceMcpApp,
} from "./app.js";
import { admitRunnerBearer, runnerTokenDigest } from "./bearer.js";
import { NATIVE_CALL_KEY_WINDOW_MS } from "./call-key.js";
import { workspaceMcpDoorSeams } from "./door-seams.js";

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

/** A picture's bytes: a PNG's signature and a few more, which is all the store reads of them. */
const PICTURE: Picture = {
  contentType: PICTURE_TYPE.PNG,
  bytes: Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7, 7, 7]),
};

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

/** A sandbox holding the files given by absolute path, each read as one stream; the paths asked for are kept. */
function sandboxWith(files: Readonly<Record<string, string>>) {
  const asked: string[] = [];

  const door: InboxSandboxDoor = () =>
    Promise.resolve({
      checkout: "/workspace/repository",
      readFile: ({ path }: { path: string }) => {
        asked.push(path);
        const text = files[path];

        if (text === undefined) return Promise.resolve(null);

        return Promise.resolve(
          new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(new TextEncoder().encode(text));
              controller.close();
            },
          }),
        );
      },
    });

  return { door, asked };
}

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

/** A member of the agent's workspace its task is assigned to, by their id. */
function assignedTo(agent: { readonly organizationId: string; readonly taskId: string }) {
  return Effect.gen(function* () {
    const db = yield* Database;
    const assignee = `user-${randomUUID()}`;
    yield* db.insert(user).values({ id: assignee, name: "Ada", email: `${assignee}@app.test` });
    yield* db.insert(member).values({
      id: randomUUID(),
      organizationId: agent.organizationId,
      userId: assignee,
      role: "member",
      createdAt: new Date(),
    });
    yield* db.update(taskTable).set({ assigneeId: assignee }).where(eq(taskTable.id, agent.taskId));

    return assignee;
  });
}

/** A Codex agent on a task in no repository, with a runner's bearer recorded for its conversation. */
/** An agent with a bearer, started by another agent of its starter's of the kind given. */
const agentStartedBy = (kind: AgentKind) =>
  Effect.gen(function* () {
    const agent = yield* agentWithBearer;

    const started = yield* createAgent(agent.userId, {
      taskId: null,
      workspaceId: agent.organizationId,
      idempotencyKey: randomUUID(),
      model: "anthropic/claude-opus-5.5",
      effort: "high",
      repository: null,
      descriptionSnapshot: null,
      prompt: null,
      runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
      payer: AGENT_PAYER.CLAUDE_SUBSCRIPTION,
    });

    const starter = Option.getOrThrow(started).agent;
    yield* Database.use((db) =>
      Effect.all([
        db.update(agentTable).set({ kind }).where(eq(agentTable.id, starter.id)),
        db
          .update(agentTable)
          .set({ startedByAgentId: starter.id })
          .where(eq(agentTable.id, agent.agentId)),
      ]),
    );

    return agent;
  });

const agentInNoRepositoryWithBearer = Effect.gen(function* () {
  const db = yield* Database;
  const userId = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` });
  const organizationId = yield* openWorkspace(userId);

  const started = yield* createAgent(userId, {
    taskId: (yield* createTask(userId, { organizationId })).id,
    descriptionSnapshot: null,
    prompt: "Chart the funnel",
    idempotencyKey: randomUUID(),
    model: "openai/gpt-5.5",
    effort: "high",
    repository: null,
    runtime: CONVERSATION_RUNTIME.CODEX,
    payer: AGENT_PAYER.CHATGPT_SUBSCRIPTION,
  });

  const agent = Option.getOrThrow(started).agent;
  const bearer = randomBytes(32).toString("base64url");
  yield* recordAgentRunnerToken(userId, agent.id, runnerTokenDigest(bearer));

  return { userId, agentId: agent.id, bearer };
});

/** What a fake Chromium's page answers beside its targets, as Chrome does for a screenshot of it. */
const PAGE_ANSWERS: ReadonlyMap<string, { readonly result: unknown }> = new Map([
  ["Target.attachToTarget", { result: { sessionId: "session-tab-1" } }],
  ["Target.detachFromTarget", { result: {} }],
  ["Target.activateTarget", { result: {} }],
  [
    "Page.getLayoutMetrics",
    {
      result: {
        cssLayoutViewport: { clientWidth: 1280, clientHeight: 800 },
        cssVisualViewport: { pageX: 0, pageY: 0, clientWidth: 1280, clientHeight: 800 },
      },
    },
  ],
  ["Runtime.evaluate", { result: { result: { value: "complete" } } }],
  ["Page.captureScreenshot", { result: { data: "/9j/AAAA" } }],
]);

/** The session a native agent's sandbox is tagged with, as its conversation records it. */
const SESSION = "runner_session_fixture";

/** An agent with a bearer whose conversation records its runner's session, as one whose runner started does; its conversation's id beside. */
const agentInSandbox = Effect.gen(function* () {
  const agent = yield* agentWithBearer;
  const admitted = Option.getOrThrow(yield* admitRunnerBearer(agent.bearer));
  const { conversationId } = admitted.target;
  yield* Database.use((db) =>
    db
      .update(conversations)
      .set({ runtimeSessionId: SESSION })
      .where(eq(conversations.id, conversationId)),
  );

  return { ...agent, conversationId };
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

/** Connects the Slack bot to the agent's workspace, its token sealed with a fresh ring, whose agents are offered the Slack tools only then. */
const slackBotConnected = (agent: { readonly userId: string; readonly organizationId: string }) =>
  Effect.gen(function* () {
    const ring = Result.getOrThrow(
      parseKeyRing(Redacted.make(`1:${randomBytes(32).toString("base64")}`)),
    );

    const { organizationId, userId } = agent;
    yield* linkSlackInstallation({ organizationId, teamId: "T0001", teamName: "Team", userId });
    yield* saveSlackBotToken(ring, {
      organizationId,
      teamId: "T0001",
      token: Redacted.make("xoxb-test"),
      botUserId: "U0BOT",
      botId: "B0BOT",
      appId: "A0APP",
      scopes: ["chat:write"],
      enterpriseId: null,
      isEnterpriseInstall: false,
    });
  });

/** The Slack tools, offered only where the agent's workspace connected the Slack bot. */
const SLACK_TOOLS = [
  "list_slack_channels",
  "send_slack_message",
  "read_slack",
  "react_slack",
] as const;

/** The agent tools about the workspace's agents, tasks, automations, and memory, each of whose catalog entries names its own run (`tool-catalog/catalog.ts`'s `agentTool`). */
const AGENT_TOOLS = [
  "read_page",
  "start_agent",
  "stop_agent",
  "list_agents",
  "read_agent",
  "read_agent_changes",
  "message_agent",
  "add_suggestion",
  "update_agent",
  "archive_agent",
  "unarchive_agent",
  "list_models",
  "list_machines",
  "list_tasks",
  "read_task",
  "create_task",
  "update_task",
  "create_section",
  "delete_section",
  "list_workspace_members",
  "list_automations",
  "create_automation",
  "update_automation",
  "delete_automation",
  "run_automation",
  "save_memory",
  "search_memory",
  "list_memories",
  "forget_memory",
  ...SLACK_TOOLS,
  "schedule_wakeup",
] as const;

/** The tools a native agent is served: every tool of our catalog that its harness has no equal of. */
const SERVED_TOOLS = [
  "inbox_post",
  "inbox_list_threads",
  "inbox_read_thread",
  "inbox_withdraw_ask",
  "open_pull_request",
  "post_pull_request_evidence",
  "edit_description",
  "look_at_picture",
  "show_media",
  "show_page",
  ...AGENT_TOOLS,
  "read_comments",
  "reply_to_comment",
  "update_comment",
  "run_on_mac",
  "computer",
  "browser",
  "list_ports",
  "share_port",
  "read_sandbox_setup",
  "edit_sandbox_setup",
  "edit_run_action",
] as const;

type ServedTool = (typeof SERVED_TOOLS)[number];

/** A call of a door made directly, as the catalog makes one for the server's tool. */
type DirectCall = (
  admitted: AdmittedConversation,
  input: UnparsedWireValue,
  seams: AgentDoorSeams,
) => Effect.Effect<object, never, WorkspaceMcpServices>;

const commentTool =
  (name: CommentToolName): DirectCall =>
  (admitted, input) =>
    runAgentComment(admitted, name, input);

/**
 * Each tool's own door, called directly as the catalog calls it: the server's answer to
 * a tool is to be this one's, so a tool routed to any other door, or to
 * none, answers otherwise. The agent tools and the ports' are left out, since each one's
 * catalog entry names its run itself, and no door of theirs stands apart
 * from the catalog to call.
 */
const DOOR_OF: Readonly<
  Record<
    Exclude<
      ServedTool,
      | "run_on_mac"
      | "browser"
      | "list_ports"
      | "share_port"
      | "read_sandbox_setup"
      | "edit_sandbox_setup"
      | "edit_run_action"
      | (typeof AGENT_TOOLS)[number]
    >,
    DirectCall
  >
> = {
  inbox_post: (admitted, input) =>
    runAgentInbox(admitted, { tool: INBOX_TOOL.POST, input, sandbox: NO_SANDBOX }),
  inbox_list_threads: (admitted, input) =>
    runAgentInbox(admitted, { tool: INBOX_TOOL.LIST, input }),
  inbox_read_thread: (admitted, input) => runAgentInbox(admitted, { tool: INBOX_TOOL.READ, input }),
  inbox_withdraw_ask: (admitted, input) =>
    runAgentInbox(admitted, { tool: INBOX_TOOL.WITHDRAW, input }),
  open_pull_request: (admitted, input) => runAgentOpenPullRequest(admitted, input),
  post_pull_request_evidence: (admitted, input) => runAgentPostPullRequestEvidence(admitted, input),
  edit_description: (admitted, input) => runAgentEditDescription(admitted, input, 0, NO_SANDBOX),
  look_at_picture: (admitted, input) => runAgentLookAtPicture(admitted, input, NO_SANDBOX),
  show_media: (admitted, input) => runAgentShowMedia(admitted, input, NO_SANDBOX),
  show_page: (admitted, input) => runAgentShowPage(admitted, input, NO_SANDBOX),
  read_comments: commentTool("read_comments"),
  reply_to_comment: commentTool("reply_to_comment"),
  update_comment: commentTool("update_comment"),
  computer: (admitted, input) => runComputerTool(admitted.target, input),
};

/** The tools a harness has its own of, as the retired runtime named them, which the server never serves. */
const HARNESS_TOOLS = [
  "bash",
  "read_file",
  "write_file",
  "glob",
  "grep",
  "apply_patch",
  "write_todos",
  "sleep",
  "delegate",
  "task_wait",
  "task_cancel",
  "load_skill",
  "web_search",
  "read_web_page",
] as const;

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
  it.effect(
    "an SDK client under the runner's bearer lists inbox_list_threads and lists its agent's threads through the inbox door",
    () =>
      Effect.gen(function* () {
        const fetch = yield* standing;
        const agent = yield* agentWithBearer;
        yield* postToInbox(
          agent,
          {
            key: "invite-queue",
            to: `[@Ada](${encodeMention({ kind: MENTION_KIND.PERSON, userId: agent.userId }, { workspace: "acme", repository: null })})`,
            title: "Which queue sends the invitation emails?",
            body: "Postgres or Redis?",
          },
          () => Promise.reject(new Error("the sandbox was opened")),
        );
        const client = yield* connected(fetch, agent.bearer);

        const listed = yield* Effect.promise(() => client.listTools());

        const called = yield* Effect.promise(() =>
          client.callTool({
            name: INBOX_TOOL.LIST,
            arguments: { of: { agentId: agent.agentId } },
          }),
        );

        yield* Effect.promise(() => client.close());

        assert.ok(listed.tools.some((tool) => tool.name === INBOX_TOOL.LIST));
        assert.equal(called.isError, false);
        // SAFETY: the server answers every tool call with text blocks alone (`app.ts`'s `toolResult`).
        const [content] = called.content as readonly { type: string; text: string }[];
        const result = JSON.parse(content?.text ?? "null");
        assert.equal(result.status, "accepted");
        assert.deepEqual(
          result.threads.map((line: { key: string; title: string }) => [line.key, line.title]),
          [["invite-queue", "Which queue sends the invitation emails?"]],
        );
      }),
  );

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
    "initialize answers the client's protocol version where the server speaks it, and its newest where it does not",
    () =>
      Effect.gen(function* () {
        const fetch = yield* standing;
        const agent = yield* agentWithBearer;

        const spoken = yield* post(fetch, agent.bearer, initialize("2025-03-26"));
        const unspoken = yield* post(fetch, agent.bearer, initialize("2099-01-01"));

        assert.equal(spoken.body.result.protocolVersion, "2025-03-26");
        assert.equal(unspoken.body.result.protocolVersion, WORKSPACE_MCP_PROTOCOL_VERSIONS[0]);
      }),
  );

  it.effect(
    "a tool the server does not hold and a method it does not know are protocol errors, a tool since renamed is a tool error naming the tool in its place, and a notification is taken with no body",
    () =>
      Effect.gen(function* () {
        const fetch = yield* standing;
        const agent = yield* agentWithBearer;

        const unknownTool = yield* post(fetch, agent.bearer, {
          jsonrpc: "2.0",
          id: 4,
          method: "tools/call",
          params: { name: "bash", arguments: {} },
        });

        const renamedTool = yield* post(fetch, agent.bearer, {
          jsonrpc: "2.0",
          id: 7,
          method: "tools/call",
          params: { name: "edit_plan", arguments: { taskId: agent.taskId, notes: [] } },
        });

        const unknownMethod = yield* post(fetch, agent.bearer, {
          jsonrpc: "2.0",
          id: 5,
          method: "resources/list",
        });

        const notification = yield* post(fetch, agent.bearer, {
          jsonrpc: "2.0",
          method: "notifications/initialized",
        });

        const unspokenHeader = yield* post(
          fetch,
          agent.bearer,
          { jsonrpc: "2.0", id: 6, method: "ping" },
          { "mcp-protocol-version": "2099-01-01" },
        );

        assert.equal(unknownTool.body.error.code, -32602);
        assert.equal(renamedTool.body.result.isError, true);
        assert.match(renamedTool.body.result.content[0].text, /`edit_description`/u);
        assert.equal(unknownMethod.body.error.code, -32601);
        assert.deepEqual(
          [notification.status, notification.body],
          [HOSTED_HTTP_STATUS.ACCEPTED, undefined],
        );
        assert.equal(unspokenHeader.status, HOSTED_HTTP_STATUS.BAD_REQUEST);
      }),
  );

  it.effect(
    "tools/list names every Vespin tool the agent's harness has no equal of, each with its catalog entry's schema, and none the harness has",
    () =>
      Effect.gen(function* () {
        const fetch = yield* standing;
        const agent = yield* agentWithBearer;
        yield* writeAccountPreferences(agent.userId, {
          experiments: { [EXPERIMENT.COMPUTER_USE]: true },
        });
        yield* experimentInTestWorkspace(agent.userId, EXPERIMENT.REPLY_BUTTONS);
        yield* slackBotConnected(agent);
        const client = yield* connected(fetch, agent.bearer);

        const listed = yield* Effect.promise(() => client.listTools());
        yield* Effect.promise(() => client.close());

        const names = listed.tools.map((tool) => tool.name);
        assert.deepEqual([...names].sort(), [...SERVED_TOOLS].sort());

        for (const native of HARNESS_TOOLS) assert.ok(!names.includes(native), native);

        const standingOn = {
          agent: Option.none(),
          open: new Set<ToolGate>([TOOL_GATE.SLACK]),
          experiments: {
            replyButtonsOn: true,
            computerUseOn: true,
            inboxOn: true,
          },
        };

        for (const tool of listed.tools) {
          const served = isServedTool(tool.name) ? TOOL_CATALOG.get(tool.name) : undefined;
          assert.ok(served !== undefined);
          const variant = listedTool(served, standingOn);
          assert.equal(tool.description, variant.description);
          assert.deepEqual(tool.inputSchema, variant.inputSchema);
        }
      }),
  );

  it.effect(
    "tools/list names no suggestion in any tool's words or input where the agent's workspace has every experiment off",
    () =>
      Effect.gen(function* () {
        const fetch = yield* standing;
        const agent = yield* agentWithBearer;
        const client = yield* connected(fetch, agent.bearer);

        const listed = yield* Effect.promise(() => client.listTools());
        yield* Effect.promise(() => client.close());

        assert.deepEqual(experimentWordsIn(listed.tools), []);
      }),
  );

  it.effect.each([
    {
      why: "in no repository, the checkout's and the cloud setup's",
      agent: agentInNoRepositoryWithBearer,
      withheld: [
        "open_pull_request",
        "post_pull_request_evidence",
        "read_sandbox_setup",
        "edit_sandbox_setup",
        "edit_run_action",
      ],
    },
    {
      why: "on a device, the browser, the sandbox's ports, and the cloud setup",
      agent: Effect.gen(function* () {
        const agent = yield* agentWithBearer;
        yield* Database.use((db) =>
          db
            .update(agentTable)
            .set({ machine: AGENT_MACHINE.DEVICE })
            .where(eq(agentTable.id, agent.agentId)),
        );

        return agent;
      }),
      withheld: [
        "browser",
        "list_ports",
        "share_port",
        "read_sandbox_setup",
        "edit_sandbox_setup",
        "edit_run_action",
      ],
    },
    {
      why: "whose starter turned the Inbox off, the threads it posts",
      agent: Effect.gen(function* () {
        const agent = yield* agentWithBearer;
        yield* writeAccountPreferences(agent.userId, { inbox: false });

        return agent;
      }),
      withheld: ["inbox_post", "inbox_list_threads", "inbox_withdraw_ask"],
    },
    {
      why: "whose task's assignee turned the Inbox off, though its starter keeps one, the threads it posts",
      agent: Effect.gen(function* () {
        const agent = yield* agentWithBearer;
        const assignee = yield* assignedTo(agent);
        yield* writeAccountPreferences(assignee, { inbox: false });

        return agent;
      }),
      withheld: ["inbox_post", "inbox_list_threads", "inbox_withdraw_ask"],
    },
    {
      why: "whose starter turned the Inbox off but whose task's assignee never chose, nothing more",
      agent: Effect.gen(function* () {
        const agent = yield* agentWithBearer;
        yield* assignedTo(agent);
        yield* writeAccountPreferences(agent.userId, { inbox: false });

        return agent;
      }),
      withheld: [],
    },
    {
      why: "started by a Manager, the threads it posts and withdraws",
      agent: agentStartedBy(AGENT_KIND.MANAGER),
      withheld: ["inbox_post", "inbox_withdraw_ask"],
    },
    {
      why: "started by an ordinary agent, nothing more",
      agent: agentStartedBy(AGENT_KIND.CODER),
      withheld: [],
    },
    {
      why: "on no task, the task's pages and the browser",
      agent: Effect.gen(function* () {
        const agent = yield* agentWithBearer;
        yield* Database.use((db) =>
          db.update(agentTable).set({ taskId: null }).where(eq(agentTable.id, agent.agentId)),
        );

        return agent;
      }),
      withheld: ["show_page", "browser"],
    },
  ])(
    "tools/list leaves out what the catalog's gates offer no agent $why, the reply buttons' and the computer tools where its starter has Reply buttons and Computer use off, and the Slack tools, named in no tool's words, where its workspace has not connected the Slack bot",
    ({ agent: made, withheld }) =>
      Effect.gen(function* () {
        const fetch = yield* standing;
        const agent = yield* made;
        const client = yield* connected(fetch, agent.bearer);

        const listed = yield* Effect.promise(() => client.listTools());
        yield* Effect.promise(() => client.close());

        const left = [...withheld, "add_suggestion", "computer", ...SLACK_TOOLS];

        assert.deepEqual(
          listed.tools.map((tool) => tool.name).sort(),
          SERVED_TOOLS.filter((name) => !left.includes(name)).sort(),
        );
        assert.deepEqual(
          listed.tools.filter((tool) =>
            SLACK_TOOLS.some((slack) => tool.description?.includes(slack)),
          ),
          [],
        );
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

  it.effect("tools/list offers a Manager chat_send", () =>
    Effect.gen(function* () {
      const fetch = yield* standing;
      const agent = yield* agentWithBearer;
      yield* Database.use((db) =>
        db
          .update(agentTable)
          .set({ kind: AGENT_KIND.MANAGER, taskId: null })
          .where(eq(agentTable.id, agent.agentId)),
      );
      const client = yield* connected(fetch, agent.bearer);

      const listed = yield* Effect.promise(() => client.listTools());
      yield* Effect.promise(() => client.close());

      assert.ok(listed.tools.some((tool) => tool.name === "chat_send"));
    }),
  );

  it.effect(
    "tools/list offers an agent a Manager started no send_slack_message where the workspace connected the Slack bot, and still reads Slack",
    () =>
      Effect.gen(function* () {
        const fetch = yield* standing;
        const agent = yield* agentStartedBy(AGENT_KIND.MANAGER);
        yield* slackBotConnected(agent);
        const client = yield* connected(fetch, agent.bearer);

        const listed = yield* Effect.promise(() => client.listTools());
        yield* Effect.promise(() => client.close());

        const names = listed.tools.map((tool) => tool.name);
        assert.deepEqual(
          [names.includes("send_slack_message"), names.includes("read_slack")],
          [false, true],
        );
      }),
  );

  it.effect(
    "tools/list offers a Manager inbox_post in words pointing it at chat_send's ask, which its chat_send words, and a Manager with no Inbox is told of no ask by chat_send",
    () =>
      Effect.gen(function* () {
        const fetch = yield* standing;
        const agent = yield* agentWithBearer;
        yield* Database.use((db) =>
          db
            .update(agentTable)
            .set({ kind: AGENT_KIND.MANAGER, taskId: null })
            .where(eq(agentTable.id, agent.agentId)),
        );

        const listedTools = Effect.gen(function* () {
          const client = yield* connected(fetch, agent.bearer);
          const listed = yield* Effect.promise(() => client.listTools());
          yield* Effect.promise(() => client.close());

          return listed.tools;
        });

        const asking = yield* listedTools;
        // Note that a session begun before chat_send took an ask still calls inbox_post, which its harness passes on only while it is listed.
        const posting = asking.find((tool) => tool.name === "inbox_post")?.description ?? "";
        assert.ok(posting.includes("use it instead"), posting);
        const sending = asking.find((tool) => tool.name === "chat_send")?.description ?? "";
        assert.ok(sending.includes("add an ask to that message"), sending);

        yield* writeAccountPreferences(agent.userId, { inbox: false });
        const unasked = (yield* listedTools).find((tool) => tool.name === "chat_send");
        // Note that a chat's own threads are told of all the same, never an ask or an Inbox thread; "ask" as a word, since a task's picture is told of too.
        const words = unasked?.description ?? "";
        assert.ok(words.length > 0 && !/\bask/u.test(words) && !words.includes("Inbox"), words);
      }),
  );

  it.effect(
    "a Manager's inbox_post lands as chat_send with its ask does, one chat message and one Inbox thread keyed by its id and none under its own key, the same call made again posting nothing more, a post whose key names a message of the chat is a reply in its thread, and one whose key names a thread it posted before goes on that thread",
    () =>
      Effect.gen(function* () {
        const fetch = yield* standing;
        const agent = yield* agentWithBearer;
        yield* Database.use((db) =>
          db
            .update(agentTable)
            .set({ kind: AGENT_KIND.MANAGER, taskId: null })
            .where(eq(agentTable.id, agent.agentId)),
        );

        // A thread the Manager posted before it asked in its chat, under a key of its own.
        yield* postToInbox(
          { ...agent, taskId: null },
          {
            key: "hang-watch",
            to: `[@Ada](${encodeMention({ kind: MENTION_KIND.PERSON, userId: agent.userId }, { workspace: "acme", repository: null })})`,
            title: "Watching the text-measure hang",
            body: "No new events since Friday.",
          },
          NO_SANDBOX,
        );
        const client = yield* connected(fetch, agent.bearer);

        const posted = (input: Readonly<Record<string, WireBoundaryInput>>) =>
          Effect.promise(() => client.callTool({ name: "inbox_post", arguments: input }));

        const asking = {
          key: "invite-base",
          title: "Invite page base",
          body: "Which base should the invite page ship from?",
          ask: {
            type: "decide",
            options: [{ label: "main" }, { label: "release" }],
            recommended: "main",
          },
        };

        const first = yield* posted(asking);
        const asked = firstJson(first);
        const again = firstJson(yield* posted(asking));
        const messageId = String(asked.message_id);

        const reply = firstJson(
          yield* posted({ key: messageId, body: "Going with main unless you say otherwise." }),
        );

        const followed = firstJson(
          yield* posted({
            key: "hang-watch",
            body: "It came back: two events today.",
            ask: { type: "decide", options: [{ label: "Patch it" }, { label: "Wait" }] },
          }),
        );

        yield* Effect.promise(() => client.close());

        assert.equal(first.isError, false, JSON.stringify(asked));
        assert.deepEqual(again, asked);
        assert.deepEqual(
          [asked.ask?.key, reply.status, reply.thread_ts],
          [messageId, "accepted", messageId],
        );

        const chat = yield* readManagerChatPage(agent.userId, agent.agentId, { limit: 10 });
        assert.deepEqual(
          chat.map((message) => [message.text, message.threadRoot]),
          [
            ["Going with main unless you say otherwise.", messageId],
            ["Which base should the invite page ship from?", null],
          ],
        );

        const threads = yield* Database.use((db) =>
          db
            .select({ key: inboxItem.key, title: inboxItem.title })
            .from(inboxItem)
            .where(eq(inboxItem.agentId, agent.agentId)),
        );

        assert.deepEqual(
          [...threads].sort((one, other) => one.key.localeCompare(other.key)),
          [
            { key: messageId, title: "Invite page base" },
            { key: "hang-watch", title: "Watching the text-measure hang" },
          ],
        );
        // Note that the clock stands still, so both messages share a time and are compared as a set.
        assert.deepEqual(
          followed.thread?.thread?.map((line: { text: string }) => line.text).sort(),
          ["It came back: two events today.", "No new events since Friday."],
        );
      }),
  );

  it.effect(
    "a Manager's inbox_post under a fresh key lands in the thread of the person's reply its turn took, past a reply elsewhere still waiting on the turn",
    () =>
      Effect.gen(function* () {
        const fetch = yield* standing;
        const agent = yield* agentWithBearer;
        yield* Database.use((db) =>
          db
            .update(agentTable)
            .set({ kind: AGENT_KIND.MANAGER, taskId: null })
            .where(eq(agentTable.id, agent.agentId)),
        );

        const [turn] = yield* Database.use((db) =>
          db
            .insert(turns)
            .values({
              userId: agent.userId,
              conversationId: agent.conversationId,
              origin: TURN_ORIGIN.TYPED,
              status: TURN_STATUS.RUNNING,
            })
            .returning({ id: turns.id }),
        );

        const turnId = turn?.id ?? null;

        /** A message of the chat; a person's stands on a line of the conversation, given to the turn where `taken`. */
        const said = (
          id: string,
          text: string,
          rest: { inReplyTo: string | null; person: boolean; taken?: boolean },
        ) =>
          Effect.gen(function* () {
            const [line] = rest.person
              ? yield* Database.use((db) =>
                  db
                    .insert(messages)
                    .values({
                      userId: agent.userId,
                      conversationId: agent.conversationId,
                      seq: Number.parseInt(id, 16),
                      clientId: randomUUID(),
                      role: "user",
                      parts: [{ type: "text", text }],
                      placedAt: new Date(),
                      turnId: rest.taken === true ? turnId : null,
                      awaitsTurnId: rest.taken === true ? null : turnId,
                    })
                    .returning({ id: messages.id }),
                )
              : [];

            return yield* writeManagerChatMessage(agent.userId, {
              agentId: agent.agentId,
              id,
              clientKey: randomUUID(),
              authorKind: rest.person ? MANAGER_CHAT_AUTHOR.PERSON : MANAGER_CHAT_AUTHOR.AGENT,
              authorUserId: rest.person ? agent.userId : null,
              authorName: rest.person ? "Test User" : "Manager",
              text,
              attachments: [],
              inReplyTo: rest.inReplyTo,
              broadcast: false,
              // Note that a person's message names the turn its line awaited when sent, taken or not.
              turnId: rest.person ? turnId : null,
              lineId: line?.id ?? null,
              now: new Date(),
            });
          });

        // Two of the Manager's updates; a reply in the first's thread the running turn took, and one in the second's still waiting.
        yield* said("aaaa0001", "The invite page is up for review.", {
          inReplyTo: null,
          person: false,
        });
        yield* said("aaaa0002", "The release notes are drafted.", {
          inReplyTo: null,
          person: false,
        });
        yield* said("aaaa0003", "Which base should it ship from?", {
          inReplyTo: "aaaa0001",
          person: true,
          taken: true,
        });
        yield* said("aaaa0004", "Add the pricing change too.", {
          inReplyTo: "aaaa0002",
          person: true,
        });

        const client = yield* connected(fetch, agent.bearer);

        const posted = firstJson(
          yield* Effect.promise(() =>
            client.callTool({
              name: "inbox_post",
              arguments: {
                key: "invite-base",
                title: "Invite page base",
                body: "Main or release?",
                ask: { type: "decide", options: [{ label: "main" }, { label: "release" }] },
              },
            }),
          ),
        );

        yield* Effect.promise(() => client.close());

        assert.equal(posted.thread_ts, "aaaa0001", JSON.stringify(posted));
      }),
  );

  it.effect(
    "edit_description holds a turn to its 40 notes across calls, refuses notes before the turn is recorded, and a new turn starts its count afresh",
    () =>
      Effect.gen(function* () {
        const fetch = yield* standing;
        const agent = yield* agentInSandbox;

        const runTurn = Database.use((db) =>
          db.insert(turns).values({
            userId: agent.userId,
            conversationId: agent.conversationId,
            origin: TURN_ORIGIN.TYPED,
            status: TURN_STATUS.RUNNING,
          }),
        );

        const client = yield* connected(fetch, agent.bearer);

        const editDescription = (count: number, turn: string) => {
          const notes = Array.from({ length: count }, (_, index) => ({
            kind: "add",
            section: "Approach",
            text: `- ${turn} note ${index + 1}.`,
          }));

          return Effect.promise(() =>
            client.callTool({
              name: "edit_description",
              arguments: { taskId: agent.taskId, notes },
            }),
          );
        };

        const early = yield* editDescription(1, "Unrecorded turn");
        yield* runTurn;
        const first = yield* editDescription(39, "First turn");
        const fortieth = yield* editDescription(1, "First turn's last");
        const past = yield* editDescription(1, "First turn's extra");
        yield* Database.use((db) =>
          db
            .update(turns)
            .set({ status: TURN_STATUS.SETTLED })
            .where(eq(turns.conversationId, agent.conversationId)),
        );
        yield* runTurn;
        const next = yield* editDescription(1, "Second turn");
        yield* Effect.promise(() => client.close());

        assert.deepEqual(firstJson(early), {
          status: "rejected",
          reason: DESCRIPTION_EDIT_REFUSAL.NO_TURN,
        });
        assert.deepEqual(firstJson(first), { status: "accepted", taken: 39 });
        assert.deepEqual(firstJson(fortieth), { status: "accepted", taken: 1 });
        assert.deepEqual(firstJson(past), {
          status: "rejected",
          reason: DESCRIPTION_EDIT_REFUSAL.TOO_MANY,
        });
        assert.equal(past.isError, true);
        assert.deepEqual(firstJson(next), { status: "accepted", taken: 1 });
      }),
  );

  it.effect("a door's refusal, whatever its status, is a tool error the agent reads", () =>
    Effect.gen(function* () {
      const fetch = yield* standing;
      const agent = yield* agentWithBearer;
      const client = yield* connected(fetch, agent.bearer);

      const noMac = yield* Effect.promise(() =>
        client.callTool({ name: "run_on_mac", arguments: { command: "ls ~/code" } }),
      );

      const unreadable = yield* Effect.promise(() =>
        client.callTool({ name: "inbox_withdraw_ask", arguments: {} }),
      );

      const noPicture = yield* Effect.promise(() =>
        client.callTool({
          name: "look_at_picture",
          arguments: { address: "https://vespin.dev/acme/plan/p/files/missing" },
        }),
      );

      yield* Effect.promise(() => client.close());

      assert.deepEqual([noMac.isError, firstJson(noMac).status], [true, "not-run"]);
      assert.deepEqual([unreadable.isError, firstJson(unreadable).status], [true, "rejected"]);
      assert.deepEqual([noPicture.isError, firstJson(noPicture).status], [true, "not-looked"]);
    }),
  );

  it.effect(
    "a device agent's browser is refused at the catalog in its sandbox gate's words, and its door never runs, while its run_on_mac passes the catalog to its own door",
    () =>
      Effect.gen(function* () {
        // A browser that would answer and keep its tab, were the door run.
        const peer = yield* fakeCdpPeer({
          pages: [{ targetId: "tab-1", url: "https://shop.test/", title: "Shop" }],
          answer: (command) => PAGE_ANSWERS.get(command.method),
        });

        const fetch = yield* standingOver(
          NO_SANDBOX,
          undefined,
          agentBrowserTestLayer(peer, SESSION),
        );

        const agent = yield* agentInSandbox;
        yield* Database.use((db) =>
          db
            .update(agentTable)
            .set({ machine: AGENT_MACHINE.DEVICE })
            .where(eq(agentTable.id, agent.agentId)),
        );
        const client = yield* connected(fetch, agent.bearer);

        const mac = yield* Effect.promise(() =>
          client.callTool({ name: "run_on_mac", arguments: { command: "ls ~/code" } }),
        );

        const browser = yield* Effect.promise(() =>
          client.callTool({
            name: "browser",
            arguments: { actions: [{ action: BROWSER_AGENT_ACTION.LIST }] },
          }),
        );

        yield* Effect.promise(() => client.close());

        const refused = { status: "not-run", reason: GATES[TOOL_GATE.SANDBOX].refusal };
        // Note that no machine of the agent's listens, so the door refuses run_on_mac in its own words.
        assert.equal(firstJson(mac).status, "not-run");
        assert.notDeepEqual(firstJson(mac), refused);
        assert.deepEqual([browser.isError, firstJson(browser)], [true, refused]);
        assert.deepEqual(yield* listAgentBrowserTabs(agent.conversationId), []);
      }),
  );

  it.effect(
    "each tool answers as its own door does, called directly as the catalog calls it, for the same agent and input",
    () =>
      Effect.gen(function* () {
        const fetch = yield* standing;
        const agent = yield* agentWithBearer;
        // Every gate stands open, so each call reaches its door.
        yield* writeAccountPreferences(agent.userId, {
          experiments: { [EXPERIMENT.COMPUTER_USE]: true },
        });
        const admitted = Option.getOrThrow(yield* admitRunnerBearer(agent.bearer));
        const seams = yield* workspaceMcpDoorSeams.pipe(Effect.provide(yield* doorServices));
        const client = yield* connected(fetch, agent.bearer);

        for (const [name, door] of Object.entries(DOOR_OF)) {
          const called = yield* Effect.promise(() => client.callTool({ name, arguments: {} }));

          const direct = yield* door(admitted, unparsedWire({}), seams).pipe(
            Effect.provide(yield* doorServices),
          );

          assert.deepEqual(firstJson(called), JSON.parse(JSON.stringify(direct)), name);
          assert.equal(called.isError, refusedByDoor(direct), name);
        }

        yield* Effect.promise(() => client.close());
      }),
  );

  it.effect(
    "the same agent-tool input sent twice within the window runs under one key, so what the call makes is made once; past the window it is a call of its own",
    () =>
      Effect.gen(function* () {
        const fetch = yield* standing;
        const agent = yield* agentWithBearer;
        const client = yield* connected(fetch, agent.bearer);

        // Note that a task's row is keyed on the call as a start and a message are (`AgentCall`'s `clientKey`), and needs no harness to be made; on no repository, since no GitHub stands here to reach one.
        const create = (input: Readonly<Record<string, string | null>>) =>
          Effect.promise(() => client.callTool({ name: "create_task", arguments: input }));

        const name = "Expire stale invitations";

        const asked = { name, brief: "After a week.", repository: null, status: TASK_STATUS.TODO };

        const first = yield* create(asked);

        const retried = yield* create({
          status: asked.status,
          repository: null,
          brief: asked.brief,
          name,
        });

        yield* TestClock.adjust(NATIVE_CALL_KEY_WINDOW_MS);
        const later = yield* create(asked);
        yield* Effect.promise(() => client.close());

        assert.equal(first.isError, false, JSON.stringify(first));
        assert.equal(firstJson(retried).task.id, firstJson(first).task.id);
        assert.notEqual(firstJson(later).task.id, firstJson(first).task.id);
      }),
  );

  it.effect(
    "every tool declares the most of its result Claude Code takes whole, and only the ones called on almost every run load from the first turn",
    () =>
      Effect.gen(function* () {
        const fetch = yield* standing;
        const agent = yield* agentWithBearer;
        const client = yield* connected(fetch, agent.bearer);

        const listed = yield* Effect.promise(() => client.listTools());
        yield* Effect.promise(() => client.close());

        assert.ok(listed.tools.length > 0);

        for (const tool of listed.tools) {
          assert.equal(tool._meta?.["anthropic/maxResultSizeChars"], 500_000, tool.name);
        }

        const loaded = (name: string) =>
          listed.tools.find((tool) => tool.name === name)?._meta?.["anthropic/alwaysLoad"];

        assert.equal(loaded("edit_description"), true);
        assert.equal(loaded("stop_agent"), undefined);
      }),
  );

  it.effect("show_page reads the page the agent names by its path from the agent's sandbox", () =>
    Effect.gen(function* () {
      const sandbox = sandboxWith({
        "/workspace/repository/pages/funnel.html":
          "<!doctype html><title>Funnel</title><p>Invites</p>",
      });

      const fetch = yield* standingOver(sandbox.door);
      const agent = yield* agentWithBearer;
      const client = yield* connected(fetch, agent.bearer);

      const called = yield* Effect.promise(() =>
        client.callTool({
          name: "show_page",
          arguments: { title: "Invite funnel", path: "pages/funnel.html" },
        }),
      );

      yield* Effect.promise(() => client.close());

      assert.equal(called.isError, false);
      assert.equal(firstJson(called).status, "accepted");
      assert.deepEqual(sandbox.asked, ["/workspace/repository/pages/funnel.html"]);
    }),
  );

  it.effect(
    "a picture of the agent's description comes back as its look's status and image content, never as text",
    () =>
      Effect.gen(function* () {
        const fetch = yield* standing;
        const agent = yield* agentWithBearer;
        const kept = yield* keepDescriptionFileBytes(agent.userId, agent.taskId, PICTURE);

        if (kept.status !== DESCRIPTION_ATTACHMENT_KEEP.KEPT)
          return assert.fail("the picture was not kept");

        const address = descriptionAttachmentAddress(
          { taskId: agent.taskId, attachmentId: kept.id },
          "acme",
        );

        const client = yield* connected(fetch, agent.bearer);

        const called = yield* Effect.promise(() =>
          client.callTool({ name: "look_at_picture", arguments: { address } }),
        );

        yield* Effect.promise(() => client.close());

        assert.equal(called.isError, false);
        assert.deepEqual(called.content, [
          { type: "text", text: '{"status":"looked"}' },
          { type: "image", data: Base64.encode(PICTURE.bytes), mimeType: PICTURE_TYPE.PNG },
        ]);
      }),
  );

  it.effect(
    "a look at a video of the agent's description comes back as the refusal alone, with no image and none of its bytes",
    () =>
      Effect.gen(function* () {
        const fetch = yield* standing;
        const agent = yield* agentWithBearer;

        const video: Picture = {
          contentType: PICTURE_MEDIA_TYPE.WEBM,
          bytes: webmBytes(1280, 800),
        };

        const kept = yield* keepDescriptionFileBytes(agent.userId, agent.taskId, video);

        if (kept.status !== DESCRIPTION_ATTACHMENT_KEEP.KEPT)
          return assert.fail("the video was not kept");

        const address = descriptionAttachmentAddress(
          { taskId: agent.taskId, attachmentId: kept.id },
          "acme",
        );

        const client = yield* connected(fetch, agent.bearer);

        const called = yield* Effect.promise(() =>
          client.callTool({ name: "look_at_picture", arguments: { address } }),
        );

        yield* Effect.promise(() => client.close());

        assert.deepEqual(called.content, [
          { type: "text", text: JSON.stringify(pictureNotLooked(PICTURE_LOOK_REFUSAL.VIDEO)) },
        ]);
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
    "browser drives the Chromium in the agent's sandbox, a screenshot coming back as image content and the tab kept under the agent's conversation",
    () =>
      Effect.gen(function* () {
        const peer = yield* fakeCdpPeer({
          pages: [{ targetId: "tab-1", url: "https://shop.test/", title: "Shop" }],
          answer: (command) => PAGE_ANSWERS.get(command.method),
        });

        const fetch = yield* standingOver(
          NO_SANDBOX,
          undefined,
          agentBrowserTestLayer(peer, SESSION),
        );

        const agent = yield* agentInSandbox;
        const client = yield* connected(fetch, agent.bearer);

        const called = yield* Effect.promise(() =>
          client.callTool({
            name: "browser",
            arguments: {
              actions: [
                { action: BROWSER_AGENT_ACTION.LIST },
                { action: BROWSER_AGENT_ACTION.SCREENSHOT, tab: "tab-1" },
              ],
            },
          }),
        );

        yield* Effect.promise(() => client.close());

        assert.equal(called.isError, false);

        // SAFETY: the server answers a browser call with text and image blocks (`tools.ts`'s `browserContent`).
        const content = called.content as readonly {
          type: string;
          text?: string;
          data?: string;
          mimeType?: string;
        }[];

        // One JSON block, which the native transcript reads whole, then the picture.
        assert.deepEqual(
          content.map((block) => block.type),
          ["text", "image"],
        );
        assert.deepEqual(content[1], { type: "image", data: "/9j/AAAA", mimeType: "image/jpeg" });
        assert.ok(
          content.every((block) => block.text === undefined || !block.text.includes("/9j/AAAA")),
        );
        assert.deepEqual(
          firstJson(called).steps.map((step: { action: string; status: string }) => [
            step.action,
            step.status,
          ]),
          [
            ["list", "done"],
            ["screenshot", "done"],
          ],
        );
        assert.deepEqual(
          (yield* listAgentBrowserTabs(agent.conversationId)).map((row) => row.targetId),
          ["tab-1"],
        );
      }),
  );

  it.effect("browser runs nothing for an agent whose conversation records no session", () =>
    Effect.gen(function* () {
      const fetch = yield* standing;
      const agent = yield* agentWithBearer;
      const client = yield* connected(fetch, agent.bearer);

      const called = yield* Effect.promise(() =>
        client.callTool({
          name: "browser",
          arguments: { actions: [{ action: BROWSER_AGENT_ACTION.LIST }] },
        }),
      );

      yield* Effect.promise(() => client.close());

      assert.equal(called.isError, true);
      assert.deepEqual(firstJson(called), {
        status: "not-run",
        reason: BROWSER_TOOL_REFUSAL.NO_SANDBOX,
      });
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
