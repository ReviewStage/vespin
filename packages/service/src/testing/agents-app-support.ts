import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Database } from "@repo/database/core/query";
import { Redis } from "@repo/database/core/redis";
import { memberDb } from "@repo/database/core/scoped-db";
import { readAgent } from "@repo/database/models/agent-store";
import { claimRuntimeSession } from "@repo/database/models/recorded-session";
import { saveDescriptionText } from "@repo/database/models/task-store";
import { queuedTurnOf } from "@repo/database/models/turn-state";
import { storeWriter, turnWaitingLines } from "@repo/database/models/writer";
import { agentTable } from "@repo/database/schemas/agent";
import { user } from "@repo/database/schemas/auth";
import { messages } from "@repo/database/schemas/storage";
import { fakeWorkspaceSeams, openWorkspace, startTask } from "@repo/database/testing";
import { HOSTED_SERVICE_PATH } from "@repo/features";
import { accountInboxAnswerSchema } from "@repo/features/account-inbox-wire";
import { firstMessageParts } from "@repo/features/agent-replay";
import {
  type AgentTranscriptMessage,
  agentAnswerSchema,
  agentMessageAnswerSchema,
  agentMessagesAnswerSchema,
} from "@repo/features/agent-wire";
import {
  INBOX_ASK_STATUS,
  INBOX_IMAGE_TYPE,
  type InboxItem,
  inboxAnswerSchema,
  inboxTakenBackSchema,
} from "@repo/features/inbox-wire";
import { AGENT_DEFAULT_CHOICE, MODEL_PROVIDER } from "@repo/features/models-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { unparsedWire, type WireBoundaryInput } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { eq } from "drizzle-orm";
import {
  Array as Arr,
  Clock,
  type Context,
  DateTime,
  Duration,
  Effect,
  Layer,
  Option,
  Redacted,
  Result,
  type Schema,
} from "effect";
import { HttpRouter } from "effect/http";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { agentPullRequestProcedures } from "../agents/agent-pull-request-procedures.js";
import { agentsApp } from "../agents/agents-app.js";
import { agentsProcedures } from "../agents/agents-procedures.js";
import type { MessageReceivedPart } from "../agents/attached-files.js";
import { AgentImage } from "../agents/coder-host/agent-image.js";
import { NATIVE_SESSION_PREFIX } from "../agents/coder-host/native-runtime.js";
import type { SummaryModelOf } from "../agents/coder-host/replay-summary.js";
import { type ApprovalLine, RUNNER_ANSWER } from "../agents/coder-host/runtime-sessions.js";
import { CODER_TOOL_SET } from "../agents/coder-host/tool-set.js";
import { hostsProcedures } from "../agents/hosts-procedures.js";
import { machineCommandsProcedures } from "../agents/machine-commands-procedures.js";
import { messagesProcedures } from "../agents/messages-procedures.js";
import { type SandboxDeleteReach, sessionSandboxesLayer } from "../agents/session-sandboxes.js";
import {
  type AgentSessions,
  MACHINE_UP,
  type PlanRefusal,
  SESSION_CANCEL_OUTCOME,
  SESSION_RESET_OUTCOME,
  SESSION_SEND_OUTCOME,
  type SessionMessage,
} from "../agents/sessions/agent-sessions.js";
import { agentSandboxLayer } from "../agents/terminal/agent-sandbox.js";
import { requestUserId } from "../auth/bearer.js";
import { automationsProcedures } from "../automations/automations-procedures.js";
import {
  isRecord,
  isWireString,
  MESSAGE_AUTHOR,
  MESSAGE_ROLE,
  RUN_EVENT,
  RUN_STATUS,
  RUN_TURN_ORIGIN,
  sessionKey,
  TURN_ORIGIN,
  TURN_TRIGGER,
  userMetadataOf,
} from "../core.js";
import { DiscordServer, discordServerOver } from "../discord/discord-server.js";
import { HostedEnvironment, type HostedEnvironmentValues } from "../environment.js";
import { recordingProductAnalytics } from "../events/server-events.js";
import { LINK_OUTCOME } from "../github/github-installations.js";
import { pullRequestLinksLayer } from "../github/pull-request-links.js";
import { PULL_REQUEST_QUEUED_OPERATION } from "../github/pull-request-merging.js";
import type { AfterResponse } from "../http/after-response.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { inboxProcedures } from "../inbox/inbox-procedures.js";
import { postInboxThread } from "../inbox/inbox-store.js";
import { type MemberMcpAuth, memberMcpApp } from "../member-mcp/app.js";
import { PageLinks } from "../pages/page-links.js";
import { modelCatalogOf, type OfferedModel } from "../providers/model-catalog.js";
import type { WebServices } from "../runtime.js";
import { SlackApp, slackAppService } from "../slack/slack-app.js";
import { SlackBot, type SlackWebApi, slackBotOver } from "../slack/slack-bot.js";
import { tasksProcedures } from "../tasks/tasks-procedures.js";
import { AGENT_KEY_RING, connectAgentApiKeys } from "../testing/agent-credentials.js";
import {
  connectWorkspaceGitHub,
  type FakeGitHub,
  githubReaching,
  type InstallationFixture,
  openGithubUser,
  type RepositoryScript,
  standingGithubRow,
} from "../testing/github-app-fake.js";
import { CONNECTOR_ASKED_NOTHING, integrationConnectOf } from "../testing/integration-connect.js";
import { MEMBER_MCP_AGENT_SANDBOX } from "../testing/member-mcp-auth.js";
import {
  harnessFor,
  type ScriptedSessions,
  scriptedHarnessLayer,
} from "../testing/native-harness-fake.js";
import { keepAwakeDetached } from "../testing/session-sandboxes-fake.js";
import { LinearApp, linearAppService } from "../triggers/linear/linear-app-config.js";
import { SentryApp, sentryAppService } from "../triggers/sentry/sentry-app-config.js";
import { fixtureAgentImage } from "./agent-image-fake.js";
import { memoryBlobStore } from "./blob-store-fake.js";
import { hostedFetchAsClient } from "./hosted-client.js";
import { noHostedEnvironment } from "./hosted-environment.js";

export const ORIGIN = "https://app.test";
export const TASK_AGENTS = "/api/tasks/agents";
export const AGENT_MESSAGES = "/api/agents/messages";
export const AGENT_ATTACHMENT_UPLOADS = "/api/agents/attachment-uploads";

export const AGENT_QUEUE = "/api/agents/queue";

export const AGENT_CHAT_MESSAGES = "/api/agents/chat-messages";
const SUBAGENT_MESSAGES = "/api/agents/subagent-messages";
export const AGENT_NEWEST = "/api/agents/messages-newest";
const SUBAGENT_NEWEST = "/api/agents/subagent-messages-newest";
export const AGENT_STARTS = "/api/agents/agents";
export const AGENT = "/api/agents/agent";
export const AGENT_INBOX = "/api/agents/{id}/inbox";

export const AGENT_WORKSPACE_TOOLS = "/api/agents/workspace-tools";
export const WORKSPACE_AGENTS = "/api/agents";

export const AGENT_OVERVIEW = [
  "/api/agents/overview-pull-request",
  "/api/agents/overview-checks",
  "/api/agents/overview-conversation",
] as const;

const INBOX_PROCEDURE_PATH = /^\/api\/(?:inbox(?:\/.*)?|(?:tasks|agents)\/[^/]+\/inbox)$/u;

export const TASKS = "/api/tasks";

export const TASK = (taskId: string) => `${TASKS}/${taskId}`;

const TASK_PATH =
  /^\/api\/tasks\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(\/stop|\/messages)?$/u;

const TRANSCRIPT_PART_PATH =
  /^\/api\/agents\/[^/]+\/(?:subagents\/[^/]+\/)?messages\/[^/]+\/parts\/[^/]+$/u;

const MESSAGE_PREVIEW_PATH = /^\/api\/agents\/[^/]+\/messages\/[^/]+\/preview$/u;

const AGENT_APPROVAL_PATH = /^\/api\/agents\/[^/]+\/approvals\/[^/]+$/u;

const AGENT_BUTTON_PATH = /^\/api\/agents\/[^/]+\/buttons\/[^/]+(?:\/press)?$/u;

const CHAT_MESSAGE_PATH =
  /^\/api\/agents\/[^/]+\/(?:chat-messages\/[^/]+(?:\/reactions|\/pin)?|chat-threads\/[^/]+\/(?:remind|done))$/u;

export const RELAY = { owner: "Acme", name: "Relay" } as const;
export const RELAY_FULL_NAME = `${RELAY.owner}/${RELAY.name}`;

export const AGENT_GITHUB_IMAGE = "/api/agents/github-image";

export const SCRIPTED_SVG = new TextEncoder().encode(
  '<svg xmlns="http://www.w3.org/2000/svg"><script>fetch("/api/tasks")</script></svg>',
);

let installationsConnected = 0;

export function freshInstallation(
  repositories: InstallationFixture["repositories"] = [RELAY],
): InstallationFixture {
  installationsConnected += 1;

  return { id: 7 + installationsConnected, login: RELAY.owner, repositories };
}

export const SAVED =
  "## Goal\n\nInvite a teammate by email.\n\n## Assumptions\n\n- Invites expire after 7 days.\n";

export const SNAPSHOT = `# Teammate invitations\n\n${SAVED}`;

export const SOL = "openai/gpt-6.1-sol";

const GPT_LONG = "openai/gpt-5.5";

const SMALL_WINDOW = { model: "anthropic/claude-sonnet-4.9", tokens: 60_000 } as const;

const CATALOG: readonly OfferedModel[] = [
  {
    id: SMALL_WINDOW.model,
    name: "Claude Sonnet 4.9",
    provider: MODEL_PROVIDER.ANTHROPIC,
    efforts: ["low", "high"],
    contextWindow: SMALL_WINDOW.tokens,
  },
  {
    id: AGENT_DEFAULT_CHOICE.model,
    name: "Claude Opus 5.5",
    provider: MODEL_PROVIDER.ANTHROPIC,
    efforts: ["low", "medium", "high", "max"],
    pricing: { inputUsd: 0.000004, outputUsd: 0.00002, cachedInputUsd: 0.0000002 },
  },
  {
    id: SOL,
    name: "GPT-6.1 Sol",
    provider: MODEL_PROVIDER.OPENAI,
    efforts: ["low", "high"],
    pricing: { inputUsd: 0.000002, outputUsd: 0.00001, cachedInputUsd: 0.000001 },
  },
  {
    id: GPT_LONG,
    name: "GPT-5.5",
    provider: MODEL_PROVIDER.OPENAI,
    efforts: ["low", "high"],
    contextWindow: 1_050_000,
    contextWindows: { standardTokens: 272_000, longTokens: 1_050_000 },
  },
];

export interface Answer {
  readonly status: number;
  readonly body: WireBoundaryInput;
}

type Opened = {
  readonly authorization: string;
  readonly message: SessionMessage;
  readonly sessionId: string;
};

type Sent = {
  readonly authorization: string;
  readonly sessionId: string;
  readonly message: SessionMessage;
};

export function sessionCookieOf(userId: string): string {
  return `better-auth.session_token=${userId}`;
}

function deploymentFor(account: string): string {
  return `deployment for ${account}`;
}

const UNREACHED = { outcome: SESSION_SEND_OUTCOME.FAILED, status: 502 } as const;

export function fakeAgentSessions(
  options: {
    readonly reachable?: boolean;
    readonly sends?: typeof SESSION_SEND_OUTCOME.RETIRED;
    readonly refusing?: () => PlanRefusal | undefined;
  } = {},
) {
  const opened: Opened[] = [];
  const sent: Sent[] = [];
  const canceled: (readonly [string, string])[] = [];
  const canceledAs: string[] = [];
  const reset: string[] = [];
  const resetAs: string[] = [];
  const answered: (readonly [string, ApprovalLine])[] = [];
  let sessions = 0;
  let deliveries = 0;
  const booted = new Set<string>();

  const agentSessions = (
    authorization: string,
  ): ScriptedSessions & Pick<AgentSessions, "boot"> => ({
    boot: () =>
      Effect.sync(() => {
        if (options.reachable === false) {
          return UNREACHED;
        }

        sessions += 1;
        const sessionId = `${NATIVE_SESSION_PREFIX.claude_code}${String(sessions).padStart(22, "0")}`;
        booted.add(sessionId);

        return {
          outcome: SESSION_SEND_OUTCOME.ACCEPTED,
          sessionId,
          up: Effect.succeed(MACHINE_UP.READY),
        } as const;
      }),
    answer: (sessionId, _conversationId, line) =>
      Effect.sync(() => {
        answered.push([sessionId, line]);

        return RUNNER_ANSWER.WRITTEN;
      }),
    open: (message) =>
      Effect.sync(() => {
        if (options.reachable === false) {
          return UNREACHED;
        }

        sessions += 1;
        const sessionId = `${NATIVE_SESSION_PREFIX.claude_code}${String(sessions).padStart(22, "0")}`;
        opened.push({ authorization, message, sessionId });

        return { outcome: SESSION_SEND_OUTCOME.ACCEPTED, sessionId } as const;
      }),
    send: (sessionId, message) =>
      Effect.sync(() => {
        if (booted.delete(sessionId)) {
          opened.push({ authorization, message, sessionId });
          deliveries += 1;

          return {
            outcome: SESSION_SEND_OUTCOME.ACCEPTED,
            sessionId,
            deliveryId: `delivery-${deliveries}`,
          } as const;
        }

        const planRefusal = options.refusing?.();

        if (planRefusal !== undefined) {
          return { outcome: SESSION_SEND_OUTCOME.FAILED, status: 403, planRefusal };
        }

        sent.push({ authorization, sessionId, message });

        if (options.sends === SESSION_SEND_OUTCOME.RETIRED) return { outcome: options.sends };

        deliveries += 1;

        return {
          outcome: SESSION_SEND_OUTCOME.ACCEPTED,
          sessionId,
          deliveryId: `delivery-${deliveries}`,
        };
      }),
    cancel: (sessionId, runtimeTurnId) =>
      Effect.sync(() => {
        canceled.push([sessionId, runtimeTurnId]);
        canceledAs.push(authorization);

        return { outcome: SESSION_CANCEL_OUTCOME.ACCEPTED };
      }),
    reset: (sessionId) =>
      Effect.sync(() => {
        reset.push(sessionId);
        resetAs.push(authorization);

        return { outcome: SESSION_RESET_OUTCOME.RESET };
      }),
  });

  return { agentSessions, opened, sent, canceled, canceledAs, reset, resetAs, answered };
}

const NO_KEYS: HostedEnvironmentValues = {
  ...noHostedEnvironment,
  providerKeyEncryptionKeys: AGENT_KEY_RING,
};

const ANALYTICS = recordingProductAnalytics();

export const countedWith = (userId: string, name: string) =>
  ANALYTICS.recorded
    .filter((event) => event.userId === userId && event.name === name)
    .map((event) => event.properties);

const ORPC_PUBLIC_PATH: ReadonlyMap<string, (id: string) => string> = new Map([
  ["/api/tasks/agents", (id: string) => `/api/tasks/${id}/agents`],
  ["/api/agents/agent", (id: string) => `/api/agents/${id}`],
  ["/api/agents/calls", (id: string) => `/api/agents/${id}/calls`],
  ["/api/agents/stop", (id: string) => `/api/agents/${id}/stop`],
  ["/api/agents/terminals", (id: string) => `/api/agents/${id}/terminals`],
  ["/api/agents/rewind", (id: string) => `/api/agents/${id}/rewind`],
  ["/api/agents/queue", (id: string) => `/api/agents/${id}/queue`],
  ["/api/agents/voice-lines", (id: string) => `/api/agents/${id}/voice-lines`],
  ["/api/agents/chat-messages", (id: string) => `/api/agents/${id}/chat-messages`],
  ["/api/agents/agents", (id: string) => `/api/agents/${id}/agents`],
  ["/api/agents/messages-newest", (id: string) => `/api/agents/${id}/messages/newest`],
  ["/api/agents/changes", (id: string) => `/api/agents/${id}/changes`],
  ["/api/agents/turn-changes", (id: string) => `/api/agents/${id}/turn-changes`],
  ["/api/agents/review-options", (id: string) => `/api/agents/${id}/review-options`],
  ["/api/agents/workspace-tools", (id: string) => `/api/agents/${id}/workspace-tools`],
  ["/api/agents/pull-request", (id: string) => `/api/agents/${id}/pull-request`],
  ["/api/agents/pull-request-action", (id: string) => `/api/agents/${id}/pull-request/action`],
  ["/api/agents/pull-request-viewed", (id: string) => `/api/agents/${id}/pull-request/viewed`],
  ["/api/agents/overview-pull-request", (id: string) => `/api/agents/${id}/overview/pull-request`],
  ["/api/agents/overview-checks", (id: string) => `/api/agents/${id}/overview/checks`],
  ["/api/agents/overview-conversation", (id: string) => `/api/agents/${id}/overview/conversation`],
]);

function publicRequest(request: Request): Request | undefined {
  const url = new URL(request.url);
  const publicPath = ORPC_PUBLIC_PATH.get(url.pathname);

  if (publicPath === undefined) return undefined;
  url.pathname = publicPath(encodeURIComponent(url.searchParams.get("id") ?? ""));

  return new Request(url, request);
}

export const standing = (
  bearers: ReadonlyMap<string, string>,
  github: FakeGitHub,
  agentSessions: ReturnType<typeof fakeAgentSessions>,
  summaryModel: SummaryModelOf = () => Effect.succeed(undefined),
  sessionSandboxes: SandboxDeleteReach["sessionSandboxes"] = sessionSandboxesLayer,
  afterResponse: Layer.Layer<AfterResponse> | Layer.Layer<never> = Layer.empty,
  slack?: SlackWebApi,
) =>
  Effect.gen(function* () {
    const client = yield* SqlClient.SqlClient;
    const clock = Layer.succeed(Clock.Clock, yield* Clock.Clock);
    const reached = Layer.provide(github.layer, clock);
    const blobs = memoryBlobStore();

    const services = Layer.mergeAll(
      afterResponse,
      blobs.layer,
      Layer.succeed(SqlClient.SqlClient, client),
      Layer.succeed(Redis, yield* Redis),
      Layer.succeed(Database, yield* Database),
      clock,
      Layer.succeed(HostedEnvironment, NO_KEYS),
      scriptedHarnessLayer((account) => agentSessions.agentSessions(harnessFor(account))),
      reached,
      memorySandbox().layer,
      modelCatalogOf(CATALOG),
      integrationConnectOf(() => CONNECTOR_ASKED_NOTHING),
      Layer.succeed(LinearApp, linearAppService(undefined, [])),
      Layer.succeed(SentryApp, sentryAppService(undefined, [])),
      Layer.succeed(PageLinks, { sandbox: undefined }),
      pullRequestLinksLayer,
      Layer.succeed(SlackBot, slackBotOver(slack)),
      Layer.succeed(SlackApp, slackAppService(undefined, [])),
      Layer.succeed(DiscordServer, discordServerOver(undefined)),
      ANALYTICS.layer,
    );

    const sessions = new Map(
      [...bearers.values()].map((userId) => [sessionCookieOf(userId), userId]),
    );

    const seams = {
      resolveUserId: (incoming: Request) =>
        requestUserId(
          incoming,
          (input) => {
            const sub = bearers.get(input.headers.get("authorization") ?? "");

            return Effect.succeed(sub === undefined ? undefined : { sub });
          },
          (input) =>
            Effect.succeed(Option.fromNullishOr(sessions.get(input.headers.get("cookie") ?? ""))),
        ),
      agentSessions: (authorization: Redacted.Redacted) =>
        agentSessions.agentSessions(Redacted.value(authorization)),
      agentSessionsAs: (account: string) => agentSessions.agentSessions(deploymentFor(account)),
      workspaces: yield* fakeWorkspaceSeams,
      summaryModel,
      sessionSandboxes,
      titleModel: () => Effect.succeed(undefined),
      keepAwake: keepAwakeDetached,
    };

    const agents = HttpRouter.toWebHandler(
      agentsApp(seams).pipe(HttpRouter.provideRequest(services)),
      { disableLogger: true },
    );

    // SAFETY: the tasks and messages procedures yield the services above alone, which is all a test provides of the web runtime's services.
    const webServices = (yield* Effect.context<never>().pipe(
      Effect.provide(services),
    )) as Context.Context<WebServices>;

    const routed = hostedFetchAsClient({
      agentPullRequests: agentPullRequestProcedures(seams),
      agents: agentsProcedures({
        ...seams,
        sandbox: agentSandboxLayer.pipe(
          Layer.provide(
            Layer.succeed(AgentImage, {
              ...fixtureAgentImage(),
            }),
          ),
        ),
      }),
      automations: automationsProcedures(seams),
      hosts: hostsProcedures(seams),
      inbox: inboxProcedures(seams),
      machineCommands: machineCommandsProcedures(seams),
      messages: messagesProcedures(seams),
      tasks: tasksProcedures(seams),
    });

    yield* Effect.addFinalizer(() => Effect.promise(() => agents.dispose()));

    const memberMcp = HttpRouter.toWebHandler(
      memberMcpApp(memberMcpBearers(bearers), MEMBER_MCP_AGENT_SANDBOX, seams.workspaces).pipe(
        HttpRouter.provideRequest(services),
      ),
      { disableLogger: true },
    );

    yield* Effect.addFinalizer(() => Effect.promise(() => memberMcp.dispose()));

    const fetch = (request: Request) =>
      Effect.promise(() => {
        const procedure = publicRequest(request);

        if (procedure !== undefined) return routed(procedure, webServices);
        const url = new URL(request.url);
        const { pathname } = url;

        if (pathname !== INBOX_ATTACHMENT && INBOX_PROCEDURE_PATH.test(pathname)) {
          return routed(request, webServices);
        }

        const id = url.searchParams.get("id");

        if (pathname === AGENT_MESSAGES && id !== null) {
          url.pathname = `/api/agents/${encodeURIComponent(id)}/messages`;

          return routed(new Request(url, request), webServices);
        }

        const call = url.searchParams.get("call");

        if (pathname === SUBAGENT_MESSAGES && id !== null && call !== null) {
          url.pathname = `/api/agents/${encodeURIComponent(id)}/subagents/${encodeURIComponent(call)}/messages`;

          return routed(new Request(url, request), webServices);
        }

        if (pathname === SUBAGENT_NEWEST && id !== null && call !== null) {
          url.pathname = `/api/agents/${encodeURIComponent(id)}/subagents/${encodeURIComponent(call)}/messages/newest`;

          return routed(new Request(url, request), webServices);
        }

        if (
          pathname === WORKSPACE_AGENTS ||
          pathname === HOSTED_SERVICE_PATH.MANAGERS ||
          pathname === HOSTED_SERVICE_PATH.AUTOMATIONS ||
          pathname === HOSTED_SERVICE_PATH.MACHINE_CHANGE ||
          pathname === HOSTED_SERVICE_PATH.MACHINE_COMMAND_DEVICE_SETTINGS ||
          pathname === AGENT_ATTACHMENT_UPLOADS ||
          TRANSCRIPT_PART_PATH.test(pathname) ||
          MESSAGE_PREVIEW_PATH.test(pathname) ||
          AGENT_APPROVAL_PATH.test(pathname) ||
          AGENT_BUTTON_PATH.test(pathname) ||
          CHAT_MESSAGE_PATH.test(pathname)
        ) {
          return routed(request, webServices);
        }

        return pathname === TASKS || TASK_PATH.test(pathname)
          ? routed(request, webServices)
          : agents.handler(request);
      });

    const ask = (request: Request) =>
      Effect.gen(function* () {
        const response = yield* fetch(request);
        const text = yield* Effect.promise(() => response.text());
        // SAFETY: the group answers JSON; the test compares it as the wire value it is, and an answer
        // with no body is compared as its text so a failure names what came back.
        const body = (text.length === 0 ? text : JSON.parse(text)) as WireBoundaryInput;

        return { status: response.status, body } satisfies Answer;
      });

    const mcpFetch = (input: string | URL | Request, init?: RequestInit) =>
      memberMcp.handler(new Request(input, init));

    const run = <A, E>(work: Effect.Effect<A, E, WebServices>) =>
      Effect.provideContext(work, webServices);

    return { ask, fetch, mcpFetch, blobs, run };
  });

const MEMBER_MCP_CLIENT_ID = "member-mcp-test";

function memberMcpBearers(bearers: ReadonlyMap<string, string>): MemberMcpAuth {
  return {
    verify: (incoming) => {
      const sub = bearers.get(incoming.headers.get("authorization") ?? "");

      return sub === undefined
        ? Promise.reject(new Error("the member MCP server's test admits no such bearer"))
        : Promise.resolve({ sub, client_id: MEMBER_MCP_CLIENT_ID });
    },
    metadata: () => Promise.resolve({}),
    baseURL: ORIGIN,
  };
}

const ID_SEGMENT = "{id}";

export const chatReactionPath = (messageId: string) =>
  `/api/agents/${ID_SEGMENT}/chat-messages/${encodeURIComponent(messageId)}/reactions`;

export const chatPinPath = (messageId: string) =>
  `/api/agents/${ID_SEGMENT}/chat-messages/${encodeURIComponent(messageId)}/pin`;

export const chatMessagePath = (messageId: string) =>
  `/api/agents/${ID_SEGMENT}/chat-messages/${encodeURIComponent(messageId)}`;

export const chatThreadRemindPath = (thread: string) =>
  `/api/agents/${ID_SEGMENT}/chat-threads/${encodeURIComponent(thread)}/remind`;

export const chatThreadDonePath = (thread: string) =>
  `/api/agents/${ID_SEGMENT}/chat-threads/${encodeURIComponent(thread)}/done`;

export function request(
  path: string,
  bearer: string | undefined,
  init: {
    method?: string;
    body?: WireBoundaryInput;
    id?: string;
    after?: string;
    call?: string;
    wait?: string;
    before?: string;
    parts?: string;
    attachment?: string;
    picture?: string;
    src?: string;
    number?: string;
    cookie?: string;
    fetchMode?: string;
  } = {},
): Request {
  const named = path.includes(ID_SEGMENT);

  const url = new URL(
    named && init.id !== undefined ? path.replace(ID_SEGMENT, encodeURIComponent(init.id)) : path,
    ORIGIN,
  );

  if (init.id !== undefined && !named) url.searchParams.set("id", init.id);

  if (init.after !== undefined) url.searchParams.set("after", init.after);

  if (init.call !== undefined) url.searchParams.set("call", init.call);

  if (init.wait !== undefined) url.searchParams.set("wait", init.wait);

  if (init.before !== undefined) url.searchParams.set("before", init.before);

  if (init.parts !== undefined) url.searchParams.set("parts", init.parts);

  if (init.attachment !== undefined) url.searchParams.set("attachment", init.attachment);

  if (init.picture !== undefined) url.searchParams.set("picture", init.picture);

  if (init.src !== undefined) url.searchParams.set("src", init.src);

  if (init.number !== undefined) url.searchParams.set("number", init.number);
  const headers = new Headers();

  if (bearer !== undefined) headers.set("authorization", `Bearer ${bearer}`);

  if (init.fetchMode !== undefined) headers.set("sec-fetch-mode", init.fetchMode);

  if (init.body !== undefined) headers.set("content-type", "application/json");

  if (init.cookie !== undefined) headers.set("cookie", init.cookie);

  return new Request(url, {
    method: init.method ?? "GET",
    headers,
    ...(init.body === undefined ? undefined : { body: JSON.stringify(init.body) }),
  });
}

export function readAnswer<S extends Schema.ConstraintDecoder<unknown>>(
  schema: S,
  status: number,
  answered: Answer,
): S["Type"] {
  assert.equal(answered.status, status, JSON.stringify(answered.body));
  const read = readEither(schema)(unparsedWire(answered.body));

  if (Result.isFailure(read))
    return assert.fail(`the answer is not the wire's: ${read.failure.refusal}`);

  return read.success;
}

export const refusal = (status: number, error: string): Answer => ({ status, body: { error } });

export const openTask = (
  options: {
    readonly repository?: string | null;
    readonly repositories?: InstallationFixture["repositories"];
    readonly agentSessions?: ReturnType<typeof fakeAgentSessions>;
    readonly github?: RepositoryScript;
    readonly otherToken?: string | null;
    readonly summaryModel?: SummaryModelOf;
    readonly sessionSandboxes?: SandboxDeleteReach["sessionSandboxes"];
    readonly afterResponse?: Layer.Layer<AfterResponse>;
    readonly slack?: SlackWebApi;
  } = {},
) =>
  Effect.gen(function* () {
    const owner = yield* openGithubUser();
    const other = yield* otherAccount(options.otherToken);

    const task = yield* startTask(owner, {
      name: "Teammate invitations",
      repository: options.repository === undefined ? RELAY_FULL_NAME : options.repository,
    });

    yield* openWorkspace(other);
    yield* connectAgentApiKeys(owner);
    yield* connectAgentApiKeys(other);

    yield* saveDescriptionText(yield* memberDb(owner), task.id, SAVED);
    const installation = freshInstallation(options.repositories);
    assert.equal(
      yield* connectWorkspaceGitHub(task.workspaceId, installation),
      LINK_OUTCOME.LINKED,
    );

    const bearers = new Map([
      [`Bearer ${owner}`, owner],
      [`Bearer ${other}`, other],
    ]);

    const github = githubReaching([installation], undefined, undefined, options.github);
    const agentSessions = options.agentSessions ?? fakeAgentSessions();

    const { ask, fetch, mcpFetch, blobs, run } = yield* standing(
      bearers,
      github,
      agentSessions,
      options.summaryModel,
      options.sessionSandboxes,
      options.afterResponse,
      options.slack,
    );

    return {
      owner,
      other,
      task,
      installation,
      agentSessions,
      github,
      ask,
      fetch,
      mcpFetch,
      blobs,
      run,
    };
  });

const otherAccount = (token: string | null | undefined) =>
  Effect.gen(function* () {
    if (token === undefined) return yield* openGithubUser();

    if (token !== null) {
      return yield* openGithubUser({
        ...standingGithubRow(yield* Clock.currentTimeMillis),
        accessToken: token,
      });
    }

    const db = yield* Database;
    const userId = `user-${randomUUID()}`;
    yield* db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` });

    return userId;
  });

export const PUBLISHED = {
  branch: "luke/teammate-invitations",
  number: 12,
  headSha: "c0ffee1",
} as const;

const publishedPullRequestDrafted =
  (draft: () => boolean, headSha: string = PUBLISHED.headSha): RepositoryScript =>
  (sent) => {
    const repository = `/repos/${RELAY.owner}/${RELAY.name}`;
    const pull = `${repository}/pulls/${PUBLISHED.number}`;
    const commit = `${repository}/commits/${PUBLISHED.headSha}`;
    const head = `${repository}/commits/refs%2Fpull%2F${PUBLISHED.number}%2Fhead`;

    switch (new URL(sent.url).pathname) {
      case `${repository}/pulls`:
        return Response.json([{ number: PUBLISHED.number }]);
      case pull:
        return Response.json({
          number: PUBLISHED.number,
          title: "Expire teammate invitations",
          html_url: `https://github.com/${RELAY_FULL_NAME}/pull/${PUBLISHED.number}`,
          state: "open",
          draft: draft(),
          merged: false,
          merged_at: null,
          additions: 4,
          deletions: 1,
          changed_files: 1,
          body: "Invitations expire.",
          body_html: "<p>Invitations expire.</p>",
          base: { ref: "main" },
          head: { ref: PUBLISHED.branch, sha: headSha },
          created_at: "2026-10-15T09:00:00Z",
          mergeable_state: "clean",
          user: null,
          requested_reviewers: [],
        });
      case `${commit}/check-runs`:
      case `${head}/check-runs`:
        return Response.json({ check_runs: [] });
      case `${commit}/status`:
      case `${head}/status`:
        return Response.json({ statuses: [] });
      case `${repository}/issues/${PUBLISHED.number}/comments`:
      case `${pull}/reviews`:
        return Response.json([]);
      default:
        return undefined;
    }
  };

const publishedPullRequest = publishedPullRequestDrafted(() => false);

export const AGENT_CHANGES = "/api/agents/changes";
export const AGENT_PULL_REQUEST = "/api/agents/pull-request";
export const AGENT_PULL_REQUEST_ACTION = "/api/agents/pull-request-action";
export const AGENT_PULL_REQUEST_VIEWED = "/api/agents/pull-request-viewed";

export const PULL_REQUEST_NODE_ID = "PR_kwDOfixture12";

export interface GraphqlCall {
  readonly authorization: string | null;
  readonly query: string;
  readonly variables: Readonly<Record<string, string | number>>;
}

export function graphqlAnswering(
  calls: GraphqlCall[],
  answer: (call: GraphqlCall) => Response = (call) =>
    Response.json({
      data: call.query.includes("mutation")
        ? {}
        : { repository: { pullRequest: { id: PULL_REQUEST_NODE_ID } } },
    }),
  repository: RepositoryScript = publishedPullRequest,
): RepositoryScript {
  return (sent) => {
    if (new URL(sent.url).pathname !== "/graphql") return repository(sent);
    const { query, variables } = JSON.parse(sent.body);

    if (query.includes(PULL_REQUEST_QUEUED_OPERATION)) {
      return Response.json({ data: { repository: { pullRequest: { mergeQueueEntry: null } } } });
    }

    const call = { authorization: sent.headers.get("authorization"), query, variables };
    calls.push(call);

    return answer(call);
  };
}

export function mutationOf(call: GraphqlCall): string | undefined {
  return /mutation[^{]*\{\s*(\w+)/u.exec(call.query)?.[1];
}

export function messageAs(
  bearer: string | undefined,
  agentId: string,
  body: WireBoundaryInput,
): Request {
  return request(AGENT_MESSAGES, bearer, { method: "POST", id: agentId, body });
}

export function userTexts(page: {
  readonly messages: readonly AgentTranscriptMessage[];
}): readonly (string | undefined)[] {
  return page.messages
    .filter((message) => message.role === MESSAGE_ROLE.USER)
    .map((message) => {
      const part = message.parts.find((each) => isRecord(each) && each.type === "text");

      return isRecord(part) && isWireString(part.text) ? part.text : undefined;
    });
}

export const startedAgent = (
  owner: string,
  taskId: string,
  ask: (request: Request) => Effect.Effect<Answer>,
) =>
  Effect.gen(function* () {
    const agent = readAnswer(
      agentAnswerSchema,
      HOSTED_HTTP_STATUS.CREATED,
      yield* ask(startAs(owner, taskId, { idempotencyKey: randomUUID() })),
    ).agent;

    const stored = yield* readAgent(owner, agent.id);
    assert.ok(Option.isSome(stored));

    return { agent, target: { userId: owner, conversationId: stored.value.conversationId } };
  });

export const placedInRelay = (agentId: string) =>
  Database.use((db) =>
    db.update(agentTable).set({ repository: RELAY_FULL_NAME }).where(eq(agentTable.id, agentId)),
  );

export function startAs(
  bearer: string | undefined,
  taskId: string,
  body: WireBoundaryInput,
): Request {
  return request(TASK_AGENTS, bearer, { method: "POST", id: taskId, body });
}

export const TASK_INBOX = "/api/tasks/{id}/inbox";
export const INBOX_ITEM = "/api/inbox/{id}";
export const ACCOUNT_INBOX = "/api/inbox";
export const INBOX_ATTACHMENT = "/api/inbox/attachment";
const INBOX_MESSAGES = "/api/inbox/{id}/messages";
export const INBOX_ITEM_READ = "/api/inbox/{id}/read";
export const INBOX_ITEM_READ_MARK = "/api/inbox/{id}/read-mark";
export const INBOX_CLOSE = "/api/inbox/{id}/close";
const INBOX_ITEM_TAKE_BACK = "/api/inbox/{id}/take-back";
export const INBOX_READ = "/api/inbox/read";

export type ThreadPost = Parameters<typeof postInboxThread>[1];

export const openAskOf = (item: InboxItem): string => {
  const asking = item.thread?.find((each) => each.ask?.status === INBOX_ASK_STATUS.OPEN);
  assert.ok(asking, "the item holds an ask open");

  return asking.id;
};

export const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);

export const SIZED_PNG = Uint8Array.from([
  ...PNG,
  ...[0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 1, 8, 6, 0, 0, 0],
]);

export const AGENT_PICTURE = "/api/agents/picture";

export const picture = (mark: number) => ({
  bytes: Uint8Array.from([...PNG, mark]),
  contentType: INBOX_IMAGE_TYPE.PNG,
  width: 1200,
  height: 720,
});

export const transcriptRow = (
  agent: { readonly userId: string; readonly conversationId: string },
  seq: number,
  role: typeof MESSAGE_ROLE.USER | typeof MESSAGE_ROLE.ASSISTANT,
  parts: WireBoundaryInput,
) =>
  Effect.map(
    Database.use((db) =>
      db
        .insert(messages)
        .values({
          userId: agent.userId,
          conversationId: agent.conversationId,
          seq,
          clientId: randomUUID(),
          role,
          // SAFETY: the parts are the stored vocabulary's, spelled as the relay writes them.
          parts: parts as never,
          metadata:
            role === MESSAGE_ROLE.USER
              ? userMetadataOf(TURN_TRIGGER.ASK)
              : { author: MESSAGE_AUTHOR.MODEL },
          placedAt: new Date(),
        })
        .returning({ id: messages.id }),
    ),
    ([row]) => row?.id ?? assert.fail("the row was not written"),
  );

export const text = (words: string) => ({ type: "text", text: words });

export function receiptOf(handed: SessionMessage["message"] | undefined): MessageReceivedPart[] {
  assert.ok(Arr.isArray(handed), "the message carried parts");

  return handed.flatMap((part): MessageReceivedPart[] => {
    if (part.type === "text") return [{ type: "text", text: part.text }];

    if (part.type !== "file") return [];
    const name = part.filename === undefined ? undefined : { filename: part.filename };

    return [{ type: "file", mediaType: part.mediaType, ...name }];
  });
}

export function openedParts(agentSessions: ReturnType<typeof fakeAgentSessions>) {
  const message = agentSessions.opened.at(-1)?.message.message;

  if (message === undefined || Arr.isArray(message)) {
    return assert.fail("the session opened on words alone");
  }

  return { text: message, parts: firstMessageParts(message) };
}

export const messagedAgent = (
  agentSessions: ReturnType<typeof fakeAgentSessions>,
  turn: { readonly running: boolean } | undefined,
  sessionSandboxes?: SandboxDeleteReach["sessionSandboxes"],
  afterResponse?: { readonly layer: Layer.Layer<AfterResponse>; readonly run: Effect.Effect<void> },
) =>
  Effect.flatMap(
    openTask({
      agentSessions,
      ...(sessionSandboxes === undefined ? undefined : { sessionSandboxes }),
      ...(afterResponse === undefined ? undefined : { afterResponse: afterResponse.layer }),
    }),
    (opened) => agentStartedOn(opened, agentSessions, turn, afterResponse?.run),
  );

export const agentStartedOn = (
  opened: Effect.Success<ReturnType<typeof openTask>>,
  agentSessions: ReturnType<typeof fakeAgentSessions>,
  turn: { readonly running: boolean } | undefined,
  afterStart: Effect.Effect<void> = Effect.void,
) =>
  Effect.gen(function* () {
    const agent = readAnswer(
      agentAnswerSchema,
      HOSTED_HTTP_STATUS.CREATED,
      yield* opened.ask(startAs(opened.owner, opened.task.id, { idempotencyKey: randomUUID() })),
    ).agent;

    yield* afterStart;
    const stored = yield* readAgent(opened.owner, agent.id);
    assert.ok(Option.isSome(stored));
    const target = { userId: opened.owner, conversationId: stored.value.conversationId };
    const sessionId = agentSessions.opened.at(-1)?.sessionId ?? "";
    assert.equal(yield* claimRuntimeSession(target, sessionId, new Date()), true);
    const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
    const turnId = Option.getOrThrow(yield* queuedTurnOf(target.conversationId));

    if (turn !== undefined) {
      yield* writer.enqueueTurn(target, {
        turnId,
        origin: TURN_ORIGIN.TYPED,
        runtimeTurnId: "turn_0",
      });
      yield* writer.consume(target, {
        kind: RUN_EVENT.TURN_STARTED,
        conversationId: sessionKey(target.conversationId),
        turnId,
        sequence: 1,
        origin: RUN_TURN_ORIGIN.TYPED,
        trigger: TURN_TRIGGER.ASK,
        at: 0,
      });
      const [opening] = yield* turnWaitingLines(target, turnId);
      assert.ok(opening !== undefined);
      const taken = yield* writer.takeAwaitingLine(target, { clientId: opening.clientId, turnId });
      assert.equal(Result.getOrUndefined(taken), true);

      if (!turn.running) {
        yield* writer.consume(target, {
          kind: RUN_EVENT.TURN_ENDED,
          conversationId: sessionKey(target.conversationId),
          turnId,
          sequence: 2,
          status: RUN_STATUS.SUCCEEDED,
          responseIds: [],
          at: 0,
        });
      }
    }

    yield* TestClock.adjust(Duration.millis(1));

    const transcript = () =>
      Effect.map(
        opened.ask(request(AGENT_MESSAGES, opened.owner, { id: agent.id })),
        (answered) => {
          const page = readAnswer(agentMessagesAnswerSchema, HOSTED_HTTP_STATUS.OK, answered);

          return { lines: userTexts(page), status: page.status };
        },
      );

    const sent = (text: string, clientKey = randomUUID()) =>
      Effect.map(opened.ask(messageAs(opened.owner, agent.id, { text, clientKey })), (answered) =>
        readAnswer(agentMessageAnswerSchema, HOSTED_HTTP_STATUS.ACCEPTED, answered),
      );

    return { ...opened, agent, target, sessionId, writer, turnId, transcript, sent };
  });

export const AGENT_STOP = "/api/agents/stop";
export const AGENT_TERMINALS = "/api/agents/terminals";

export const openInbox = (agentSessions = fakeAgentSessions(), slack?: SlackWebApi) =>
  Effect.gen(function* () {
    const opened = yield* openTask({
      agentSessions,
      ...(slack === undefined ? undefined : { slack }),
    });

    const { agent, target } = yield* startedAgent(opened.owner, opened.task.id, opened.ask);
    const sessionId = agentSessions.opened[0]?.sessionId ?? "";
    assert.equal(yield* claimRuntimeSession(target, sessionId, yield* DateTime.nowAsDate), true);
    const owned = { userId: opened.owner, taskId: opened.task.id, agentId: agent.id };

    const post = (value: ThreadPost, pictures?: Parameters<typeof postInboxThread>[2]) =>
      postInboxThread(owned, value, pictures).pipe(Effect.provide(opened.blobs.layer));

    const read = () =>
      Effect.map(
        opened.ask(request(TASK_INBOX, opened.owner, { id: opened.task.id })),
        (answered) => readAnswer(inboxAnswerSchema, HOSTED_HTTP_STATUS.OK, answered),
      );

    const close = (itemId: string, body: WireBoundaryInput, bearer = opened.owner) =>
      opened.ask(request(INBOX_CLOSE, bearer, { method: "POST", id: itemId, body }));

    const takeBack = (itemId: string, clientKey: string, bearer = opened.owner) =>
      Effect.map(
        opened.ask(
          request(INBOX_ITEM_TAKE_BACK, bearer, {
            method: "POST",
            id: itemId,
            body: { clientKey },
          }),
        ),
        (answered) => readAnswer(inboxTakenBackSchema, HOSTED_HTTP_STATUS.OK, answered),
      );

    const waiting = (after?: string, bearer = opened.owner) =>
      Effect.map(
        opened.ask(request(ACCOUNT_INBOX, bearer, after === undefined ? undefined : { after })),
        (answered) => readAnswer(accountInboxAnswerSchema, HOSTED_HTTP_STATUS.OK, answered),
      );

    const message = (itemId: string, body: WireBoundaryInput, bearer = opened.owner) =>
      opened.ask(request(INBOX_MESSAGES, bearer, { method: "POST", id: itemId, body }));

    const transcript = () =>
      Effect.map(
        opened.ask(request(AGENT_MESSAGES, opened.owner, { id: agent.id })),
        (answered) => {
          const page = readAnswer(agentMessagesAnswerSchema, HOSTED_HTTP_STATUS.OK, answered);

          return { lines: userTexts(page), status: page.status };
        },
      );

    return {
      ...opened,
      agent,
      post,
      read,
      close,
      takeBack,
      waiting,
      message,
      transcript,
    };
  });
