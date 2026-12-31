import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { writeMemberPreferences } from "@repo/database/models/account-store";
import { readAgentMessageReactions } from "@repo/database/models/agent-message-reactions";
import { recordAgentPullRequests } from "@repo/database/models/agent-pull-requests";
import { readAgentRepositories } from "@repo/database/models/agent-repositories";
import {
  agentTaskId,
  archiveAgentCommitted,
  createAgent,
  fillAgentTitle,
  latestTurnsOfReached,
  readAgent,
  readAgentOfConversation,
  updateManagerInstructionsCommitted,
} from "@repo/database/models/agent-store";
import {
  claimAutomationRun,
  createAutomation,
  deleteAutomationCommitted,
  readAutomation,
  recordAutomationRun,
} from "@repo/database/models/automation-store";
import { registerDevice, saveCommandDeviceSettings } from "@repo/database/models/device-store";
import { recordRepositoryReads } from "@repo/database/models/github-repository-reads";
import { saveGitHubToken } from "@repo/database/models/github-token-store";
import {
  queryManagerChat,
  writeManagerChatMessage,
} from "@repo/database/models/manager-chat-messages";
import { reactManagerChat } from "@repo/database/models/manager-chat-reactions";
import { listManagerMembers } from "@repo/database/models/manager-member-store";
import {
  listMemories,
  listPinnedMemories,
  rememberMemory,
  WORKSPACE_MEMORIES,
} from "@repo/database/models/memory-store";
import { readLinkedAgentLine } from "@repo/database/models/message-previews";
import { readMessageQuote } from "@repo/database/models/message-quotes";
import { removeWorkspaceMember } from "@repo/database/models/organization-store";
import { linkOrigins, readSubjectOrigins } from "@repo/database/models/origins";
import { claimRuntimeSession } from "@repo/database/models/recorded-session";
import { readRunsOnPick } from "@repo/database/models/runs-on-pick";
import { readTaskCounts } from "@repo/database/models/task-counts";
import { listTaskFollowers } from "@repo/database/models/task-follower-store";
import { writePage } from "@repo/database/models/task-pages";
import { listTaskSections, writeTaskSections } from "@repo/database/models/task-section-store";
import {
  createTaskCommittedOnce,
  listTasks,
  readTask,
  readTaskHeader,
  saveDescriptionText,
} from "@repo/database/models/task-store";
import { type ConversationTarget, storeWriter } from "@repo/database/models/writer";
import { ORIGIN_KIND, ORIGIN_LINK_HOW, ORIGIN_SUBJECT } from "@repo/database/origin-vocabulary";
import { agentPin } from "@repo/database/schemas";
import { agentTable } from "@repo/database/schemas/agent";
import { device } from "@repo/database/schemas/device";
import { memory } from "@repo/database/schemas/memory";
import { origin } from "@repo/database/schemas/origin";
import { messages, turns } from "@repo/database/schemas/storage";
import { task } from "@repo/database/schemas/task";
import { CONVERSATION_RUNTIME, MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import {
  createTask,
  DEVICE_LAYOUT,
  joinWorkspace,
  leaveWorkspace,
  openHostedStoreTestDatabase,
  openManagerAgent,
  openPrivateManager,
  openPrivateTask,
  openRunningTurn,
  openWorkspace,
  startTask,
  takeChatLine,
  WORKSPACE_ROLE,
  workspaceDb,
} from "@repo/database/testing";
import { AGENT_PERMISSION_MODE } from "@repo/features/agent-approval-wire";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import {
  AGENT_BOUNDS,
  AGENT_KIND,
  AGENT_MACHINE,
  AGENT_PAYER,
  AGENT_RUNTIME,
  AGENT_STATUS,
  agentMessageReplyLine,
  CHECK_SUMMARY,
  CONTEXT_WINDOW,
  FROM_MESSAGE_HOW,
  LISTED_AGENT_STATUS,
  MANAGER_ROLE,
  type ManagerRole,
  PULL_REQUEST_STATE,
  type PullRequestState,
} from "@repo/features/agent-wire";
import {
  AUTOMATION_ACTION,
  AUTOMATION_DEFAULT_GUARDS,
  AUTOMATION_FIRING,
  AUTOMATION_TARGET,
  AUTOMATION_TRIGGER,
} from "@repo/features/automation-wire";
import { DEVICE_CAPABILITY } from "@repo/features/device-agent-wire";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { MACHINE_COMMAND_MODE } from "@repo/features/machine-command-wire";
import { MANAGER_CHAT_AUTHOR, type ManagerChatAuthor } from "@repo/features/manager-chat-live";
import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "@repo/features/manager-face";
import {
  chiefOfStaffStarterInstructions,
  MANAGER_TEMPLATE_DRAFT,
} from "@repo/features/manager-templates";
import { MEMORY_BOUNDS } from "@repo/features/memory-wire";
import { agentName } from "@repo/features/model-label";
import { MODEL_PROVIDER, PERSISTENT_EFFORT } from "@repo/features/models-wire";
import { agentPageOwner, PAGE_SHOWER, taskPageOwner } from "@repo/features/page-wire";
import { TASK_SECTION_WRITE } from "@repo/features/task-section-wire";
import {
  DESCRIPTION_ACTOR,
  TASK_BOUNDS,
  TASK_PRIORITY,
  TASK_RELATION_KIND,
  TASK_STATUS,
} from "@repo/features/task-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import {
  isWireArray,
  MESSAGE_CHANNEL,
  SANDBOX_PROVIDER,
  type UnparsedWireValue,
  unparsedWire,
  valueFromJsonText,
  type WireBoundaryInput,
} from "@repo/wire";
import { pngBytes } from "@repo/wire/testing";
import { USAGE_LIMIT_AGENT } from "@repo/wire/ui-messages";
import { and, desc, eq, sql } from "drizzle-orm";
import { Effect, Layer, Option, Predicate, Redacted } from "effect";
import { afterAll, expect, test } from "vitest";
import {
  ACTION_RESULT_STATUS,
  AssistantMessageBuilder,
  isRecord,
  isWireString,
  MESSAGE_ROLE,
  RUN_EVENT,
  RUN_STATUS,
  RUN_TURN_ORIGIN,
  sessionKey,
  TOOL_CALL_SETTLEMENT,
  TURN_ORIGIN,
  TURN_STATUS,
  TURN_TRIGGER,
  type WireRecord,
} from "../../core.js";
import { DiscordServer, discordServerOver } from "../../discord/discord-server.js";
import {
  recordingProductAnalytics,
  SERVER_AUTOMATION_CHANGE_ACTION,
  SERVER_AUTOMATION_SOURCE,
  SERVER_EVENT,
} from "../../events/server-events.js";
import { LINK_OUTCOME } from "../../github/github-installations.js";
import { taskHistoryServed } from "../../live/reads/task-history.js";
import { PageLinks } from "../../pages/page-links.js";
import {
  type ModelCatalog,
  modelCatalogOf,
  type OfferedModel,
} from "../../providers/model-catalog.js";
import { SlackApp, slackAppService } from "../../slack/slack-app.js";
import { SlackBot, slackBotOver } from "../../slack/slack-bot.js";
import { keepPictureNote } from "../../storage/attachment-keeps.js";
import { COMMENT_TOOL_REFUSAL } from "../../tasks/comment-tools.js";
import { SHOW_PAGE_REFUSAL } from "../../tasks/page-tool.js";
import { connectAgentApiKeys } from "../../testing/agent-credentials.js";
import { SIZED_PNG } from "../../testing/agents-app-support.js";
import { memoryBlobStore } from "../../testing/blob-store-fake.js";
import {
  connectWorkspaceGitHub,
  githubReaching,
  type InstallationFixture,
} from "../../testing/github-app-fake.js";
import { movedOntoHostVm } from "../../testing/host-vm-agent.js";
import {
  CONNECTOR_ASKED_NOTHING,
  integrationConnectOf,
} from "../../testing/integration-connect.js";
import { newestLineHeard } from "../../testing/line-heard.js";
import { LOCAL_AGENT_ENVIRONMENT } from "../../testing/local-agent.js";
import { openedOnBoot, scriptedHarness } from "../../testing/native-harness-fake.js";
import { posthogConfigured, posthogServing } from "../../testing/posthog-flags.js";
import { LinearApp, linearAppService } from "../../triggers/linear/linear-app-config.js";
import { SentryApp, sentryAppService } from "../../triggers/sentry/sentry-app-config.js";
import {
  AGENT_CALLER,
  AGENT_TOOL_BOUNDS,
  AGENT_TOOL_REFUSAL,
  ARCHIVE_AGENT_REFUSAL,
  READ_PAGE_REFUSAL,
  runReadAgentStanding,
  START_AGENT_REFUSAL,
  STOP_AGENT_REFUSAL,
  UPDATE_AGENT_REFUSAL,
  UPDATE_TASK_REFUSAL,
} from "../agent-tools.js";
import { PUBLIC_READ_ONLY } from "../answer-reach.js";
import { AUTOMATION_TOOL_REFUSAL } from "../automation-tools.js";
import { AgentBrowser } from "../browser/agent-browser.js";
import { calledId } from "../called-id.js";
import { SandboxDesktop } from "../desktop/sandbox-desktop.js";
import { NEW_MEMORY } from "../memory-tools.js";
import { agentLinePreviewOf } from "../message-quotes.js";
import type { AdmittedConversation } from "../sessions/admitted-conversation.js";
import {
  type AgentSessions,
  SESSION_CANCEL_OUTCOME,
  SESSION_RESET_OUTCOME,
  SESSION_SEND_OUTCOME,
  type SessionMessage,
} from "../sessions/agent-sessions.js";
import { TASK_BLOCK_REFUSAL } from "../task-block-changes.js";
import { runChangeTaskRelation } from "../task-relation-tools.js";
import { NO_SECTION_DELETED, TASK_SECTION_TOOL_REFUSAL } from "../task-section-tools.js";
import {
  CREATE_TASK_REFUSAL,
  READ_TASK_REFUSAL,
  readTaskOtherPrefixRefusal,
} from "../task-tools.js";
import { AgentSandbox } from "../terminal/agent-sandbox.js";
import { callTool, type ServedTool } from "../tool-catalog/catalog.js";
import { AGENT_LIST_FILTER_REFUSAL } from "../workspace-agents.js";
import type { AgentDoorSeams } from "./agent-doors.js";
import { MESSAGE_AGENT_REFUSAL } from "./agent-message.js";
import { REACT_TO_AGENT_REFUSAL } from "./agent-react.js";
import { CODER_REFUSAL } from "./bounds.js";
import { DESCRIPTION_EDIT_REFUSAL } from "./description-edit.js";
import { FORWARD_REFUSAL } from "./forwarded-messages.js";
import type { InboxSandboxDoor } from "./inbox-image.js";
import { CREATE_MANAGER_REFUSAL, runCreateManager } from "./manager-create.js";
import { NATIVE_SESSION_PREFIX } from "./native-runtime.js";
import { NativeAgentSessions, sessionsRouter } from "./runtime-sessions.js";
import { type SteerLine, steerAgent } from "./steer.js";
import { CODER_TOOL_SET } from "./tool-set.js";

const NOW = 1_800_000_000_000;
const RELAY = { owner: "Acme", name: "Relay" } as const;
const RELAY_FULL_NAME = `${RELAY.owner}/${RELAY.name}`;

const AGENT_CHOICE = {
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  repository: RELAY_FULL_NAME,
} as const;

const AGENT_CHOICE_NAME = "Opus 5.5";
const NOTE = "I renamed InviteToken to InvitationToken on main; rebase before you push.";
const CALLER_TITLE = "Invite expiry";
const OPUS = "anthropic/claude-opus-5.5";
const OPUS_FAST = "anthropic/claude-opus-5.5-fast";
const SOL = "openai/gpt-6.1-sol";
const COMPOSER = "cursor/composer-2.5";
const ASTRA = "openai/gpt-6.3-astra";
const IN_THE_CLOUD = { machine: AGENT_MACHINE.VERCEL } as const;

const MODE = { permissionMode: AGENT_PERMISSION_MODE.FULL_ACCESS } as const;

const CHOSEN = { model: OPUS, effort: "low", ...MODE } as const;

const ANALYTICS = recordingProductAnalytics();

const countedWith = (userId: string, name: string) =>
  ANALYTICS.recorded
    .filter((event) => event.userId === userId && event.name === name)
    .map((event) => event.properties);

const tasksCounted = (userId: string) => countedWith(userId, SERVER_EVENT.TASK_CREATE).length;

const CATALOG: readonly OfferedModel[] = [
  {
    id: OPUS,
    name: "Claude Opus 5.5",
    provider: MODEL_PROVIDER.ANTHROPIC,
    efforts: ["low", "medium", "high", "max"],
  },
];

const STACKED_BRANCH = "luke/invitation-expiry";

const DEFAULT_BRANCH = "main";
const BRANCH_COMMIT = "89abcdef0123456789abcdef0123456789abcdef";

const database = await openHostedStoreTestDatabase();

const blobs = memoryBlobStore();

afterAll(() => database.close());

const writer = await database.run(storeWriter({ tools: CODER_TOOL_SET }));

let minted = 0;
let installations = 0;

function sessionId(): string {
  minted += 1;

  return `${NATIVE_SESSION_PREFIX.claude_code}${String(minted).padStart(22, "0")}`;
}

const turnForwarding = posthogServing(FEATURE_FLAG.MESSAGE_FORWARDING);

function hostOf(): AgentDoorSeams {
  return { writer: () => Effect.succeed(writer) };
}

function admittedOf(agent: CallingAgent): AdmittedConversation {
  return {
    caller: agent.userId,
    target: { userId: agent.userId, conversationId: agent.conversationId },
    runtimeSessionId: agent.sessionId,
    timeZone: undefined,
  };
}

type CallingAgent = Pick<StartedAgent, "userId" | "conversationId" | "sessionId">;

interface StartedAgent extends ConversationTarget {
  readonly id: string;
  readonly name: string;
  readonly sessionId: string;
  readonly taskId: string;
}

async function agentOn(
  userId: string,
  taskId: string,
  automationRunId?: string,
): Promise<StartedAgent> {
  return claimed(userId, {
    ...AGENT_CHOICE,
    idempotencyKey: randomUUID(),
    taskId: taskId,
    descriptionSnapshot: "# Teammate invitations",
    prompt: null,
    automationRunId,
    runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
  });
}

async function agentUnderId(userId: string, taskId: string, id: string): Promise<StartedAgent> {
  const defaultTo = (value: string) =>
    database.run(
      Database.use((db) =>
        db.execute(sql.raw(`alter table agent alter column id set default ${value}`)),
      ),
    );

  await defaultTo(`'${id}'::uuid`);

  try {
    return await agentOn(userId, taskId);
  } finally {
    await defaultTo("gen_random_uuid()");
  }
}

async function automationRunsOf(
  userId: string,
  workspaceId: string,
  count = 1,
): Promise<{ readonly runIds: readonly string[]; readonly automationId: string }> {
  const made = await database.run(
    Effect.flatMap(memberDb(userId), (db) =>
      createAutomation(db, {
        organizationId: workspaceId,
        repositories: [RELAY_FULL_NAME],
        name: "Flaky-test sweep",
        trigger: { kind: AUTOMATION_TRIGGER.SCHEDULE, cron: "0 2 * * *", timezone: "UTC" },
        action: { kind: AUTOMATION_ACTION.AGENT, prompt: "Sweep the flaky tests." },
        guards: AUTOMATION_DEFAULT_GUARDS,
        nextRunAt: null,
        webhookSecretHash: null,
      }),
    ),
  );

  const automation = Option.getOrThrow(made);
  const runIds: string[] = [];

  for (let index = 0; index < count; index++) {
    const run = await database.run(
      recordAutomationRun(automation, {
        dedupeKey: randomUUID(),
        firing: { kind: AUTOMATION_FIRING.MANUAL },
        firedAt: new Date(NOW + index * 60_000),
      }),
    );

    runIds.push(Option.getOrThrow(run).id);
  }

  return { runIds, automationId: automation.id };
}

async function claimed(
  userId: string,
  start: Parameters<typeof createAgent>[1],
): Promise<StartedAgent> {
  const started = await database.run(
    createAgent(userId, {
      payer: AGENT_PAYER.API_KEY,
      ...start,
    }),
  );

  assert.ok(Option.isSome(started));
  const target = { userId, conversationId: started.value.agent.conversationId };
  const session = sessionId();
  assert.equal(await database.run(claimRuntimeSession(target, session, new Date(NOW))), true);

  return {
    ...target,
    id: started.value.agent.id,
    name: started.value.agent.title ?? AGENT_CHOICE_NAME,
    sessionId: session,
    taskId: agentTaskId(started.value.agent),
  };
}

async function fakeCoderSessions(workspaceId: string) {
  installations += 1;

  const installation: InstallationFixture = {
    id: 70 + installations,
    login: RELAY.owner,
    repositories: [RELAY],
  };

  assert.equal(
    await database.run(connectWorkspaceGitHub(workspaceId, installation)),
    LINK_OUTCOME.LINKED,
  );
  const sent: SentCall[] = [];

  const github = githubReaching([installation], undefined, undefined, (request) => {
    const { pathname } = new URL(request.url);
    const ref = decodeURIComponent(pathname.slice(`/repos/${RELAY_FULL_NAME}/git/ref/`.length));
    const branch = ref.slice("heads/".length);

    return pathname.startsWith(`/repos/${RELAY_FULL_NAME}/git/ref/heads%2F`) &&
      branch === DEFAULT_BRANCH
      ? Response.json({ object: { type: "commit", sha: BRANCH_COMMIT } })
      : undefined;
  });

  return { services: Layer.merge(harnessRecording(sent), github.layer), sent };
}

const SESSIONS_PATH = "/sessions";

interface SentCall {
  readonly path: string;
  readonly account: string;
  readonly body: string;
}

function harnessRecording(sent: SentCall[]): Layer.Layer<NativeAgentSessions> {
  const recorded = (
    path: string,
    account: string,
    body: Pick<SessionMessage, "message"> | { readonly turnId: string },
  ) => sent.push({ path, account, body: JSON.stringify(body) });

  const sessionsOf = (account: string): AgentSessions =>
    openedOnBoot({
      open: (message) =>
        Effect.promise(async () => {
          recorded(SESSIONS_PATH, account, { message: message.message });
          const session = sessionId();
          const target = { userId: account, conversationId: message.conversationId };
          await database.run(claimRuntimeSession(target, session, new Date(NOW)));

          return { outcome: SESSION_SEND_OUTCOME.ACCEPTED, sessionId: session } as const;
        }),
      send: (session, message) =>
        Effect.sync(() => {
          recorded(`${SESSIONS_PATH}/${session}`, account, { message: message.message });

          return {
            outcome: SESSION_SEND_OUTCOME.ACCEPTED,
            sessionId: session,
            deliveryId: "delivery-1",
          } as const;
        }),
      cancel: (session, turnId) =>
        Effect.sync(() => {
          recorded(`${SESSIONS_PATH}/${session}/cancel`, account, { turnId });

          return { outcome: SESSION_CANCEL_OUTCOME.ACCEPTED };
        }),
      reset: () => Effect.succeed({ outcome: SESSION_RESET_OUTCOME.RESET }),
    });

  return Layer.succeed(NativeAgentSessions, scriptedHarness(sessionsOf));
}

const SENTRY_CONFIGURED = Layer.succeed(
  SentryApp,
  sentryAppService(
    { slug: "luke", clientId: "sentry-client", clientSecret: Redacted.make("sentry-secret") },
    [],
  ),
);

const NO_SANDBOX: InboxSandboxDoor = () => Promise.reject(new Error("the sandbox was opened"));

const UNREACHED = Layer.mergeAll(
  blobs.layer,
  Layer.mock(AgentBrowser)({}),
  Layer.mock(AgentSandbox)({}),
  Layer.mock(SandboxDesktop)({}),
  Layer.succeed(PageLinks, { sandbox: undefined }),
  integrationConnectOf(() => CONNECTOR_ASKED_NOTHING),
  LOCAL_AGENT_ENVIRONMENT,
  Layer.succeed(SlackBot, slackBotOver(undefined)),
  Layer.succeed(SlackApp, slackAppService(undefined, [])),
  Layer.succeed(DiscordServer, discordServerOver(undefined)),
  Layer.succeed(LinearApp, linearAppService(undefined, [])),
);

function callAsAgent(
  host: AgentDoorSeams,
  agent: CallingAgent,
  tool: ServedTool,
  input: WireBoundaryInput,
  callId: string,
  sandbox: InboxSandboxDoor,
) {
  const context = { sandbox, callKey: Effect.succeed(callId), seams: host };

  return Effect.map(callTool(admittedOf(agent), tool, unparsedWire(input), context), (answer) => {
    const result = unparsedWire(answer.result);

    return isRecord(result) ? result : assert.fail(JSON.stringify(answer.result));
  });
}

async function peerCaller(
  host: AgentDoorSeams,
  agent: CallingAgent,
  services: Awaited<ReturnType<typeof fakeCoderSessions>>["services"],
  catalog: Layer.Layer<ModelCatalog> = modelCatalogOf(CATALOG),
) {
  return (
    tool: ServedTool,
    input: WireBoundaryInput,
    callId = "call-1",
    sandbox = NO_SANDBOX,
  ): Promise<WireRecord> =>
    database.run(
      callAsAgent(host, agent, tool, input, callId, sandbox).pipe(
        Effect.provide(
          Layer.mergeAll(
            services,
            catalog,
            ANALYTICS.layer,
            SENTRY_CONFIGURED,
            UNREACHED,
            memorySandbox().layer,
            posthogConfigured,
          ),
        ),
      ),
    );
}

function sentWords(body: string | undefined): string {
  const parsed = valueFromJsonText(body ?? "");
  const message = isRecord(parsed) ? parsed.message : undefined;

  if (Predicate.isString(message)) return message;
  const [first] = isWireArray(message) ? message : [];

  return isRecord(first) && Predicate.isString(first.text) ? first.text : "";
}

const heardBy = (receiver: StartedAgent, body: string | undefined) =>
  database.run(newestLineHeard(receiver.userId, receiver.id, sentWords(body)));

async function directMessage(
  host: AgentDoorSeams,
  from: StartedAgent,
  to: { readonly id: string },
  services: Awaited<ReturnType<typeof fakeCoderSessions>>["services"] | Layer.Layer<never>,
  callId = "call-1",
): Promise<WireRecord> {
  return database.run(
    callAsAgent(
      host,
      from,
      AGENT_TOOL.MESSAGE_AGENT,
      { agentId: to.id, text: NOTE },
      callId,
      NO_SANDBOX,
    ).pipe(
      Effect.provide(
        Layer.mergeAll(
          services,
          modelCatalogOf(CATALOG),
          ANALYTICS.layer,
          SENTRY_CONFIGURED,
          UNREACHED,
          memorySandbox().layer,
        ),
      ),
    ),
  );
}

async function turnOn(agent: StartedAgent, ended: boolean): Promise<string> {
  const target = { userId: agent.userId, conversationId: agent.conversationId };
  const turnId = randomUUID();
  const turn = { conversationId: sessionKey(target.conversationId), turnId };
  await database.run(
    Effect.gen(function* () {
      yield* writer.enqueueTurn(target, {
        turnId,
        origin: TURN_ORIGIN.TYPED,
        runtimeTurnId: "turn_0",
      });
      yield* writer.consume(target, {
        ...turn,
        kind: RUN_EVENT.TURN_STARTED,
        sequence: 1,
        origin: RUN_TURN_ORIGIN.TYPED,
        trigger: TURN_TRIGGER.ASK,
        at: NOW,
      });

      if (!ended) return;
      yield* writer.consume(target, {
        ...turn,
        kind: RUN_EVENT.TURN_ENDED,
        sequence: 2,
        status: RUN_STATUS.SUCCEEDED,
        responseIds: [],
        at: NOW,
      });
    }),
  );

  return turnId;
}

async function answeredTurnOn(
  agent: ConversationTarget,
  answer: AssistantMessageBuilder,
): Promise<void> {
  const target = { userId: agent.userId, conversationId: agent.conversationId };
  const turnId = randomUUID();
  const turn = { conversationId: sessionKey(target.conversationId), turnId };
  await database.run(
    Effect.gen(function* () {
      yield* writer.enqueueTurn(target, {
        turnId,
        origin: TURN_ORIGIN.TYPED,
        runtimeTurnId: "turn_0",
      });
      yield* writer.consume(target, {
        ...turn,
        kind: RUN_EVENT.TURN_STARTED,
        sequence: 1,
        origin: RUN_TURN_ORIGIN.TYPED,
        trigger: TURN_TRIGGER.ASK,
        at: NOW,
      });
      yield* writer.consume(target, {
        ...turn,
        kind: RUN_EVENT.MESSAGE_COMPLETED,
        sequence: 2,
        message: answer.finish(randomUUID()),
      });
      yield* writer.consume(target, {
        ...turn,
        kind: RUN_EVENT.TURN_ENDED,
        sequence: 3,
        status: RUN_STATUS.SUCCEEDED,
        responseIds: [],
        at: NOW,
      });
    }),
  );
}

function tailOf(read: WireRecord): readonly WireRecord[] {
  assert.ok(isWireArray(read.transcript), JSON.stringify(read));

  return read.transcript.map((entry) =>
    isRecord(entry) ? entry : assert.fail(JSON.stringify(entry)),
  );
}

function tailTexts(read: WireRecord): readonly unknown[] {
  return tailOf(read).map((entry) => entry.text);
}

function tailMessageIds(read: WireRecord): readonly string[] {
  return tailOf(read).map((entry) =>
    isWireString(entry.messageId) ? entry.messageId : assert.fail(JSON.stringify(entry)),
  );
}

async function openWorkspaces() {
  const alice = await database.createUser();
  const bob = await database.createUser();
  const carol = await database.createUser();

  const invitations = await database.run(
    startTask(alice, { name: "Teammate invitations", repository: RELAY_FULL_NAME }),
  );

  const workspaceId = invitations.workspaceId;
  await database.run(connectAgentApiKeys(alice));
  await database.run(joinWorkspace(workspaceId, bob));
  await database.run(connectAgentApiKeys(bob));

  const billing = await database.run(
    createTask(bob, { organizationId: workspaceId, name: "Billing", repository: RELAY_FULL_NAME }),
  );

  const caller = { ...(await agentOn(alice, invitations.id)), name: CALLER_TITLE };
  assert.equal(await database.run(fillAgentTitle(alice, caller.id, CALLER_TITLE)), true);
  const teammates = await agentOn(bob, billing.id);
  const archived = await agentOn(alice, invitations.id);
  await database.run(
    Effect.flatMap(memberDb(alice), (db) => archiveAgentCommitted(db, archived.id, true)),
  );

  const elsewhere = await database.run(openWorkspace(carol));
  await database.run(connectAgentApiKeys(carol));
  await database.run(joinWorkspace(elsewhere, alice));

  const elsewhereTask = await database.run(
    createTask(carol, {
      organizationId: elsewhere,
      name: "Elsewhere",
      repository: RELAY_FULL_NAME,
    }),
  );

  const otherWorkspaces = await agentOn(carol, elsewhereTask.id);

  const stranger = await database.createUser();

  const strangersTask = await database.run(
    startTask(stranger, { name: "Stranger's plan", repository: RELAY_FULL_NAME }),
  );

  await database.run(connectAgentApiKeys(stranger));

  const strangers = await agentOn(stranger, strangersTask.id);

  return {
    workspaceId,
    elsewhere,
    plans: { invitations: invitations.id, billing: billing.id, elsewhere: elsewhereTask.id },
    numbers: { invitations: 1, billing: 2 },
    agents: { caller, teammates, archived, otherWorkspaces, strangers },
  };
}

test("list_agents names every other agent of the caller's workspace, on any task and by any member, each with its task, archived ones marked, and none of another workspace's; it narrows to one task by its id and refuses the retired thisTask", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);

  const reading = {
    title: OPUS,
    model: OPUS,
    modelName: "Opus 5.5",
    effort: "high",
    isPrivate: false,
    lastActivityAt: null,
  };

  const archived = {
    ...reading,
    id: agents.archived.id,
    status: AGENT_STATUS.STARTING,
    repository: RELAY_FULL_NAME,
    branch: null,
    task: { id: tasks.invitations, name: "Teammate invitations" },
    onYourTask: true,
    archived: true,
  };

  const teammates = {
    ...reading,
    id: agents.teammates.id,
    status: AGENT_STATUS.STARTING,
    repository: RELAY_FULL_NAME,
    branch: null,
    task: { id: tasks.billing, name: "Billing" },
    onYourTask: false,
    archived: false,
  };

  const listed = await call(AGENT_TOOL.LIST_AGENTS, {});
  assert.equal(listed.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(listed));
  assert.deepEqual(listed.agents, [archived, teammates]);
  assert.deepEqual((await call(AGENT_TOOL.LIST_AGENTS, { include: ["activity", "face"] })).agents, [
    { ...archived, activity: null },
    { ...teammates, activity: null },
  ]);
  assert.deepEqual((await call(AGENT_TOOL.LIST_AGENTS, { taskId: tasks.billing })).agents, [
    teammates,
  ]);
  assert.deepEqual(await call(AGENT_TOOL.LIST_AGENTS, { thisTask: true }), {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: AGENT_LIST_FILTER_REFUSAL.THIS_TASK_KEY,
  });
  assert.equal(agentSessions.sent.length, 0, "a list sends nothing");
});

test("read_agent reads a teammate's agent on another task of the caller's workspace, with a page of its whole transcript, a member's line under their name, read back from its end or on from its start a place at a time, as many entries as asked and as fit its budget, and reads no agent of another workspace", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);

  const report = Array.from(
    { length: 10 },
    () => "The invitations backfill stalls on rows whose inviter left the workspace.",
  ).join(" ");

  const answer = new AssistantMessageBuilder();
  answer.stepStart();
  answer.toolCall(
    { callId: "call-bash", name: AGENT_TOOL.BASH, argumentsJson: "{}" },
    unparsedWire({ command: "pnpm test" }),
  );
  answer.toolResult("call-bash", {
    state: TOOL_CALL_SETTLEMENT.OUTPUT_AVAILABLE,
    output: unparsedWire({ exitCode: 1 }),
  });
  answer.stepStart();
  answer.text(report);
  await answeredTurnOn(agents.teammates, answer);

  const read = await call(AGENT_TOOL.READ_AGENT, { agentId: agents.teammates.id });
  assert.equal(read.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(read));
  assert.ok(isRecord(read.agent));
  assert.equal(read.agent.id, agents.teammates.id);
  assert.deepEqual(read.agent.task, { id: tasks.billing, name: "Billing" });
  assert.deepEqual(tailTexts(read), ["Ran: pnpm test", `Said: ${report}`]);
  assert.deepEqual(
    tailTexts(await call(AGENT_TOOL.READ_AGENT, { agentId: agents.teammates.id, entries: 1 })),
    [`Said: ${report}`],
  );
  const [firstTurn] = tailMessageIds(read);
  assert.ok(firstTurn !== undefined);
  assert.deepEqual(tailMessageIds(read), [firstTurn, firstTurn]);

  for (const turn of [2, 3, 4]) {
    const later = new AssistantMessageBuilder();
    later.stepStart();
    later.text(`Turn ${turn} done.`);
    await answeredTurnOn(agents.teammates, later);
  }

  const longer = await call(AGENT_TOOL.READ_AGENT, { agentId: agents.teammates.id, entries: 5 });
  assert.deepEqual(tailTexts(longer), [
    "Ran: pnpm test",
    `Said: ${report}`,
    "Said: Turn 2 done.",
    "Said: Turn 3 done.",
    "Said: Turn 4 done.",
  ]);
  assert.equal(
    new Set(tailMessageIds(longer)).size,
    4,
    "each turn's journal is a message of its own",
  );

  await database.run(
    writer.writeAwaitingLine(
      { userId: agents.teammates.userId, conversationId: agents.teammates.conversationId },
      {
        text: "Why does it stall?",
        clientKey: randomUUID(),
        sender: { kind: MESSAGE_SENDER.MEMBER, userId: agents.teammates.userId },
      },
      Effect.succeed(true),
    ),
  );
  const agentId = agents.teammates.id;
  const newest = await call(AGENT_TOOL.READ_AGENT, { agentId, entries: 2 });
  assert.deepEqual(tailTexts(newest), ["Said: Turn 4 done.", "Test User: Why does it stall?"]);
  assert.equal(tailOf(newest)[1]?.messageId, undefined, "a line is no message a fork is cut at");
  assert.equal(newest.newer, undefined, "the newest page reaches the newest entry");
  const back = await call(AGENT_TOOL.READ_AGENT, { agentId, before: newest.older, entries: 2 });
  assert.deepEqual(tailTexts(back), ["Said: Turn 2 done.", "Said: Turn 3 done."]);
  const first = await call(AGENT_TOOL.READ_AGENT, { agentId, from: "start", entries: 2 });
  assert.deepEqual(tailTexts(first), ["Ran: pnpm test", `Said: ${report}`]);
  assert.equal(first.older, undefined, "the first page opens the transcript");
  const rest = await call(AGENT_TOOL.READ_AGENT, { agentId, after: first.newer });
  assert.deepEqual(tailTexts(rest), [
    "Said: Turn 2 done.",
    "Said: Turn 3 done.",
    "Said: Turn 4 done.",
    "Test User: Why does it stall?",
  ]);
  assert.equal(rest.newer, undefined);

  const long = new AssistantMessageBuilder();

  for (const each of ["1", "2", "3", "4", "5"]) {
    long.stepStart();
    long.text(each.repeat(AGENT_TOOL_BOUNDS.AGENT_ENTRY_CHARS));
  }

  await answeredTurnOn(agents.teammates, long);
  const full = await call(AGENT_TOOL.READ_AGENT, { agentId });
  const texts = tailTexts(full).map((text) => (Predicate.isString(text) ? text : assert.fail()));
  assert.deepEqual(
    texts.map((text) => [text.slice(0, "Said: 2".length), text.length, text.at(-1)]),
    ["2", "3", "4", "5"].map((each) => [`Said: ${each}`, AGENT_TOOL_BOUNDS.AGENT_ENTRY_CHARS, "…"]),
  );
  assert.ok(full.older !== undefined, "the entry that did not fit is the next page's");

  await database.run(
    Database.use((db) =>
      db.insert(messages).values({
        userId: agents.teammates.userId,
        conversationId: agents.teammates.conversationId,
        seq: 1_000_000,
        clientId: randomUUID(),
        role: MESSAGE_ROLE.USER,
        // SAFETY: a text part with no text is the row a read cannot decode, which is the point.
        parts: [{ type: "text" }] as never,
        createdAt: new Date(NOW),
        placedAt: new Date(NOW),
      }),
    ),
  );
  assert.deepEqual(await call(AGENT_TOOL.READ_AGENT, { agentId }), {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: AGENT_TOOL_REFUSAL.UNREADABLE_TRANSCRIPT,
  });

  for (const other of [agents.otherWorkspaces, agents.strangers]) {
    assert.deepEqual(await call(AGENT_TOOL.READ_AGENT, { agentId: other.id }), {
      status: ACTION_RESULT_STATUS.REJECTED,
      reason: AGENT_TOOL_REFUSAL.NO_AGENT,
    });
  }

  assert.equal(agentSessions.sent.length, 0, "a read sends nothing");
});

test("list_agents and read_agent say an agent whose turn its usage limit holds is paused, and until when, rather than running, and list_agents narrows to the statuses asked", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const { teammates } = agents;
  const target = { userId: teammates.userId, conversationId: teammates.conversationId };
  const resetsAt = Date.parse("2027-01-15T14:00:00.000Z");
  const held = "Claude usage limit reached; resumes at 2027-01-15T14:00:00.000Z";

  const turnId = await turnOn(teammates, false);
  await database.run(
    Effect.gen(function* () {
      yield* writer.consume(target, {
        conversationId: sessionKey(target.conversationId),
        turnId,
        kind: RUN_EVENT.USAGE_LIMIT_REACHED,
        sequence: 2,
        notice: { agent: USAGE_LIMIT_AGENT.CLAUDE, resetsAt },
      });
      yield* writer.holdTurn(target, { turnId, until: new Date(resetsAt) });
    }),
  );

  const listed = await call(AGENT_TOOL.LIST_AGENTS, {});
  assert.ok(isWireArray(listed.agents), JSON.stringify(listed));
  const reading = listed.agents.find((agent) => isRecord(agent) && agent.id === teammates.id);
  assert.ok(isRecord(reading), JSON.stringify(listed));
  assert.equal(reading.status, LISTED_AGENT_STATUS.PAUSED);
  assert.equal(reading.waiting, held);

  const byStatus = (status: readonly string[]) => call(AGENT_TOOL.LIST_AGENTS, { status });
  assert.deepEqual(listedIds(await byStatus([LISTED_AGENT_STATUS.PAUSED]), "agents"), [
    teammates.id,
  ]);
  assert.deepEqual(listedIds(await byStatus([AGENT_STATUS.RUNNING]), "agents"), []);
  assert.deepEqual(
    listedIds(await byStatus([AGENT_STATUS.STARTING, AGENT_STATUS.FAILED]), "agents"),
    [agents.archived.id],
  );
  assert.deepEqual(listedIds(await byStatus([AGENT_STATUS.COMPLETED]), "agents"), []);
  assert.deepEqual(await byStatus(["idle"]), {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: AGENT_LIST_FILTER_REFUSAL.UNREADABLE,
  });

  const read = await call(AGENT_TOOL.READ_AGENT, { agentId: teammates.id });
  assert.ok(isRecord(read.agent), JSON.stringify(read));
  assert.equal(read.agent.status, LISTED_AGENT_STATUS.PAUSED);
  assert.equal(read.agent.waiting, held);
  assert.deepEqual(tailTexts(read), [held]);
});

test("list_agents and read_agent redact a credential in the activity line a command carried", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const jwt = `eyJ${"a".repeat(20)}.${"b".repeat(20)}.${"c".repeat(20)}`;
  const github = `ghp_${"f".repeat(36)}`;

  const answer = new AssistantMessageBuilder();
  answer.stepStart();
  answer.toolCall(
    { callId: "call-curl", name: AGENT_TOOL.BASH, argumentsJson: "{}" },
    unparsedWire({
      command: `curl -H "Authorization: Bearer ${jwt}" -H "X-Api ${github}" https://api.test/user`,
    }),
  );
  answer.toolResult("call-curl", {
    state: TOOL_CALL_SETTLEMENT.OUTPUT_AVAILABLE,
    output: unparsedWire({ exitCode: 0 }),
  });
  await answeredTurnOn(agents.teammates, answer);

  const redacted =
    'Ran: curl -H "Authorization: [redacted] -H "X-Api [redacted]" https://api.test/user';

  const listed = await call(AGENT_TOOL.LIST_AGENTS, { include: ["activity"] });
  assert.ok(isWireArray(listed.agents), JSON.stringify(listed));

  const reading = listed.agents.find(
    (agent) => isRecord(agent) && agent.id === agents.teammates.id,
  );

  assert.ok(isRecord(reading), JSON.stringify(listed));
  expect(reading.activity).toBe(redacted);

  const read = await call(AGENT_TOOL.READ_AGENT, { agentId: agents.teammates.id });
  assert.ok(isRecord(read.agent), JSON.stringify(read));
  expect(read.agent.activity).toBe(redacted);
});

test("read_agent says a command run on the Mac as one line cut to 160 characters, a credential the cut falls in redacted there and in its activity", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const opening = `echo ${"go ".repeat(47)}`;
  const command = `${opening}\n${"f".repeat(40)}\n${"QUJD".repeat(5_000)}`;

  const answer = new AssistantMessageBuilder();
  answer.stepStart();
  answer.toolCall(
    { callId: "call-mac", name: AGENT_TOOL.RUN_ON_MAC, argumentsJson: "{}" },
    unparsedWire({ command }),
  );
  answer.toolResult("call-mac", {
    state: TOOL_CALL_SETTLEMENT.OUTPUT_AVAILABLE,
    output: unparsedWire({ exitCode: 0 }),
  });
  await answeredTurnOn(agents.teammates, answer);

  const read = await call(AGENT_TOOL.READ_AGENT, { agentId: agents.teammates.id });
  assert.ok(isRecord(read.agent), JSON.stringify(read));
  expect(tailTexts(read)).toEqual([`Ran: ${opening}[redacted] [r…`]);
  expect(read.agent.activity).toMatch(/^Ran: echo (?:go )+\[reda/u);
  expect(read.agent.activity).not.toContain("fff");
});

async function managerOn(
  userId: string,
  workspaceId: string,
  managerRole?: ManagerRole,
): Promise<CallingAgent> {
  const started = await database.run(
    createAgent(userId, {
      ...AGENT_CHOICE,
      payer: AGENT_PAYER.API_KEY,
      idempotencyKey: randomUUID(),
      taskId: null,
      workspaceId,
      descriptionSnapshot: null,
      prompt: null,
      runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
      kind: AGENT_KIND.MANAGER,
      managerRole,
    }),
  );

  assert.ok(Option.isSome(started));
  const target = { userId, conversationId: started.value.agent.conversationId };
  const session = sessionId();
  assert.equal(await database.run(claimRuntimeSession(target, session, new Date(NOW))), true);

  return { ...target, sessionId: session };
}

test("a Manager on a turn a teammate opened acts as its own starter: the agent it starts, the memory it keeps, and the task it makes are the starter's, the task assigned to the teammate", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const owner = agents.caller.userId;
  const manager = await managerOn(owner, workspaceId);
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), manager, agentSessions.services);
  await database.run(openRunningTurn(manager, [{ member: agents.teammates.userId }]));

  const started = await call(AGENT_TOOL.START_AGENT, {
    ...CHOSEN,
    runsOn: IN_THE_CLOUD,
    taskId: tasks.invitations,
    prompt: "Write the migration that adds the invitation's expiry.",
  });

  assert.equal((await storedStart(owner, started)).userId, owner);
  assert.equal(agentSessions.sent.at(-1)?.account, owner);

  const kept = await call(
    AGENT_TOOL.SAVE_MEMORY,
    { text: "Deploys go out from main.", replaces: NEW_MEMORY.NEW },
    "keep",
  );

  assert.equal(kept.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(kept));
  assert.deepEqual(
    (
      await database.run(Effect.flatMap(memberDb(owner), (db) => listMemories(db, workspaceId)))
    ).map((memory) => memory.userId),
    [owner],
  );

  const made = await call(
    AGENT_TOOL.CREATE_TASK,
    { name: "Seat limits", status: TASK_STATUS.TODO },
    "make",
  );

  assert.ok(isRecord(made.task) && isWireString(made.task.id), JSON.stringify(made));
  const madeId = made.task.id;

  const stored = Option.getOrThrow(
    await database.run(Effect.flatMap(memberDb(owner), (db) => readTask(db, madeId))),
  );

  assert.deepEqual(
    [stored.ownerId, stored.task.assignee?.userId],
    [owner, agents.teammates.userId],
  );

  const teammateFollowers = Option.getOrThrow(
    await database.run(Effect.flatMap(memberDb(owner), (db) => listTaskFollowers(db, madeId))),
  );

  expect(teammateFollowers.map(({ userId }) => userId)).toEqual([agents.teammates.userId]);

  await database.run(openRunningTurn(manager, [{ slack: "Hunter" }]));

  const fromSlackGuest = await call(
    AGENT_TOOL.CREATE_TASK,
    { name: "Slack guest request", status: TASK_STATUS.TODO },
    "make-slack-guest",
  );

  const slackGuestTaskId =
    isRecord(fromSlackGuest.task) && isWireString(fromSlackGuest.task.id)
      ? fromSlackGuest.task.id
      : undefined;

  expect(slackGuestTaskId).toBeDefined();

  if (slackGuestTaskId === undefined) return;

  const storedSlackGuest = Option.getOrThrow(
    await database.run(Effect.flatMap(memberDb(owner), (db) => readTask(db, slackGuestTaskId))),
  );

  expect(storedSlackGuest.task.assignee).toBeUndefined();

  const slackGuestFollowers = Option.getOrThrow(
    await database.run(
      Effect.flatMap(memberDb(owner), (db) => listTaskFollowers(db, slackGuestTaskId)),
    ),
  );

  expect(slackGuestFollowers).toEqual([]);
});

test("save_memory pins, or rewrites a pinned memory's words, only on a turn opened by the words of a member still in the workspace, and refuses a pin past the cap", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const owner = agents.caller.userId;
  const manager = await managerOn(owner, workspaceId);
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), manager, agentSessions.services);

  const pinned = async () =>
    (await database.run(listPinnedMemories(workspaceId))).map((memory) => memory.text);

  const pin = (text: string, key: string) =>
    call(AGENT_TOOL.SAVE_MEMORY, { text, replaces: NEW_MEMORY.NEW, pinned: true }, key);

  await database.run(openRunningTurn(manager, [{ automation: "Nightly triage" }]));
  const byAutomation = await pin("Never force-push to main.", "automation");

  await database.run(openRunningTurn(manager, []));
  const unopened = await pin("Never force-push to main.", "unopened");

  await database.run(openRunningTurn(manager, [{ member: agents.teammates.userId }]));
  await database.run(
    Effect.flatMap(workspaceDb(agents.teammates.userId, workspaceId, WORKSPACE_ROLE.MEMBER), (db) =>
      removeWorkspaceMember(db, agents.teammates.userId),
    ),
  );
  const byFormerMember = await pin("Never force-push to main.", "left");

  expect([byAutomation.status, unopened.status, byFormerMember.status]).toEqual([
    ACTION_RESULT_STATUS.REJECTED,
    ACTION_RESULT_STATUS.REJECTED,
    ACTION_RESULT_STATUS.REJECTED,
  ]);
  expect(String(byAutomation.reason)).toContain("Pin this?");
  expect(
    await database.run(
      Effect.flatMap(memberDb(agents.caller.userId), (db) => listMemories(db, workspaceId)),
    ),
  ).toEqual([]);

  await database.run(openRunningTurn(manager, [{ member: owner }]));
  const byMember = await pin("Never force-push to main.", "member");

  expect(byMember).toMatchObject({
    status: ACTION_RESULT_STATUS.ACCEPTED,
    memory: { text: "Never force-push to main.", pinned: true },
  });
  expect(await pinned()).toEqual(["Never force-push to main."]);

  await database.run(openRunningTurn(manager, []));

  const rewritten = await call(
    AGENT_TOOL.SAVE_MEMORY,
    { text: "never force-push to main", replaces: NEW_MEMORY.NEW },
    "rewrite",
  );

  expect(rewritten.status).toBe(ACTION_RESULT_STATUS.REJECTED);
  expect(await pinned()).toEqual(["Never force-push to main."]);

  await database.run(openRunningTurn(manager, [{ member: owner }]));

  for (let at = 1; at < MEMORY_BOUNDS.MAX_PINNED; at += 1) {
    await database.run(
      Effect.flatMap(memberDb(owner), (db) =>
        rememberMemory(
          db,
          workspaceId,
          `Pinned memory number ${at}.`,
          undefined,
          undefined,
          WORKSPACE_MEMORIES,
          undefined,
          true,
        ),
      ),
    );
  }

  const full = await pin("One more pinned memory.", "full");

  expect(full.status).toBe(ACTION_RESULT_STATUS.REJECTED);
  expect(String(full.reason)).toContain("unpin one first");
  expect(await pinned()).toHaveLength(MEMORY_BOUNDS.MAX_PINNED);
});

test("a worker a Manager starts naming no permission mode inherits the Manager's own permission mode", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const owner = agents.caller.userId;
  const manager = await managerOn(owner, workspaceId);
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), manager, agentSessions.services);
  await database.run(
    Effect.flatMap(memberDb(owner), (db) =>
      writeMemberPreferences(db, workspaceId, { agentPermissionMode: AGENT_PERMISSION_MODE.ASK }),
    ),
  );

  const fromFullAccess = await call(
    AGENT_TOOL.START_AGENT,
    {
      model: OPUS,
      effort: "low",
      runsOn: IN_THE_CLOUD,
      taskId: tasks.invitations,
      prompt: "Write the migration that adds the invitation's expiry.",
    },
    "manager-full-access",
  );

  expect((await storedStart(owner, fromFullAccess)).permissionMode).toBe(
    AGENT_PERMISSION_MODE.FULL_ACCESS,
  );

  const askingManager = await managerOn(owner, workspaceId);

  const askingAgent = Option.getOrThrow(
    await database.run(readAgentOfConversation(owner, askingManager.conversationId)),
  );

  await database.run(
    Database.use((db) =>
      db
        .update(agentTable)
        .set({ permissionMode: AGENT_PERMISSION_MODE.ASK })
        .where(eq(agentTable.id, askingAgent.id)),
    ),
  );

  const askCall = await peerCaller(hostOf(), askingManager, agentSessions.services);

  const fromAsk = await askCall(
    AGENT_TOOL.START_AGENT,
    {
      model: OPUS,
      effort: "low",
      runsOn: IN_THE_CLOUD,
      taskId: tasks.invitations,
      prompt: "Write the follow-up test for the invitation's expiry.",
    },
    "manager-ask",
  );

  expect((await storedStart(owner, fromAsk)).permissionMode).toBe(AGENT_PERMISSION_MODE.ASK);
});

test("start_agent without model resolves to the member's default model for both Managers and coding agents, while allowing explicit model overrides", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const owner = agents.caller.userId;
  const manager = await managerOn(owner, workspaceId);
  const agentSessions = await fakeCoderSessions(workspaceId);
  const managerCall = await peerCaller(hostOf(), manager, agentSessions.services);
  const workerCall = await peerCaller(hostOf(), agents.caller, agentSessions.services);

  const defaultModel = "cursor/grok-4.7";

  await database.run(
    Effect.flatMap(memberDb(owner), (db) =>
      writeMemberPreferences(db, workspaceId, {
        agent: { model: defaultModel, effort: "high" },
      }),
    ),
  );

  const managerOmitted = await managerCall(
    AGENT_TOOL.START_AGENT,
    {
      runsOn: IN_THE_CLOUD,
      taskId: tasks.invitations,
      prompt: "Use the developer's configured default model.",
    },
    "manager-default-model",
  );

  const managerOmittedStored = await storedStart(owner, managerOmitted);
  expect([managerOmittedStored.model, managerOmittedStored.effort]).toEqual([defaultModel, "high"]);

  const workerOmitted = await workerCall(
    AGENT_TOOL.START_AGENT,
    {
      runsOn: IN_THE_CLOUD,
      taskId: tasks.invitations,
      prompt: "Worker omitting model also uses the member's configured default model.",
    },
    "worker-default-model",
  );

  const workerOmittedStored = await storedStart(owner, workerOmitted);
  expect([workerOmittedStored.model, workerOmittedStored.effort]).toEqual([defaultModel, "high"]);

  const managerOverride = await managerCall(
    AGENT_TOOL.START_AGENT,
    {
      model: OPUS,
      effort: "low",
      runsOn: IN_THE_CLOUD,
      taskId: tasks.invitations,
      prompt: "Pick another connected model when appropriate.",
    },
    "manager-override-model",
  );

  const managerOverrideStored = await storedStart(owner, managerOverride);
  expect([managerOverrideStored.model, managerOverrideStored.effort]).toEqual([OPUS, "low"]);
});

test("a Manager's create_task, start_agent, and create_manager each record the member's chat message it names, refuse unnamed calls on a multi-message turn, accept none, and a coding agent's record none", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const owner = agents.caller.userId;
  const manager = await managerOn(owner, workspaceId);
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), manager, agentSessions.services);
  const coder = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const turnId = await database.run(openRunningTurn(manager, []));

  const managerId = Option.getOrThrow(
    await database.run(readAgentOfConversation(owner, manager.conversationId)),
  ).id;

  for (const chatId of ["a1a1a1a1", "b2b2b2b2", "c3c3c3c3"]) {
    await database.run(
      takeChatLine({ ...manager, id: managerId }, { member: owner, chatId, turnId }),
    );
  }

  const made = async (
    caller: typeof call,
    name: string,
    fromMessage: string | undefined,
  ): Promise<string> => {
    const answer = await caller(
      AGENT_TOOL.CREATE_TASK,
      {
        name,
        status: TASK_STATUS.TODO,
        ...(fromMessage === undefined ? undefined : { fromMessage }),
      },
      `make-${name}`,
    );

    assert.ok(isRecord(answer.task) && isWireString(answer.task.id), JSON.stringify(answer));

    return answer.task.id;
  };

  const unnamedTask = await call(
    AGENT_TOOL.CREATE_TASK,
    { name: "Seat limits", status: TASK_STATUS.TODO },
    "make-Seat limits-unnamed",
  );

  assert.equal(unnamedTask.status, ACTION_RESULT_STATUS.REJECTED, JSON.stringify(unnamedTask));

  const madeTasks = [
    await made(call, "Flaky inbox-store test", "a1a1a1a1"),
    await made(call, "Remind picker", "b2b2b2b2"),
    await made(call, "iOS drafts", "c3c3c3c3"),
    await made(call, "Seat limits", "none"),
    await made(coder, "Invite copy", "a1a1a1a1"),
  ];

  const started = await call(
    AGENT_TOOL.START_AGENT,
    {
      ...CHOSEN,
      runsOn: IN_THE_CLOUD,
      taskId: tasks.invitations,
      prompt: "Fix the flaky inbox-store test.",
      fromMessage: "a1a1a1a1",
    },
    "start",
  );

  const startedId = (await storedStart(owner, started)).id;

  const managerMade = await call(
    AGENT_TOOL.CREATE_MANAGER,
    { name: "Release manager", model: OPUS, effort: "low", fromMessage: "c3c3c3c3" },
    "make-manager",
  );

  assert.ok(
    isRecord(managerMade.agent) && isWireString(managerMade.agent.id),
    JSON.stringify(managerMade),
  );

  const madeManagerId = managerMade.agent.id;

  const taskSources = await database.run(
    Database.use((db) => db.select({ id: task.id, fromMessage: task.fromMessage }).from(task)),
  );

  const agentSources = await database.run(
    Database.use((db) =>
      db.select({ id: agentTable.id, fromMessage: agentTable.fromMessage }).from(agentTable),
    ),
  );

  const sourceOf = (rows: typeof taskSources, id: string) =>
    rows.find((row) => row.id === id)?.fromMessage ?? null;

  const from = (chatId: string, how: string) => ({ agentId: managerId, chatId, how });

  assert.deepEqual(
    {
      tasks: madeTasks.map((id) => sourceOf(taskSources, id)),
      agent: sourceOf(agentSources, startedId),
      manager: sourceOf(agentSources, madeManagerId),
    },
    {
      tasks: [
        from("a1a1a1a1", FROM_MESSAGE_HOW.NAMED),
        from("b2b2b2b2", FROM_MESSAGE_HOW.NAMED),
        from("c3c3c3c3", FROM_MESSAGE_HOW.NAMED),
        null,
        null,
      ],
      agent: from("a1a1a1a1", FROM_MESSAGE_HOW.NAMED),
      manager: from("c3c3c3c3", FROM_MESSAGE_HOW.NAMED),
    },
  );
});

test("a Manager acting on its own records its initiative only for the task it makes, never for a create it is refused", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const owner = agents.caller.userId;
  const manager = await managerOn(owner, workspaceId);
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), manager, agentSessions.services);

  const managerId = Option.getOrThrow(
    await database.run(readAgentOfConversation(owner, manager.conversationId)),
  ).id;

  await database.run(openRunningTurn(manager, []));

  const refused = await call(
    AGENT_TOOL.CREATE_TASK,
    { name: "Seat limits", manager: randomUUID(), status: TASK_STATUS.TODO },
    "refused",
  );

  const made = await call(
    AGENT_TOOL.CREATE_TASK,
    { name: "Seat limits", status: TASK_STATUS.TODO },
    "made",
  );

  assert.ok(isRecord(made.task) && isWireString(made.task.id), JSON.stringify(made));

  const initiatives = await database.run(
    Database.use((db) =>
      db
        .select({ id: origin.id })
        .from(origin)
        .where(and(eq(origin.kind, ORIGIN_KIND.INITIATIVE), eq(origin.agentId, managerId))),
    ),
  );

  const linked = await database.run(
    readSubjectOrigins(owner, { kind: ORIGIN_SUBJECT.TASK, taskId: made.task.id }),
  );

  assert.deepEqual(
    [refused.status, linked.map((each) => each.id)],
    [ACTION_RESULT_STATUS.REJECTED, initiatives.map((each) => each.id)],
  );
  assert.equal(initiatives.length, 1);
});

test("a Manager's message_agent carries the member's message it acts on, so the Manager it reaches links the task it makes to that message, and a coding agent's task inherits its own origins", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const owner = agents.caller.userId;
  const chief = await managerOn(owner, workspaceId);
  const manager = await managerOn(owner, workspaceId);
  const agentSessions = await fakeCoderSessions(workspaceId);
  const chiefCall = await peerCaller(hostOf(), chief, agentSessions.services);
  const call = await peerCaller(hostOf(), manager, agentSessions.services);
  const coder = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const chiefTurn = await database.run(openRunningTurn(chief, []));

  const idOf = async (agent: CallingAgent) =>
    Option.getOrThrow(await database.run(readAgentOfConversation(owner, agent.conversationId))).id;

  const chiefId = await idOf(chief);
  const managerId = await idOf(manager);

  await database.run(
    takeChatLine(
      { ...chief, id: chiefId },
      { member: owner, chatId: "a1a1a1a1", turnId: chiefTurn },
    ),
  );

  const relayed = await chiefCall(
    AGENT_TOOL.MESSAGE_AGENT,
    { agentId: managerId, text: NOTE },
    "relay",
  );

  assert.equal(relayed.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(relayed));

  const [managerTurn] = await database.run(
    Database.use((db) =>
      db
        .select({ id: turns.id })
        .from(turns)
        .where(eq(turns.conversationId, manager.conversationId)),
    ),
  );

  assert.ok(managerTurn !== undefined, "the relay queues the Manager a turn");
  await database.run(
    Database.use((db) =>
      db
        .update(messages)
        .set({ turnId: managerTurn.id })
        .where(
          and(
            eq(messages.conversationId, manager.conversationId),
            sql`${messages.metadata} ->> 'channel' = ${MESSAGE_CHANNEL.AGENT_MESSAGE}`,
          ),
        ),
    ),
  );

  const made = await call(
    AGENT_TOOL.CREATE_TASK,
    { name: "Seat limits", status: TASK_STATUS.TODO },
    "make",
  );

  assert.ok(isRecord(made.task) && isWireString(made.task.id), JSON.stringify(made));

  const [carried] = await database.run(
    readSubjectOrigins(owner, { kind: ORIGIN_SUBJECT.TASK, taskId: made.task.id }),
  );

  assert.ok(carried !== undefined, "the task is linked to the relayed message");
  await database.run(
    linkOrigins({ kind: ORIGIN_SUBJECT.AGENT, agentId: agents.caller.id }, [
      { originId: carried.id, how: ORIGIN_LINK_HOW.NAMED },
    ]),
  );

  const workerMade = await coder(
    AGENT_TOOL.CREATE_TASK,
    { name: "Invite copy", status: TASK_STATUS.TODO },
    "make-worker",
  );

  assert.ok(
    isRecord(workerMade.task) && isWireString(workerMade.task.id),
    JSON.stringify(workerMade),
  );

  const sources = await database.run(
    Database.use((db) => db.select({ id: task.id, fromMessage: task.fromMessage }).from(task)),
  );

  const sourceOf = (id: string) => sources.find((row) => row.id === id)?.fromMessage ?? null;
  const fromChief = { agentId: chiefId, chatId: "a1a1a1a1", how: FROM_MESSAGE_HOW.INFERRED };

  assert.deepEqual(
    {
      requester: carried.requesterUserId,
      task: sourceOf(made.task.id),
      worker: sourceOf(workerMade.task.id),
    },
    { requester: owner, task: fromChief, worker: fromChief },
  );
});

test("a Chief of Staff acting on its own relays its initiative, so the task a teammate's Manager makes from it names no requester", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const served = agents.teammates.userId;
  const owner = agents.caller.userId;
  const chief = await managerOn(served, workspaceId, MANAGER_ROLE.CHIEF_OF_STAFF);
  const manager = await managerOn(owner, workspaceId);
  const agentSessions = await fakeCoderSessions(workspaceId);
  const chiefCall = await peerCaller(hostOf(), chief, agentSessions.services);
  const call = await peerCaller(hostOf(), manager, agentSessions.services);

  await database.run(openRunningTurn(chief, []));

  const managerId = Option.getOrThrow(
    await database.run(readAgentOfConversation(owner, manager.conversationId)),
  ).id;

  const relayed = await chiefCall(
    AGENT_TOOL.MESSAGE_AGENT,
    { agentId: managerId, text: NOTE },
    "relay",
  );

  assert.equal(relayed.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(relayed));

  const [managerTurn] = await database.run(
    Database.use((db) =>
      db
        .select({ id: turns.id })
        .from(turns)
        .where(eq(turns.conversationId, manager.conversationId)),
    ),
  );

  assert.ok(managerTurn !== undefined, "the relay queues the Manager a turn");
  await database.run(
    Database.use((db) =>
      db
        .update(messages)
        .set({ turnId: managerTurn.id })
        .where(eq(messages.conversationId, manager.conversationId)),
    ),
  );

  const made = await call(
    AGENT_TOOL.CREATE_TASK,
    { name: "Seat limits", status: TASK_STATUS.TODO },
    "make",
  );

  assert.ok(isRecord(made.task) && isWireString(made.task.id), JSON.stringify(made));

  const linked = await database.run(
    readSubjectOrigins(served, { kind: ORIGIN_SUBJECT.TASK, taskId: made.task.id }),
  );

  assert.deepEqual(
    linked.map((each) => [each.source.kind, each.requesterUserId]),
    [[ORIGIN_KIND.INITIATIVE, null]],
  );
});

test("a Manager running an automation on a member's message hands the run's agent that member as its requester", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const owner = agents.caller.userId;
  const asker = agents.teammates.userId;
  const manager = await managerOn(owner, workspaceId);
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), manager, agentSessions.services);
  const turnId = await database.run(openRunningTurn(manager, []));

  const managerId = Option.getOrThrow(
    await database.run(readAgentOfConversation(owner, manager.conversationId)),
  ).id;

  await database.run(
    takeChatLine({ ...manager, id: managerId }, { member: asker, chatId: "b2b2b2b2", turnId }),
  );

  const created = await call(
    AGENT_TOOL.SAVE_AUTOMATION,
    {
      name: "Agent audit",
      prompt: "Audit our agents' tool sets.",
      trigger: { kind: "schedule", cron: "0 9 * * 1", timezone: "Europe/London" },
      repositories: [RELAY_FULL_NAME],
      model: OPUS,
      effort: "high",
      scope: "personal",
      archiveSuccessful: false,
      runsOn: { machine: AGENT_MACHINE.VERCEL },
    },
    "make",
  );

  assert.ok(
    isRecord(created.automation) && isWireString(created.automation.id),
    JSON.stringify(created),
  );

  const ran = await call(AGENT_TOOL.RUN_AUTOMATION, { automationId: created.automation.id }, "run");
  assert.ok(isRecord(ran.run) && isRecord(ran.run.agent), JSON.stringify(ran));

  const linked = await database.run(
    readSubjectOrigins(owner, { kind: ORIGIN_SUBJECT.AGENT, agentId: String(ran.run.agent.id) }),
  );

  assert.deepEqual(
    linked.map((each) => [each.source.kind, each.requesterUserId]),
    [
      [ORIGIN_KIND.AUTOMATION_RUN, null],
      [ORIGIN_KIND.MEMBER_MESSAGE, asker],
    ],
  );
});

test("start_agent naming another member's Mac starts the agent there as that Mac's owner's, keeping no pick of either member's, whatever its terminal commands mode, and is refused by the Mac of someone who cannot see the task", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const owner = agents.teammates.userId;
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const deviceId = randomUUID();

  const billing = await database.run(
    Effect.gen(function* () {
      yield* registerDevice(owner, {
        id: deviceId,
        name: "Studio",
        ...DEVICE_LAYOUT,
        capabilities: [DEVICE_CAPABILITY.GITHUB_SIGN_IN],
      });

      return yield* createTask(owner, {
        organizationId: workspaceId,
        name: "Metered billing",
        repository: RELAY_FULL_NAME,
      });
    }),
  );

  const start = (callId: string) =>
    call(
      AGENT_TOOL.START_AGENT,
      {
        ...CHOSEN,
        taskId: billing.id,
        prompt: "Bill by seat.",
        runsOn: { machine: AGENT_MACHINE.DEVICE, deviceId },
      },
      callId,
    );

  await database.run(
    Effect.flatMap(memberDb(owner), (db) =>
      saveCommandDeviceSettings(db, deviceId, {
        commandMode: MACHINE_COMMAND_MODE.NEVER,
        alwaysAllowedApps: [],
      }),
    ),
  );
  const onTheirMac = await storedStart(owner, await start("call-never"));

  assert.deepEqual(
    [onTheirMac.userId, onTheirMac.machine, onTheirMac.deviceId],
    [owner, AGENT_MACHINE.DEVICE, deviceId],
  );
  assert.ok(Option.isNone(await database.run(readRunsOnPick(owner))));
  assert.ok(Option.isNone(await database.run(readRunsOnPick(agents.caller.userId))));

  const outsider = await database.createUser();
  const outsidersMac = randomUUID();
  await database.run(
    Effect.gen(function* () {
      yield* joinWorkspace(yield* openWorkspace(outsider), agents.caller.userId);
      yield* registerDevice(outsider, {
        id: outsidersMac,
        name: "Attic",
        ...DEVICE_LAYOUT,
        capabilities: [DEVICE_CAPABILITY.GITHUB_SIGN_IN],
      });
    }),
  );

  const unseen = await call(
    AGENT_TOOL.START_AGENT,
    {
      ...CHOSEN,
      taskId: billing.id,
      prompt: "Bill by seat.",
      runsOn: { machine: AGENT_MACHINE.DEVICE, deviceId: outsidersMac },
    },
    "call-unseen",
  );

  assert.equal(unseen.status, ACTION_RESULT_STATUS.REJECTED);
  assert.match(
    String(unseen.reason),
    /^Not started: it would run on Attic, and .* cannot see where the agent would work/u,
  );
});

test("start_agent naming a device by its name runs on the caller's member's own device of that name, any case, refuses a name that matches more than one of theirs, and runs on a teammate's Mac named by its owner as that teammate's", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const studio = randomUUID();
  const garage = randomUUID();
  const [laptop, oldLaptop] = [randomUUID(), randomUUID()];

  const billing = await database.run(
    Effect.gen(function* () {
      yield* registerDevice(agents.teammates.userId, {
        id: garage,
        name: "Garage",
        ...DEVICE_LAYOUT,
        capabilities: [DEVICE_CAPABILITY.GITHUB_SIGN_IN],
      });

      for (const [id, name] of [
        [studio, "Studio"],
        [laptop, "Laptop"],
        [oldLaptop, "laptop"],
      ] as const) {
        yield* registerDevice(agents.caller.userId, {
          id,
          name,
          ...DEVICE_LAYOUT,
          capabilities: [DEVICE_CAPABILITY.GITHUB_SIGN_IN],
        });
      }

      const db = yield* Database;

      for (const [id, ago] of [
        [laptop, 3_600_000],
        [oldLaptop, 86_400_000],
      ] as const) {
        yield* db
          .update(device)
          .set({ lastSeenAt: new Date(Date.now() - ago) })
          .where(eq(device.id, id));
      }

      return yield* createTask(agents.caller.userId, {
        organizationId: workspaceId,
        name: "Metered billing",
        repository: RELAY_FULL_NAME,
      });
    }),
  );

  const start = (name: string, callId: string) =>
    call(
      AGENT_TOOL.START_AGENT,
      {
        ...CHOSEN,
        taskId: billing.id,
        prompt: "Bill by seat.",
        runsOn: { machine: AGENT_MACHINE.DEVICE, device: name },
      },
      callId,
    );

  const listed =
    `Their devices: "Studio" (deviceId ${studio}, online); "Laptop" (deviceId ${laptop}, away); ` +
    `"laptop" (deviceId ${oldLaptop}, away). Name one by its name or its deviceId, or start it in ` +
    'the cloud with runsOn {"machine":"vercel"}.';

  assert.deepEqual(await start("Laptop", "call-ambiguous"), {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: `Not started: 2 devices are named "Laptop", so name the one you mean by its owner's name, as "Ada's MacBook Pro", or its deviceId. ${listed}`,
  });
  assert.equal(agentSessions.sent.length, 0, "nothing was started");

  const started = await start(" studio ", "call-studio");
  assert.equal(started.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(started));
  assert.ok(isRecord(started.agent) && isWireString(started.agent.id), JSON.stringify(started));

  const stored = Option.getOrThrow(
    await database.run(readAgent(agents.caller.userId, started.agent.id)),
  );

  assert.deepEqual([stored.machine, stored.deviceId], [AGENT_MACHINE.DEVICE, studio]);

  const theirs = await storedStart(
    agents.teammates.userId,
    await start("test's garage", "call-theirs"),
  );

  assert.deepEqual([theirs.userId, theirs.deviceId], [agents.teammates.userId, garage]);
});

test("list_machines lists the cloud, the starter's own devices, and a teammate's Mac by its owner to start on, and only machines the agent's Mac tools may reach, the teammate's not among them", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const [studio, garage] = [randomUUID(), randomUUID()];

  await database.run(
    Effect.gen(function* () {
      yield* registerDevice(agents.caller.userId, { id: studio, name: "Studio", ...DEVICE_LAYOUT });
      yield* registerDevice(agents.teammates.userId, {
        id: garage,
        name: "Garage",
        ...DEVICE_LAYOUT,
      });
    }),
  );

  const listed = await call(AGENT_TOOL.LIST_MACHINES, {});

  assert.equal(listed.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(listed));
  assert.deepEqual(listed.runsOn, [
    { runsOn: { machine: AGENT_MACHINE.VERCEL }, name: "Cloud", online: true },
    {
      runsOn: { machine: AGENT_MACHINE.DEVICE, deviceId: studio },
      id: studio,
      name: "Studio",
      kind: "mac",
      online: true,
    },
    {
      runsOn: { machine: AGENT_MACHINE.DEVICE, deviceId: garage },
      id: garage,
      name: "Test's Garage",
      kind: "mac",
      owner: { userId: agents.teammates.userId, name: "Test User" },
      online: true,
    },
  ]);
  assert.ok(isWireArray(listed.macTools), JSON.stringify(listed));
  assert.deepEqual(
    listed.macTools.map((machine) => (isRecord(machine) ? machine.id : undefined)),
    [studio],
  );
});

test("an agent is neither told of nor started by name on the Mac of someone who shares only another workspace with its starter", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const [studio, garage, attic] = [randomUUID(), randomUUID(), randomUUID()];

  await database.run(
    Effect.gen(function* () {
      for (const [userId, id, name] of [
        [agents.caller.userId, studio, "Studio"],
        [agents.teammates.userId, garage, "Garage"],
        [agents.otherWorkspaces.userId, attic, "Attic"],
      ] as const) {
        yield* registerDevice(userId, { id, name, ...DEVICE_LAYOUT });
      }
    }),
  );

  const listed = await call(AGENT_TOOL.LIST_MACHINES, {});

  assert.ok(isWireArray(listed.runsOn), JSON.stringify(listed));
  assert.deepEqual(
    listed.runsOn.map((place) => (isRecord(place) ? place.id : undefined)),
    [undefined, studio, garage],
  );

  const runsOn = { machine: AGENT_MACHINE.DEVICE, device: "Test's Attic" };

  const refusal = {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason:
      `Not started: no device of the member's or their teammates' is named "Test's Attic". Their devices: "Studio" (deviceId ${studio}, online). ` +
      `Teammates' Macs: "Test's Garage" (deviceId ${garage}). Name one by its name or its deviceId, or start it in the cloud with runsOn {"machine":"vercel"}.`,
  };

  const started = await call(
    AGENT_TOOL.START_AGENT,
    {
      ...CHOSEN,
      taskId: tasks.invitations,
      prompt: "Bill by seat.",
      runsOn,
    },
    "call-attic",
  );

  assert.deepEqual(started, refusal);

  const manager = await managerOn(agents.caller.userId, workspaceId);
  const managerCall = await peerCaller(hostOf(), manager, agentSessions.services);

  assert.deepEqual(
    await managerCall(
      AGENT_TOOL.CREATE_MANAGER,
      { name: "Release manager", model: OPUS, effort: "low", runsOn },
      "make-manager-attic",
    ),
    refusal,
  );
  assert.equal(agentSessions.sent.length, 0, "nothing was started");
});

test("message_agent refuses an id's start that opens several agents' ids, naming each, and counts none of another workspace's", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const head = randomUUID().slice(0, 8);
  const bob = agents.teammates.userId;
  const first = await agentUnderId(bob, tasks.billing, `${head}-0000-4000-8000-000000000001`);
  const second = await agentUnderId(bob, tasks.billing, `${head}-0000-4000-8000-000000000002`);
  const carol = agents.otherWorkspaces.userId;
  await agentUnderId(carol, tasks.elsewhere, `${head}-0000-4000-8000-000000000003`);

  const refused = await call(AGENT_TOOL.MESSAGE_AGENT, { agentId: head, text: NOTE });

  assert.equal(refused.status, ACTION_RESULT_STATUS.REJECTED);
  const reason = String(refused.reason);
  assert.ok(reason.includes(first.id) && reason.includes(second.id), reason);
  assert.ok(!reason.includes(`${head}-0000-4000-8000-000000000003`), reason);
  assert.equal(agentSessions.sent.length, 0, "a refusal sends nothing");
});

async function saidTurnOn(agent: StartedAgent, words: string): Promise<void> {
  const answer = new AssistantMessageBuilder();
  answer.stepStart();
  answer.text(words);
  await answeredTurnOn(agent, answer);
}

async function storedStart(userId: string, started: WireRecord) {
  assert.equal(started.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(started));
  assert.ok(isRecord(started.agent) && isWireString(started.agent.id));

  return Option.getOrThrow(await database.run(readAgent(userId, started.agent.id)));
}

test("start_agent from another agent refuses, in words the model acts on and starting nothing, an agent of no workspace of the caller's, a message none of the source's, a prompt, a branch, or a new task beside it, the caller continuing itself, a source still working, no task named, a task other than the source's, a source in a VM on its Mac, and an archived task", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const { caller, teammates } = agents;
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), caller, agentSessions.services);

  const refused = async (input: WireRecord, reason: string) =>
    assert.deepEqual(
      await call(AGENT_TOOL.START_AGENT, { ...MODE, ...input }, `call-${randomUUID()}`),
      {
        status: ACTION_RESULT_STATUS.REJECTED,
        reason,
      },
    );

  const R = START_AGENT_REFUSAL;
  await saidTurnOn(caller, "Done with the expiry.");

  for (const other of [agents.otherWorkspaces, agents.strangers]) {
    await refused(
      { taskId: other.taskId, from: { agentId: other.id, mode: "continue" } },
      R.NO_SOURCE,
    );
  }

  const theirs = { taskId: teammates.taskId, from: { agentId: teammates.id, mode: "continue" } };
  await refused(
    { taskId: tasks.billing, from: { agentId: randomUUID(), mode: "continue" } },
    R.NO_SOURCE,
  );
  const elsewhere = { agentId: teammates.id, mode: "fork", messageId: randomUUID() };
  await refused({ taskId: teammates.taskId, from: elsewhere }, R.NO_MESSAGE);
  await refused({ taskId: teammates.taskId, from: { agentId: teammates.id } }, R.FROM_UNREADABLE);
  const forkNowhere = { agentId: teammates.id, mode: "fork" };
  await refused({ taskId: teammates.taskId, from: forkNowhere }, R.FROM_UNREADABLE);
  await refused({ ...theirs, prompt: "Do it again." }, R.FROM_WITH_PROMPT);
  await refused({ ...theirs, branch: STACKED_BRANCH }, R.FROM_WITH_PROMPT);
  await refused(
    { taskId: caller.taskId, from: { agentId: caller.id, mode: "continue" } },
    R.SELF_CONTINUE,
  );
  await refused(theirs, R.SOURCE_RUNNING);
  await turnOn(teammates, false);
  await refused(theirs, R.SOURCE_RUNNING);
  await saidTurnOn(teammates, "Stopped for the day.");
  await refused({ from: { agentId: teammates.id, mode: "continue" } }, R.NO_TASK);
  await refused({ prompt: "Do it again." }, R.NO_TASK);
  await refused(
    { from: { agentId: teammates.id, mode: "continue" }, taskId: tasks.invitations },
    R.SOURCE_OTHER_TASK,
  );
  await database.run(movedOntoHostVm(teammates.userId, teammates.id, "Studio Mac"));
  await refused(theirs, R.SOURCE_IN_HOST_VM);
  await refused({ ...theirs, from: elsewhere }, R.SOURCE_IN_HOST_VM);
  assert.equal(agentSessions.sent.length, 0, "no refusal opens a session");
});

test("list_tasks names the open tasks of the caller's workspace, its own marked, and none of another's; start_agent starts on another of them by its taskId, refuses one of another workspace, and one a run's agent starts beside itself belongs to that run, or to a later run handed that agent", async () => {
  const { workspaceId, elsewhere, plans: taskIds, agents } = await openWorkspaces();
  const { caller } = agents;
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), caller, agentSessions.services);

  const listed = await call(AGENT_TOOL.LIST_TASKS, {});
  assert.equal(listed.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(listed));
  assert.ok(isWireArray(listed.tasks));

  const tasks = listed.tasks.flatMap((task) =>
    isRecord(task) ? [{ id: task.id, name: task.name, isYourTask: task.isYourTask }] : [],
  );

  assert.deepEqual(
    [...tasks].sort((a, b) => String(a.name).localeCompare(String(b.name))),
    [
      {
        id: taskIds.billing,
        name: "Billing",
        isYourTask: false,
      },
      {
        id: taskIds.invitations,
        name: "Teammate invitations",
        isYourTask: true,
      },
    ],
  );

  const billing = await call(AGENT_TOOL.LIST_TASKS, { nameContains: "BILLING" });
  assert.deepEqual(
    isWireArray(billing.tasks) ? billing.tasks.map((task) => isRecord(task) && task.id) : [],
    [taskIds.billing],
  );
  assert.equal(billing.nextOffset, null);

  await database.run(
    Effect.flatMap(Database, (db) =>
      db
        .update(task)
        .set({ status: TASK_STATUS.IN_PROGRESS })
        .where(eq(task.id, taskIds.invitations)),
    ),
  );

  const narrowed = await Promise.all(
    [
      { nameContains: "bill" },
      { nameContains: "relay invitations" },
      { status: TASK_STATUS.TODO },
      { status: [TASK_STATUS.TODO, TASK_STATUS.IN_PROGRESS] },
      { status: [TASK_STATUS.BACKLOG, TASK_STATUS.IN_PROGRESS] },
      { status: [TASK_STATUS.DONE] },
    ].map(async (asked) => {
      const answer = await call(AGENT_TOOL.LIST_TASKS, asked);

      return isWireArray(answer.tasks)
        ? answer.tasks.map((task) => (isRecord(task) ? task.name : answer)).toSorted()
        : answer;
    }),
  );

  expect(narrowed).toEqual([
    [],
    ["Teammate invitations"],
    ["Billing"],
    ["Billing", "Teammate invitations"],
    ["Teammate invitations"],
    [],
  ]);
  expect(await call(AGENT_TOOL.LIST_TASKS, { status: [] })).toEqual({
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: AGENT_TOOL_REFUSAL.UNREADABLE_TASKS,
  });
  const paged = await call(AGENT_TOOL.LIST_TASKS, { offset: 1 });
  assert.equal(isWireArray(paged.tasks) ? paged.tasks.length : -1, 1);
  expect([billing.total, paged.total]).toEqual([1, 2]);

  const exportNames = Array.from({ length: 60 }, (_, index) => `Export ${index}`);
  await database.run(
    Effect.flatMap(Database, (db) =>
      db.insert(task).values(
        exportNames.map((name, index) => ({
          organizationId: workspaceId,
          userId: caller.userId,
          name,
          number: 1000 + index,
          description: "",
          status: index < 55 ? TASK_STATUS.DONE : TASK_STATUS.TODO,
          createdAt: new Date(Date.UTC(2020, 0, 1, 0, index)),
        })),
      ),
    ),
  );

  const exportsPage = async (offset: number) => {
    const { tasks, total, nextOffset } = await call(AGENT_TOOL.LIST_TASKS, {
      nameContains: "export",
      status: TASK_STATUS.DONE,
      offset,
    });

    assert.ok(isWireArray(tasks));

    return { names: tasks.map((each) => isRecord(each) && each.name), total, nextOffset };
  };

  const newestDone = exportNames.slice(0, 55).toReversed();
  expect(await exportsPage(0)).toEqual({
    names: newestDone.slice(0, 50),
    total: 55,
    nextOffset: 50,
  });
  expect(await exportsPage(50)).toEqual({
    names: newestDone.slice(50),
    total: 55,
    nextOffset: null,
  });
  assert.deepEqual(await call(AGENT_TOOL.LIST_TASKS, { offset: -1 }), {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: AGENT_TOOL_REFUSAL.UNREADABLE_TASKS,
  });

  const started = await call(
    AGENT_TOOL.START_AGENT,
    {
      ...CHOSEN,
      runsOn: IN_THE_CLOUD,
      taskId: taskIds.billing,
      prompt: "Add the invoice export.",
    },
    "call-billing",
  );

  assert.equal(started.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(started));
  assert.ok(isRecord(started.agent) && isWireString(started.agent.id));
  const stored = Option.getOrThrow(await database.run(readAgent(caller.userId, started.agent.id)));
  assert.equal(stored.taskId, taskIds.billing);
  assert.equal(started.agent.onYourTask, false, "an agent started on another task is said to be");
  assert.equal(agentSessions.sent.length, 1);

  const again = await call(
    AGENT_TOOL.START_AGENT,
    {
      ...CHOSEN,
      runsOn: IN_THE_CLOUD,
      taskId: taskIds.billing,
      prompt: "Add the invoice export.",
    },
    "call-billing",
  );

  assert.ok(isRecord(again.agent), JSON.stringify(again));
  assert.equal(again.agent.id, started.agent.id);
  await database.run(
    Effect.flatMap(Database, (db) =>
      Effect.andThen(
        db.update(task).set({ organizationId: elsewhere }).where(eq(task.id, taskIds.billing)),
        db
          .update(agentTable)
          .set({ organizationId: elsewhere })
          .where(eq(agentTable.taskId, taskIds.billing)),
      ),
    ),
  );
  assert.deepEqual(
    await call(
      AGENT_TOOL.START_AGENT,
      {
        ...CHOSEN,
        runsOn: IN_THE_CLOUD,
        taskId: taskIds.billing,
        prompt: "Add the invoice export.",
      },
      "call-billing",
    ),
    { status: ACTION_RESULT_STATUS.REJECTED, reason: START_AGENT_REFUSAL.NO_SUCH_TASK },
  );
  assert.equal(agentSessions.sent.length, 1, "the call run again starts nothing");

  assert.deepEqual(
    await call(
      AGENT_TOOL.START_AGENT,
      {
        ...CHOSEN,
        runsOn: IN_THE_CLOUD,
        taskId: taskIds.elsewhere,
        prompt: "Add the invoice export.",
      },
      "call-elsewhere",
    ),
    { status: ACTION_RESULT_STATUS.REJECTED, reason: START_AGENT_REFUSAL.NO_SUCH_TASK },
  );
  assert.equal(agentSessions.sent.length, 1, "a task of another workspace starts nothing");

  const {
    runIds: [run = "", later = ""],
  } = await automationRunsOf(caller.userId, workspaceId, 2);

  const placeOf = async (answer: WireRecord) => {
    assert.equal(answer.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(answer));
    assert.ok(isRecord(answer.agent) && isWireString(answer.agent.id));
    const made = Option.getOrThrow(await database.run(readAgent(caller.userId, answer.agent.id)));

    return [made.taskId, made.organizationId, made.repository, made.automationRunId];
  };

  const runAgent = await agentOn(caller.userId, taskIds.invitations, run);
  const fromRunTask = await peerCaller(hostOf(), runAgent, agentSessions.services);
  assert.deepEqual(
    await placeOf(
      await fromRunTask(
        AGENT_TOOL.START_AGENT,
        {
          ...CHOSEN,
          runsOn: IN_THE_CLOUD,
          taskId: runAgent.taskId,
          prompt: "Sweep.",
        },
        "call-beside",
      ),
    ),
    [taskIds.invitations, workspaceId, null, run],
  );

  assert.ok(await database.run(claimAutomationRun(later, runAgent.id)));
  assert.deepEqual(
    await placeOf(
      await fromRunTask(
        AGENT_TOOL.START_AGENT,
        {
          ...CHOSEN,
          runsOn: IN_THE_CLOUD,
          taskId: runAgent.taskId,
          prompt: "Sweep.",
        },
        "call-later",
      ),
    ),
    [taskIds.invitations, workspaceId, null, later],
  );
  assert.equal(agentSessions.sent.length, 3);
});

async function tasksNamed(userId: string, workspaceId: string, name: string): Promise<string[]> {
  const listed = await database.run(Effect.flatMap(memberDb(userId), listTasks));

  return listed
    .filter((each) => each.workspaceId === workspaceId && each.name === name)
    .map((each) => each.id);
}

test("create_task makes a task in the caller's workspace for the member the agent acts for, refusing one that names the retired plan or repository or no status, with the brief and description given and no agent on it, once under the call's key; start_agent then starts on it by its id, in no repository of its own, from the branch named of the repository named", async () => {
  const { workspaceId, elsewhere, plans: tasks, agents } = await openWorkspaces();
  const bob = agents.teammates.userId;
  const caller = await agentOn(bob, tasks.invitations);
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), caller, agentSessions.services);
  const name = "Invite expiry migration";
  const body = "## Goal\n\nAdd the invitation's expiry.";
  const description = `# ${name}\n\n${body}`;
  const countedBefore = tasksCounted(bob);

  const made = await call(
    AGENT_TOOL.CREATE_TASK,
    {
      name: ` ${name} `,
      status: TASK_STATUS.TODO,
      brief: "Invites should lapse after a week.",
      description,
    },
    "call-new",
  );

  assert.equal(made.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(made));
  assert.ok(isRecord(made.task) && isWireString(made.task.id), JSON.stringify(made));
  const taskId = made.task.id;

  const stored = Option.getOrThrow(
    await database.run(Effect.flatMap(memberDb(bob), (db) => readTask(db, taskId))),
  );

  assert.deepEqual(made.task, {
    id: taskId,
    key: `TW-${stored.task.number}`,
    status: TASK_STATUS.TODO,
    priority: TASK_PRIORITY.NONE,
    assignee: null,
    manager: null,
    name,
    repository: RELAY_FULL_NAME,
  });
  assert.deepEqual(
    [stored.ownerId, stored.task.workspaceId, stored.repository, stored.text, stored.brief],
    [bob, workspaceId, null, body, "Invites should lapse after a week."],
  );

  const history = await database.run(
    taskHistoryServed.read({ userId: bob, input: { id: taskId } }),
  );

  assert.deepEqual(
    history.revisions.map((revision) => revision.agentId),
    [caller.id],
  );
  assert.deepEqual(stored.task.origin, { actor: DESCRIPTION_ACTOR.AGENT, agentId: caller.id });
  assert.equal(agentSessions.sent.length, 0, "a task is made with no agent on it");
  const alice = agents.caller.userId;
  assert.deepEqual(await tasksNamed(alice, workspaceId, name), [taskId]);
  assert.deepEqual(await tasksNamed(alice, elsewhere, name), []);

  const retired = await call(
    AGENT_TOOL.CREATE_TASK,
    { name: "Seats", status: TASK_STATUS.TODO, plan: "## Goal" },
    "call-plan",
  );

  assert.equal(retired.status, ACTION_RESULT_STATUS.REJECTED);
  assert.equal(retired.reason, CREATE_TASK_REFUSAL.RENAMED_DESCRIPTION);

  const placed = await call(
    AGENT_TOOL.CREATE_TASK,
    { name: "Seats", status: TASK_STATUS.TODO, repository: RELAY_FULL_NAME },
    "call-placed",
  );

  assert.match(String(placed.reason), /`create_task` takes no `repository`; it takes `name`/u);
  assert.deepEqual(await tasksNamed(bob, workspaceId, "Seats"), []);

  const crlf = await call(
    AGENT_TOOL.CREATE_TASK,
    {
      name: "Seats",
      status: TASK_STATUS.TODO,
      description: "\r\n# Seats\r\n\r\n## Goal\r\n\r\nBill by seat.",
    },
    "call-crlf",
  );

  assert.ok(isRecord(crlf.task) && isWireString(crlf.task.id), JSON.stringify(crlf));
  const crlfId = crlf.task.id;
  assert.equal(
    Option.getOrThrow(
      await database.run(Effect.flatMap(memberDb(bob), (db) => readTask(db, crlfId))),
    ).text,
    "## Goal\r\n\r\nBill by seat.",
  );

  const kept = await call(
    AGENT_TOOL.CREATE_TASK,
    {
      name: "Limits",
      status: TASK_STATUS.TODO,
      description: "#define MAX 10\n\n## Goal\n\nUpdate limits.",
    },
    "call-define",
  );

  assert.ok(isRecord(kept.task) && isWireString(kept.task.id), JSON.stringify(kept));
  const keptId = kept.task.id;
  assert.equal(
    Option.getOrThrow(
      await database.run(Effect.flatMap(memberDb(bob), (db) => readTask(db, keptId))),
    ).text,
    "#define MAX 10\n\n## Goal\n\nUpdate limits.",
  );

  const sameAsked = { name, status: TASK_STATUS.TODO };

  const again = await Promise.all([
    call(AGENT_TOOL.CREATE_TASK, sameAsked, "call-new"),
    call(AGENT_TOOL.CREATE_TASK, sameAsked, "call-new"),
  ]);

  assert.deepEqual(again, [made, made]);

  const raced = { name: "Raced", status: TASK_STATUS.TODO };

  const racing = await Promise.all([
    call(AGENT_TOOL.CREATE_TASK, raced, "call-race"),
    call(AGENT_TOOL.CREATE_TASK, raced, "call-race"),
  ]);

  assert.ok(
    racing.every((each) => each.status === ACTION_RESULT_STATUS.ACCEPTED),
    JSON.stringify(racing),
  );
  assert.equal((await tasksNamed(bob, workspaceId, "Raced")).length, 1);
  assert.deepEqual(await tasksNamed(bob, workspaceId, name), [taskId]);
  assert.equal(tasksCounted(bob), countedBefore + 4, "each task is counted once, as Bob's");

  const started = await call(
    AGENT_TOOL.START_AGENT,
    {
      ...CHOSEN,
      runsOn: IN_THE_CLOUD,
      taskId,
      repository: RELAY_FULL_NAME,
      branch: DEFAULT_BRANCH,
      prompt: "Write the migration.",
    },
    "call-start",
  );

  assert.ok(isRecord(started.agent) && isWireString(started.agent.id), JSON.stringify(started));
  const startedId = started.agent.id;
  const startedAgent = Option.getOrThrow(await database.run(readAgent(bob, startedId)));
  assert.deepEqual([startedAgent.taskId, startedAgent.repository], [taskId, null]);
  assert.deepEqual(await database.run(readAgentRepositories(bob, startedId)), [
    {
      repository: RELAY_FULL_NAME,
      baseBranch: DEFAULT_BRANCH,
      headBranch: null,
      pullRequest: null,
    },
  ]);

  const startRefused = async (named: WireRecord, reason: string) =>
    assert.deepEqual(
      await call(
        AGENT_TOOL.START_AGENT,
        { ...CHOSEN, runsOn: IN_THE_CLOUD, taskId, prompt: "Write it.", ...named },
        randomUUID(),
      ),
      { status: ACTION_RESULT_STATUS.REJECTED, reason },
    );

  await startRefused({ branch: DEFAULT_BRANCH }, START_AGENT_REFUSAL.REPOSITORY_WITH_BRANCH);
  await startRefused({ repository: RELAY_FULL_NAME }, START_AGENT_REFUSAL.REPOSITORY_WITH_BRANCH);
  await startRefused(
    { repository: RELAY_FULL_NAME, branch: STACKED_BRANCH },
    START_AGENT_REFUSAL.NO_BRANCH,
  );
  await startRefused(
    { repository: "Acme/Elsewhere", branch: DEFAULT_BRANCH },
    START_AGENT_REFUSAL.NOT_REACHABLE,
  );

  assert.deepEqual(await call(AGENT_TOOL.CREATE_TASK, { name: "Unplaced" }, "call-unstanding"), {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: CREATE_TASK_REFUSAL.NO_STATUS,
  });
  assert.deepEqual(await tasksNamed(bob, workspaceId, "Unplaced"), []);

  const valid = { status: TASK_STATUS.TODO };

  for (const input of [
    { ...valid, name: "   " },
    { ...valid, name: "a".repeat(TASK_BOUNDS.MAX_NAME_CHARS + 1) },
    valid,
  ]) {
    assert.deepEqual(await call(AGENT_TOOL.CREATE_TASK, input, "call-bad"), {
      status: ACTION_RESULT_STATUS.REJECTED,
      reason: CREATE_TASK_REFUSAL.UNREADABLE,
    });
  }

  assert.deepEqual(
    await call(
      AGENT_TOOL.START_AGENT,
      { ...CHOSEN, runsOn: IN_THE_CLOUD, newTask: "Old way", prompt: "Sweep." },
      "call-old",
    ),
    { status: ACTION_RESULT_STATUS.REJECTED, reason: START_AGENT_REFUSAL.NEW_TASK },
  );
  assert.deepEqual(
    await call(
      AGENT_TOOL.START_AGENT,
      { ...CHOSEN, runsOn: IN_THE_CLOUD, task: "Sweep." },
      "call-old-prompt",
    ),
    {
      status: ACTION_RESULT_STATUS.REJECTED,
      reason: "Not started: start_agent takes no task; pass what the agent should do as prompt.",
    },
  );
  assert.deepEqual(await tasksNamed(bob, workspaceId, "Old way"), []);
  assert.equal(agentSessions.sent.length, 1, "a refused start starts nothing");

  await database.run(
    Effect.flatMap(Database, (db) =>
      db.update(agentTable).set({ taskId: null }).where(eq(agentTable.id, caller.id)),
    ),
  );
  assert.deepEqual(
    await call(AGENT_TOOL.START_AGENT, { prompt: "Sweep the invites." }, "call-taskless"),
    { status: ACTION_RESULT_STATUS.REJECTED, reason: START_AGENT_REFUSAL.NO_OWN_TASK },
  );
  assert.equal(
    agentSessions.sent.length,
    1,
    "a taskless agent's start naming no task starts nothing",
  );
});

test("an agent on a host VM is offered list_ports, share_port, and the browser, and each answers that it isn't on the Mac it runs on yet, before its sandbox is reached", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);

  await database.run(
    Effect.flatMap(Database, (db) =>
      db
        .update(agentTable)
        .set({ machine: AGENT_MACHINE.DEVICE, sandboxProvider: SANDBOX_PROVIDER.HOST })
        .where(eq(agentTable.id, agents.caller.id)),
    ),
  );

  assert.deepEqual(
    [
      await call(AGENT_TOOL.LIST_PORTS, {}, "call-list"),
      await call(AGENT_TOOL.SHARE_PORT, { port: 3000 }, "call-share"),
      await call(AGENT_TOOL.BROWSER, { actions: [{ action: "list" }] }, "call-browser"),
    ],
    [
      {
        status: ACTION_RESULT_STATUS.REJECTED,
        reason:
          "Not listed: ports and preview links aren't available yet on the Mac you run on, so no port can be shared from it.",
      },
      {
        status: ACTION_RESULT_STATUS.REJECTED,
        reason:
          "Not shared: ports and preview links aren't available yet on the Mac you run on, so no link can open on it.",
      },
      {
        status: "not-run",
        reason: "Not run: the browser isn't available yet on the Mac you run on.",
      },
    ],
  );
});

test("an agent whose starter has left the workspace makes no task in it", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.teammates, agentSessions.services);
  await database.run(leaveWorkspace(workspaceId, agents.teammates.userId));

  const refused = await call(AGENT_TOOL.CREATE_TASK, {
    name: "Left behind",
    status: TASK_STATUS.TODO,
  });

  assert.equal(refused.status, ACTION_RESULT_STATUS.REJECTED, JSON.stringify(refused));
  assert.deepEqual(await tasksNamed(agents.caller.userId, workspaceId, "Left behind"), []);
});

test("an agent whose starter has left the workspace reaches no other agent", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const host = hostOf();
  const call = await peerCaller(host, agents.teammates, agentSessions.services);
  await database.run(leaveWorkspace(workspaceId, agents.teammates.userId));

  assert.deepEqual(await call(AGENT_TOOL.LIST_AGENTS, {}), {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: CODER_REFUSAL.NO_AGENT,
  });
  assert.deepEqual(await call(AGENT_TOOL.READ_AGENT, { agentId: agents.caller.id }), {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: CODER_REFUSAL.NO_AGENT,
  });
  assert.equal(agentSessions.sent.length, 0);
});

test("an agent whose starter no longer sees its task keeps its own tools: it reads itself and messages an agent its starter still sees, changes nothing of itself, and another agent of that starter reads it no longer", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const host = hostOf();
  const onBilling = await agentOn(agents.caller.userId, tasks.billing);
  await database.run(
    Effect.flatMap(Database, (db) =>
      db.update(task).set({ githubAccess: GITHUB_ACCESS.TOKEN }).where(eq(task.id, tasks.billing)),
    ),
  );

  const readAs = async (caller: StartedAgent) =>
    (await peerCaller(host, caller, agentSessions.services))(AGENT_TOOL.READ_AGENT, {
      agentId: onBilling.id,
    });

  const itself = await readAs(onBilling);
  assert.equal(itself.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(itself));
  assert.deepEqual(await readAs(agents.caller), {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: AGENT_TOOL_REFUSAL.NO_AGENT,
  });
  const sent = await directMessage(host, onBilling, agents.caller, agentSessions.services);
  assert.equal(sent.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(sent));
  const stored = () => database.run(readAgent(onBilling.userId, onBilling.id));
  const standing = await stored();

  const offered: readonly OfferedModel[] = [
    ...CATALOG,
    { id: SOL, name: "GPT-6.1 Sol", provider: MODEL_PROVIDER.OPENAI, efforts: ["low", "high"] },
  ];

  const own = await peerCaller(host, onBilling, agentSessions.services, modelCatalogOf(offered));

  assert.deepEqual(
    await own(AGENT_TOOL.UPDATE_AGENT, {
      agentId: onBilling.id,
      title: "Renamed",
      model: SOL,
      effort: "low",
    }),
    { status: ACTION_RESULT_STATUS.REJECTED, reason: AGENT_TOOL_REFUSAL.NO_AGENT },
  );
  assert.deepEqual(await stored(), standing);
});

test("archive_agent stops the turn of an agent still working before it archives it, and archives neither the caller itself, an agent of another workspace its starter is also in, nor a stranger's", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  await turnOn(agents.teammates, false);

  const archive = (agentId: string, input: Readonly<Record<string, WireBoundaryInput>> = {}) =>
    call(AGENT_TOOL.ARCHIVE_AGENT, { agentId, reason: "Superseded.", ...input });

  const rejected = (reason: string) => ({ status: ACTION_RESULT_STATUS.REJECTED, reason });

  const archived = await archive(agents.teammates.id);
  assert.equal(archived.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(archived));
  assert.equal(
    agentSessions.sent.filter((sent) => sent.path.endsWith("/cancel")).length,
    1,
    "its turn was stopped",
  );

  const teammates = Option.getOrThrow(
    await database.run(readAgent(agents.teammates.userId, agents.teammates.id)),
  );

  assert.ok(teammates.archivedAt !== null);
  assert.deepEqual(await archive(agents.caller.id), rejected(ARCHIVE_AGENT_REFUSAL.SELF));
  assert.deepEqual(await archive(agents.otherWorkspaces.id), rejected(AGENT_TOOL_REFUSAL.NO_AGENT));
  assert.deepEqual(await archive(agents.strangers.id), rejected(AGENT_TOOL_REFUSAL.NO_AGENT));
  assert.deepEqual(
    await call(AGENT_TOOL.UNARCHIVE_AGENT, { agentId: agents.strangers.id }),
    rejected(AGENT_TOOL_REFUSAL.NO_AGENT),
  );

  for (const input of [{ reason: "r".repeat(AGENT_BOUNDS.MAX_ARCHIVE_REASON_CHARS + 1) }, {}]) {
    assert.deepEqual(
      await call(AGENT_TOOL.ARCHIVE_AGENT, { agentId: agents.caller.id, ...input }),
      rejected(ARCHIVE_AGENT_REFUSAL.UNREADABLE),
    );
  }

  for (const agent of [agents.caller, agents.otherWorkspaces, agents.strangers]) {
    const read = Option.getOrThrow(await database.run(readAgent(agent.userId, agent.id)));
    assert.equal(read.archivedAt, null, agent.id);
  }
});

test("update_task refuses a task of another workspace its starter is also in, a stranger's, an id that names no task, a call that names no change, and one naming the retired archived, changing none of them", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);

  const strangersTask = Option.getOrThrow(
    await database.run(readAgent(agents.strangers.userId, agents.strangers.id)),
  ).taskId;

  assert.ok(strangersTask !== null);
  const rejected = (reason: string) => ({ status: ACTION_RESULT_STATUS.REJECTED, reason });

  const settle = (taskId: string) =>
    call(AGENT_TOOL.UPDATE_TASK, { taskId, status: TASK_STATUS.CANCELED });

  assert.deepEqual(await settle(tasks.elsewhere), rejected(UPDATE_TASK_REFUSAL.NO_TASK));
  assert.deepEqual(await settle(strangersTask), rejected(UPDATE_TASK_REFUSAL.NO_TASK));
  assert.deepEqual(await settle(randomUUID()), rejected(UPDATE_TASK_REFUSAL.NO_TASK));
  assert.deepEqual(
    await call(AGENT_TOOL.UPDATE_TASK, { taskId: strangersTask, name: "Mine now" }),
    rejected(UPDATE_TASK_REFUSAL.NO_TASK),
  );
  assert.deepEqual(
    await settle("Billing"),
    rejected(
      "Not run: name the task in taskId by the id list_tasks answered or its key, such as ACME-42.",
    ),
  );
  assert.deepEqual(
    await call(AGENT_TOOL.UPDATE_TASK, { taskId: tasks.billing }),
    rejected(UPDATE_TASK_REFUSAL.UNREADABLE),
  );
  assert.deepEqual(
    await call(AGENT_TOOL.UPDATE_TASK, { taskId: tasks.invitations, archived: true }),
    rejected(UPDATE_TASK_REFUSAL.ARCHIVED),
  );

  const owners = [
    [agents.caller.userId, tasks.invitations],
    [agents.otherWorkspaces.userId, tasks.elsewhere],
    [agents.strangers.userId, strangersTask],
  ] as const;

  for (const [userId, taskId] of owners) {
    const read = Option.getOrThrow(
      await database.run(Effect.flatMap(memberDb(userId), (db) => readTask(db, taskId))),
    );

    assert.equal(read.task.status, TASK_STATUS.TODO, taskId);
    assert.notEqual(read.task.name, "Mine now", taskId);
  }
});

test("update_task adds and takes away a task's blocks, which read_task names on both tasks, and refuses a task of another workspace, a stranger's, and a block that closes a cycle, taking back the call's every change", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);

  const strangersTask = Option.getOrThrow(
    await database.run(readAgent(agents.strangers.userId, agents.strangers.id)),
  ).taskId;

  assert.ok(strangersTask !== null);
  const rejected = (reason: string) => ({ status: ACTION_RESULT_STATUS.REJECTED, reason });

  const blockIds = async (taskId: string) => {
    const read = await call(AGENT_TOOL.READ_TASK, { taskId });
    assert.ok(isRecord(read.task), JSON.stringify(read));

    const ids = (side: UnparsedWireValue) =>
      isWireArray(side) ? side.map((each) => (isRecord(each) ? each.id : undefined)) : side;

    return { blockedBy: ids(read.task.blockedBy), blocks: ids(read.task.blocks) };
  };

  const added = await call(
    AGENT_TOOL.UPDATE_TASK,
    { taskId: tasks.billing, blockedBy: { add: [tasks.invitations] } },
    "call-1",
  );

  assert.equal(added.already, false, JSON.stringify(added));
  assert.deepEqual(await blockIds(tasks.billing), { blockedBy: [tasks.invitations], blocks: [] });
  assert.deepEqual(await blockIds(tasks.invitations), { blockedBy: [], blocks: [tasks.billing] });

  const cycle = await call(
    AGENT_TOOL.UPDATE_TASK,
    { taskId: tasks.billing, name: "Seat billing", blocks: { add: [tasks.invitations] } },
    "call-2",
  );

  assert.deepEqual(cycle, rejected(TASK_BLOCK_REFUSAL.CYCLE));

  for (const other of [tasks.elsewhere, strangersTask]) {
    assert.deepEqual(
      await call(AGENT_TOOL.UPDATE_TASK, { taskId: tasks.billing, blocks: { add: [other] } }),
      rejected(TASK_BLOCK_REFUSAL.NO_TASK),
    );
  }

  const billing = Option.getOrThrow(
    await database.run(
      Effect.flatMap(memberDb(agents.caller.userId), (db) => readTask(db, tasks.billing)),
    ),
  );

  assert.notEqual(billing.task.name, "Seat billing", "the refused block took the rename back");
  assert.deepEqual(await blockIds(tasks.billing), { blockedBy: [tasks.invitations], blocks: [] });

  const removed = await call(
    AGENT_TOOL.UPDATE_TASK,
    { taskId: tasks.invitations, blocks: { remove: [tasks.billing] } },
    "call-3",
  );

  assert.equal(removed.already, false, JSON.stringify(removed));
  assert.deepEqual(await blockIds(tasks.billing), { blockedBy: [], blocks: [] });
});

test("update_task puts a task under a parent and takes it out with null, answering the parent as it then stands, and takes a parent in another repository, and refuses one out of the workspace or under which the task would descend from itself, taking back the call's every change", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const { userId } = agents.caller;

  const apart = await database.run(
    createTask(userId, { organizationId: workspaceId, name: "Apart", repository: "acme/apart" }),
  );

  const rejected = (reason: string) => ({ status: ACTION_RESULT_STATUS.REJECTED, reason });

  const parentOf = async (taskId: string) =>
    Option.getOrThrow(
      await database.run(Effect.flatMap(memberDb(userId), (db) => readTaskHeader(db, taskId))),
    ).parentTaskId;

  const under = await call(
    AGENT_TOOL.UPDATE_TASK,
    { taskId: tasks.billing, parentTaskId: tasks.invitations },
    "call-1",
  );

  assert.ok(isRecord(under.task), JSON.stringify(under));
  assert.deepEqual([under.already, under.task.parentTaskId], [false, tasks.invitations]);
  assert.equal(await parentOf(tasks.billing), tasks.invitations);

  const loop = await call(
    AGENT_TOOL.UPDATE_TASK,
    { taskId: tasks.invitations, name: "Seat invitations", parentTaskId: tasks.billing },
    "call-2",
  );

  assert.deepEqual(loop, rejected(UPDATE_TASK_REFUSAL.PARENT_CYCLE));

  const invitations = Option.getOrThrow(
    await database.run(Effect.flatMap(memberDb(userId), (db) => readTask(db, tasks.invitations))),
  );

  assert.notEqual(
    invitations.task.name,
    "Seat invitations",
    "the refused parent took the rename back",
  );
  assert.deepEqual(
    await call(AGENT_TOOL.UPDATE_TASK, { taskId: tasks.billing, parentTaskId: tasks.elsewhere }),
    rejected(UPDATE_TASK_REFUSAL.NO_PARENT),
  );
  assert.equal(await parentOf(tasks.billing), tasks.invitations);
  await call(AGENT_TOOL.UPDATE_TASK, { taskId: tasks.billing, parentTaskId: apart.id });
  assert.equal(await parentOf(tasks.billing), apart.id);

  const out = await call(
    AGENT_TOOL.UPDATE_TASK,
    { taskId: tasks.billing, parentTaskId: null },
    "call-3",
  );

  assert.ok(isRecord(out.task), JSON.stringify(out));
  assert.deepEqual([out.already, out.task.parentTaskId], [false, null]);
  assert.equal(await parentOf(tasks.billing), null);
});

test("message_agent hands another agent of the workspace the words under the sender's mention link, closing on how to answer it by its id, and refuses the sender's own id and another workspace's agent", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const host = hostOf();

  const sent = await directMessage(host, agents.caller, agents.teammates, agentSessions.services);

  assert.equal(sent.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(sent));
  expect(sent).not.toHaveProperty("note");
  const body = agentSessions.sent.at(-1)?.body;
  assert.equal(sentWords(body), NOTE);
  const heard = await heardBy(agents.teammates, body);

  assert.match(
    heard,
    new RegExp(
      `<event kind="agent" agent-id="${agents.caller.id}" sender="\\[@[^\\]]+\\]\\(https://vespin\\.dev/[^)]+/agent/${agents.caller.id}\\)">`,
      "u",
    ),
  );
  expect(heard).toContain(`<message>${NOTE}</message>`);

  const [line] = await database.run(
    Database.use((db) =>
      db
        .select({ metadata: messages.metadata })
        .from(messages)
        .where(eq(messages.conversationId, agents.teammates.conversationId))
        .orderBy(desc(messages.seq))
        .limit(1),
    ),
  );

  const metadata = line?.metadata;
  assert.ok(
    metadata !== undefined && metadata !== null && "channel" in metadata,
    "a line is written",
  );
  assert.deepEqual(metadata, { channel: MESSAGE_CHANNEL.AGENT_MESSAGE });
  assert.deepEqual(
    await directMessage(host, agents.caller, agents.caller, agentSessions.services, "call-2"),
    {
      status: ACTION_RESULT_STATUS.REJECTED,
      reason: MESSAGE_AGENT_REFUSAL.SELF,
    },
  );

  const sentBefore = agentSessions.sent.length;

  for (const other of [agents.otherWorkspaces, agents.strangers]) {
    assert.deepEqual(
      await directMessage(host, agents.caller, other, agentSessions.services, other.id),
      { status: ACTION_RESULT_STATUS.REJECTED, reason: MESSAGE_AGENT_REFUSAL.NO_AGENT },
    );
  }

  assert.equal(agentSessions.sent.length, sentBefore);
});

test("a Chief of Staff and a teammate's public Manager message each other, while a teammate's coding agent and private Manager never reach it, and none of them reads it", async () => {
  const { workspaceId, elsewhere, agents } = await openWorkspaces();
  const served = agents.caller.userId;
  const teammate = agents.teammates.userId;
  const chief = await managerOn(served, workspaceId, MANAGER_ROLE.CHIEF_OF_STAFF);
  const manager = await managerOn(teammate, workspaceId);
  const secret = await database.run(openPrivateManager(teammate, workspaceId));
  const secretSession = sessionId();

  const claimed = await database.run(claimRuntimeSession(secret, secretSession, new Date(NOW)));
  expect(claimed).toBe(true);

  const agentSessions = await fakeCoderSessions(workspaceId);
  const caller = (agent: CallingAgent) => peerCaller(hostOf(), agent, agentSessions.services);
  const asChief = await caller(chief);
  const asManager = await caller(manager);
  const chiefId = await idOfAgent(chief);
  const managerId = await idOfAgent(manager);
  const noAgent = { status: ACTION_RESULT_STATUS.REJECTED, reason: MESSAGE_AGENT_REFUSAL.NO_AGENT };
  const lastWords = () => sentWords(agentSessions.sent.at(-1)?.body);

  const asked = await asChief(
    AGENT_TOOL.MESSAGE_AGENT,
    { agentId: managerId, text: NOTE },
    "asked",
  );

  expect(asked.status, JSON.stringify(asked)).toBe(ACTION_RESULT_STATUS.ACCEPTED);
  expect(asked).not.toHaveProperty("note");
  expect(lastWords()).toBe(NOTE);

  expect(await asManager(AGENT_TOOL.REACT_TO_AGENT, { agentId: chiefId, name: "eyes" })).toEqual({
    status: ACTION_RESULT_STATUS.ACCEPTED,
    messageId: asked.messageId,
  });

  const answered = await asManager(
    AGENT_TOOL.MESSAGE_AGENT,
    { agentId: chiefId, text: NOTE },
    "answered",
  );

  expect(answered.status, JSON.stringify(answered)).toBe(ACTION_RESULT_STATUS.ACCEPTED);
  expect(answered).not.toHaveProperty("note");

  const [gathered] = await database.run(
    Database.use((db) =>
      db
        .select({ parts: messages.parts })
        .from(messages)
        .where(eq(messages.conversationId, chief.conversationId))
        .orderBy(desc(messages.seq))
        .limit(1),
    ),
  );

  const [reported] = gathered?.parts ?? [];
  assert.ok(reported?.type === "text");
  expect(reported.text.endsWith(`${NOTE}\n\n${agentMessageReplyLine(managerId)}`)).toBe(true);

  const oneWay = await asChief(
    AGENT_TOOL.MESSAGE_AGENT,
    { agentId: agents.teammates.id, text: NOTE },
    "one-way",
  );

  expect(oneWay).toMatchObject({
    status: ACTION_RESULT_STATUS.ACCEPTED,
    note: expect.stringContaining("cannot answer you with message_agent"),
  });
  expect(lastWords()).toBe(NOTE);
  expect(await heardBy(agents.teammates, agentSessions.sent.at(-1)?.body)).not.toContain(
    "agent-id=",
  );

  const handed = agentSessions.sent.length;

  for (const outside of [agents.teammates, { ...secret, sessionId: secretSession }]) {
    const call = await caller(outside);

    expect(
      await call(AGENT_TOOL.MESSAGE_AGENT, { agentId: chiefId, text: NOTE }, randomUUID()),
    ).toEqual(noAgent);
  }

  const elsewheresManager = await caller(await managerOn(agents.otherWorkspaces.userId, elsewhere));

  for (const [call, agentId] of [
    [elsewheresManager, chiefId],
    [await caller(await managerOn(served, workspaceId)), secret.id],
    [asChief, secret.id],
  ] as const) {
    expect(await call(AGENT_TOOL.MESSAGE_AGENT, { agentId, text: NOTE }, randomUUID())).toEqual(
      noAgent,
    );
  }

  const nearby = await asManager(
    AGENT_TOOL.MESSAGE_AGENT,
    { agentId: chiefId.slice(0, 8), text: NOTE },
    "prefix",
  );

  expect(nearby).toEqual(noAgent);
  expect(agentSessions.sent.length).toBe(handed);

  expect(listedIds(await asManager(AGENT_TOOL.LIST_AGENTS, {}), "agents")).not.toContain(chiefId);

  for (const tool of [AGENT_TOOL.READ_AGENT, AGENT_TOOL.READ_AGENT_CHANGES]) {
    expect(await asManager(tool, { agentId: chiefId })).toEqual({
      status: ACTION_RESULT_STATUS.REJECTED,
      reason: AGENT_TOOL_REFUSAL.NO_AGENT,
    });
  }
});

test("message_agent forwards a message its sender can read, hands its receiver the original's words, and keeps a copy of a public Manager's message alone", async () => {
  const { workspaceId, elsewhere, agents } = await openWorkspaces();
  const owner = agents.caller.userId;
  const agentSessions = await fakeCoderSessions(workspaceId);
  const caller = (agent: CallingAgent) => peerCaller(hostOf(), agent, agentSessions.services);
  const said = "Look over what changed today.";
  const chatId = "a1a1a1a1";

  const saidIn = async (manager: CallingAgent) => {
    const agentId = await idOfAgent(manager);
    await database.run(
      takeChatLine({ ...manager, id: agentId }, { member: manager.userId, chatId, turnId: null }),
    );

    return { agentId, link: `https://vespin.dev/acme/agent/${agentId}/message/${chatId}` };
  };

  const chief = await managerOn(owner, workspaceId, MANAGER_ROLE.CHIEF_OF_STAFF);
  const secret = await database.run(openPrivateManager(owner, workspaceId));
  const open = await saidIn(await managerOn(owner, workspaceId));
  const chiefs = await saidIn(chief);
  const privates = await saidIn({ ...secret, sessionId: sessionId() });
  const others = await saidIn(await managerOn(agents.otherWorkspaces.userId, elsewhere));
  const asCoder = await caller(agents.caller);
  const receiver = agents.teammates;
  const lastBody = () => agentSessions.sent.at(-1)?.body ?? "";

  const copyOf = (messageId: WireRecord[string] | undefined, agentId: string, reader: string) =>
    database.run(
      readMessageQuote(reader, {
        holder: { agentId: receiver.id, messageId: String(messageId) },
        linked: { agentId, messageId: chatId },
      }),
    );

  expect(
    await asCoder(
      AGENT_TOOL.MESSAGE_AGENT,
      { agentId: receiver.id, text: NOTE, forward: [open.link] },
      "off",
    ),
  ).toEqual({ status: ACTION_RESULT_STATUS.REJECTED, reason: FORWARD_REFUSAL.OFF });
  expect(agentSessions.sent).toHaveLength(0);
  turnForwarding(owner, true);

  const sent = await asCoder(
    AGENT_TOOL.MESSAGE_AGENT,
    { agentId: receiver.id, text: NOTE, forward: [open.link, open.link] },
    "forward",
  );

  expect(sent.status, JSON.stringify(sent)).toBe(ACTION_RESULT_STATUS.ACCEPTED);
  expect(sentWords(lastBody())).toMatch(
    new RegExp(
      `^${NOTE}\\n\\n\\[@Forwarded message\\]\\(https://[^\\s)]+/agent/${open.agentId}/message/${chatId}\\)$`,
      "u",
    ),
  );
  expect(await heardBy(receiver, lastBody())).toMatch(
    new RegExp(
      `The message \`${chatId}\`, from Ada Lovelace in [^\\n]+'s chat, sent \\d{4}-[\\d:T.-]+Z:\\n\\n> ${said}`,
      "u",
    ),
  );
  expect(Option.map(await copyOf(sent.messageId, open.agentId, owner), ({ text }) => text)).toEqual(
    Option.some(said),
  );
  expect(await copyOf(sent.messageId, open.agentId, agents.strangers.userId)).toEqual(
    Option.none(),
  );

  const handed = agentSessions.sent.length;

  for (const forward of [[chiefs.link], [privates.link], [others.link], [open.link, chatId]]) {
    expect(
      await asCoder(
        AGENT_TOOL.MESSAGE_AGENT,
        { agentId: receiver.id, text: NOTE, forward },
        randomUUID(),
      ),
    ).toEqual({
      status: ACTION_RESULT_STATUS.REJECTED,
      reason: FORWARD_REFUSAL.UNREAD(forward.at(-1) ?? ""),
    });
  }

  expect(
    await asCoder(
      AGENT_TOOL.MESSAGE_AGENT,
      { agentId: receiver.id, text: NOTE, forward: Array.from({ length: 4 }, () => open.link) },
      "four",
    ),
  ).toEqual({ status: ACTION_RESULT_STATUS.REJECTED, reason: FORWARD_REFUSAL.MALFORMED });
  expect(agentSessions.sent.length).toBe(handed);

  const asChief = await caller(chief);

  for (const [forward, agentId] of [
    [chatId, chiefs.agentId],
    [privates.link, privates.agentId],
  ] as const) {
    const passed = await asChief(
      AGENT_TOOL.MESSAGE_AGENT,
      { agentId: receiver.id, text: NOTE, forward: [forward] },
      randomUUID(),
    );

    expect(passed.status, JSON.stringify(passed)).toBe(ACTION_RESULT_STATUS.ACCEPTED);
    const heard = await heardBy(receiver, lastBody());
    expect(heard).toContain(`The message \`${chatId}\`: not one you can read.`);
    expect(heard).not.toContain(said);
    expect(await copyOf(passed.messageId, agentId, owner)).toEqual(Option.none());
  }
});

test("a linked message's words are handed over only where the sender's own words link it, never a Slack guest's", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const owner = agents.caller.userId;
  const manager = await managerOn(owner, workspaceId);
  const agentId = await idOfAgent(manager);
  const chatId = "a1a1a1a1";

  await database.run(
    takeChatLine({ ...manager, id: agentId }, { member: owner, chatId, turnId: null }),
  );

  const agentSessions = await fakeCoderSessions(workspaceId);
  const receiver = Option.getOrThrow(await database.run(readAgent(owner, agents.caller.id)));
  const text = `See https://vespin.dev/acme/agent/${agentId}/message/${chatId}`;
  const member = { kind: MESSAGE_SENDER.MEMBER, userId: owner } as const;

  const handsWords = async (line: Pick<SteerLine, "sender" | "serverWords">) => {
    await database.run(
      Effect.gen(function* () {
        const sessions = (yield* sessionsRouter)(owner);

        yield* steerAgent(sessions, storeWriter({ tools: CODER_TOOL_SET }), owner, receiver, {
          text,
          clientKey: randomUUID(),
          ...line,
        });
      }).pipe(
        Effect.provide(Layer.mergeAll(agentSessions.services, UNREACHED, memorySandbox().layer)),
      ),
    );

    const body = agentSessions.sent.at(-1)?.body ?? "";
    expect(body).toContain(text);

    return (await heardBy(agents.caller, body)).includes("Look over what changed today.");
  };

  expect([
    await handsWords({ sender: member }),
    await handsWords({ sender: member, serverWords: "What do you think?" }),
    await handsWords({ sender: { kind: MESSAGE_SENDER.SLACK, name: "Hunter" }, serverWords: text }),
  ]).toEqual([true, false, false]);
});

test("react_to_agent puts the receiver's reaction on the message message_agent answered for, in the sender's transcript, waking no one", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const host = hostOf();
  const sent = await directMessage(host, agents.caller, agents.teammates, agentSessions.services);
  const handed = agentSessions.sent.length;
  const react = await peerCaller(host, agents.teammates, agentSessions.services);

  assert.deepEqual(
    await react(AGENT_TOOL.REACT_TO_AGENT, { agentId: agents.caller.id, name: "thumbsup" }),
    { status: ACTION_RESULT_STATUS.ACCEPTED, messageId: sent.messageId },
  );
  assert.equal(agentSessions.sent.length, handed);

  const given = await database.run(
    readAgentMessageReactions(agents.caller.userId, agents.caller.id),
  );

  assert.deepEqual(
    given.map((each) => [each.lineId, each.emoji, each.reactorAgentId]),
    [[sent.messageId, "👍", agents.teammates.id]],
  );

  const reacted = Option.getOrThrow(
    await database.run(
      readLinkedAgentLine(agents.teammates.userId, {
        agentId: agents.teammates.id,
        messageId: String(sent.messageId),
      }),
    ),
  );

  const receiver = Option.getOrThrow(
    await database.run(readAgent(agents.teammates.userId, agents.teammates.id)),
  );

  const wrote = new AssistantMessageBuilder();
  wrote.stepStart();
  wrote.toolCall(
    { callId: "call-1", name: AGENT_TOOL.MESSAGE_AGENT, argumentsJson: "{}" },
    unparsedWire({ agentId: agents.teammates.id, text: NOTE }),
  );
  wrote.toolResult("call-1", {
    state: TOOL_CALL_SETTLEMENT.OUTPUT_AVAILABLE,
    output: unparsedWire({ status: ACTION_RESULT_STATUS.ACCEPTED, messageId: sent.messageId }),
  });
  wrote.stepStart();
  wrote.text("Sent.");
  await answeredTurnOn(agents.caller, wrote);

  const shown = [{ name: "thumbsup", count: 1, users: [agentName(receiver)] }];
  const senders = await react(AGENT_TOOL.READ_AGENT, { agentId: agents.caller.id });
  const receivers = await react(AGENT_TOOL.READ_AGENT, { agentId: agents.teammates.id });

  assert.deepEqual(
    tailOf(senders).map((entry) => entry.reactions),
    [shown, undefined],
  );
  assert.deepEqual(tailOf(receivers).at(-1)?.reactions, shown);

  const preview = agentLinePreviewOf(receiver, reacted);

  assert.deepEqual([preview.text, preview.authorAgentId], [NOTE, agents.caller.id]);
  assert.deepEqual(
    await react(AGENT_TOOL.REACT_TO_AGENT, { agentId: agents.otherWorkspaces.id, name: "eyes" }),
    { status: ACTION_RESULT_STATUS.REJECTED, reason: REACT_TO_AGENT_REFUSAL.NO_MESSAGE },
  );
});

test("read_agent shows the reactions in a Manager's chat on the call that sent the message and the line that asked", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const owner = agents.caller.userId;
  const manager = await managerOn(owner, workspaceId);
  const agentId = await idOfAgent(manager);
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.teammates, agentSessions.services);

  await database.run(
    writer.writeAwaitingLine(
      manager,
      {
        text: "Is it out?",
        clientKey: randomUUID(),
        sender: { kind: MESSAGE_SENDER.MEMBER, userId: owner },
      },
      Effect.succeed(true),
    ),
  );

  const [asked] = tailOf(await call(AGENT_TOOL.READ_AGENT, { agentId }));
  assert.ok(asked !== undefined && isWireString(asked.lineId));
  assert.equal("reactions" in asked, false);
  const { lineId } = asked;

  const chatted = async (chatId: string, authorKind: ManagerChatAuthor, line: string | null) => {
    const byMember = authorKind === MANAGER_CHAT_AUTHOR.PERSON;

    await database.run(
      Effect.flatMap(memberDb(owner), (db) =>
        writeManagerChatMessage(db, {
          agentId,
          id: chatId,
          clientKey: randomUUID(),
          authorKind,
          authorUserId: byMember ? owner : null,
          authorName: "Test User",
          text: "Is it out?",
          attachments: [],
          inReplyTo: null,
          broadcast: false,
          turnId: null,
          lineId: line,
          now: new Date(NOW),
        }),
      ),
    );
    await database.run(
      reactManagerChat(owner, {
        agentId,
        messageId: chatId,
        by: byMember ? MANAGER_CHAT_AUTHOR.AGENT : MANAGER_CHAT_AUTHOR.PERSON,
        kind: "eyes",
        emoji: "👀",
        reacted: true,
        now: new Date(NOW),
      }),
    );
  };

  await chatted("b2b2b2b2", MANAGER_CHAT_AUTHOR.PERSON, lineId);
  await chatted("c3c3c3c3", MANAGER_CHAT_AUTHOR.AGENT, null);

  const answer = new AssistantMessageBuilder();
  answer.stepStart();
  answer.toolCall(
    { callId: "call-send", name: AGENT_TOOL.SEND_TO_USER, argumentsJson: "{}" },
    unparsedWire({ text: "It is." }),
  );
  answer.toolResult("call-send", {
    state: TOOL_CALL_SETTLEMENT.OUTPUT_AVAILABLE,
    output: unparsedWire({ status: ACTION_RESULT_STATUS.ACCEPTED, message_id: "c3c3c3c3" }),
  });
  await answeredTurnOn(manager, answer);

  const read = await call(AGENT_TOOL.READ_AGENT, { agentId });

  const stored = Option.getOrThrow(await database.run(readAgent(owner, agentId)));

  assert.deepEqual(
    tailOf(read).map((entry) => entry.reactions),
    [
      [{ name: "eyes", count: 1, users: [agentName(stored)] }],
      [{ name: "eyes", count: 1, users: ["Test User"] }],
    ],
  );
});

async function keptPicture(agent: StartedAgent, bytes: Uint8Array = SIZED_PNG): Promise<string> {
  const note = await database.run(
    keepPictureNote({ userId: agent.userId, conversationId: agent.conversationId }, bytes).pipe(
      Effect.provide(blobs.layer),
    ),
  );

  assert.ok("picture" in note, JSON.stringify(note));

  return note.picture.id;
}

async function shownPicture(agent: StartedAgent): Promise<string> {
  const id = await keptPicture(agent);

  await database.run(
    Database.use((db) =>
      db.insert(messages).values({
        userId: agent.userId,
        conversationId: agent.conversationId,
        seq: 1_000_001,
        clientId: randomUUID(),
        role: MESSAGE_ROLE.ASSISTANT,
        // SAFETY: the part is the stored vocabulary's, spelled as the relay writes a tool's call.
        parts: [
          {
            type: `tool-${AGENT_TOOL.SHOW_MEDIA}`,
            toolCallId: "call-shown",
            state: "output-available",
            input: { images: [{ path: "shots/form.png", caption: "The form" }] },
            output: { status: ACTION_RESULT_STATUS.ACCEPTED, pictures: [{ id }] },
          },
        ] as never,
        createdAt: new Date(NOW),
        placedAt: new Date(NOW),
      }),
    ),
  );

  return id;
}

function handedImageCount(body: string | undefined): number {
  const parsed = valueFromJsonText(body ?? "");
  const message = isRecord(parsed) ? parsed.message : undefined;
  assert.ok(isWireArray(message), JSON.stringify(message));
  const data = `data:image/png;base64,${Buffer.from(SIZED_PNG).toString("base64")}`;

  return message.filter((part) => isRecord(part) && part.type === "file" && part.data === data)
    .length;
}

test("message_agent hands on a picture of the sender's own conversation, or one a teammate's agent showed with show_media, and refuses one another agent only kept or a stranger's agent showed", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const own = await keptPicture(agents.caller);
  const shown = await shownPicture(agents.teammates);
  const theirs = await keptPicture(agents.teammates, pngBytes(4, 3));
  const strangers = await shownPicture(agents.strangers);

  const sent = await call(AGENT_TOOL.MESSAGE_AGENT, {
    agentId: agents.teammates.id,
    text: NOTE,
    images: [own, shown],
  });

  assert.equal(sent.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(sent));
  assert.equal(handedImageCount(agentSessions.sent.at(-1)?.body), 2);

  const sentBefore = agentSessions.sent.length;

  for (const [index, refusedId] of [theirs, strangers].entries()) {
    const refused = await call(
      AGENT_TOOL.MESSAGE_AGENT,
      { agentId: agents.teammates.id, text: NOTE, images: [refusedId] },
      `call-refused-${index}`,
    );

    assert.equal(refused.status, ACTION_RESULT_STATUS.REJECTED, JSON.stringify(refused));
  }

  const cutShort = await call(
    AGENT_TOOL.MESSAGE_AGENT,
    { agentId: agents.teammates.id, text: NOTE, images: [shown.slice(0, 8)] },
    "call-cut-short",
  );

  expect(cutShort).toEqual({
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: expect.stringContaining("each the whole 36-character id, never a prefix."),
  });
  assert.equal(agentSessions.sent.length, sentBefore);
});

test("an agent whose starter has left the workspace archives no agent of it", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  await turnOn(agents.teammates, true);
  await database.run(leaveWorkspace(workspaceId, agents.caller.userId));

  assert.deepEqual(
    await call(AGENT_TOOL.ARCHIVE_AGENT, { agentId: agents.teammates.id, reason: "Merged." }),
    {
      status: ACTION_RESULT_STATUS.REJECTED,
      reason: CODER_REFUSAL.NO_AGENT,
    },
  );
  const read = await database.run(readAgent(agents.teammates.userId, agents.teammates.id));
  assert.equal(Option.getOrThrow(read).archivedAt, null);
});

test("stop_agent answers an idle agent, or one still starting, as it stands and changes nothing, and stops neither the caller itself, an agent of another workspace its starter is also in, nor a stranger's", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const stop = (agentId: string) => call(AGENT_TOOL.STOP_AGENT, { agentId });
  const rejected = (reason: string) => ({ status: ACTION_RESULT_STATUS.REJECTED, reason });
  await turnOn(agents.teammates, true);

  assert.deepEqual(await stop(agents.teammates.id), {
    status: ACTION_RESULT_STATUS.ACCEPTED,
    agent: {
      id: agents.teammates.id,
      title: OPUS,
      task: { id: tasks.billing, name: "Billing" },
      onYourTask: false,
      status: AGENT_STATUS.COMPLETED,
    },
    stopped: false,
  });
  const starting = await agentOn(agents.teammates.userId, tasks.billing);
  const startingStop = await stop(starting.id);
  assert.equal(startingStop.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(startingStop));
  assert.equal(startingStop.stopped, false);
  assert.deepEqual(await stop(agents.caller.id), rejected(STOP_AGENT_REFUSAL.SELF));

  for (const agent of [agents.otherWorkspaces, agents.strangers]) {
    await turnOn(agent, false);
    assert.deepEqual(await stop(agent.id), rejected(AGENT_TOOL_REFUSAL.NO_AGENT), agent.id);
  }

  assert.deepEqual(
    await call(AGENT_TOOL.STOP_AGENT, { agentId: "not-an-id" }),
    rejected(STOP_AGENT_REFUSAL.UNREADABLE),
  );
  assert.deepEqual(
    agentSessions.sent.filter((sent) => sent.path.endsWith("/cancel")),
    [],
    "nothing was canceled",
  );
});

function sandboxHolding(path: string, text: string): InboxSandboxDoor {
  return sandboxHoldingBytes(path, new TextEncoder().encode(text));
}

function sandboxHoldingBytes(path: string, bytes: Uint8Array): InboxSandboxDoor {
  const checkout = "/vercel/sandbox/repository";

  return () =>
    Promise.resolve({
      checkout,
      readFile: ({ path: asked }: { readonly path: string }) =>
        Promise.resolve(
          asked === `${checkout}/${path}`
            ? new ReadableStream<Uint8Array>({
                start(controller) {
                  controller.enqueue(bytes);
                  controller.close();
                },
              })
            : null,
        ),
    });
}

test("show_page from a Manager stands the page on the Manager with no chat row, a coding agent of the workspace reads it and revises it in place, and the coder's own page stands on its task with no chat row", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const owner = agents.caller.userId;
  const manager = await managerOn(owner, workspaceId);

  const managerId = Option.getOrThrow(
    await database.run(readAgentOfConversation(owner, manager.conversationId)),
  ).id;

  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), manager, agentSessions.services);
  const coder = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const sandbox = sandboxHolding("plan.html", "<h1>Plan</h1>");

  const shown = await call(
    AGENT_TOOL.SHOW_PAGE,
    { title: "Plan", path: "plan.html" },
    "call-show",
    sandbox,
  );

  assert.equal(shown.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(shown));
  const page = isRecord(shown.page) ? shown.page : assert.fail(JSON.stringify(shown));
  assert.deepEqual(
    [page.version, page.agentId, page.taskId, shown.message_id],
    [1, managerId, undefined, undefined],
  );

  const chat = await database.run(
    Effect.flatMap(memberDb(owner), (db) =>
      queryManagerChat(db, managerId, { from: { manager: true }, limit: 10 }),
    ),
  );

  assert.deepEqual(chat, []);

  const read = await coder(AGENT_TOOL.READ_PAGE, { pageId: String(page.id), version: "newest" });
  assert.deepEqual(
    isRecord(read.page) ? [read.page.title, read.page.version, read.page.agent] : [],
    ["Plan", 1, { id: managerId }],
  );

  const revised = await coder(
    AGENT_TOOL.SHOW_PAGE,
    { title: "Plan, revised", path: "plan.html", page: String(page.id) },
    "call-revise",
    sandbox,
  );

  assert.deepEqual(
    isRecord(revised.page)
      ? [revised.page.id, revised.page.version, revised.page.agentId, revised.message_id]
      : [],
    [page.id, 2, managerId, undefined],
  );

  const managerRevised = await call(
    AGENT_TOOL.SHOW_PAGE,
    { title: "Plan, final", path: "plan.html", page: String(page.id) },
    "call-manager-revise",
    sandbox,
  );

  assert.deepEqual(
    isRecord(managerRevised.page)
      ? [
          managerRevised.page.id,
          managerRevised.page.version,
          managerRevised.page.agentId,
          managerRevised.message_id,
        ]
      : [],
    [page.id, 3, managerId, undefined],
  );

  const chatAfterUpdate = await database.run(
    Effect.flatMap(memberDb(owner), (db) =>
      queryManagerChat(db, managerId, { from: { manager: true }, limit: 10 }),
    ),
  );

  assert.deepEqual(chatAfterUpdate, []);

  const coded = await coder(
    AGENT_TOOL.SHOW_PAGE,
    { title: "Seats", path: "plan.html" },
    "call-coder",
    sandbox,
  );

  assert.deepEqual(
    [coded.status, isRecord(coded.page) ? coded.page.taskId : undefined, coded.message_id],
    [ACTION_RESULT_STATUS.ACCEPTED, agents.caller.taskId, undefined],
  );
});

test("show_media from a Manager keeps the picture and answers its id with no chat row, and chat_send draws that id beside its words", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const owner = agents.caller.userId;
  const manager = await managerOn(owner, workspaceId);

  const managerId = Option.getOrThrow(
    await database.run(readAgentOfConversation(owner, manager.conversationId)),
  ).id;

  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), manager, agentSessions.services);
  const sandbox = sandboxHoldingBytes("form.png", pngBytes(4, 3));

  const shown = await call(
    AGENT_TOOL.SHOW_MEDIA,
    { images: [{ path: "form.png", caption: "The form" }] },
    "call-show-media",
    sandbox,
  );

  const [picture] = isWireArray(shown.pictures) ? shown.pictures : [];
  expect([shown.status, shown.message_id]).toEqual([ACTION_RESULT_STATUS.ACCEPTED, undefined]);

  const chatOf = () =>
    database.run(
      Effect.flatMap(memberDb(owner), (db) =>
        queryManagerChat(db, managerId, { from: { manager: true }, limit: 10 }),
      ),
    );

  expect(await chatOf()).toEqual([]);

  const sent = await call(
    AGENT_TOOL.SEND_TO_USER,
    {
      text: `The form now reads well.\n\n![The form](${isRecord(picture) ? String(picture.id) : ""})`,
      thread: "new",
      intent: "result",
      to: `[@Owner](https://vespin.dev/acme/person/${owner})`,
    },
    "call-chat-send",
    sandbox,
  );

  expect(sent.status).toBe(ACTION_RESULT_STATUS.ACCEPTED);
  expect((await chatOf()).map((line) => [line.text.trim(), line.attachments.length])).toEqual([
    ["The form now reads well.", 1],
  ]);
});

test("read_page reads a page a teammate showed on another task of the caller's workspace, which read_task lists on its pages, its newest version or one named, its HTML cut on a line to the bound, and nothing of another workspace's, a version never written, or a call naming no version", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const bob = agents.teammates.userId;
  const rows = Array.from({ length: 3_000 }, (_, at) => `<p>row ${at}</p>`).join("\n");

  const shown = Option.getOrThrow(
    await database.run(
      writePage(
        bob,
        taskPageOwner(tasks.billing),
        { title: "Seats", html: "<h1>One</h1>" },
        { kind: PAGE_SHOWER.AGENT, agentId: agents.teammates.id },
      ),
    ),
  );

  await database.run(
    writePage(
      bob,
      taskPageOwner(tasks.billing),
      { pageId: shown.id, title: "Seats by month", html: rows },
      { kind: PAGE_SHOWER.AGENT, agentId: agents.teammates.id },
    ),
  );

  const elsewhere = Option.getOrThrow(
    await database.run(
      writePage(
        agents.otherWorkspaces.userId,
        taskPageOwner(tasks.elsewhere),
        { title: "Theirs", html: "<p/>" },
        { kind: PAGE_SHOWER.AGENT, agentId: agents.otherWorkspaces.id },
      ),
    ),
  );

  const page = (answer: WireRecord) => (isRecord(answer.page) ? answer.page : {});

  expect((await call(AGENT_TOOL.READ_TASK, { taskId: tasks.billing })).pages).toEqual([
    {
      id: shown.id,
      title: "Seats by month",
      newestVersion: 2,
      shownBy: { agentId: agents.teammates.id, name: expect.any(String) },
    },
  ]);
  expect((await call(AGENT_TOOL.READ_TASK, { taskId: tasks.invitations })).pages).toEqual([]);

  const newest = await call(AGENT_TOOL.READ_PAGE, { pageId: shown.id, version: "newest" });
  assert.equal(newest.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(newest));
  const read = page(newest);
  assert.deepEqual(
    [read.title, read.version, read.newestVersion, read.task, read.isYourTask],
    ["Seats by month", 2, 2, { id: tasks.billing, name: "Billing" }, false],
  );
  assert.ok(isWireString(read.html) && read.html.length <= 40_000 && read.html.endsWith("</p>\n"));
  assert.equal(
    (isWireString(read.html) ? read.html.length : 0) + Number(read.leftOutChars),
    rows.length,
  );
  const first = page(await call(AGENT_TOOL.READ_PAGE, { pageId: shown.id, version: 1 }));
  expect(first).toMatchObject({
    version: 1,
    html: "<h1>One</h1>",
    offset: 0,
    totalChars: 12,
    leftOutChars: 0,
    nextOffset: null,
  });

  const refused = { status: ACTION_RESULT_STATUS.REJECTED, reason: READ_PAGE_REFUSAL.NO_PAGE };
  assert.deepEqual(await call(AGENT_TOOL.READ_PAGE, { pageId: shown.id, version: 3 }), refused);
  assert.deepEqual(
    await call(AGENT_TOOL.READ_PAGE, { pageId: elsewhere.id, version: "newest" }),
    refused,
  );

  const unreadable = {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: READ_PAGE_REFUSAL.UNREADABLE,
  };

  assert.deepEqual(await call(AGENT_TOOL.READ_PAGE, { pageId: shown.id, version: 0 }), unreadable);
  assert.deepEqual(await call(AGENT_TOOL.READ_PAGE, { pageId: shown.id }), unreadable);

  for (const offset of [-1, 1.5]) {
    expect(
      await call(AGENT_TOOL.READ_PAGE, { pageId: shown.id, version: "newest", offset }),
    ).toEqual(unreadable);
  }
});

test("read_page read on from each nextOffset gives back a long page whole, past a line longer than one read and without halving an emoji, and nothing from its end on", async () => {
  const { plans: tasks, workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);

  const written = async (html: string) =>
    Option.getOrThrow(
      await database.run(
        writePage(
          agents.caller.userId,
          taskPageOwner(tasks.billing),
          { title: "Seats", html },
          { kind: PAGE_SHOWER.AGENT, agentId: agents.caller.id },
        ),
      ),
    ).id;

  const readAt = async (pageId: string, offset: number) => {
    const { page } = await call(AGENT_TOOL.READ_PAGE, { pageId, version: 1, offset });
    assert.ok(isRecord(page) && isWireString(page.html));

    return { ...page, html: page.html };
  };

  const chunksOf = async (html: string) => {
    const pageId = await written(html);
    const chunks: string[] = [];
    let offset: number | null = 0;

    while (offset !== null) {
      const read = await readAt(pageId, offset);
      const end: number = offset + read.html.length;
      expect(end).toBeGreaterThan(offset);
      expect(read).toMatchObject({
        offset,
        totalChars: html.length,
        leftOutChars: html.length - end,
        nextOffset: end === html.length ? null : end,
      });
      chunks.push(read.html);
      offset = end === html.length ? null : end;
    }

    expect(chunks.join("")).toBe(html);

    return chunks;
  };

  const rows = Array.from({ length: 6_000 }, (_, at) => `<p>row ${at}</p>`).join("\n");
  const rowChunks = await chunksOf(rows);
  expect(rowChunks.length).toBeGreaterThan(2);
  expect(rowChunks.slice(0, -1).every((chunk) => chunk.endsWith("</p>\n"))).toBe(true);

  const font = `@font-face{src:url(data:font/woff2;base64,${"QUJD".repeat(25_000)})}`;
  const fontChunks = await chunksOf(`<style>\n${font}\n</style>\n<h1>Seats</h1>`);
  expect(fontChunks.slice(0, 3)).toEqual([
    "<style>\n",
    font.slice(0, 40_000),
    font.slice(40_000, 80_000),
  ]);

  const [beforeEmoji] = await chunksOf(`${"a".repeat(39_999)}🚀${"b".repeat(10)}`);
  expect(beforeEmoji).toBe("a".repeat(39_999));

  const short = await written("<h1>One</h1>");

  for (const offset of [12, 500]) {
    expect(await readAt(short, offset)).toMatchObject({
      html: "",
      offset,
      totalChars: 12,
      leftOutChars: 0,
      nextOffset: null,
    });
  }
});

test("create_section, update_task's sectionId, and delete_section keep the caller's starter's own sidebar sections of its workspace, as list_tasks then names them and the Mac reads them, once under the call's key, and reach no section or task of another workspace", async () => {
  const { workspaceId, elsewhere, plans: taskIds, agents } = await openWorkspaces();
  const { caller, teammates } = agents;
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), caller, agentSessions.services);

  const sectionsOf = async (userId: string, inWorkspace: string) => {
    const kept = await database.run(Effect.flatMap(memberDb(userId), listTaskSections));
    const sections = kept.sections.filter((section) => section.workspaceId === inWorkspace);
    const ids = new Set(sections.map((section) => section.id));

    return { sections, entries: kept.entries.filter((entry) => ids.has(entry.sectionId)) };
  };

  const made = await call(AGENT_TOOL.CREATE_SECTION, { title: " Growth ", emoji: "🚀" }, "call-1");
  assert.equal(made.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(made));
  assert.ok(isRecord(made.section) && isWireString(made.section.id));
  const growth = made.section.id;
  assert.equal(made.section.title, "Growth");
  assert.deepEqual(await call(AGENT_TOOL.CREATE_SECTION, { title: "Billing" }, "call-1"), made);
  const kept = await sectionsOf(caller.userId, workspaceId);
  assert.deepEqual(
    kept.sections.map((section) => [section.id, section.title, section.icon]),
    [[growth, "Growth", { kind: "emoji", emoji: "🚀" }]],
  );
  assert.deepEqual(await call(AGENT_TOOL.CREATE_SECTION, { title: "  " }), {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: TASK_SECTION_TOOL_REFUSAL.UNREADABLE_CREATE,
  });

  const move = (taskId: string, sectionId: string | null, callId?: string) =>
    call(AGENT_TOOL.UPDATE_TASK, { taskId, sectionId }, callId);

  const moved = await move(taskIds.billing, growth);
  assert.equal(moved.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(moved));
  assert.ok(isRecord(moved.task));
  assert.deepEqual(
    [moved.task.name, moved.task.section, moved.already],
    ["Billing", { id: growth, title: "Growth" }, false],
  );
  assert.equal((await move(taskIds.billing, growth, "call-again")).already, true);
  const bare = await call(AGENT_TOOL.LIST_TASKS, {});
  assert.ok(isWireArray(bare.tasks) && bare.sections === undefined, JSON.stringify(bare));

  for (const task of bare.tasks) {
    expect(task).not.toHaveProperty("sectionId");
    expect(task).not.toHaveProperty("followers");
  }

  const listed = await call(AGENT_TOOL.LIST_TASKS, { include: ["followers", "sections"] });
  assert.deepEqual(listed.sections, [{ id: growth, title: "Growth" }]);
  assert.ok(isWireArray(listed.tasks));
  assert.deepEqual(
    Object.fromEntries(
      listed.tasks.flatMap((task) => (isRecord(task) ? [[task.id, task.sectionId]] : [])),
    ),
    { [taskIds.billing]: growth, [taskIds.invitations]: null },
  );
  assert.ok(listed.tasks.every((task) => isRecord(task) && isWireArray(task.followers)));
  assert.deepEqual((await sectionsOf(teammates.userId, workspaceId)).sections, []);

  const theirs = randomUUID();

  const madeElsewhere = await database.run(
    Effect.flatMap(memberDb(caller.userId), (db) =>
      writeTaskSections(db, {
        kind: TASK_SECTION_WRITE.CREATE,
        id: theirs,
        workspaceId: elsewhere,
        title: "Elsewhere",
      }),
    ),
  );

  assert.ok(Option.isSome(madeElsewhere));
  assert.deepEqual(await move(taskIds.invitations, theirs), {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: UPDATE_TASK_REFUSAL.NO_SECTION,
  });
  assert.deepEqual(await move(taskIds.elsewhere, growth), {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: UPDATE_TASK_REFUSAL.NO_TASK,
  });
  assert.deepEqual(await call(AGENT_TOOL.DELETE_SECTION, { sectionId: theirs }), {
    ...NO_SECTION_DELETED,
  });
  assert.deepEqual((await call(AGENT_TOOL.LIST_TASKS, { include: ["sections"] })).sections, [
    { id: growth, title: "Growth" },
  ]);
  assert.equal((await sectionsOf(caller.userId, elsewhere)).sections.length, 1);

  const out = await move(taskIds.billing, null);
  assert.equal(isRecord(out.task) && out.task.section, null, JSON.stringify(out));
  assert.deepEqual((await sectionsOf(caller.userId, workspaceId)).entries, []);

  const both = await call(AGENT_TOOL.UPDATE_TASK, {
    taskId: taskIds.billing,
    name: "Billing v2",
    sectionId: growth,
  });

  assert.equal(both.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(both));
  assert.deepEqual(await call(AGENT_TOOL.DELETE_SECTION, { sectionId: growth }), {
    status: ACTION_RESULT_STATUS.ACCEPTED,
    section: { id: growth, title: "Growth" },
    tasksBackUnderTasks: 1,
  });
  assert.deepEqual(await sectionsOf(caller.userId, workspaceId), { sections: [], entries: [] });

  const stillThere = await database.run(
    Effect.flatMap(memberDb(teammates.userId), (db) => readTask(db, taskIds.billing)),
  );

  assert.ok(Option.isSome(stillThere), "deleting a section deletes none of its tasks");
  assert.deepEqual(await call(AGENT_TOOL.DELETE_SECTION, { sectionId: growth }), {
    ...NO_SECTION_DELETED,
  });
});

test("update_agent renames a teammate's agent on the retired runtime, moves it to a model the catalog offers as the catalog reads the choice, and switches its servers, pins an agent on a task, refuses a model the catalog refuses with nothing written, changes no agent of another workspace, and changes a Manager's face but refuses a coder one", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const { caller, otherWorkspaces } = agents;
  const teammates = await retiredAgentOn(agents.teammates.userId, tasks.billing);
  const agentSessions = await fakeCoderSessions(workspaceId);

  const offered: readonly OfferedModel[] = [
    ...CATALOG,
    { id: SOL, name: "GPT-6.1 Sol", provider: MODEL_PROVIDER.OPENAI, efforts: ["low", "high"] },
  ];

  const call = await peerCaller(hostOf(), caller, agentSessions.services, modelCatalogOf(offered));

  const stored = async () =>
    Option.getOrThrow(await database.run(readAgent(teammates.userId, teammates.id)));

  const changed = await call(AGENT_TOOL.UPDATE_AGENT, {
    agentId: teammates.id,
    title: " Billing export ",
    model: SOL,
    effort: "low",
    disabledServers: ["notion"],
  });

  assert.equal(changed.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(changed));
  assert.ok(isRecord(changed.agent));
  assert.deepEqual(
    [changed.agent.title, changed.agent.model, changed.agent.modelName, changed.agent.effort],
    ["Billing export", SOL, "GPT-6.1 Sol", "low"],
  );
  const after = await stored();
  assert.deepEqual(
    [after.title, after.model, after.effort, after.contextWindow, after.disabledServers],
    ["Billing export", SOL, "low", "long", ["notion"]],
  );

  const pinnedBy = async (agentId: string) =>
    (
      await database.run(
        Database.use((db) =>
          db
            .select({ userId: agentPin.userId })
            .from(agentPin)
            .where(eq(agentPin.agentId, agentId)),
        ),
      )
    ).map((row) => row.userId);

  const onTask = await call(AGENT_TOOL.UPDATE_AGENT, { agentId: teammates.id, pinned: true });
  assert.equal(onTask.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(onTask));
  assert.deepEqual(await pinnedBy(teammates.id), [caller.userId]);

  const refused = await call(AGENT_TOOL.UPDATE_AGENT, {
    agentId: teammates.id,
    title: "Not this",
    model: OPUS_FAST,
    effort: "high",
  });

  assert.equal(refused.status, ACTION_RESULT_STATUS.REJECTED);
  assert.ok(
    String(refused.reason).startsWith("Not changed: no offered model is"),
    String(refused.reason),
  );
  assert.ok(String(refused.reason).includes(`${SOL} (low, high)`), String(refused.reason));
  assert.equal((await stored()).title, "Billing export");

  const cleared = await call(AGENT_TOOL.UPDATE_AGENT, { agentId: teammates.id, title: "" });
  assert.equal(isRecord(cleared.agent) && cleared.agent.title, SOL);
  assert.equal((await stored()).title, null);

  for (const input of [
    {},
    { agentId: teammates.id },
    { agentId: teammates.id, model: SOL },
    { agentId: teammates.id, contextWindow: "long" },
    { agentId: "not-an-id", title: "x" },
  ]) {
    assert.deepEqual(await call(AGENT_TOOL.UPDATE_AGENT, input), {
      status: ACTION_RESULT_STATUS.REJECTED,
      reason: UPDATE_AGENT_REFUSAL.UNREADABLE,
    });
  }

  assert.deepEqual(
    await call(AGENT_TOOL.UPDATE_AGENT, { agentId: otherWorkspaces.id, title: "x" }),
    {
      status: ACTION_RESULT_STATUS.REJECTED,
      reason: AGENT_TOOL_REFUSAL.NO_AGENT,
    },
  );

  const theirs = Option.getOrThrow(
    await database.run(readAgent(otherWorkspaces.userId, otherWorkspaces.id)),
  );

  assert.equal(theirs.title, null);

  const manager = await managerOn(teammates.userId, workspaceId);

  const face = {
    character: MANAGER_FACE_CHARACTER.CAT,
    color: MANAGER_FACE_COLOR.TEAL,
    emoji: "🚀",
  };

  const [managerRow] = await database.run(
    Database.use((db) =>
      db
        .select({ id: agentTable.id })
        .from(agentTable)
        .where(eq(agentTable.conversationId, manager.conversationId)),
    ),
  );

  assert.ok(managerRow !== undefined);
  const faced = await call(AGENT_TOOL.UPDATE_AGENT, { agentId: managerRow.id, face });
  assert.equal(faced.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(faced));
  const managerAfter = await database.run(readAgent(teammates.userId, managerRow.id));
  assert.deepEqual(Option.getOrThrow(managerAfter).face, face);

  assert.deepEqual(
    await call(AGENT_TOOL.UPDATE_AGENT, { agentId: teammates.id, title: "Not this", face }),
    { status: ACTION_RESULT_STATUS.REJECTED, reason: UPDATE_AGENT_REFUSAL.NOT_A_MANAGER },
  );
  assert.equal((await stored()).title, null);
});

test("update_agent moves an agent onto persistent effort where its model offers it", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const teammates = await retiredAgentOn(agents.teammates.userId, tasks.billing);
  const agentSessions = await fakeCoderSessions(workspaceId);

  const offered: readonly OfferedModel[] = [
    ...CATALOG,
    {
      id: ASTRA,
      name: "GPT-6.3 Astra",
      provider: MODEL_PROVIDER.OPENAI,
      efforts: ["low", "high", PERSISTENT_EFFORT.EFFORT],
      defaultEffort: "low",
    },
  ];

  const call = await peerCaller(
    hostOf(),
    agents.caller,
    agentSessions.services,
    modelCatalogOf(offered),
  );

  const asked = { agentId: teammates.id, model: ASTRA, effort: PERSISTENT_EFFORT.EFFORT };

  const changed = await call(AGENT_TOOL.UPDATE_AGENT, asked);

  expect(changed.status).toBe(ACTION_RESULT_STATUS.ACCEPTED);

  const stored = Option.getOrThrow(await database.run(readAgent(teammates.userId, teammates.id)));

  expect([stored.model, stored.effort]).toEqual([ASTRA, PERSISTENT_EFFORT.EFFORT]);
});

test.each([
  { name: "leaving agentId out", named: false },
  { name: "naming its own agentId", named: true },
])(
  "an agent $name moves itself mid-turn to another context window of its model, its turn left running",
  async ({ named }) => {
    const { workspaceId, plans: tasks, agents } = await openWorkspaces();
    const agentSessions = await fakeCoderSessions(workspaceId);

    const self = await claimed(agents.caller.userId, {
      ...AGENT_CHOICE,
      model: COMPOSER,
      idempotencyKey: randomUUID(),
      taskId: tasks.invitations,
      descriptionSnapshot: "# Teammate invitations",
      prompt: null,
      runtime: CONVERSATION_RUNTIME.CURSOR,
    });

    await turnOn(self, false);

    const offered: readonly OfferedModel[] = [
      {
        id: COMPOSER,
        name: "Composer 2.5",
        provider: MODEL_PROVIDER.CURSOR,
        efforts: ["low", "high"],
        contextWindows: { standardTokens: 200_000, longTokens: 1_000_000 },
      },
    ];

    const call = await peerCaller(hostOf(), self, agentSessions.services, modelCatalogOf(offered));

    const changed = await call(AGENT_TOOL.UPDATE_AGENT, {
      ...(named ? { agentId: self.id } : undefined),
      model: COMPOSER,
      effort: "low",
      contextWindow: CONTEXT_WINDOW.STANDARD,
    });

    expect(changed).toMatchObject({
      status: ACTION_RESULT_STATUS.ACCEPTED,
      agent: { id: self.id, effort: "low", contextWindow: CONTEXT_WINDOW.STANDARD },
    });
    expect(changed).not.toHaveProperty("note");

    const stored = Option.getOrThrow(await database.run(readAgent(self.userId, self.id)));
    expect([stored.effort, stored.contextWindow]).toEqual(["low", CONTEXT_WINDOW.STANDARD]);

    const turn = (await database.run(latestTurnsOfReached([self.conversationId]))).get(
      self.conversationId,
    );

    expect([turn?.status, turn?.settledAt]).toEqual([TURN_STATUS.RUNNING, null]);
    expect(agentSessions.sent).toEqual([]);
  },
);

test("list_tasks narrows to a parent's direct sub-tasks by its id or key, or to the top-level tasks by none", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const alice = agents.caller.userId;
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);

  const under = (name: string, parentTaskId: string) =>
    database.run(createTask(alice, { organizationId: workspaceId, name, parentTaskId }));

  const child = await under("Child", tasks.billing);
  const grandchild = await under("Grandchild", child.id);

  const listed = async (parentTaskId: string) =>
    listedIds(await call(AGENT_TOOL.LIST_TASKS, { parentTaskId }), "tasks");

  const read = await call(AGENT_TOOL.READ_TASK, { taskId: tasks.billing });
  assert.ok(isRecord(read.task) && isWireString(read.task.key), JSON.stringify(read));

  expect(await listed(tasks.billing)).toEqual([child.id]);
  expect(await listed(read.task.key)).toEqual([child.id]);
  expect(await listed(child.id)).toEqual([grandchild.id]);
  expect(await listed(grandchild.id)).toEqual([]);
  expect((await listed("none")).toSorted()).toEqual([tasks.billing, tasks.invitations].toSorted());
  expect((await call(AGENT_TOOL.LIST_TASKS, { parentTaskId: "a task" })).status).toBe(
    ACTION_RESULT_STATUS.REJECTED,
  );
});

async function retiredAgentOn(userId: string, taskId: string): Promise<StartedAgent> {
  return claimed(userId, {
    ...AGENT_CHOICE,
    idempotencyKey: randomUUID(),
    taskId,
    descriptionSnapshot: "# Billing",
    prompt: null,
    runtime: AGENT_RUNTIME.RETIRED,
    payer: undefined,
  });
}

test("update_task names its task and the tasks it blocks by their keys, read in the caller's workspace, and refuses a key of another workspace's prefix", async () => {
  const { workspaceId, plans: taskIds, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);

  const keyOf = async (taskId: string) => {
    const read = await call(AGENT_TOOL.READ_TASK, { taskId });

    assert.ok(isRecord(read.task) && isWireString(read.task.key), JSON.stringify(read));

    return read.task.key;
  };

  const billing = await keyOf(taskIds.billing);
  const invitations = await keyOf(taskIds.invitations);

  const changed = await call(AGENT_TOOL.UPDATE_TASK, {
    taskId: billing,
    priority: TASK_PRIORITY.HIGH,
    blocks: { add: [invitations] },
  });

  assert.equal(changed.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(changed));
  assert.ok(isRecord(changed.task), JSON.stringify(changed));
  assert.deepEqual(
    [changed.task.id, changed.task.priority, changed.task.blocks],
    [
      taskIds.billing,
      TASK_PRIORITY.HIGH,
      [{ id: taskIds.invitations, name: "Teammate invitations", status: TASK_STATUS.TODO }],
    ],
  );

  const [prefix, number] = billing.split("-");
  const otherPrefix = prefix === "ZZZZ" ? "YYYY" : "ZZZZ";
  assert.deepEqual(
    await call(AGENT_TOOL.UPDATE_TASK, { taskId: `${otherPrefix}-${number}`, name: "Renamed" }),
    {
      status: ACTION_RESULT_STATUS.REJECTED,
      reason:
        `Not run: the key in taskId names no task of your workspace, whose keys open with ${prefix}-; ` +
        `name it by a key such as ${billing}, or by the id list_tasks answered.`,
    },
  );
});

const withoutTable = async (table: string, asking: () => Promise<WireRecord>) => {
  const rename = (from: string, to: string) =>
    database.run(Database.use((db) => db.execute(sql.raw(`alter table ${from} rename to ${to}`))));

  await rename(table, `${table}_away`);

  try {
    return await asking();
  } finally {
    await rename(`${table}_away`, table);
  }
};

test("create_task and read_task refuse in the task's own words when the store fails, and create_task asks for a changed call when its id is taken", async () => {
  const { workspaceId, elsewhere, plans: tasks, agents } = await openWorkspaces();
  const { caller, otherWorkspaces } = agents;
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), caller, agentSessions.services);
  const asked = { name: "Unsaved", status: TASK_STATUS.TODO };

  const notSaved = {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: "Not run: the task could not be saved just now. The call may be made again.",
  };

  expect(
    await withoutTable("task_number_counter", () =>
      call(AGENT_TOOL.CREATE_TASK, asked, "call-unsaved"),
    ),
  ).toEqual(notSaved);
  expect(
    await withoutTable("task_follower", () =>
      call(AGENT_TOOL.READ_TASK, { taskId: tasks.invitations }),
    ),
  ).toEqual({
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: "Not read: the task could not be read just now. The call may be made again.",
  });

  await database.run(
    Effect.flatMap(memberDb(otherWorkspaces.userId), (db) =>
      createTaskCommittedOnce(db, {
        id: calledId(caller.userId, "call-taken"),
        organizationId: elsewhere,
        name: "Taken",
        repository: RELAY_FULL_NAME,
      }),
    ),
  );

  expect(await call(AGENT_TOOL.CREATE_TASK, asked, "call-taken")).toEqual({
    status: ACTION_RESULT_STATUS.REJECTED,
    reason:
      "Not made: the id this call gives its task is already taken, and the same call again takes " +
      "the same id; change the name or description and call again.",
  });
  expect(await tasksNamed(caller.userId, workspaceId, "Unsaved")).toEqual([]);
});

test("list_tasks, update_task, change_task_relation, create_section, and delete_section refuse in their own words when the store fails", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const { caller } = agents;
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), caller, agentSessions.services);

  const refused = (reason: string) => ({ status: ACTION_RESULT_STATUS.REJECTED, reason });

  const taskNotSaved = refused(
    "Not run: the task could not be saved just now. The call may be made again.",
  );

  const sectionsNotWritten = refused(
    "Not run: the sections could not be written just now. The call may be made again.",
  );

  const changeRelation = () =>
    database.run(
      Effect.gen(function* () {
        const agentSessionsAs = yield* sessionsRouter;

        return yield* runChangeTaskRelation(
          {
            caller: {
              kind: AGENT_CALLER.MEMBER,
              userId: caller.userId,
              workspaceId,
              clientId: "test-client",
            },
            agentSessions: agentSessionsAs(caller.userId),
            agentSessionsAs,
            writer: storeWriter({ tools: CODER_TOOL_SET }),
            clientKey: randomUUID(),
          },
          unparsedWire({
            taskId: tasks.billing,
            otherTaskId: tasks.invitations,
            from: TASK_RELATION_KIND.BLOCKS,
            to: TASK_RELATION_KIND.BLOCKED_BY,
          }),
        );
      }).pipe(
        Effect.provide(
          Layer.mergeAll(agentSessions.services, modelCatalogOf(CATALOG), memorySandbox().layer),
        ),
      ),
    );

  expect(
    await withoutTable("task_follower", () =>
      call(AGENT_TOOL.LIST_TASKS, { include: ["followers"] }),
    ),
  ).toEqual(
    refused("Not listed: the tasks could not be read just now. The call may be made again."),
  );
  expect(
    await withoutTable("task_section", () =>
      call(AGENT_TOOL.UPDATE_TASK, { taskId: tasks.billing, sectionId: null }),
    ),
  ).toEqual(taskNotSaved);
  expect(
    await withoutTable("inbox_item", () =>
      call(AGENT_TOOL.UPDATE_TASK, { taskId: tasks.billing, status: TASK_STATUS.DONE }),
    ),
  ).toEqual(taskNotSaved);
  expect(await withoutTable("task_block", changeRelation)).toEqual(
    refused("Not run: the relation could not be saved just now. The call may be made again."),
  );
  expect(
    await withoutTable("task_section", () => call(AGENT_TOOL.CREATE_SECTION, { title: "Growth" })),
  ).toEqual(sectionsNotWritten);
  expect(
    await withoutTable("task_section", () =>
      call(AGENT_TOOL.DELETE_SECTION, { sectionId: randomUUID() }),
    ),
  ).toEqual(sectionsNotWritten);
});

test("read_task reads a teammate's task of the caller's workspace by its id or its key with its description as saved, reads a long description on from each nextOffset, and reads no task of another workspace", async () => {
  const { workspaceId, plans: taskIds, agents } = await openWorkspaces();
  const { caller, teammates } = agents;
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), caller, agentSessions.services);
  const description = "# Billing\n\nCharge by seat.";
  assert.ok(
    Option.isSome(
      await database.run(
        Effect.flatMap(memberDb(teammates.userId), (db) =>
          saveDescriptionText(db, taskIds.billing, description),
        ),
      ),
    ),
  );

  const read = await call(AGENT_TOOL.READ_TASK, { taskId: taskIds.billing });
  assert.equal(read.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(read));
  assert.ok(isRecord(read.task) && isRecord(read.description));
  assert.deepEqual(
    [read.task.name, read.task.isYourTask, read.task.startedByUserId],
    ["Billing", false, teammates.userId],
  );
  assert.deepEqual(read.description, {
    text: description,
    offset: 0,
    totalChars: description.length,
    leftOutChars: 0,
    nextOffset: null,
    saved: true,
  });
  const own = await call(AGENT_TOOL.READ_TASK, { taskId: taskIds.invitations });
  assert.equal(isRecord(own.task) && own.task.isYourTask, true, JSON.stringify(own));

  const byKey = await call(AGENT_TOOL.READ_TASK, { taskId: read.task.key });
  assert.equal(isRecord(byKey.task) && byKey.task.id, taskIds.billing, JSON.stringify(byKey));

  assert.ok(isWireString(read.task.key));
  const [prefix, number] = read.task.key.split("-");
  const otherPrefix = prefix === "ZZZZ" ? "YYYY" : "ZZZZ";
  assert.deepEqual(await call(AGENT_TOOL.READ_TASK, { taskId: `${otherPrefix}-${number}` }), {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: readTaskOtherPrefixRefusal({ prefix: String(prefix), key: read.task.key }),
  });

  const line = `${"x".repeat(999)}\n`;
  const long = line.repeat(41);
  await database.run(
    Effect.flatMap(memberDb(teammates.userId), (db) =>
      saveDescriptionText(db, taskIds.billing, long),
    ),
  );

  const readAt = async (offset?: number) =>
    (
      await call(AGENT_TOOL.READ_TASK, {
        taskId: taskIds.billing,
        ...(offset === undefined ? undefined : { offset }),
      })
    ).description;

  expect(await readAt()).toEqual({
    text: line.repeat(40),
    offset: 0,
    totalChars: 41_000,
    leftOutChars: 1_000,
    nextOffset: 40_000,
    saved: true,
  });

  for (const [offset, text] of [
    [40_000, line],
    [41_000, ""],
    [50_000, ""],
  ] as const) {
    expect(await readAt(offset)).toEqual({
      text,
      offset,
      totalChars: 41_000,
      leftOutChars: 0,
      nextOffset: null,
      saved: true,
    });
  }

  const emoji = `${"a".repeat(39_999)}🚀b`;
  await database.run(
    Effect.flatMap(memberDb(teammates.userId), (db) =>
      saveDescriptionText(db, taskIds.billing, emoji),
    ),
  );
  expect(await readAt()).toMatchObject({ text: "a".repeat(39_999), nextOffset: 39_999 });
  expect(await readAt(39_999)).toMatchObject({ text: "🚀b", nextOffset: null });

  for (const offset of [-1, 1.5]) {
    expect(await call(AGENT_TOOL.READ_TASK, { taskId: taskIds.billing, offset })).toEqual({
      status: ACTION_RESULT_STATUS.REJECTED,
      reason: READ_TASK_REFUSAL.UNREADABLE,
    });
  }

  const briefed = await database.run(
    createTask(teammates.userId, {
      organizationId: workspaceId,
      name: "Bulk invites",
      brief: "Allow admins to bulk invite members.",
    }),
  );

  const withBrief = await call(AGENT_TOOL.READ_TASK, { taskId: briefed.id });
  assert.equal(
    isRecord(withBrief.task) && withBrief.task.brief,
    "Allow admins to bulk invite members.",
  );
  assert.equal(isRecord(read.task) && read.task.brief, null);

  for (const taskId of [taskIds.elsewhere, randomUUID(), `${prefix}-99999`]) {
    assert.deepEqual(await call(AGENT_TOOL.READ_TASK, { taskId }), {
      status: ACTION_RESULT_STATUS.REJECTED,
      reason: READ_TASK_REFUSAL.NO_TASK,
    });
  }

  assert.deepEqual(await call(AGENT_TOOL.READ_TASK, { taskId: "not-an-id" }), {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: READ_TASK_REFUSAL.UNREADABLE,
  });
});

test("create_task, update_task, list_tasks, and read_task carry a task's assignee by their mention link, list_tasks narrows by it, and one who is no member is refused", async () => {
  const { workspaceId, plans: taskIds, agents } = await openWorkspaces();
  const { caller, teammates, strangers, otherWorkspaces } = agents;
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), caller, agentSessions.services);

  const taskOf = (answer: WireRecord) =>
    isRecord(answer.task) ? answer.task : assert.fail(JSON.stringify(answer));

  const listedIds = async (input: WireBoundaryInput) => {
    const listed = await call(AGENT_TOOL.LIST_TASKS, input);
    assert.ok(isWireArray(listed.tasks), JSON.stringify(listed));

    return listed.tasks.map((each) => (isRecord(each) ? each.id : undefined));
  };

  const personLink = (userId: string) =>
    `https://vespin.dev/workspace-${workspaceId}/person/${userId}`;

  const filed = taskOf(
    await call(
      AGENT_TOOL.CREATE_TASK,
      {
        name: "Refund export",
        status: TASK_STATUS.TODO,
        assignee: `[@Bob](${personLink(teammates.userId)})`,
      },
      "call-assigned",
    ),
  );

  assert.ok(isWireString(filed.id) && isWireString(filed.assignee), JSON.stringify(filed));
  assert.ok(filed.assignee.endsWith(`(${personLink(teammates.userId)})`), filed.assignee);
  const filedId = filed.id;

  const stored = Option.getOrThrow(
    await database.run(Effect.flatMap(memberDb(caller.userId), (db) => readTask(db, filedId))),
  );

  assert.equal(stored.task.assignee?.userId, teammates.userId);

  assert.deepEqual(await listedIds({ assignee: filed.assignee }), [filed.id]);
  assert.deepEqual(await listedIds({ assignee: personLink(teammates.userId) }), [filed.id]);
  const unassigned = await listedIds({ assignee: null });
  assert.ok(unassigned.includes(taskIds.billing) && !unassigned.includes(filed.id));
  assert.equal(
    taskOf(await call(AGENT_TOOL.READ_TASK, { taskId: filed.id })).assignee,
    filed.assignee,
  );

  const child = taskOf(
    await call(
      AGENT_TOOL.CREATE_TASK,
      { name: "Child", status: TASK_STATUS.TODO, parentTaskId: filed.id },
      "call-child",
    ),
  );

  assert.ok(isWireString(child.id), JSON.stringify(child));
  const childId = child.id;
  assert.equal(
    Option.getOrThrow(
      await database.run(Effect.flatMap(memberDb(caller.userId), (db) => readTask(db, childId))),
    ).task.assignee,
    undefined,
  );

  const cleared = await call(
    AGENT_TOOL.UPDATE_TASK,
    { taskId: filed.id, assignee: null },
    "call-clear",
  );

  assert.deepEqual([cleared.already, taskOf(cleared).assignee], [false, null]);

  const again = await call(
    AGENT_TOOL.UPDATE_TASK,
    { taskId: filed.id, assignee: null },
    "call-again",
  );

  assert.equal(again.already, true, JSON.stringify(again));

  const started = await call(
    AGENT_TOOL.UPDATE_TASK,
    { taskId: filed.id, status: TASK_STATUS.IN_PROGRESS },
    "call-started",
  );

  assert.deepEqual(
    [taskOf(started).status, taskOf(started).assignee],
    [TASK_STATUS.IN_PROGRESS, null],
  );

  const mine = await call(
    AGENT_TOOL.UPDATE_TASK,
    { taskId: taskIds.billing, assignee: personLink(caller.userId) },
    "call-mine",
  );

  assert.ok(
    String(taskOf(mine).assignee).endsWith(`(${personLink(caller.userId)})`),
    JSON.stringify(mine),
  );

  for (const assignee of [personLink(strangers.userId), "Bob, please"]) {
    assert.deepEqual(await call(AGENT_TOOL.UPDATE_TASK, { taskId: filed.id, assignee }), {
      status: ACTION_RESULT_STATUS.REJECTED,
      reason: UPDATE_TASK_REFUSAL.NOT_MEMBER,
    });
  }

  expect(UPDATE_TASK_REFUSAL.NOT_MEMBER).toContain(AGENT_TOOL.LIST_WORKSPACE_MEMBERS);
  expect(CREATE_TASK_REFUSAL.NOT_MEMBER).toContain(AGENT_TOOL.LIST_WORKSPACE_MEMBERS);
  assert.deepEqual(
    await call(
      AGENT_TOOL.CREATE_TASK,
      {
        name: "Elsewhere's",
        status: TASK_STATUS.TODO,
        assignee: personLink(otherWorkspaces.userId),
      },
      "call-elsewhere",
    ),
    { status: ACTION_RESULT_STATUS.REJECTED, reason: CREATE_TASK_REFUSAL.NOT_MEMBER },
  );
  assert.equal(
    Option.getOrThrow(
      await database.run(Effect.flatMap(memberDb(caller.userId), (db) => readTask(db, filedId))),
    ).task.assignee,
    undefined,
  );
});

test("update_task puts a task under a Manager by its agent link or bare id, which read_task and list_tasks answer back unless the Manager is its starter's alone to see, and refuses any agent that is no Manager of the workspace", async () => {
  const { workspaceId, elsewhere, plans: tasks, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const alice = agents.caller.userId;
  const release = await database.run(openManagerAgent(alice, workspaceId));
  const foreign = await database.run(openManagerAgent(alice, elsewhere));

  const agentLink = (agentId: string) =>
    `https://vespin.dev/workspace-${workspaceId}/agent/${agentId}`;

  const taskOf = (answer: WireRecord) =>
    isRecord(answer.task) ? answer.task : assert.fail(JSON.stringify(answer));

  const put = taskOf(
    await call(
      AGENT_TOOL.UPDATE_TASK,
      { taskId: tasks.invitations, manager: `[@Release](${agentLink(release.id)})` },
      "call-put",
    ),
  );

  assert.ok(
    isWireString(put.manager) && put.manager.endsWith(`(${agentLink(release.id)})`),
    JSON.stringify(put),
  );
  assert.equal(
    Option.getOrThrow(
      await database.run(Effect.flatMap(memberDb(alice), (db) => readTask(db, tasks.invitations))),
    ).task.manager?.agentId,
    release.id,
  );

  assert.equal(
    taskOf(await call(AGENT_TOOL.READ_TASK, { taskId: tasks.invitations })).manager,
    put.manager,
  );
  const listed = await call(AGENT_TOOL.LIST_TASKS, {});
  assert.ok(isWireArray(listed.tasks), JSON.stringify(listed));
  assert.deepEqual(
    listed.tasks
      .filter((each) => isRecord(each) && each.id === tasks.invitations)
      .map((each) => (isRecord(each) ? each.manager : undefined)),
    [put.manager],
  );

  for (const manager of [release.id, ` ${release.id.toUpperCase()} `]) {
    const named = taskOf(
      await call(AGENT_TOOL.UPDATE_TASK, { taskId: tasks.invitations, manager }, "call-bare"),
    );

    assert.equal(named.manager, put.manager, JSON.stringify(named));
  }

  for (const manager of [
    agentLink(agents.teammates.id),
    agentLink(foreign.id),
    agents.teammates.id,
    foreign.id,
    "Release, please",
    release.id.slice(0, -1),
  ]) {
    assert.deepEqual(await call(AGENT_TOOL.UPDATE_TASK, { taskId: tasks.invitations, manager }), {
      status: ACTION_RESULT_STATUS.REJECTED,
      reason: UPDATE_TASK_REFUSAL.NOT_MANAGER,
    });
  }

  const cleared = await call(
    AGENT_TOOL.UPDATE_TASK,
    { taskId: tasks.invitations, manager: null },
    "call-clear",
  );

  assert.deepEqual([cleared.already, taskOf(cleared).manager], [false, null]);

  const own = await database.run(openManagerAgent(alice, workspaceId));
  await database.run(
    Effect.gen(function* () {
      yield* (yield* Database)
        .update(agentTable)
        .set({ githubAccess: GITHUB_ACCESS.TOKEN, repository: RELAY_FULL_NAME })
        .where(eq(agentTable.id, own.id));
    }),
  );

  const privately = await call(
    AGENT_TOOL.UPDATE_TASK,
    { taskId: tasks.invitations, manager: agentLink(own.id) },
    "call-private",
  );

  assert.equal(taskOf(privately).manager, null, JSON.stringify(privately));
  assert.equal(
    taskOf(await call(AGENT_TOOL.READ_TASK, { taskId: tasks.invitations })).manager,
    null,
  );
  assert.equal(
    Option.getOrThrow(
      await database.run(Effect.flatMap(memberDb(alice), (db) => readTask(db, tasks.invitations))),
    ).task.manager?.agentId,
    own.id,
  );
});

test("list_workspace_members answers the members of the agent's own workspace alone, each by a mention link update_task takes as its assignee", async () => {
  const { workspaceId, plans, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);

  const listed = await call(AGENT_TOOL.LIST_WORKSPACE_MEMBERS, {});

  assert.equal(listed.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(listed));
  assert.ok(isWireArray(listed.members));
  assert.deepEqual(
    listed.members.map((each) => (isRecord(each) ? [each.userId, each.role] : each)),
    [
      [agents.caller.userId, "owner"],
      [agents.teammates.userId, "member"],
    ],
  );

  const bob = listed.members[1];
  assert.ok(isRecord(bob) && isWireString(bob.mention));

  const assigned = await call(AGENT_TOOL.UPDATE_TASK, {
    taskId: plans.invitations,
    assignee: bob.mention,
  });

  assert.equal(assigned.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(assigned));
  assert.equal(
    Option.getOrThrow(
      await database.run(
        Effect.flatMap(memberDb(agents.caller.userId), (db) => readTask(db, plans.invitations)),
      ),
    ).task.assignee?.userId,
    agents.teammates.userId,
  );
});

test("list_automations, save_automation, and delete_automation keep the automations of the caller's workspace as its starter may, under the automations page's own checks and access, once under the call's key, never as a webhook, and reach none of another workspace", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const teammate = await peerCaller(hostOf(), agents.teammates, agentSessions.services);
  const stranger = await peerCaller(hostOf(), agents.strangers, agentSessions.services);
  const weekly = { kind: "schedule", cron: "0 9 * * 1", timezone: "Europe/London" };
  const prompt = `Audit our agents' tool sets. ${"Read every tool's description. ".repeat(20)}`;

  const made = {
    name: " Agent audit ",
    prompt,
    trigger: weekly,
    repositories: [RELAY_FULL_NAME],
    model: OPUS,
    effort: "high",
    scope: "personal",
    archiveSuccessful: false,
    runsOn: { machine: AGENT_MACHINE.VERCEL },
  };

  const automationOf = (answer: WireRecord) =>
    isRecord(answer.automation) ? answer.automation : {};

  const rejected = (reason: string) => ({ status: ACTION_RESULT_STATUS.REJECTED, reason });

  assert.deepEqual(await call(AGENT_TOOL.LIST_AUTOMATIONS, {}), {
    status: ACTION_RESULT_STATUS.ACCEPTED,
    automations: [],
  });
  const created = await call(AGENT_TOOL.SAVE_AUTOMATION, made, "call-make");
  assert.equal(created.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(created));
  const automation = automationOf(created);
  assert.deepEqual(
    [
      automation.name,
      automation.enabled,
      automation.promptChars,
      automation.repositories,
      automation.runsOn,
      automation.runsLandOn,
      automation.scope,
      automation.madeByYourDeveloper,
      Predicate.isString(automation.nextRunAt),
    ],
    [
      "Agent audit",
      true,
      prompt.trim().length,
      [RELAY_FULL_NAME],
      { machine: AGENT_MACHINE.VERCEL },
      "new-agent",
      "personal",
      true,
      true,
    ],
  );
  assert.ok(
    isWireString(automation.prompt) && automation.prompt.length === 301,
    JSON.stringify(automation.prompt),
  );
  assert.ok(isWireString(automation.id));
  const id = automation.id;
  assert.equal(automationOf(await call(AGENT_TOOL.SAVE_AUTOMATION, made, "call-make")).id, id);
  assert.deepEqual(countedWith(agents.caller.userId, SERVER_EVENT.AUTOMATION_CREATE), [
    { trigger_kind: "schedule", source: SERVER_AUTOMATION_SOURCE.AGENT },
  ]);
  const listed = await call(AGENT_TOOL.LIST_AUTOMATIONS, {});
  assert.ok(isWireArray(listed.automations));
  assert.deepEqual(
    listed.automations.map((each) =>
      isRecord(each) && isWireString(each.prompt)
        ? [each.id, each.prompt.length, each.promptChars]
        : [],
    ),
    [[id, 301, prompt.trim().length]],
  );
  const read = await call(AGENT_TOOL.LIST_AUTOMATIONS, { automationId: id });
  assert.deepEqual([automationOf(read).prompt, read.runs], [prompt.trim(), []]);

  const make = (asked: WireRecord, key: string) =>
    call(AGENT_TOOL.SAVE_AUTOMATION, { ...made, ...asked }, key);

  assert.deepEqual(
    await make({ trigger: { kind: "webhook" } }, "webhook"),
    rejected(AUTOMATION_TOOL_REFUSAL.UNREADABLE_CREATE),
  );
  assert.deepEqual(
    await make({ trigger: { ...weekly, cron: "every monday" } }, "cron"),
    rejected(AUTOMATION_TOOL_REFUSAL.CRON),
  );
  assert.deepEqual(
    await make({ trigger: { ...weekly, timezone: "Mars/Olympus" } }, "zone"),
    rejected(AUTOMATION_TOOL_REFUSAL.TIMEZONE),
  );
  const merged = { kind: "github", event: "pull-request-merged" };
  assert.deepEqual(
    await make({ trigger: { ...merged, senders: ["people"] } }, "github-unflagged"),
    rejected(
      `${AUTOMATION_TOOL_REFUSAL.GITHUB_FLAGS_MISSING} forks (pull-request-merged takes senders, forks).`,
    ),
  );
  assert.deepEqual(
    await make(
      { trigger: { ...merged, senders: ["people"], forks: false, drafts: true } },
      "github-draft",
    ),
    rejected(
      `${AUTOMATION_TOOL_REFUSAL.GITHUB_FLAG_EXTRA} drafts only on pull-request-opened, pull-request-labeled, pull-request-updated; leave drafts out of one on pull-request-merged.`,
    ),
  );
  assert.deepEqual(
    await call(
      AGENT_TOOL.SAVE_AUTOMATION,
      { name: made.name, prompt, trigger: weekly, model: OPUS },
      "unnamed",
    ),
    rejected(
      `${AUTOMATION_TOOL_REFUSAL.MISSING_CREATE} repositories, effort, scope, archiveSuccessful, runsOn.`,
    ),
  );
  const [studio, garage] = [randomUUID(), randomUUID()];

  await database.run(
    Effect.gen(function* () {
      yield* registerDevice(agents.caller.userId, { id: studio, name: "Studio", ...DEVICE_LAYOUT });
      yield* registerDevice(agents.teammates.userId, {
        id: garage,
        name: "Garage",
        ...DEVICE_LAYOUT,
      });
    }),
  );

  assert.deepEqual(
    await make({ runsOn: { machine: AGENT_MACHINE.DEVICE, deviceId: garage } }, "teammate-device"),
    rejected(
      "Not made: no device of its creator's has that deviceId, and an automation's runs start " +
        `on its creator's own machines. Their devices: "Studio" (deviceId ${studio}). Name one by ` +
        `its name or its deviceId, or run it in the cloud with runsOn {"machine":"vercel"}.`,
    ),
  );

  const onStudio = await make(
    { name: "On the studio", runsOn: { machine: AGENT_MACHINE.DEVICE, device: "studio" } },
    "own-device",
  );

  assert.deepEqual(automationOf(onStudio).runsOn, {
    machine: AGENT_MACHINE.DEVICE,
    deviceId: studio,
  });
  const onStudioId = automationOf(onStudio).id;
  assert.ok(isWireString(onStudioId));
  assert.ok(
    await database.run(
      Effect.flatMap(memberDb(agents.caller.userId), (db) =>
        deleteAutomationCommitted(db, onStudioId),
      ),
    ),
  );
  const unoffered = await make({ model: SOL, effort: "high" }, "unoffered");
  assert.equal(unoffered.status, ACTION_RESULT_STATUS.REJECTED);
  assert.ok(
    isWireString(unoffered.reason) && unoffered.reason.includes(`${OPUS} (`),
    JSON.stringify(unoffered),
  );
  assert.deepEqual(
    await make({ repositories: ["Acme/Elsewhere"] }, "away"),
    rejected(AUTOMATION_TOOL_REFUSAL.NOT_REACHABLE),
  );
  assert.deepEqual(
    await make({ agentId: agents.otherWorkspaces.id }, "elsewhere-agent"),
    rejected(AUTOMATION_TOOL_REFUSAL.NO_AGENT),
  );

  const chief = Option.getOrThrow(
    await database.run(
      createAgent(agents.caller.userId, {
        ...AGENT_CHOICE,
        payer: AGENT_PAYER.API_KEY,
        idempotencyKey: randomUUID(),
        taskId: null,
        workspaceId,
        descriptionSnapshot: null,
        prompt: null,
        runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        kind: AGENT_KIND.MANAGER,
        managerRole: MANAGER_ROLE.CHIEF_OF_STAFF,
      }),
    ),
  ).agent;

  expect(await make({ agentId: chief.id }, "own-chief")).toEqual(
    rejected(AUTOMATION_TOOL_REFUSAL.NO_AGENT),
  );
  const afterRefusals = await call(AGENT_TOOL.LIST_AUTOMATIONS, {});
  assert.equal(isWireArray(afterRefusals.automations) && afterRefusals.automations.length, 1);

  assert.deepEqual(
    await make({ disabledServers: ["neon", "not-a-server"] }, "unknown-server"),
    rejected(`${AUTOMATION_TOOL_REFUSAL.UNKNOWN_SERVERS} not-a-server.`),
  );
  assert.deepEqual(
    await make({ enabled: false }, "made-paused"),
    rejected(AUTOMATION_TOOL_REFUSAL.ENABLED_CREATE),
  );

  const ran = await call(AGENT_TOOL.RUN_AUTOMATION, { automationId: id }, "call-run");
  assert.equal(ran.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(ran));
  assert.ok(isRecord(ran.run) && isRecord(ran.run.agent), JSON.stringify(ran));
  assert.deepEqual(
    [ran.run.firedBy, ran.run.status, ran.alreadyRan, automationOf(ran).name],
    ["manual", "started", false, "Agent audit"],
  );
  const again = await call(AGENT_TOOL.RUN_AUTOMATION, { automationId: id }, "call-run");
  assert.deepEqual(
    [isRecord(again.run) ? again.run.id : undefined, again.alreadyRan],
    [ran.run.id, true],
  );
  assert.deepEqual(
    await stranger(AGENT_TOOL.RUN_AUTOMATION, { automationId: id }, "stranger-run"),
    rejected(AUTOMATION_TOOL_REFUSAL.NO_AUTOMATION),
  );

  const update = (asked: WireRecord, by = call, key = "call-change") =>
    by(AGENT_TOOL.SAVE_AUTOMATION, { automationId: id, ...asked }, key);

  const paused = automationOf(await update({ enabled: false }));
  assert.deepEqual([paused.enabled, paused.nextRunAt], [false, null]);

  const changed = automationOf(
    await update({
      prompt: "Audit the prompts.",
      model: OPUS,
      effort: "max",
      agentId: agents.teammates.id,
    }),
  );

  assert.deepEqual(
    [
      changed.prompt,
      changed.model,
      changed.effort,
      changed.runsLandOn,
      changed.name,
      changed.trigger,
      changed.repositories,
      changed.scope,
      changed.enabled,
    ],
    [
      "Audit the prompts.",
      OPUS,
      "max",
      { kind: "same-agent", agentId: agents.teammates.id },
      "Agent audit",
      weekly,
      [RELAY_FULL_NAME],
      "personal",
      false,
    ],
  );

  const landingOn = async (agentId: string) => {
    const answer = await call(AGENT_TOOL.LIST_AUTOMATIONS, { agentId });

    return isWireArray(answer.automations)
      ? answer.automations.map((each) => (isRecord(each) ? each.id : undefined))
      : answer;
  };

  assert.deepEqual(
    [await landingOn(agents.teammates.id), await landingOn(agents.caller.id)],
    [[id], []],
  );
  assert.deepEqual(await update({}), rejected(AUTOMATION_TOOL_REFUSAL.UNREADABLE_UPDATE));

  assert.equal(
    (await update({ runsOn: { machine: AGENT_MACHINE.DEVICE, deviceId: garage } }, call, "garage"))
      .reason,
    "Not changed: no device of its creator's has that deviceId, and an automation's runs start " +
      `on its creator's own machines. Their devices: "Studio" (deviceId ${studio}). Name one by ` +
      `its name or its deviceId, or run it in the cloud with runsOn {"machine":"vercel"}.`,
  );
  assert.deepEqual(
    automationOf(
      await update({ runsOn: { machine: AGENT_MACHINE.DEVICE, deviceId: studio } }, call, "studio"),
    ).runsOn,
    { machine: AGENT_MACHINE.DEVICE, deviceId: studio },
  );
  assert.deepEqual(
    automationOf(await update({ runsOn: { machine: AGENT_MACHINE.VERCEL } }, call, "back-to-cloud"))
      .runsOn,
    { machine: AGENT_MACHINE.VERCEL },
  );

  assert.equal(
    automationOf(await update({ scope: "workspace", agentId: null })).scope,
    "workspace",
  );
  assert.equal(
    automationOf(await update({ prompt: "Changed by a teammate." }, teammate, "teammate-change"))
      .prompt,
    "Changed by a teammate.",
  );

  const teammateProbeRunsOn = await update(
    { runsOn: { machine: AGENT_MACHINE.DEVICE, device: "probe" } },
    teammate,
    "teammate-probe-runs-on",
  );

  const teammateSetRunsOn = await update(
    { runsOn: { machine: AGENT_MACHINE.DEVICE, deviceId: studio } },
    teammate,
    "teammate-set-runs-on",
  );

  expect(teammateProbeRunsOn.status).toBe("rejected");
  expect(String(teammateProbeRunsOn.reason)).not.toContain("Studio");
  expect(String(teammateProbeRunsOn.reason)).not.toContain(studio);
  expect(teammateSetRunsOn.status).toBe("rejected");

  const teammateRan = await teammate(
    AGENT_TOOL.RUN_AUTOMATION,
    { automationId: id },
    "teammate-run",
  );

  assert.ok(
    isRecord(teammateRan.run) && isRecord(teammateRan.run.agent),
    JSON.stringify(teammateRan),
  );
  assert.equal(teammateRan.run.status, "started");

  const started = await database.run(
    readAgent(agents.caller.userId, String(teammateRan.run.agent.id)),
  );

  assert.ok(Option.isSome(started) && started.value.userId === agents.caller.userId);
  assert.equal(agentSessions.sent.at(-1)?.account, agents.caller.userId);

  assert.deepEqual((await stranger(AGENT_TOOL.LIST_AUTOMATIONS, {})).automations, []);
  assert.deepEqual(
    await stranger(AGENT_TOOL.LIST_AUTOMATIONS, { automationId: id }),
    rejected(AUTOMATION_TOOL_REFUSAL.NO_AUTOMATION),
  );

  assert.deepEqual(await call(AGENT_TOOL.DELETE_AUTOMATION, { automationId: id }, "delete"), {
    status: ACTION_RESULT_STATUS.ACCEPTED,
    automation: { id, name: "Agent audit" },
  });
  assert.deepEqual((await call(AGENT_TOOL.LIST_AUTOMATIONS, {})).automations, []);
  assert.deepEqual(
    await call(AGENT_TOOL.DELETE_AUTOMATION, { automationId: id }, "delete-again"),
    rejected(AUTOMATION_TOOL_REFUSAL.NO_AUTOMATION),
  );
  const automationChanges = countedWith(agents.caller.userId, SERVER_EVENT.AUTOMATION_CHANGE);
  assert.deepEqual(automationChanges[0], {
    action: SERVER_AUTOMATION_CHANGE_ACTION.EDIT,
    source: SERVER_AUTOMATION_SOURCE.AGENT,
  });
  assert.deepEqual(automationChanges.at(-1), {
    action: SERVER_AUTOMATION_CHANGE_ACTION.DELETE,
    source: SERVER_AUTOMATION_SOURCE.AGENT,
  });
  assert.equal(
    automationChanges.filter((each) => "action" in each && each.action === "delete").length,
    1,
  );
});

test("save_automation making an automation that hands every run to one agent takes no repositories, model, effort, or runsOn, and works in that agent's repository", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);

  const asked = {
    name: "Weekly summary",
    prompt: "Summarize my week.",
    trigger: { kind: "schedule", cron: "0 9 * * 1", timezone: "America/New_York" },
    scope: "personal",
    archiveSuccessful: false,
  };

  const made = await call(
    AGENT_TOOL.SAVE_AUTOMATION,
    { ...asked, agentId: agents.teammates.id },
    "same-agent",
  );

  expect(made).toMatchObject({
    status: ACTION_RESULT_STATUS.ACCEPTED,
    automation: {
      repositories: [RELAY_FULL_NAME],
      model: null,
      effort: null,
      runsOn: null,
      runsLandOn: { kind: "same-agent", agentId: agents.teammates.id },
    },
  });
  expect(
    await call(
      AGENT_TOOL.SAVE_AUTOMATION,
      { ...asked, agentId: agents.teammates.id, model: OPUS },
      "half-choice",
    ),
  ).toEqual({
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: `${AUTOMATION_TOOL_REFUSAL.MISSING_CREATE} effort.`,
  });
  expect(await call(AGENT_TOOL.SAVE_AUTOMATION, asked, "new-agent")).toEqual({
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: `${AUTOMATION_TOOL_REFUSAL.MISSING_CREATE} repositories, model, effort, runsOn.`,
  });
});

function recalledWords(answer: WireRecord): readonly unknown[] {
  assert.equal(answer.status, ACTION_RESULT_STATUS.ACCEPTED);
  assert.ok(isWireArray(answer.memories));

  return answer.memories.map((memory) => (isRecord(memory) ? memory.text : memory));
}

test("a coding agent remembers for its workspace, as its starter's words: a teammate's agent there recalls it, an agent of another workspace recalls nothing, and a call naming a workspace or account is refused", async () => {
  const { workspaceId, elsewhere, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const host = hostOf();
  const fact = "Every hosted route is an oRPC procedure declared in the features contract.";
  const asCaller = await peerCaller(host, agents.caller, agentSessions.services);

  const kept = await asCaller(AGENT_TOOL.SAVE_MEMORY, {
    text: fact,
    replaces: NEW_MEMORY.NEW,
  });

  const placed = await asCaller(AGENT_TOOL.SAVE_MEMORY, {
    text: "Kept elsewhere.",
    replaces: NEW_MEMORY.NEW,
    workspaceId: elsewhere,
    userId: agents.strangers.userId,
  });

  const asTeammate = await peerCaller(host, agents.teammates, agentSessions.services);
  const asOtherWorkspace = await peerCaller(host, agents.otherWorkspaces, agentSessions.services);

  assert.equal(kept.status, ACTION_RESULT_STATUS.ACCEPTED);
  assert.match(String(placed.reason), /takes no `workspaceId`, `userId`; it takes `text`/u);
  assert.deepEqual(
    recalledWords(await asTeammate(AGENT_TOOL.SEARCH_MEMORY, { query: "hosted routes" })),
    [fact],
  );
  assert.deepEqual(
    recalledWords(await asOtherWorkspace(AGENT_TOOL.SEARCH_MEMORY, { query: "hosted routes" })),
    [],
  );
  assert.deepEqual(
    (
      await database.run(
        Effect.flatMap(memberDb(agents.caller.userId), (db) => listMemories(db, workspaceId)),
      )
    ).map((memory) => [memory.text, memory.userId]),
    [[fact, agents.caller.userId]],
  );
  assert.deepEqual(
    await database.run(
      Effect.flatMap(memberDb(agents.otherWorkspaces.userId), (db) => listMemories(db, elsewhere)),
    ),
    [],
  );
});

test("a teammate's agent corrects a memory in place as its own starter's words, and a credential is never kept", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const host = hostOf();
  const asCaller = await peerCaller(host, agents.caller, agentSessions.services);
  const asTeammate = await peerCaller(host, agents.teammates, agentSessions.services);

  const kept = await asCaller(AGENT_TOOL.SAVE_MEMORY, {
    text: "Deploys go out from main.",
    replaces: NEW_MEMORY.NEW,
  });

  assert.ok(isRecord(kept.memory) && isWireString(kept.memory.id));

  const corrected = await asTeammate(AGENT_TOOL.SAVE_MEMORY, {
    text: "Deploys go out from the release branch.",
    replaces: kept.memory.id,
  });

  const refused = await asTeammate(AGENT_TOOL.SAVE_MEMORY, {
    text: `The deploy key is ${["ghp", "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"].join("_")}.`,
    replaces: NEW_MEMORY.NEW,
  });

  assert.equal(corrected.outcome, "corrected");
  assert.equal(refused.status, ACTION_RESULT_STATUS.REJECTED);
  assert.deepEqual(
    (
      await database.run(
        Effect.flatMap(memberDb(agents.caller.userId), (db) => listMemories(db, workspaceId)),
      )
    ).map((memory) => [memory.text, memory.userId]),
    [["Deploys go out from the release branch.", agents.teammates.userId]],
  );
});

function weekAgo(): string {
  return `${new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 16)}+00:00`;
}

async function keepLastMonth(organizationId: string, userId: string, text: string): Promise<void> {
  const then = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  await database.run(
    Effect.gen(function* () {
      const db = yield* Database;
      yield* db
        .insert(memory)
        .values({ organizationId, userId, text, createdAt: then, updatedAt: then });
    }),
  );
}

test("list_memories answers only the memories of the agent's own workspace kept since the time, each with the task it came from", async () => {
  const { workspaceId, elsewhere, plans, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const host = hostOf();
  const asCaller = await peerCaller(host, agents.caller, agentSessions.services);
  const asOtherWorkspace = await peerCaller(host, agents.otherWorkspaces, agentSessions.services);
  await asCaller(AGENT_TOOL.SAVE_MEMORY, {
    text: "Deploys go out from main.",
    replaces: NEW_MEMORY.NEW,
  });
  await keepLastMonth(workspaceId, agents.caller.userId, "Tests run on PGlite.");
  await asOtherWorkspace(AGENT_TOOL.SAVE_MEMORY, {
    text: "Docs build with Astro.",
    replaces: NEW_MEMORY.NEW,
  });

  const listed = await asCaller(AGENT_TOOL.LIST_MEMORIES, {
    since: weekAgo(),
  });

  const reaching = await asCaller(AGENT_TOOL.LIST_MEMORIES, {
    since: weekAgo(),
    workspaceId: elsewhere,
  });

  assert.equal(reaching.status, ACTION_RESULT_STATUS.REJECTED);
  assert.match(String(reaching.reason), /`list_memories` takes no `workspaceId`/u);
  assert.equal(reaching.memories, undefined);
  assert.equal(listed.status, ACTION_RESULT_STATUS.ACCEPTED);
  assert.ok(isWireArray(listed.memories));
  assert.deepEqual(
    listed.memories.map((each) => (isRecord(each) ? [each.text, each.task] : each)),
    [["Deploys go out from main.", { id: plans.invitations, name: "Teammate invitations" }]],
  );
  assert.equal(listed.total, 1);
});

test("forget_memory is refused for a memory in another member's words where the agent's starter does not manage the workspace, and the memory stands", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const host = hostOf();
  const asCaller = await peerCaller(host, agents.caller, agentSessions.services);
  const asTeammate = await peerCaller(host, agents.teammates, agentSessions.services);

  const kept = await asCaller(AGENT_TOOL.SAVE_MEMORY, {
    text: "Deploys go out from main.",
    replaces: NEW_MEMORY.NEW,
  });

  assert.ok(isRecord(kept.memory) && isWireString(kept.memory.id));

  const refused = await asTeammate(AGENT_TOOL.FORGET_MEMORY, { memoryId: kept.memory.id });

  assert.equal(refused.status, ACTION_RESULT_STATUS.REJECTED);
  assert.deepEqual(
    (
      await database.run(
        Effect.flatMap(memberDb(agents.caller.userId), (db) => listMemories(db, workspaceId)),
      )
    ).map((each) => each.text),
    ["Deploys go out from main."],
  );
});

async function openTokenTask(userId: string, workspaceId: string, repository: string) {
  const made = await database.run(
    createTask(userId, {
      organizationId: workspaceId,
      name: `Acquisition talks in ${repository}`,
      repository,
      githubAccess: GITHUB_ACCESS.TOKEN,
    }),
  );

  const agent = await agentOn(userId, made.id);
  await database.run(
    Effect.gen(function* () {
      yield* (yield* Database)
        .update(agentTable)
        .set({ githubAccess: GITHUB_ACCESS.TOKEN, repository })
        .where(eq(agentTable.id, agent.id));
    }),
  );

  return { taskId: made.id, agent };
}

function listedIds(answer: WireRecord, key: string): readonly unknown[] {
  const listed = answer[key];
  assert.ok(isWireArray(listed), JSON.stringify(answer));

  return listed.map((each) => (isRecord(each) ? each.id : assert.fail(JSON.stringify(each))));
}

test("list_agents, read_agent, and read_agent_changes never name an agent its starter reached on their own GitHub token to an agent whose transcript every teammate reads, while an agent on that token's repository reads its siblings there", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const alice = agents.caller.userId;
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const hidden = await openTokenTask(alice, workspaceId, "acme/private");
  const noAgent = { status: ACTION_RESULT_STATUS.REJECTED, reason: AGENT_TOOL_REFUSAL.NO_AGENT };

  assert.deepEqual(listedIds(await call(AGENT_TOOL.LIST_AGENTS, {}), "agents"), [
    agents.archived.id,
    agents.teammates.id,
  ]);
  assert.deepEqual(await call(AGENT_TOOL.READ_AGENT, { agentId: hidden.agent.id }), noAgent);
  assert.deepEqual(
    await call(AGENT_TOOL.READ_AGENT_CHANGES, { agentId: hidden.agent.id }),
    noAgent,
  );

  const sibling = await openTokenTask(alice, workspaceId, "Acme/Private");
  const inside = await peerCaller(hostOf(), hidden.agent, agentSessions.services);

  assert.ok(
    listedIds(await inside(AGENT_TOOL.LIST_AGENTS, {}), "agents").includes(sibling.agent.id),
  );
  assert.equal(
    (await inside(AGENT_TOOL.READ_AGENT, { agentId: sibling.agent.id })).status,
    ACTION_RESULT_STATUS.ACCEPTED,
  );

  await database.run(
    Effect.flatMap(Database, (db) =>
      db
        .update(task)
        .set({ githubAccess: GITHUB_ACCESS.TOKEN, repository: "acme/private" })
        .where(eq(task.id, agents.caller.taskId)),
    ),
  );

  const listed = listedIds(await call(AGENT_TOOL.LIST_AGENTS, {}), "agents");
  assert.ok(!listed.includes(hidden.agent.id) && !listed.includes(sibling.agent.id));
});

test("an agent on App access writes no other task worked on a member's own GitHub token, even one its starter can open, and still writes its own and one on the App", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const { userId: alice, taskId: ownTask } = agents.caller;
  const theirs = await openTokenTask(agents.teammates.userId, workspaceId, "acme/private");
  const starters = await openTokenTask(alice, workspaceId, "acme/side");
  const sealed = { keyVersion: 1, sealedDataKey: "sealed-key", sealedToken: "sealed-token" };

  const facts = {
    hint: "ghp_…oken",
    githubUserId: "1",
    githubLogin: "octo-member",
    expiresAt: null,
  };

  const now = new Date("2026-12-01T00:00:00Z");
  const read = [{ repository: "acme/private", readable: true }];
  await database.run(
    Effect.flatMap(memberDb(alice), (db) =>
      Effect.andThen(
        saveGitHubToken(db, sealed, facts, now),
        recordRepositoryReads(db, sealed.sealedToken, read, now),
      ),
    ),
  );
  await database.run(
    Effect.flatMap(Database, (db) =>
      db.update(task).set({ githubAccess: GITHUB_ACCESS.TOKEN }).where(eq(task.id, ownTask)),
    ),
  );

  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);

  const update = (taskId: string) =>
    call(AGENT_TOOL.UPDATE_TASK, { taskId, priority: TASK_PRIORITY.HIGH });

  const priorityOf = async (taskId: string) =>
    Option.getOrThrow(
      await database.run(Effect.flatMap(memberDb(alice), (db) => readTask(db, taskId))),
    ).task.priority;

  const unseen = await update(randomUUID());
  expect(unseen).toEqual({
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: UPDATE_TASK_REFUSAL.NO_TASK,
  });

  for (const { taskId } of [theirs, starters]) {
    expect(await update(taskId)).toEqual(unseen);
    expect(await priorityOf(taskId)).toBe(TASK_PRIORITY.NONE);
  }

  for (const taskId of [tasks.billing, ownTask]) {
    expect((await update(taskId)).status).toBe(ACTION_RESULT_STATUS.ACCEPTED);
    expect(await priorityOf(taskId)).toBe(TASK_PRIORITY.HIGH);
  }
});

test("a Chief of Staff, whose transcript its owner alone reads, lists and reads an agent its owner started on their own GitHub token, which a shared Manager and a teammate's Chief of Staff never name", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const alice = agents.caller.userId;
  const hidden = await openTokenTask(alice, workspaceId, "acme/private");
  const noAgent = { status: ACTION_RESULT_STATUS.REJECTED, reason: AGENT_TOOL_REFUSAL.NO_AGENT };

  const callerOn = async (userId: string, managerRole?: ManagerRole) =>
    peerCaller(hostOf(), await managerOn(userId, workspaceId, managerRole), agentSessions.services);

  const chief = await callerOn(alice, MANAGER_ROLE.CHIEF_OF_STAFF);

  assert.ok(listedIds(await chief(AGENT_TOOL.LIST_AGENTS, {}), "agents").includes(hidden.agent.id));
  assert.equal(
    (await chief(AGENT_TOOL.READ_AGENT, { agentId: hidden.agent.id })).status,
    ACTION_RESULT_STATUS.ACCEPTED,
  );

  for (const blind of [
    await callerOn(alice),
    await callerOn(agents.teammates.userId, MANAGER_ROLE.CHIEF_OF_STAFF),
  ]) {
    assert.ok(
      !listedIds(await blind(AGENT_TOOL.LIST_AGENTS, {}), "agents").includes(hidden.agent.id),
    );
    assert.deepEqual(await blind(AGENT_TOOL.READ_AGENT, { agentId: hidden.agent.id }), noAgent);
  }
});

test("a member's Chief of Staff and its pages are never listed, read, stopped, archived, or changed by their shared Manager or their coding agent, and it reads itself", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const alice = agents.caller.userId;
  const noAgent = { status: ACTION_RESULT_STATUS.REJECTED, reason: AGENT_TOOL_REFUSAL.NO_AGENT };

  const chief = Option.getOrThrow(
    await database.run(
      createAgent(alice, {
        ...AGENT_CHOICE,
        payer: AGENT_PAYER.API_KEY,
        idempotencyKey: randomUUID(),
        taskId: null,
        workspaceId,
        descriptionSnapshot: null,
        prompt: null,
        runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        kind: AGENT_KIND.MANAGER,
        managerRole: MANAGER_ROLE.CHIEF_OF_STAFF,
      }),
    ),
  ).agent;

  const agentId = chief.id;

  const page = Option.getOrThrow(
    await database.run(
      writePage(
        alice,
        agentPageOwner(agentId),
        { title: "Offer letter", html: "<h1>One</h1>" },
        { kind: PAGE_SHOWER.AGENT, agentId },
      ),
    ),
  );

  for (const deputy of [
    await peerCaller(hostOf(), agents.caller, agentSessions.services),
    await peerCaller(hostOf(), await managerOn(alice, workspaceId), agentSessions.services),
  ]) {
    expect(listedIds(await deputy(AGENT_TOOL.LIST_AGENTS, {}), "agents")).not.toContain(agentId);
    expect(await deputy(AGENT_TOOL.READ_AGENT, { agentId })).toEqual(noAgent);
    expect(await deputy(AGENT_TOOL.READ_AGENT_CHANGES, { agentId })).toEqual(noAgent);
    expect(await deputy(AGENT_TOOL.STOP_AGENT, { agentId })).toEqual(noAgent);
    expect(await deputy(AGENT_TOOL.ARCHIVE_AGENT, { agentId, reason: "Superseded." })).toEqual(
      noAgent,
    );
    expect(await deputy(AGENT_TOOL.UPDATE_AGENT, { agentId, pinned: true })).toEqual(noAgent);
    expect(await deputy(AGENT_TOOL.READ_PAGE, { pageId: page.id, version: "newest" })).toEqual({
      status: ACTION_RESULT_STATUS.REJECTED,
      reason: READ_PAGE_REFUSAL.NO_PAGE,
    });
  }

  const own = { userId: alice, conversationId: chief.conversationId };
  const session = sessionId();
  expect(await database.run(claimRuntimeSession(own, session, new Date(NOW)))).toBe(true);
  const itself = await peerCaller(hostOf(), { ...own, sessionId: session }, agentSessions.services);

  expect((await itself(AGENT_TOOL.READ_AGENT, { agentId })).status).toBe(
    ACTION_RESULT_STATUS.ACCEPTED,
  );
  expect((await itself(AGENT_TOOL.READ_PAGE, { pageId: page.id, version: "newest" })).status).toBe(
    ACTION_RESULT_STATUS.ACCEPTED,
  );
});

test("a private Manager's tasks, agents, and automations are never named to its member's shared Manager or coding agent, while an agent on a private task reads that task and the others on it", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const alice = agents.caller.userId;
  const manager = await database.run(openPrivateManager(alice, workspaceId));
  const raise = await database.run(openPrivateTask(alice, workspaceId, manager.id, "Raise"));
  const inside = await agentOn(alice, raise.id);
  const beside = await agentOn(alice, raise.id);

  const sweep = Option.getOrThrow(
    await database.run(
      Effect.flatMap(memberDb(alice), (db) =>
        createAutomation(db, {
          organizationId: workspaceId,
          repositories: [],
          name: "Runway sweep",
          trigger: {
            kind: AUTOMATION_TRIGGER.SCHEDULE,
            cron: "0 9 * * 1",
            timezone: "Europe/London",
          },
          action: { kind: AUTOMATION_ACTION.AGENT, prompt: "Check the runway." },
          guards: AUTOMATION_DEFAULT_GUARDS,
          nextRunAt: null,
          webhookSecretHash: null,
          target: { kind: AUTOMATION_TARGET.SAME_AGENT, agentId: manager.id },
        }),
      ),
    ),
  );

  const rejected = (reason: string) => ({ status: ACTION_RESULT_STATUS.REJECTED, reason });

  for (const deputy of [
    await peerCaller(hostOf(), agents.caller, agentSessions.services),
    await peerCaller(hostOf(), await managerOn(alice, workspaceId), agentSessions.services),
  ]) {
    const listed = listedIds(await deputy(AGENT_TOOL.LIST_AGENTS, {}), "agents");
    expect(listed).not.toContain(manager.id);
    expect(listed).not.toContain(inside.id);
    expect(listedIds(await deputy(AGENT_TOOL.LIST_TASKS, {}), "tasks")).not.toContain(raise.id);
    expect(await deputy(AGENT_TOOL.LIST_AUTOMATIONS, {})).toEqual({
      status: ACTION_RESULT_STATUS.ACCEPTED,
      automations: [],
    });

    for (const agentId of [manager.id, inside.id]) {
      expect(await deputy(AGENT_TOOL.READ_AGENT, { agentId })).toEqual(
        rejected(AGENT_TOOL_REFUSAL.NO_AGENT),
      );
    }

    expect(await deputy(AGENT_TOOL.READ_TASK, { taskId: raise.id })).toEqual(
      rejected(READ_TASK_REFUSAL.NO_TASK),
    );
    expect(await deputy(AGENT_TOOL.LIST_AUTOMATIONS, { automationId: sweep.id })).toEqual(
      rejected(AUTOMATION_TOOL_REFUSAL.NO_AUTOMATION),
    );
  }

  const insider = await peerCaller(hostOf(), inside, agentSessions.services);

  expect((await insider(AGENT_TOOL.READ_TASK, { taskId: raise.id })).status).toBe(
    ACTION_RESULT_STATUS.ACCEPTED,
  );
  expect((await insider(AGENT_TOOL.READ_AGENT, { agentId: beside.id })).status).toBe(
    ACTION_RESULT_STATUS.ACCEPTED,
  );
});

async function openSides() {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const alice = agents.caller.userId;
  const manager = await database.run(openPrivateManager(alice, workspaceId));
  const raise = await database.run(openPrivateTask(alice, workspaceId, manager.id, "Raise"));
  const inside = await agentOn(alice, raise.id);
  const caller = (agent: CallingAgent) => peerCaller(hostOf(), agent, agentSessions.services);

  return { workspaceId, tasks, agents, agentSessions, alice, manager, raise, inside, caller };
}

const idOfAgent = async ({ userId, conversationId }: CallingAgent) =>
  Option.getOrThrow(await database.run(readAgentOfConversation(userId, conversationId))).id;

const showOn = (userId: string, taskId: string, agentId: string) =>
  Effect.map(
    writePage(
      userId,
      taskPageOwner(taskId),
      { title: "Plan", html: "<h1>Plan</h1>" },
      { kind: PAGE_SHOWER.AGENT, agentId },
    ),
    Option.getOrThrow,
  );

test("an agent on a private Manager's side reads the public side and writes none of it, while a public agent finds nothing of the private side to write", async () => {
  const { tasks, agents, alice, manager, raise, inside, caller } = await openSides();
  const openPage = await database.run(showOn(alice, tasks.invitations, agents.caller.id));
  const privatePage = await database.run(showOn(alice, raise.id, inside.id));

  const htmlSandbox: InboxSandboxDoor = () =>
    Promise.resolve({
      checkout: "/work",
      readFile: () => Promise.resolve(new Response("<h1>Taken</h1>").body),
    });

  const writesTo = async (
    call: Awaited<ReturnType<typeof caller>>,
    at: { readonly taskId: string; readonly agentId: string; readonly pageId: string },
  ) => {
    const { taskId, agentId, pageId } = at;

    const start = {
      ...CHOSEN,
      runsOn: IN_THE_CLOUD,
      prompt: "Go.",
    };

    const answers = {
      start: await call(AGENT_TOOL.START_AGENT, { ...start, taskId }, randomUUID()),
      update: await call(AGENT_TOOL.UPDATE_TASK, { taskId, name: "Taken" }),
      describe: await call(AGENT_TOOL.EDIT_DESCRIPTION, {
        taskId,
        notes: [{ kind: "add", section: "Notes", text: "Taken" }],
      }),
      reply: await call(AGENT_TOOL.REPLY_TO_COMMENT, {
        taskId,
        thread: randomUUID(),
        words: "Taken",
      }),
      page: await call(
        AGENT_TOOL.SHOW_PAGE,
        { page: pageId, title: "Taken", path: "taken.html" },
        "call-1",
        htmlSandbox,
      ),
      message: await call(AGENT_TOOL.MESSAGE_AGENT, { agentId, text: NOTE }),
      stop: await call(AGENT_TOOL.STOP_AGENT, { agentId }),
      archive: await call(AGENT_TOOL.ARCHIVE_AGENT, { agentId, reason: "Taken." }),
      retitle: await call(AGENT_TOOL.UPDATE_AGENT, { agentId, title: "Taken" }),
    };

    return Object.fromEntries(
      Object.entries(answers).map(([name, answer]) => [name, answer.reason ?? answer.status]),
    );
  };

  const insider = await caller(inside);

  expect((await insider(AGENT_TOOL.READ_TASK, { taskId: tasks.invitations })).status).toBe(
    ACTION_RESULT_STATUS.ACCEPTED,
  );
  expect((await insider(AGENT_TOOL.READ_AGENT, { agentId: agents.caller.id })).status).toBe(
    ACTION_RESULT_STATUS.ACCEPTED,
  );

  await database.run(openRunningTurn(inside, []));

  expect(
    await writesTo(insider, {
      taskId: tasks.invitations,
      agentId: agents.caller.id,
      pageId: openPage.id,
    }),
  ).toEqual({
    start: PUBLIC_READ_ONLY,
    update: PUBLIC_READ_ONLY,
    describe: PUBLIC_READ_ONLY,
    reply: PUBLIC_READ_ONLY,
    page: PUBLIC_READ_ONLY,
    message: PUBLIC_READ_ONLY,
    stop: PUBLIC_READ_ONLY,
    archive: PUBLIC_READ_ONLY,
    retitle: PUBLIC_READ_ONLY,
  });

  await database.run(openRunningTurn(agents.caller, []));

  for (const agentId of [inside.id, manager.id]) {
    expect(
      await writesTo(await caller(agents.caller), {
        taskId: raise.id,
        agentId,
        pageId: privatePage.id,
      }),
    ).toEqual({
      start: START_AGENT_REFUSAL.NO_SUCH_TASK,
      update: UPDATE_TASK_REFUSAL.NO_TASK,
      describe: DESCRIPTION_EDIT_REFUSAL.NO_TASK,
      reply: COMMENT_TOOL_REFUSAL.NO_TASK,
      page: SHOW_PAGE_REFUSAL.NO_PAGE,
      message: MESSAGE_AGENT_REFUSAL.NO_AGENT,
      stop: AGENT_TOOL_REFUSAL.NO_AGENT,
      archive: AGENT_TOOL_REFUSAL.NO_AGENT,
      retitle: AGENT_TOOL_REFUSAL.NO_AGENT,
    });
  }
});

test("list_tasks answers a private parent task, or one of another workspace, as one that does not exist, and lists a sub-task of it the caller can open as top-level", async () => {
  const { workspaceId, tasks, agents, alice, raise, inside, caller } = await openSides();

  const publicChild = await database.run(
    createTask(alice, { organizationId: workspaceId, name: "Public child" }),
  );

  await database.run(
    Effect.flatMap(Database, (db) =>
      db.update(task).set({ parentTaskId: raise.id }).where(eq(task.id, publicChild.id)),
    ),
  );

  const insider = await caller(inside);
  const outsider = await caller(agents.caller);
  const teammate = await caller(agents.teammates);
  const read = await insider(AGENT_TOOL.READ_TASK, { taskId: raise.id });
  assert.ok(isRecord(read.task) && isWireString(read.task.key), JSON.stringify(read));
  const [prefix] = read.task.key.split("-");

  expect(
    listedIds(await insider(AGENT_TOOL.LIST_TASKS, { parentTaskId: raise.id }), "tasks"),
  ).toEqual([publicChild.id]);

  for (const call of [outsider, teammate]) {
    const missing = await call(AGENT_TOOL.LIST_TASKS, { parentTaskId: randomUUID() });
    expect(missing).toEqual({
      status: ACTION_RESULT_STATUS.REJECTED,
      reason:
        "Not run: no task of your workspace has the id or key parentTaskId names; list_tasks names them.",
    });

    for (const parentTaskId of [raise.id, read.task.key, `${prefix}-99999`, tasks.elsewhere]) {
      expect(await call(AGENT_TOOL.LIST_TASKS, { parentTaskId })).toEqual(missing);
    }

    const top = listedIds(await call(AGENT_TOOL.LIST_TASKS, { parentTaskId: "none" }), "tasks");
    expect(top).toContain(publicChild.id);
    expect(top).not.toContain(raise.id);
  }
});

test("what an agent on a private task makes stays under its private Manager, and a public agent makes nothing there", async () => {
  const { workspaceId, tasks, agents, alice, manager, raise, inside, caller } = await openSides();
  const insider = await caller(inside);

  const make = (
    call: typeof insider,
    input: Readonly<Record<string, WireBoundaryInput>>,
    callId = randomUUID(),
  ) =>
    call(AGENT_TOOL.CREATE_TASK, { name: "Data room", status: TASK_STATUS.TODO, ...input }, callId);

  const made = await make(insider, {});
  const madeId = isRecord(made.task) ? String(made.task.id) : assert.fail(JSON.stringify(made));
  const stored = await database.run(Effect.flatMap(memberDb(alice), (db) => readTask(db, madeId)));
  expect(Option.getOrThrow(stored).privateManagerId).toBe(manager.id);

  const rejected = (reason: string) => ({ status: ACTION_RESULT_STATUS.REJECTED, reason });

  const shared = await managerOn(alice, workspaceId);
  const sharedId = await idOfAgent(shared);

  expect(await make(insider, { manager: sharedId })).toEqual(
    rejected(CREATE_TASK_REFUSAL.PRIVATE_MANAGER),
  );
  expect(await make(insider, { parentTaskId: tasks.invitations })).toEqual(
    rejected(PUBLIC_READ_ONLY),
  );

  const outsider = await caller(agents.caller);
  expect(await make(outsider, { manager: manager.id })).toEqual(
    rejected(CREATE_TASK_REFUSAL.NOT_MANAGER),
  );
  expect(await make(outsider, { parentTaskId: raise.id })).toEqual(
    rejected(CREATE_TASK_REFUSAL.NO_PARENT),
  );

  const schedule = {
    name: "Runway sweep",
    prompt: "Check the runway.",
    trigger: { kind: "schedule", cron: "0 9 * * 1", timezone: "Europe/London" },
    model: OPUS,
    effort: "low",
    scope: "workspace",
    repositories: [],
    archiveSuccessful: true,
    runsOn: IN_THE_CLOUD,
  };

  const saved = await insider(AGENT_TOOL.SAVE_AUTOMATION, schedule);

  const automation = isRecord(saved.automation)
    ? saved.automation
    : assert.fail(JSON.stringify(saved));

  const automationId = String(automation.id);

  const bob = agents.teammates.userId;
  expect(
    Option.isSome(
      await database.run(Effect.flatMap(memberDb(alice), (db) => readAutomation(db, automationId))),
    ),
  ).toBe(true);
  expect(
    Option.isNone(
      await database.run(Effect.flatMap(memberDb(bob), (db) => readAutomation(db, automationId))),
    ),
  ).toBe(true);

  expect(await outsider(AGENT_TOOL.DELETE_AUTOMATION, { automationId })).toEqual(
    rejected(AUTOMATION_TOOL_REFUSAL.NO_AUTOMATION),
  );
  expect(
    await insider(
      AGENT_TOOL.SAVE_AUTOMATION,
      { ...schedule, agentId: agents.caller.id },
      randomUUID(),
    ),
  ).toEqual(rejected(PUBLIC_READ_ONLY));

  const open = await outsider(AGENT_TOOL.SAVE_AUTOMATION, schedule, randomUUID());

  const openId = isRecord(open.automation)
    ? String(open.automation.id)
    : assert.fail(JSON.stringify(open));

  for (const tool of [AGENT_TOOL.DELETE_AUTOMATION, AGENT_TOOL.RUN_AUTOMATION]) {
    expect(await insider(tool, { automationId: openId })).toEqual(rejected(PUBLIC_READ_ONLY));
  }

  await insider(AGENT_TOOL.SAVE_MEMORY, { text: "The lead is Zed.", replaces: NEW_MEMORY.NEW });
  expect(
    await database.run(
      Effect.flatMap(memberDb(agents.caller.userId), (db) =>
        listMemories(db, workspaceId, WORKSPACE_MEMORIES),
      ),
    ),
  ).toEqual([]);
  const recalled = await insider(AGENT_TOOL.SEARCH_MEMORY, { query: "lead" });
  expect(JSON.stringify(recalled)).toContain("The lead is Zed.");
});

test("a Chief of Staff makes a private Manager for its member and those it names, listed and read as private, while a shared or private Manager makes none, and privateTo, the input's old name, limits access just the same", async () => {
  const { workspaceId, agents, alice, manager, caller } = await openSides();
  const bob = agents.teammates.userId;
  const outsider = await database.createUser();
  const chief = await caller(await managerOn(alice, workspaceId, MANAGER_ROLE.CHIEF_OF_STAFF));
  const shared = await managerOn(alice, workspaceId);
  const sharedId = await idOfAgent(shared);
  const asked = { name: "Fundraise", model: OPUS, effort: "low" };

  const make = async (
    call: typeof chief,
    input: Readonly<Record<string, WireBoundaryInput>>,
  ): Promise<WireRecord> => call(AGENT_TOOL.CREATE_MANAGER, { ...asked, ...input }, randomUUID());

  const membersOf = async (input: Readonly<Record<string, WireBoundaryInput>>) => {
    const made = await make(chief, input);
    const id = isRecord(made.agent) ? String(made.agent.id) : assert.fail(JSON.stringify(made));
    const read = await chief(AGENT_TOOL.READ_AGENT, { agentId: id });
    const members = await database.run(listManagerMembers(id));

    return {
      isPrivate: isRecord(read.agent) ? read.agent.isPrivate : undefined,
      members: members.map(({ userId }) => userId).sort(),
    };
  };

  const both = { isPrivate: true, members: [alice, bob].sort() };
  const mention = `[@Bob](https://vespin.dev/acme/person/${bob})`;

  for (const input of ["sharedWith", "privateTo"]) {
    expect(await membersOf({ [input]: [] })).toEqual({ isPrivate: true, members: [alice] });
    expect(await membersOf({ [input]: [mention, alice] })).toEqual(both);
    expect(await membersOf({ [input]: [bob, mention] })).toEqual(both);
  }

  expect(await membersOf({})).toEqual({ isPrivate: false, members: [] });

  const listed = await chief(AGENT_TOOL.LIST_AGENTS, { manager: true });
  const rows = isWireArray(listed.agents) ? listed.agents.filter(isRecord) : [];
  const privacy = new Map(rows.map(({ id, isPrivate }) => [id, isPrivate]));
  expect([privacy.get(manager.id), privacy.get(sharedId)]).toEqual([true, false]);

  const refused = async (call: typeof chief, input: Readonly<Record<string, WireBoundaryInput>>) =>
    (await make(call, input)).reason;

  expect(await refused(chief, { sharedWith: [outsider] })).toBe(
    CREATE_MANAGER_REFUSAL.NOT_IN_WORKSPACE,
  );
  expect(await refused(chief, { sharedWith: [bob], privateTo: [] })).toContain(
    "takes no `privateTo`",
  );

  const deputy = await caller(shared);

  for (const input of [
    { sharedWith: [] },
    { sharedWith: [bob] },
    { sharedWith: [bob], propose: true },
    { privateTo: [] },
    { privateTo: [bob], propose: true },
  ]) {
    expect(await refused(deputy, input)).toBe(CREATE_MANAGER_REFUSAL.SHARED_CALLER);
  }

  const session = sessionId();
  const own = { userId: alice, conversationId: manager.conversationId };
  expect(await database.run(claimRuntimeSession(own, session, new Date(NOW)))).toBe(true);
  const insider = await caller({ ...own, sessionId: session });

  for (const input of [{}, { sharedWith: [] }]) {
    expect((await make(insider, input)).status).toBe(ACTION_RESULT_STATUS.REJECTED);
  }
});

test("create_manager runs in the cloud unless runsOn names a device of the member's own, by name or id, and refuses one unknown, a teammate's, or away", async () => {
  const { workspaceId, agents, alice, caller } = await openSides();
  const chief = await caller(await managerOn(alice, workspaceId, MANAGER_ROLE.CHIEF_OF_STAFF));
  const [studio, attic, garage] = [randomUUID(), randomUUID(), randomUUID()];

  await database.run(
    Effect.gen(function* () {
      for (const [userId, id, name] of [
        [alice, studio, "Studio"],
        [alice, attic, "Attic"],
        [agents.teammates.userId, garage, "Garage"],
      ] as const) {
        yield* registerDevice(userId, {
          id,
          name,
          ...DEVICE_LAYOUT,
          capabilities: [DEVICE_CAPABILITY.GITHUB_SIGN_IN],
        });
      }

      const db = yield* Database;
      yield* db
        .update(device)
        .set({ lastSeenAt: new Date(Date.now() - 86_400_000) })
        .where(eq(device.id, attic));
    }),
  );

  const make = (place: { readonly runsOn?: WireRecord }) =>
    chief(
      AGENT_TOOL.CREATE_MANAGER,
      { name: "Releases", model: OPUS, effort: "low", ...place },
      randomUUID(),
    );

  const placeOf = async (place: { readonly runsOn?: WireRecord }) => {
    const made = await storedStart(alice, await make(place));

    return [made.kind, made.machine, made.deviceId];
  };

  const onDevice = (deviceId: string) => ({ runsOn: { machine: AGENT_MACHINE.DEVICE, deviceId } });
  const named = (name: string) => ({ runsOn: { machine: AGENT_MACHINE.DEVICE, device: name } });
  const inCloud = [AGENT_KIND.MANAGER, AGENT_MACHINE.VERCEL, null];
  const onStudio = [AGENT_KIND.MANAGER, AGENT_MACHINE.DEVICE, studio];

  expect(await placeOf({})).toEqual(inCloud);
  expect(await placeOf({ runsOn: { machine: AGENT_MACHINE.VERCEL } })).toEqual(inCloud);
  expect(await placeOf(onDevice(studio))).toEqual(onStudio);
  expect(await placeOf(named("studio"))).toEqual(onStudio);

  for (const place of [onDevice(randomUUID()), onDevice(garage), named("test's garage")]) {
    expect(await make(place)).toEqual({
      status: ACTION_RESULT_STATUS.REJECTED,
      reason: CREATE_MANAGER_REFUSAL.NOT_OWN_DEVICE,
    });
  }

  expect((await make(named("Basement"))).reason).toContain('is named "Basement"');
  expect((await make(onDevice(attic))).reason).toContain("is offline");
});

test("a Chief of Staff hands work to its member's private and shared Managers alike, and a private agent answers its own member's Chief of Staff but never a teammate's", async () => {
  const { workspaceId, agents, alice, inside, raise, caller } = await openSides();
  const chief = await managerOn(alice, workspaceId, MANAGER_ROLE.CHIEF_OF_STAFF);

  const theirs = await managerOn(agents.teammates.userId, workspaceId, MANAGER_ROLE.CHIEF_OF_STAFF);

  const deputy = await caller(chief);
  expect((await deputy(AGENT_TOOL.READ_TASK, { taskId: raise.id })).status).toBe(
    ACTION_RESULT_STATUS.ACCEPTED,
  );

  for (const agentId of [inside.id, agents.caller.id]) {
    const sent = await deputy(AGENT_TOOL.MESSAGE_AGENT, { agentId, text: NOTE }, randomUUID());
    expect(sent.status, JSON.stringify(sent)).toBe(ACTION_RESULT_STATUS.ACCEPTED);
  }

  const insider = await caller(inside);

  const answered = await insider(AGENT_TOOL.MESSAGE_AGENT, {
    agentId: await idOfAgent(chief),
    text: NOTE,
  });

  expect(answered.status, JSON.stringify(answered)).toBe(ACTION_RESULT_STATUS.ACCEPTED);

  const away = { agentId: await idOfAgent(theirs), text: NOTE };

  expect(await insider(AGENT_TOOL.MESSAGE_AGENT, away, randomUUID())).toEqual({
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: MESSAGE_AGENT_REFUSAL.NO_AGENT,
  });
});

test.each([
  { name: "leaving agentId out", named: false },
  { name: "naming its own agentId", named: true },
])(
  "a Chief of Staff $name renames itself through update_agent and stays one, but never a teammate's",
  async ({ named }) => {
    const { workspaceId, agents, alice, caller } = await openSides();
    const chief = await managerOn(alice, workspaceId, MANAGER_ROLE.CHIEF_OF_STAFF);
    const { userId } = agents.teammates;
    const theirs = await managerOn(userId, workspaceId, MANAGER_ROLE.CHIEF_OF_STAFF);
    const deputy = await caller(chief);
    const agentId = await idOfAgent(chief);

    const renamed = await deputy(AGENT_TOOL.UPDATE_AGENT, {
      ...(named ? { agentId } : undefined),
      title: "Friday",
    });

    expect(renamed.status, JSON.stringify(renamed)).toBe(ACTION_RESULT_STATUS.ACCEPTED);

    const after = Option.getOrThrow(await database.run(readAgent(alice, agentId)));
    expect([after.title, after.managerRole]).toEqual(["Friday", MANAGER_ROLE.CHIEF_OF_STAFF]);

    expect(
      await deputy(AGENT_TOOL.UPDATE_AGENT, { agentId: await idOfAgent(theirs), title: "Taken" }),
    ).toEqual({ status: ACTION_RESULT_STATUS.REJECTED, reason: AGENT_TOOL_REFUSAL.NO_AGENT });
  },
);

test.each([
  { name: "leaving agentId out", named: false },
  { name: "naming its own agentId", named: true },
])(
  "an agent $name changes its own title, pin, and servers through update_agent, a Manager its personal name, face, and instructions too, which a coding agent is refused",
  async ({ named }) => {
    const { workspaceId, agents, alice, caller } = await openSides();
    const manager = await managerOn(alice, workspaceId);
    const face = { character: MANAGER_FACE_CHARACTER.CAT, color: MANAGER_FACE_COLOR.TEAL };
    const settings = { title: "Emails", pinned: true, disabledServers: ["notion"] };
    const managed = { personalName: "Ada", face, instructions: "Keep replies short." };

    const updatesItself = async (
      self: CallingAgent,
      changes: Readonly<Record<string, WireBoundaryInput>>,
    ) => {
      const agentId = await idOfAgent(self);
      const call = await caller(self);

      const answer = await call(AGENT_TOOL.UPDATE_AGENT, {
        ...(named ? { agentId } : undefined),
        ...changes,
      });

      return { answer, after: Option.getOrThrow(await database.run(readAgent(alice, agentId))) };
    };

    const coder = await updatesItself(agents.caller, settings);
    expect(coder.answer).toMatchObject({
      status: ACTION_RESULT_STATUS.ACCEPTED,
      agent: { id: agents.caller.id, ...settings },
    });
    expect(coder.after).toMatchObject({ title: "Emails", disabledServers: ["notion"] });

    const refused = await updatesItself(agents.caller, { ...managed, title: "Not this" });
    expect(refused.answer).toEqual({
      status: ACTION_RESULT_STATUS.REJECTED,
      reason: UPDATE_AGENT_REFUSAL.NOT_A_MANAGER,
    });
    expect(refused.after.title).toBe("Emails");

    const unnamed = await updatesItself(agents.caller, { personalName: "Ada" });
    expect(unnamed.answer.reason).toBe(UPDATE_AGENT_REFUSAL.NOT_A_MANAGER);

    const lead = await updatesItself(manager, { ...settings, ...managed });
    expect(lead.answer).toMatchObject({
      status: ACTION_RESULT_STATUS.ACCEPTED,
      agent: { ...settings, ...managed },
    });
    expect(lead.after).toMatchObject({ title: "Emails", disabledServers: ["notion"], ...managed });

    for (const cleared of [null, "", "  "]) {
      await updatesItself(manager, { personalName: "Ada" });
      const { answer, after } = await updatesItself(manager, { personalName: cleared });
      expect(answer).toMatchObject({
        status: ACTION_RESULT_STATUS.ACCEPTED,
        agent: { title: "Emails", personalName: null },
      });
      expect(after).toMatchObject({ title: "Emails", personalName: null });
    }
  },
);

test("list_tasks counts each task's open pull requests once and its agents at work, leaving out paused and archived agents and those the caller cannot open", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const alice = agents.caller.userId;
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const hidden = await agentOn(alice, tasks.billing);
  const paused = await agentOn(alice, tasks.invitations);

  const publish = (agent: StartedAgent, number: number, state: PullRequestState) =>
    Effect.flatMap(memberDb(agent.userId), (db) =>
      recordAgentPullRequests(db, agent.id, [
        {
          repository: RELAY_FULL_NAME,
          headBranch: `agent/${number}`,
          pullRequest: {
            number,
            title: "Expire teammate invitations",
            url: `https://github.com/${RELAY_FULL_NAME}/pull/${number}`,
            state,
            checks: CHECK_SUMMARY.PASSING,
            additions: 12,
            deletions: 3,
            changedFiles: 2,
          },
          failedChecks: [],
        },
      ]),
    );

  await turnOn(agents.caller, false);
  await turnOn(agents.archived, false);
  await turnOn(agents.teammates, true);
  await turnOn(hidden, false);
  const pausedTurn = await turnOn(paused, false);
  await database.run(
    Effect.gen(function* () {
      yield* publish(agents.caller, 41, PULL_REQUEST_STATE.OPEN);
      yield* publish(paused, 41, PULL_REQUEST_STATE.OPEN);
      yield* publish(agents.caller, 42, PULL_REQUEST_STATE.MERGED);
      yield* publish(agents.archived, 43, PULL_REQUEST_STATE.DRAFT);
      yield* publish(hidden, 44, PULL_REQUEST_STATE.OPEN);
      const db = yield* Database;
      yield* db
        .update(turns)
        .set({ status: TURN_STATUS.PAUSED, waitsUntil: new Date(NOW) })
        .where(eq(turns.id, pausedTurn));
      yield* db
        .update(agentTable)
        .set({ githubAccess: GITHUB_ACCESS.TOKEN, repository: "acme/private" })
        .where(eq(agentTable.id, hidden.id));
    }),
  );

  const listed = await call(AGENT_TOOL.LIST_TASKS, {});
  assert.ok(isWireArray(listed.tasks), JSON.stringify(listed));
  expect(listed.tasks).toHaveLength(2);
  expect(listed.tasks).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: tasks.invitations, openPrCount: 2, activeAgentCount: 1 }),
      expect.objectContaining({ id: tasks.billing, openPrCount: 0, activeAgentCount: 0 }),
    ]),
  );

  const own = await database.run(
    Effect.flatMap(memberDb(alice), (db) => readTaskCounts(db, [tasks.billing])),
  );

  expect(own.get(tasks.billing)).toEqual({ openPrCount: 1, activeAgentCount: 1 });
});

test("list_tasks, read_task, read_page, and update_task's blocks never name a task its starter reached on their own GitHub token to an agent whose transcript every teammate reads, nor the agent on it that showed a page elsewhere, while an agent on it reads it and its repository's other tasks", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const alice = agents.caller.userId;
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const hidden = await openTokenTask(alice, workspaceId, "acme/private");
  const elsewhere = await openTokenTask(alice, workspaceId, "acme/elsewhere");

  const shown = Option.getOrThrow(
    await database.run(
      writePage(
        alice,
        taskPageOwner(hidden.taskId),
        { title: "Terms", html: "<p>Offer</p>" },
        { kind: PAGE_SHOWER.AGENT, agentId: hidden.agent.id },
      ),
    ),
  );

  const listed = listedIds(await call(AGENT_TOOL.LIST_TASKS, {}), "tasks");
  assert.ok(listed.includes(tasks.invitations), JSON.stringify(listed));
  assert.ok(!listed.includes(hidden.taskId) && !listed.includes(elsewhere.taskId));
  assert.deepEqual(await call(AGENT_TOOL.READ_TASK, { taskId: hidden.taskId }), {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: READ_TASK_REFUSAL.NO_TASK,
  });
  assert.deepEqual(await call(AGENT_TOOL.READ_PAGE, { pageId: shown.id, version: "newest" }), {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: READ_PAGE_REFUSAL.NO_PAGE,
  });

  const blocked = await call(AGENT_TOOL.UPDATE_TASK, {
    taskId: tasks.invitations,
    blockedBy: { add: [hidden.taskId, tasks.billing] },
  });

  assert.ok(isRecord(blocked.task), JSON.stringify(blocked));
  assert.deepEqual(listedIds(blocked.task, "blockedBy"), [tasks.billing]);
  const read = await call(AGENT_TOOL.READ_TASK, { taskId: tasks.invitations });
  assert.ok(isRecord(read.task), JSON.stringify(read));
  assert.deepEqual(listedIds(read.task, "blockedBy"), [tasks.billing]);

  const abroad = Option.getOrThrow(
    await database.run(
      writePage(
        alice,
        taskPageOwner(tasks.invitations),
        { title: "Invites", html: "<p>Invite</p>" },
        { kind: PAGE_SHOWER.AGENT, agentId: hidden.agent.id },
      ),
    ),
  );

  const pagesRead = await call(AGENT_TOOL.READ_TASK, { taskId: tasks.invitations });
  expect(pagesRead.pages).toEqual([
    { id: abroad.id, title: "Invites", newestVersion: 1, shownBy: null },
  ]);

  const sibling = await openTokenTask(alice, workspaceId, "acme/private");
  const inside = await peerCaller(hostOf(), hidden.agent, agentSessions.services);
  const insideListed = listedIds(await inside(AGENT_TOOL.LIST_TASKS, {}), "tasks");

  assert.ok(insideListed.includes(hidden.taskId) && insideListed.includes(sibling.taskId));
  assert.ok(!insideListed.includes(elsewhere.taskId));
  const insideRead = await inside(AGENT_TOOL.READ_TASK, { taskId: hidden.taskId });
  assert.equal(insideRead.status, ACTION_RESULT_STATUS.ACCEPTED);
  expect(insideRead.pages).toMatchObject([{ id: shown.id, shownBy: { agentId: hidden.agent.id } }]);
});

test("read_agent returns a Manager's resolved standing instructions only when includeInstructions is true, and omits them for coding agents", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const owner = agents.teammates.userId;

  const makeManager = async (
    userId: string,
    overrides: {
      readonly instructions?: string;
      readonly managerTemplate?: "backend";
      readonly managerRole?: ManagerRole;
    },
  ) => {
    const started = Option.getOrThrow(
      await database.run(
        createAgent(userId, {
          ...AGENT_CHOICE,
          payer: AGENT_PAYER.API_KEY,
          idempotencyKey: randomUUID(),
          taskId: null,
          workspaceId,
          descriptionSnapshot: null,
          prompt: null,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
          kind: AGENT_KIND.MANAGER,
          ...overrides,
        }),
      ),
    );

    return started.agent;
  };

  const customInstructions = "Always check migrations before changing a table.";
  const customManager = await makeManager(owner, { instructions: customInstructions });
  const templateManager = await makeManager(owner, { managerTemplate: "backend" });

  const chief = await makeManager(agents.caller.userId, {
    managerRole: MANAGER_ROLE.CHIEF_OF_STAFF,
  });

  const blankManager = await makeManager(owner, {});

  const byTemplate = await call(AGENT_TOOL.LIST_AGENTS, { words: "integrations", manager: true });

  expect(listedIds(byTemplate, "agents")).toEqual([templateManager.id]);

  const byNullSplit = await call(AGENT_TOOL.LIST_AGENTS, {
    words: "data\u0000model",
    manager: true,
  });

  expect(listedIds(byNullSplit, "agents")).toEqual([templateManager.id]);

  const byNullOnly = await call(AGENT_TOOL.LIST_AGENTS, { words: "\u0000", manager: true });

  expect(listedIds(byNullOnly, "agents")).toEqual([]);

  const omitted = await call(AGENT_TOOL.READ_AGENT, { agentId: customManager.id });
  expect(omitted.status).toBe(ACTION_RESULT_STATUS.ACCEPTED);
  expect(isRecord(omitted.agent)).toBe(true);
  expect(isRecord(omitted.agent) && "instructions" in omitted.agent).toBe(false);

  const optedOut = await call(AGENT_TOOL.READ_AGENT, {
    agentId: customManager.id,
    includeInstructions: false,
  });

  expect(optedOut.status).toBe(ACTION_RESULT_STATUS.ACCEPTED);
  expect(isRecord(optedOut.agent) && "instructions" in optedOut.agent).toBe(false);

  const listed = await call(AGENT_TOOL.LIST_AGENTS, {});
  expect(listed.status).toBe(ACTION_RESULT_STATUS.ACCEPTED);
  const listedAgents = isWireArray(listed.agents) ? listed.agents : [];

  const listedCustom = listedAgents.find(
    (entry) => isRecord(entry) && entry.id === customManager.id,
  );

  expect(isRecord(listedCustom)).toBe(true);
  expect(isRecord(listedCustom) && "instructions" in listedCustom).toBe(false);

  const customRead = await call(AGENT_TOOL.READ_AGENT, {
    agentId: customManager.id,
    includeInstructions: true,
  });

  expect(customRead.status).toBe(ACTION_RESULT_STATUS.ACCEPTED);
  expect(isRecord(customRead.agent) ? customRead.agent.instructions : undefined).toBe(
    customInstructions,
  );

  const templateRead = await call(AGENT_TOOL.READ_AGENT, {
    agentId: templateManager.id,
    includeInstructions: true,
  });

  expect(templateRead.status).toBe(ACTION_RESULT_STATUS.ACCEPTED);
  expect(isRecord(templateRead.agent) ? templateRead.agent.instructions : undefined).toBe(
    MANAGER_TEMPLATE_DRAFT.backend.instructions,
  );

  const chiefOwn = { userId: agents.caller.userId, conversationId: chief.conversationId };
  const chiefSession = sessionId();
  expect(await database.run(claimRuntimeSession(chiefOwn, chiefSession, new Date(NOW)))).toBe(true);

  const asChief = await peerCaller(
    hostOf(),
    { ...chiefOwn, sessionId: chiefSession },
    agentSessions.services,
  );

  const chiefRead = await asChief(AGENT_TOOL.READ_AGENT, {
    agentId: chief.id,
    includeInstructions: true,
  });

  expect(chiefRead.status).toBe(ACTION_RESULT_STATUS.ACCEPTED);
  expect(isRecord(chiefRead.agent) ? chiefRead.agent.instructions : undefined).toBe(
    chiefOfStaffStarterInstructions("Test User"),
  );

  const blankRead = await call(AGENT_TOOL.READ_AGENT, {
    agentId: blankManager.id,
    includeInstructions: true,
  });

  expect(blankRead.status).toBe(ACTION_RESULT_STATUS.ACCEPTED);
  expect(isRecord(blankRead.agent) ? blankRead.agent.instructions : undefined).toBe("");

  const coderRead = await call(AGENT_TOOL.READ_AGENT, {
    agentId: agents.teammates.id,
    includeInstructions: true,
  });

  expect(coderRead.status).toBe(ACTION_RESULT_STATUS.ACCEPTED);
  expect(isRecord(coderRead.agent) && "instructions" in coderRead.agent).toBe(false);

  const standingCall = {
    caller: { kind: AGENT_CALLER.MEMBER, userId: owner, workspaceId, clientId: "test-client" },
  } as const;

  const standingServices = Layer.mergeAll(
    agentSessions.services,
    modelCatalogOf(CATALOG),
    memorySandbox().layer,
  );

  const standingOmitted = await database.run(
    runReadAgentStanding(standingCall, customManager.id).pipe(Effect.provide(standingServices)),
  );

  expect(standingOmitted.status).toBe(ACTION_RESULT_STATUS.ACCEPTED);
  expect(isRecord(standingOmitted.agent) && "instructions" in standingOmitted.agent).toBe(false);

  const standingIncluded = await database.run(
    runReadAgentStanding(standingCall, templateManager.id, true).pipe(
      Effect.provide(standingServices),
    ),
  );

  expect(standingIncluded.status).toBe(ACTION_RESULT_STATUS.ACCEPTED);
  expect(isRecord(standingIncluded.agent) ? standingIncluded.agent.instructions : undefined).toBe(
    MANAGER_TEMPLATE_DRAFT.backend.instructions,
  );
});

test("a request naming a project finds the Manager that owns it and its tasks, and a member may make a Manager as their own New Manager would", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const owner = agents.caller.userId;
  const agentSessions = await fakeCoderSessions(workspaceId);
  const chief = await managerOn(owner, workspaceId, MANAGER_ROLE.CHIEF_OF_STAFF);
  const call = await peerCaller(hostOf(), chief, agentSessions.services);
  const standing = await managerOn(owner, workspaceId);

  const standingId = Option.getOrThrow(
    await database.run(readAgentOfConversation(owner, standing.conversationId)),
  ).id;

  await database.run(fillAgentTitle(owner, standingId, "Lumerize Maker"));

  await database.run(
    Effect.flatMap(memberDb(owner), (db) =>
      updateManagerInstructionsCommitted(
        db,
        standingId,
        "# Builds and fixes the Lumerize app\n\nShip small PRs.",
      ),
    ),
  );

  const found = await call(AGENT_TOOL.LIST_AGENTS, { words: "lumerize", manager: true });

  expect(found.agents).toEqual([
    expect.objectContaining({
      id: standingId,
      title: "Lumerize Maker",
      owns: "Builds and fixes the Lumerize app",
    }),
  ]);

  const owned = await database.run(
    createTask(owner, {
      organizationId: workspaceId,
      name: "Lumerize onboarding",
      repository: RELAY_FULL_NAME,
      managerAgentId: standingId,
    }),
  );

  for (const narrowed of [
    { manager: standingId },
    { manager: ` ${standingId.toUpperCase()} ` },
    { nameContains: "LUMERIZE" },
  ]) {
    const tasks = await call(AGENT_TOOL.LIST_TASKS, narrowed);

    expect(tasks.tasks).toEqual([expect.objectContaining({ id: owned.id })]);
  }

  expect(await call(AGENT_TOOL.LIST_TASKS, { manager: "Lumerize Maker" })).toEqual({
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: AGENT_TOOL_REFUSAL.UNREADABLE_TASKS,
  });

  const lead = await managerOn(owner, workspaceId);

  const leadId = Option.getOrThrow(
    await database.run(readAgentOfConversation(owner, lead.conversationId)),
  ).id;

  await database.run(fillAgentTitle(owner, leadId, "Platform Lead"));
  await database.run(
    Effect.flatMap(memberDb(owner), (db) =>
      updateManagerInstructionsCommitted(db, leadId, "Owns the Orbit service."),
    ),
  );

  const byOwnership = await call(AGENT_TOOL.LIST_AGENTS, { words: "orbit", manager: true });

  expect(byOwnership.agents).toEqual([expect.objectContaining({ id: leadId })]);

  const memberMade = await database.run(
    Effect.gen(function* () {
      const agentSessionsAs = yield* sessionsRouter;

      return yield* runCreateManager(
        {
          caller: {
            kind: AGENT_CALLER.MEMBER,
            userId: owner,
            workspaceId,
            clientId: "test-client",
          },
          agentSessions: agentSessionsAs(owner),
          agentSessionsAs,
          writer: storeWriter({ tools: CODER_TOOL_SET }),
          clientKey: randomUUID(),
        },
        unparsedWire({ name: "Lumerize Fix", model: OPUS, effort: "low" }),
      );
    }).pipe(
      Effect.provide(
        Layer.mergeAll(agentSessions.services, modelCatalogOf(CATALOG), memorySandbox().layer),
      ),
    ),
  );

  expect(memberMade).toEqual(
    expect.objectContaining({
      status: ACTION_RESULT_STATUS.ACCEPTED,
      agent: expect.objectContaining({ title: "Lumerize Fix" }),
    }),
  );
});
