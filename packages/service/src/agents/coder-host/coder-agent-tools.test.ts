import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Database } from "@repo/database/core/query";
import {
  readAccountPreferences,
  writeAccountPreferences,
} from "@repo/database/models/account-store";
import { recordAgentPullRequests } from "@repo/database/models/agent-pull-requests";
import {
  agentTaskId,
  archiveAgent,
  createAgent,
  fillAgentTitle,
  readAgent,
} from "@repo/database/models/agent-store";
import {
  claimAutomationRun,
  createAutomation,
  deleteAutomation,
  readAutomation,
  recordAutomationRun,
} from "@repo/database/models/automation-store";
import { listRevisions } from "@repo/database/models/description-revisions";
import { deviceAgentLinesWaiting } from "@repo/database/models/device-agent-store";
import { registerDevice } from "@repo/database/models/device-store";
import { childConversationId } from "@repo/database/models/ids";
import { linkIntegrationInstallation } from "@repo/database/models/integration-installation-store";
import { listMemories } from "@repo/database/models/memory-store";
import {
  listProviderKeyRows,
  saveProviderKey,
  setProviderKeyFastAccess,
} from "@repo/database/models/provider-key-store";
import { claimRuntimeSession } from "@repo/database/models/recorded-session";
import { readReplyButton } from "@repo/database/models/reply-buttons";
import { readRunsOnPick } from "@repo/database/models/runs-on-pick";
import { listTaskFollowers } from "@repo/database/models/task-follower-store";
import { writePage } from "@repo/database/models/task-pages";
import { listTaskSections, writeTaskSections } from "@repo/database/models/task-section-store";
import {
  createTask,
  listTasks,
  readTask,
  readTaskHeader,
  saveDescriptionText,
  updateTask,
} from "@repo/database/models/task-store";
import { setWorkspaceExperiment } from "@repo/database/models/workspace-experiment-store";
import { type ConversationTarget, storeWriter } from "@repo/database/models/writer";
import { agentPin } from "@repo/database/schemas";
import { agentDelegationTable, agentTable } from "@repo/database/schemas/agent";
import { attachment } from "@repo/database/schemas/attachment";
import { device } from "@repo/database/schemas/device";
import { memory } from "@repo/database/schemas/memory";
import { conversations, messages, turns } from "@repo/database/schemas/storage";
import { task } from "@repo/database/schemas/task";
import {
  CONVERSATION_KIND,
  CONVERSATION_RUNTIME,
  MESSAGE_SENDER,
} from "@repo/database/storage-vocabulary";
import {
  DEVICE_LAYOUT,
  joinWorkspace,
  leaveWorkspace,
  openChiefOfStaff,
  openHostedStoreTestDatabase,
  openManagerAgent,
  openRunningTurn,
  openWorkspace,
  startTask,
} from "@repo/database/testing";
import { AGENT_PERMISSION_MODE } from "@repo/features/agent-approval-wire";
import { START_NOTE_HEADING } from "@repo/features/agent-replay";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import {
  AGENT_ARCHIVER,
  AGENT_BOUNDS,
  AGENT_FAILURE,
  AGENT_KIND,
  AGENT_MACHINE,
  AGENT_MESSAGE_LEAD,
  AGENT_PAYER,
  AGENT_RUNTIME,
  AGENT_STATUS,
  agentMessageReplyLine,
  CHECK_SUMMARY,
  CONTEXT_WINDOW,
  MANAGER_ROLE,
  PULL_REQUEST_STATE,
} from "@repo/features/agent-wire";
import {
  AUTOMATION_ACTION,
  AUTOMATION_DEFAULT_GUARDS,
  AUTOMATION_FIRING,
  AUTOMATION_TRIGGER,
} from "@repo/features/automation-wire";
import { DEVICE_AGENT_LINE_KIND, DEVICE_CAPABILITY } from "@repo/features/device-agent-wire";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { INBOX_ASK, INBOX_STATUS } from "@repo/features/inbox-wire";
import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "@repo/features/manager-face";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { PAGE_SHOWER, taskPageOwner } from "@repo/features/page-wire";
import {
  FAST_ACCESS,
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
} from "@repo/features/provider-key-wire";
import { REPLY_BUTTON_ACTION, readReplyButtonLink } from "@repo/features/reply-button-wire";
import { TASK_SECTION_WRITE } from "@repo/features/task-section-wire";
import {
  DESCRIPTION_ACTOR,
  TASK_BOUNDS,
  TASK_CREATE_RELATION_KIND,
  TASK_MODE,
  TASK_PRIORITY,
  TASK_STATUS,
} from "@repo/features/task-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { EXPERIMENT, type WorkspaceExperiment } from "@repo/settings";
import {
  MESSAGE_CHANNEL,
  type UnparsedWireValue,
  unparsedWire,
  type WireBoundaryInput,
} from "@repo/wire";
import { settleJsonSchemaGolden } from "@repo/wire/testing";
import { MockLanguageModelV4 } from "ai/test";
import { asc, desc, eq, sql } from "drizzle-orm";
import { Effect, Layer, Option, Predicate, Redacted } from "effect";
import { afterAll, test } from "vitest";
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
  TURN_FAILURE,
  TURN_ORIGIN,
  TURN_STATUS,
  TURN_TRIGGER,
  type WireRecord,
} from "../../core.js";
import {
  recordingProductAnalytics,
  SERVER_AGENT_STARTER,
  SERVER_AUTOMATION_CHANGE_ACTION,
  SERVER_AUTOMATION_SOURCE,
  SERVER_EVENT,
  SERVER_TURN_OUTCOME,
} from "../../events/server-events.js";
import { LINK_OUTCOME } from "../../github/github-installations.js";
import { postInboxThread, taskInboxItems } from "../../inbox/inbox-store.js";
import { PageLinks } from "../../pages/page-links.js";
import {
  ModelCatalog,
  ModelCatalogUnavailable,
  modelCatalogOf,
  type OfferedModel,
} from "../../providers/model-catalog.js";
import { REACT_SLACK_TOOL, READ_SLACK_TOOL } from "../../slack/slack-agent-tools.js";
import { SlackBot, slackBotOver } from "../../slack/slack-bot.js";
import { SEND_SLACK_MESSAGE_TOOL } from "../../slack/slack-message-tool.js";
import { keepPictureBytesOne } from "../../storage/attachment-keeps.js";
import { connectAgentApiKeys } from "../../testing/agent-credentials.js";
import { memoryBlobStore } from "../../testing/blob-store-fake.js";
import {
  connectWorkspaceGitHub,
  githubReaching,
  type InstallationFixture,
} from "../../testing/github-app-fake.js";
import {
  CONNECTOR_ASKED_NOTHING,
  integrationConnectOf,
} from "../../testing/integration-connect.js";
import { LOCAL_AGENT_ENVIRONMENT } from "../../testing/local-agent.js";
import { openedOnBoot, scriptedHarness } from "../../testing/native-harness-fake.js";
import { SentryApp, sentryAppService } from "../../triggers/sentry/sentry-app-config.js";
import {
  AGENT_CALLER,
  AGENT_TOOL_BOUNDS,
  AGENT_TOOL_REFUSAL,
  ARCHIVE_AGENT_REFUSAL,
  LIST_MODELS_REFUSAL,
  READ_PAGE_REFUSAL,
  START_AGENT_REFUSAL,
  START_AGENT_TOOL,
  STOP_AGENT_REFUSAL,
  UPDATE_AGENT_REFUSAL,
  UPDATE_TASK_REFUSAL,
} from "../agent-tools.js";
import { runReadAgentTranscript } from "../agent-transcript-tool.js";
import { AUTOMATION_TOOL_REFUSAL } from "../automation-tools.js";
import { AgentBrowser } from "../browser/agent-browser.js";
import { COMPUTER_TOOL } from "../computer-tool.js";
import { RUN_ON_MAC_TOOL } from "../machine-command.js";
import { LIST_MACHINES_TOOL } from "../machines-tool.js";
import { FORGET_MEMORY_TOOL, LIST_MEMORIES_TOOL, saveMemoryToolOf } from "../memory-tools.js";
import { ADD_SUGGESTION_REFUSAL, ADD_SUGGESTION_TOOL } from "../reply-buttons/add-suggestion.js";
import { EDIT_RUN_ACTION_TOOL, EDIT_SANDBOX_SETUP_TOOL } from "../sandbox-setup-tools.js";
import type { AdmittedConversation } from "../sessions/admitted-conversation.js";
import {
  type AgentSessions,
  SESSION_CANCEL_OUTCOME,
  SESSION_RESET_OUTCOME,
  SESSION_SEND_OUTCOME,
  SESSION_TURN,
  type SessionMessage,
} from "../sessions/agent-sessions.js";
import { TASK_BLOCK_REFUSAL } from "../task-block-changes.js";
import { NO_SECTION_DELETED, TASK_SECTION_TOOL_REFUSAL } from "../task-section-tools.js";
import {
  CREATE_TASK_REFUSAL,
  READ_TASK_REFUSAL,
  readTaskOtherPrefixRefusal,
} from "../task-tools.js";
import { AgentSandbox } from "../terminal/agent-sandbox.js";
import { callTool, type ServedTool } from "../tool-catalog/catalog.js";
import { AGENT_LIST_FILTER_REFUSAL, WORKSPACE_AGENTS_LIST_LIMIT } from "../workspace-agents.js";
import { LIST_WORKSPACE_MEMBERS_TOOL } from "../workspace-member-tool.js";
import type { AgentDoorSeams } from "./agent-doors.js";
import {
  MAX_MESSAGE_WORDS_CHARS,
  MESSAGE_AGENT_REFUSAL,
  MESSAGE_AGENT_TOOL,
} from "./agent-message.js";
import { CODER_REFUSAL } from "./bounds.js";
import type { InboxSandboxDoor } from "./inbox-image.js";
import {
  REACT_CHAT_TOOL,
  READ_CHAT_MESSAGES_TOOL,
  READ_CHAT_THREAD_TOOL,
  SEARCH_CHAT_TOOL,
} from "./manager-chat-tools.js";
import { CREATE_MANAGER_TOOL } from "./manager-create.js";
import { NATIVE_SESSION_PREFIX } from "./native-runtime.js";
import { PULL_REQUEST_EVIDENCE_TOOL } from "./pull-request-evidence.js";
import type { SummaryModelOf } from "./replay-summary.js";
import { NativeAgentSessions } from "./runtime-sessions.js";
import { SEND_TO_USER_TOOL } from "./send-to-user-tool.js";
import { CODER_TOOL_SET } from "./tool-set.js";
import { SCHEDULE_WAKEUP_TOOL } from "./wakeup-tool.js";

/**
 * A coding agent's tools about the other agents of its workspace, through
 * the coding-agent host as the agent's own session calls them, over the real
 * migrations on PGlite and the native harnesses scripted at their sessions'
 * seam (`NativeAgentSessions`): a list names every other agent of the caller's workspace, on any
 * plan and by any member, archived ones marked, and none of another
 * workspace's; a message reaches another member's agent on another plan as
 * the deployment acting for the caller's starter, once under the call's
 * key, opening with who sent it and kept under the sending agent's name; an
 * archived agent, an agent of another workspace, and the caller itself take
 * nothing, and a deployment with no secret sends nothing. An archive takes an
 * idle agent of the workspace, a teammate's among them, for the caller's
 * starter, recording the caller and its reason, once, and an unarchive
 * brings it back; a working agent, the caller itself, and an agent of
 * another workspace are not archived. A stop takes a teammate's running
 * agent's turn by the Stop button's own cancel, once, and the list then reads
 * it canceled; an idle agent is answered as idle, and the caller itself, an
 * archived agent, and an agent of another workspace are not stopped.
 * Synthetic accounts, plans, and words throughout.
 */

const NOW = 1_800_000_000_000;
const RELAY = { owner: "Acme", name: "Relay" } as const;
const RELAY_FULL_NAME = `${RELAY.owner}/${RELAY.name}`;

/** What every agent the suite starts runs on and works in. */
const AGENT_CHOICE = {
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  repository: RELAY_FULL_NAME,
} as const;

/** The name an untitled agent on that model goes by, as its tab names it. */
const AGENT_CHOICE_NAME = "Opus 5.5";
const NOTE = "I renamed InviteToken to InvitationToken on main; rebase before you push.";

/** The words a start that is not about them hands its agent. */
const PROMPT = "Send the reminder before the invitation expires.";
const CALLER_TITLE = "Invite expiry";
const OPUS = "anthropic/claude-opus-5.5";
const OPUS_FAST = "anthropic/claude-opus-5.5-fast";
const SOL = "openai/gpt-6.1-sol";
const IN_THE_CLOUD = { machine: AGENT_MACHINE.VERCEL } as const;

/** The permission mode every start names. */
const MODE = { permissionMode: AGENT_PERMISSION_MODE.FULL_ACCESS } as const;

/** The model, effort, and mode a start names where its test is about none of them. */
const CHOSEN = { model: OPUS, effort: "low", ...MODE } as const;

/** A model with a small window, which a long replay does not fit whole. */
const SMALL_WINDOW = { model: "anthropic/claude-sonnet-4.9", tokens: 60_000 } as const;

/** The model the agents run on, as the catalog offers it. */
/** What the agents' tools counted, across the file; a test reads its own account's, from where it began. */
const ANALYTICS = recordingProductAnalytics();

/** The properties of each of one event the account was counted for, in order. */
const countedWith = (userId: string, name: string) =>
  ANALYTICS.recorded
    .filter((event) => event.userId === userId && event.name === name)
    .map((event) => event.properties);

/** How many tasks the account was counted as making. */
const tasksCounted = (userId: string) => countedWith(userId, SERVER_EVENT.TASK_CREATE).length;

const CATALOG: readonly OfferedModel[] = [
  {
    id: OPUS,
    name: "Claude Opus 5.5",
    provider: MODEL_PROVIDER.ANTHROPIC,
    efforts: ["low", "medium", "high", "max"],
  },
];

/** The branch of the repository a stacked agent starts on, and the commit GitHub says it stands at. */
const STACKED_BRANCH = "luke/invitation-expiry";

/** The repository's default branch, which GitHub always holds and a fresh start names. */
const DEFAULT_BRANCH = "main";
const BRANCH_COMMIT = "89abcdef0123456789abcdef0123456789abcdef";

const database = await openHostedStoreTestDatabase();

/** The Blob store every attachment the suite keeps stands in. */
const blobs = memoryBlobStore();

afterAll(() => database.close());

const writer = await database.run(storeWriter({ tools: CODER_TOOL_SET }));

let minted = 0;
let installations = 0;

/** A Claude Code session's id, as every agent the suite starts runs on that harness. */
function sessionId(): string {
  minted += 1;

  return `${NATIVE_SESSION_PREFIX.claude_code}${String(minted).padStart(22, "0")}`;
}

/** The agent tools' seams over the suite's store, its summaries written on the model given. */
function hostOf(summaryModel?: SummaryModelOf): AgentDoorSeams {
  return {
    writer: () => Effect.succeed(writer),
    ...(summaryModel === undefined ? undefined : { summaryModel }),
  };
}

/** The agent's own conversation as the MCP door admits its runner's bearer: its starter's, on the session it recorded. */
function admittedOf(agent: CallingAgent): AdmittedConversation {
  return {
    caller: agent.userId,
    target: { userId: agent.userId, conversationId: agent.conversationId },
    runtimeSessionId: agent.sessionId,
    timeZone: undefined,
  };
}

/** An agent whose own session a call is made from: a task's agent or a Manager on none. */
type CallingAgent = Pick<StartedAgent, "userId" | "conversationId" | "sessionId">;

interface StartedAgent extends ConversationTarget {
  readonly id: string;
  /** The name the agent goes by in every answer and mention: its title, or its model before it has one. */
  readonly name: string;
  readonly sessionId: string;
  /** The task it works on, which a start beside it, or from it, names as its taskId. */
  readonly taskId: string;
}

/** An agent started by the account on the plan, its session recorded as the store hook records it; it belongs to the run named, or to none. */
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

/**
 * An agent started by the account on the task under the id named, so two
 * ids may open alike: the id column's default is that id for the start
 * alone, so every row the start writes beside the agent names it.
 */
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

/** An agent started by the account on a task of its own in the workspace, as an automation's run starts one, its session recorded; it belongs to the run named, or to none. */
async function runAgentOn(
  userId: string,
  workspaceId: string,
  automationRunId?: string,
): Promise<StartedAgent> {
  const made = await database.run(createTask(userId, { organizationId: workspaceId }));

  return claimed(userId, {
    ...AGENT_CHOICE,
    idempotencyKey: randomUUID(),
    taskId: made.id,
    descriptionSnapshot: null,
    prompt: "Sweep the flaky tests.",
    automationRunId,
    runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
  });
}

/** `count` runs, fired by hand a minute apart, of an automation the account makes in the workspace: their ids in the order fired, and the automation's. */
async function automationRunsOf(
  userId: string,
  workspaceId: string,
  count = 1,
): Promise<{ readonly runIds: readonly string[]; readonly automationId: string }> {
  const made = await database.run(
    createAutomation(userId, {
      organizationId: workspaceId,
      repositories: [RELAY_FULL_NAME],
      name: "Flaky-test sweep",
      trigger: { kind: AUTOMATION_TRIGGER.SCHEDULE, cron: "0 2 * * *", timezone: "UTC" },
      action: { kind: AUTOMATION_ACTION.AGENT, prompt: "Sweep the flaky tests." },
      guards: AUTOMATION_DEFAULT_GUARDS,
      nextRunAt: null,
      webhookSecretHash: null,
    }),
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

/** The agent the start made, its session recorded as the store hook records it. */
async function claimed(
  userId: string,
  start: Parameters<typeof createAgent>[1],
): Promise<StartedAgent> {
  // An agent starts on its starter's API key, as a Start's would, on the harness its start names.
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

/**
 * The native harnesses as a script beside the fake GitHub, whose
 * installation reaching the repository is connected to the workspace:
 * every message to a session answered taken, or refused as a session its harness
 * no longer runs where `retired` says or once `retire` is called, every
 * cancel answered as `cancelStatus` says, and each written down.
 */
async function fakeCoderSessions(
  workspaceId: string,
  branches: readonly string[] = [],
  beforeGitHub?: () => Promise<void>,
  cancelStatus = "accepted",
  retiredFromStart = false,
) {
  let retired = retiredFromStart;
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

  const github = githubReaching([installation], undefined, undefined, async (request) => {
    const { pathname } = new URL(request.url);
    // The repository holds the branches given, each at a commit; any other is GitHub's not found.
    // Note that the ref is one path segment, its slashes encoded, as Octokit sends it.
    const ref = decodeURIComponent(pathname.slice(`/repos/${RELAY_FULL_NAME}/git/ref/`.length));
    const branch = ref.slice("heads/".length);

    if (
      pathname.startsWith(`/repos/${RELAY_FULL_NAME}/git/ref/heads%2F`) &&
      (branch === DEFAULT_BRANCH || branches.includes(branch))
    ) {
      return Response.json({ object: { type: "commit", sha: BRANCH_COMMIT } });
    }

    if (beforeGitHub !== undefined) await beforeGitHub();

    return undefined;
  });

  const harness = harnessRecording(sent, () => retired, cancelStatus);

  return {
    services: Layer.merge(harness, github.layer),
    sent,
    retire: () => {
      retired = true;
    },
  };
}

/** Where the suite's harness files each call it is made, and the headers it names the call's account, conversation, and turn under. */
const SESSIONS_PATH = "/sessions";
const HEADER = { ACCOUNT: "account", CONVERSATION: "conversation", TURN: "turn" } as const;

/** One call a harness was made, as the suite reads it back. */
interface SentCall {
  readonly path: string;
  readonly headers: Headers;
  readonly body: string;
}

/**
 * The native harnesses as the suite's script answers them, acting for the
 * agent's starter, each call written down beside every other: an open takes
 * a new session and claims the record for it, a message is retired once the script says so, and a cancel
 * answers the status the script names.
 */
function harnessRecording(
  sent: SentCall[],
  retired: () => boolean,
  cancelStatus: string,
): Layer.Layer<NativeAgentSessions> {
  const recorded = (
    path: string,
    account: string,
    message: SessionMessage | undefined,
    body: Pick<SessionMessage, "message"> | { readonly turnId: string },
  ) =>
    sent.push({
      path,
      headers: new Headers({
        [HEADER.ACCOUNT]: account,
        ...(message === undefined
          ? undefined
          : { [HEADER.CONVERSATION]: message.conversationId, [HEADER.TURN]: message.turn }),
      }),
      body: JSON.stringify(body),
    });

  const sessionsOf = (account: string): AgentSessions =>
    openedOnBoot({
      // An open claims the conversation's record for the session it takes, as the harness does (`runner-sessions.ts`).
      open: (message) =>
        Effect.promise(async () => {
          recorded(SESSIONS_PATH, account, message, { message: message.message });
          const session = sessionId();
          const target = { userId: account, conversationId: message.conversationId };
          await database.run(claimRuntimeSession(target, session, new Date(NOW)));

          return { outcome: SESSION_SEND_OUTCOME.ACCEPTED, sessionId: session } as const;
        }),
      send: (session, message) =>
        Effect.sync(() => {
          recorded(`${SESSIONS_PATH}/${session}`, account, message, { message: message.message });

          return retired()
            ? ({ outcome: SESSION_SEND_OUTCOME.RETIRED } as const)
            : ({
                outcome: SESSION_SEND_OUTCOME.ACCEPTED,
                sessionId: session,
                deliveryId: "delivery-1",
              } as const);
        }),
      cancel: (session, turnId) =>
        Effect.sync(() => {
          recorded(`${SESSIONS_PATH}/${session}/cancel`, account, undefined, { turnId });

          return {
            outcome:
              cancelStatus === SESSION_CANCEL_OUTCOME.NO_ACTIVE_TURN
                ? SESSION_CANCEL_OUTCOME.NO_ACTIVE_TURN
                : SESSION_CANCEL_OUTCOME.ACCEPTED,
          };
        }),
      reset: () => Effect.succeed({ outcome: SESSION_RESET_OUTCOME.RESET }),
    });

  return Layer.succeed(NativeAgentSessions, scriptedHarness(sessionsOf));
}

/** Our Sentry integration as a deployment that configures it holds it. */
const SENTRY_CONFIGURED = Layer.succeed(
  SentryApp,
  sentryAppService(
    { slug: "luke", clientId: "sentry-client", clientSecret: Redacted.make("sentry-secret") },
    [],
  ),
);

/** A sandbox no agent tool opens, since none reads a file the agent names. */
const NO_SANDBOX: InboxSandboxDoor = () => Promise.reject(new Error("the sandbox was opened"));

/** What the catalog's call runs against beside the suite's, none of which an agent tool reaches: an agent browser, its sandbox, and the integrations, whose every ask dies, page links with no page sandbox, and an environment. */
const UNREACHED = Layer.mergeAll(
  blobs.layer,
  Layer.mock(AgentBrowser)({}),
  Layer.mock(AgentSandbox)({}),
  Layer.succeed(PageLinks, { sandbox: undefined }),
  integrationConnectOf(() => CONNECTOR_ASKED_NOTHING),
  LOCAL_AGENT_ENVIRONMENT,
  Layer.succeed(SlackBot, slackBotOver(undefined)),
);

/**
 * One call of an agent tool from the agent's own session, through the
 * catalog as the MCP server's `tools/call` runs it (`callTool`), under the
 * call id given as its key and the seams given; answers the tool's own result.
 */
function callAsAgent(
  host: AgentDoorSeams,
  agent: CallingAgent,
  tool: ServedTool,
  input: WireBoundaryInput,
  callId: string,
) {
  const context = { sandbox: NO_SANDBOX, callKey: Effect.succeed(callId), seams: host };

  return Effect.map(callTool(admittedOf(agent), tool, unparsedWire(input), context), (answer) => {
    const result = unparsedWire(answer.result);

    return isRecord(result) ? result : assert.fail(JSON.stringify(answer.result));
  });
}

/** A caller of the agent tools from the agent's own session, as the MCP server runs them through the catalog under the seams given, over the suite's catalog and a configured Sentry integration unless others are given. */
async function peerCaller(
  host: AgentDoorSeams,
  agent: CallingAgent,
  services: Awaited<ReturnType<typeof fakeCoderSessions>>["services"],
  catalog: Layer.Layer<ModelCatalog> = modelCatalogOf(CATALOG),
  sentry: Layer.Layer<SentryApp> = SENTRY_CONFIGURED,
) {
  return (tool: ServedTool, input: WireBoundaryInput, callId = "call-1"): Promise<WireRecord> =>
    database.run(
      callAsAgent(host, agent, tool, input, callId).pipe(
        Effect.provide(
          Layer.mergeAll(
            services,
            catalog,
            ANALYTICS.layer,
            sentry,
            UNREACHED,
            memorySandbox().layer,
          ),
        ),
      ),
    );
}

/** The words a message the harness was sent opens with: the message where it is words alone, or its first part's where it carries what its words mention. */
function sentWords(body: string | undefined): string {
  const message: unknown = JSON.parse(body ?? "").message;

  if (Predicate.isString(message)) return message;
  const [first] = Array.isArray(message) ? message : [];

  return isRecord(first) && Predicate.isString(first.text) ? first.text : "";
}

/**
 * The agent's own `message_agent` to another agent, run through the catalog
 * as the MCP server runs it, which is how one agent messages
 * another; answers what the tool answers.
 */
async function directMessage(
  host: AgentDoorSeams,
  from: StartedAgent,
  to: { readonly id: string },
  services: Awaited<ReturnType<typeof fakeCoderSessions>>["services"] | Layer.Layer<never>,
  callId = "call-1",
): Promise<WireRecord> {
  return database.run(
    callAsAgent(host, from, AGENT_TOOL.MESSAGE_AGENT, { agentId: to.id, text: NOTE }, callId).pipe(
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

/** A turn of the agent's, begun as the store writer begins one and ended where `ended` says, so the agent reads as working or as idle; answers the turn's id. */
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

/** The agent's turn ended as the store writer ends one its harness canceled. */
async function canceledTurnEnds(agent: StartedAgent, turnId: string): Promise<void> {
  const target = { userId: agent.userId, conversationId: agent.conversationId };
  await database.run(
    writer.consume(target, {
      conversationId: sessionKey(target.conversationId),
      turnId,
      kind: RUN_EVENT.TURN_ENDED,
      sequence: 2,
      status: RUN_STATUS.CANCELED,
      responseIds: [],
      at: NOW,
    }),
  );
}

/** A turn of the agent's that ended on the answer given, journaled as the relay journals one. */
async function answeredTurnOn(agent: StartedAgent, answer: AssistantMessageBuilder): Promise<void> {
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

/** The page of a transcript a read answered, each entry as the record it is. */
function tailOf(read: WireRecord): readonly WireRecord[] {
  assert.ok(Array.isArray(read.transcript), JSON.stringify(read));

  return read.transcript.map((entry) =>
    isRecord(entry) ? entry : assert.fail(JSON.stringify(entry)),
  );
}

/** What each entry of a read's page says. */
function tailTexts(read: WireRecord): readonly unknown[] {
  return tailOf(read).map((entry) => entry.text);
}

/** The message each entry of a read's tail stands in. */
function tailMessageIds(read: WireRecord): readonly string[] {
  return tailOf(read).map((entry) =>
    isWireString(entry.messageId) ? entry.messageId : assert.fail(JSON.stringify(entry)),
  );
}

/**
 * One workspace with the caller's agent on one plan, a teammate's agent on
 * another plan, and an archived agent; a second workspace the caller's
 * starter is also in, with an agent of its own; and a stranger's workspace.
 */
async function openWorkspaces() {
  const alice = await database.createUser();
  await database.run(connectAgentApiKeys(alice));
  const bob = await database.createUser();
  await database.run(connectAgentApiKeys(bob));
  const carol = await database.createUser();
  await database.run(connectAgentApiKeys(carol));

  const invitations = await database.run(
    startTask(alice, { name: "Teammate invitations", repository: RELAY_FULL_NAME }),
  );

  const workspaceId = invitations.workspaceId;
  await database.run(joinWorkspace(workspaceId, bob));

  const billing = await database.run(
    createTask(bob, { organizationId: workspaceId, name: "Billing", repository: RELAY_FULL_NAME }),
  );

  const caller = { ...(await agentOn(alice, invitations.id)), name: CALLER_TITLE };
  assert.equal(await database.run(fillAgentTitle(alice, caller.id, CALLER_TITLE)), true);
  const teammates = await agentOn(bob, billing.id);
  const archived = await agentOn(alice, invitations.id);
  await database.run(archiveAgent(alice, archived.id, true));

  const elsewhere = await database.run(openWorkspace(carol));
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
  await database.run(connectAgentApiKeys(stranger));

  const strangersTask = await database.run(
    startTask(stranger, { name: "Stranger's plan", repository: RELAY_FULL_NAME }),
  );

  const strangers = await agentOn(stranger, strangersTask.id);

  return {
    workspaceId,
    elsewhere,
    plans: { invitations: invitations.id, billing: billing.id, elsewhere: elsewhereTask.id },
    // The workspace counts its tasks from one in the order they were made, which their links name them by.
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
    activity: null,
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
  assert.deepEqual((await call(AGENT_TOOL.LIST_AGENTS, { taskId: tasks.billing })).agents, [
    teammates,
  ]);
  assert.deepEqual(await call(AGENT_TOOL.LIST_AGENTS, { thisTask: true }), {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: AGENT_LIST_FILTER_REFUSAL.THIS_TASK_KEY,
  });
  assert.equal(agentSessions.sent.length, 0, "a list sends nothing");
});

test("list_agents narrows by archive, by whose agents, by Managers or coding agents, by an automation's runs, by where their task stands, and by the pull request they linked, refusing a starter named by no person or by the retired mine", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);

  const {
    runIds: [runId = ""],
    automationId,
  } = await automationRunsOf(agents.caller.userId, workspaceId);

  const sweeper = await runAgentOn(agents.caller.userId, workspaceId, runId);
  assert.ok(
    Option.isSome(
      await database.run(
        updateTask(agents.teammates.userId, tasks.billing, { status: TASK_STATUS.DONE }),
      ),
    ),
  );

  const idsOf = async (narrowed: WireBoundaryInput) => {
    const listed = await call(AGENT_TOOL.LIST_AGENTS, narrowed);
    assert.equal(listed.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(listed));
    assert.ok(Array.isArray(listed.agents), JSON.stringify(listed));

    return listed.agents.map((agent) => (isRecord(agent) ? agent.id : assert.fail()));
  };

  const bobsLink = `[@Bob](https://vespin.dev/workspace-${workspaceId}/person/${agents.teammates.userId})`;

  // The same pull request linked in another workspace the caller is also in is none of this list's.
  for (const agent of [agents.teammates, agents.otherWorkspaces]) {
    await database.run(
      recordAgentPullRequests(agent.userId, agent.id, [
        {
          repository: RELAY_FULL_NAME,
          headBranch: "agent/billing",
          pullRequest: {
            number: 57,
            title: "Bill by the seat",
            url: `https://github.com/${RELAY_FULL_NAME}/pull/57`,
            state: PULL_REQUEST_STATE.OPEN,
            checks: CHECK_SUMMARY.PASSING,
            additions: 30,
            deletions: 2,
            changedFiles: 3,
          },
        },
      ]),
    );
  }

  // The caller's own task's agents come first, then the rest newest first.
  assert.deepEqual(await idsOf({}), [agents.archived.id, sweeper.id, agents.teammates.id]);
  assert.deepEqual(await idsOf({ archived: true }), [agents.archived.id]);
  assert.deepEqual(await idsOf({ archived: false }), [sweeper.id, agents.teammates.id]);
  assert.deepEqual(await idsOf({ startedBy: bobsLink }), [agents.teammates.id]);
  assert.deepEqual(await idsOf({ automation: true }), [sweeper.id]);
  assert.deepEqual(await idsOf({ automation: false }), [agents.archived.id, agents.teammates.id]);
  assert.deepEqual(await idsOf({ automationId }), [sweeper.id]);
  assert.deepEqual(await idsOf({ taskStatus: TASK_STATUS.DONE }), [agents.teammates.id]);
  assert.deepEqual(await idsOf({ pullRequest: { repository: RELAY_FULL_NAME, number: 57 } }), [
    agents.teammates.id,
  ]);
  assert.deepEqual(await idsOf({ pullRequest: { repository: RELAY_FULL_NAME, number: 58 } }), []);
  assert.deepEqual(await call(AGENT_TOOL.LIST_AGENTS, { mine: true }), {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: AGENT_LIST_FILTER_REFUSAL.MINE_KEY,
  });
  assert.deepEqual(await call(AGENT_TOOL.LIST_AGENTS, { startedBy: "Bob" }), {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: AGENT_LIST_FILTER_REFUSAL.NO_MEMBER,
  });

  // A Manager is listed by kind and carries its face, which a coding agent's reading leaves out.
  const face = {
    character: MANAGER_FACE_CHARACTER.CAT,
    color: MANAGER_FACE_COLOR.TEAL,
    emoji: "🧹",
  };

  const manager = await database.run(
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
      face,
    }),
  );

  assert.ok(Option.isSome(manager));

  const managers = await call(AGENT_TOOL.LIST_AGENTS, { manager: true });
  assert.ok(Array.isArray(managers.agents), JSON.stringify(managers));
  assert.deepEqual(
    managers.agents.map((agent) => (isRecord(agent) ? [agent.id, agent.face] : assert.fail())),
    [[manager.value.agent.id, face]],
  );
  assert.deepEqual(await idsOf({ manager: false }), [
    agents.archived.id,
    sweeper.id,
    agents.teammates.id,
  ]);
});

test("list_agents from an agent another started names its starter first, ahead of newer agents on its own task past the list's bound, pages the rest by nextOffset, and searches the workspace by words of a title or a task's name", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);

  const worker = await claimed(agents.caller.userId, {
    ...AGENT_CHOICE,
    idempotencyKey: randomUUID(),
    taskId: tasks.billing,
    descriptionSnapshot: "# Billing",
    prompt: null,
    startedByAgentId: agents.caller.id,
    runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
  });

  const newer: string[] = [];

  for (let each = 0; each < WORKSPACE_AGENTS_LIST_LIMIT; each += 1) {
    const started = await database.run(
      createAgent(agents.teammates.userId, {
        ...AGENT_CHOICE,
        idempotencyKey: randomUUID(),
        taskId: tasks.billing,
        descriptionSnapshot: "# Billing",
        prompt: null,
        runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
      }),
    );

    newer.push(Option.getOrThrow(started).agent.id);
  }

  const call = await peerCaller(hostOf(), worker, agentSessions.services);

  const ids = (listed: WireRecord) =>
    (Array.isArray(listed.agents) ? listed.agents : []).map((agent) =>
      isRecord(agent) ? agent.id : undefined,
    );

  const first = await call(AGENT_TOOL.LIST_AGENTS, {});
  assert.equal(first.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(first));
  // The starter, older than every agent on the worker's task, still comes first; then the task's, newest first.
  assert.deepEqual(ids(first), [agents.caller.id, ...newer.slice(1).reverse()]);
  assert.equal(first.nextOffset, WORKSPACE_AGENTS_LIST_LIMIT);
  const second = await call(AGENT_TOOL.LIST_AGENTS, { offset: WORKSPACE_AGENTS_LIST_LIMIT });
  assert.deepEqual(ids(second), [newer[0], agents.teammates.id, agents.archived.id]);
  assert.equal(second.nextOffset, null);
  const searched = await call(AGENT_TOOL.LIST_AGENTS, { words: "invitations" });
  assert.deepEqual(ids(searched), [agents.caller.id, agents.archived.id]);
  assert.equal(searched.nextOffset, null);
  assert.equal(agentSessions.sent.length, 0, "a list sends nothing");
});

test("read_agent reads a teammate's agent on another task of the caller's workspace, with a page of its whole transcript, a member's line under their name, read back from its end or on from its start a place at a time, as many entries as asked and as fit its budget, and reads no agent of another workspace", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);

  // The teammate's final report runs past the short entry the app summarizes aloud.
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
  // Each entry names the message it stands in, one turn's entries one message, which a fork names.
  const [firstTurn] = tailMessageIds(read);
  assert.ok(firstTurn !== undefined);
  assert.deepEqual(tailMessageIds(read), [firstTurn, firstTurn]);

  // A tail longer than the newest turns hold reaches back into older ones.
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

  // A member's line reads under their name, and a page reads on from the place the last one answered.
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

  // A page holds entries cut to their bound until its budget of characters, and leaves the rest to the next.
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

  // A page that reaches a message that does not read is refused, rather than passing for the transcript's end.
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

  // An agent of another workspace is none of the caller's, even one its starter is also in.
  for (const other of [agents.otherWorkspaces, agents.strangers]) {
    assert.deepEqual(await call(AGENT_TOOL.READ_AGENT, { agentId: other.id }), {
      status: ACTION_RESULT_STATUS.REJECTED,
      reason: AGENT_TOOL_REFUSAL.NO_AGENT,
    });
  }

  assert.equal(agentSessions.sent.length, 0, "a read sends nothing");
});

test("read_agent reads a transcript longer than one read of the store whole, each entry once and in order, on from its start and back from its end", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const { userId, conversationId } = agents.teammates;
  const count = AGENT_TOOL_BOUNDS.PAGE_ROWS * 2 + 5;
  const lines = Array.from({ length: count }, (_, each) => `Line ${each + 1}`);
  await database.run(
    Database.use((db) =>
      db.insert(messages).values(
        lines.map((text, each) => ({
          userId,
          conversationId,
          seq: 1_000 + each,
          clientId: randomUUID(),
          role: MESSAGE_ROLE.USER,
          parts: [{ type: "text" as const, text }],
          metadata: { channel: MESSAGE_CHANNEL.TYPED },
          createdAt: new Date(NOW),
          placedAt: new Date(NOW),
        })),
      ),
    ),
  );
  const expected = lines.map((text) => `The developer: ${text}`);
  const agentId = agents.teammates.id;
  const entries = AGENT_TOOL_BOUNDS.MAX_PAGE_ENTRIES;

  assert.deepEqual(tailTexts(await call(AGENT_TOOL.READ_AGENT, { agentId, entries })), expected);
  assert.deepEqual(
    tailTexts(await call(AGENT_TOOL.READ_AGENT, { agentId, from: "start", entries })),
    expected,
  );
});

test("read_agent_transcript pages through a worker's transcript, naming each call's callId, reads one call's output whole, and refuses a worker no call started", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const { teammates } = agents;
  const callId = "call-worker";
  const worker = childConversationId(teammates.conversationId, callId);
  await database.run(
    Database.use((db) =>
      Effect.gen(function* () {
        yield* db.insert(conversations).values({
          id: worker,
          userId: teammates.userId,
          kind: CONVERSATION_KIND.CHILD,
          parentConversationId: teammates.conversationId,
        });
        yield* db.insert(agentDelegationTable).values({
          childConversationId: worker,
          callId,
          model: "anthropic/claude-opus-5.5",
          effort: "high",
        });
      }),
    ),
  );
  // The output runs past the bound a page cuts an entry to, so only the whole read carries its end.
  const log = Array.from({ length: 2_000 }, (_, line) => `line ${line + 1}`).join("\n");
  const answer = new AssistantMessageBuilder();
  answer.stepStart();
  answer.toolCall(
    { callId: "call-bash", name: AGENT_TOOL.BASH, argumentsJson: "{}" },
    unparsedWire({ command: "pnpm test" }),
  );
  answer.toolResult("call-bash", {
    state: TOOL_CALL_SETTLEMENT.OUTPUT_AVAILABLE,
    output: unparsedWire(log),
  });
  await answeredTurnOn({ ...teammates, conversationId: worker }, answer);

  const read = (input: WireBoundaryInput) =>
    database.run(
      runReadAgentTranscript(
        {
          caller: {
            kind: AGENT_CALLER.MEMBER,
            userId: agents.caller.userId,
            workspaceId,
            clientId: "client-1",
          },
        },
        unparsedWire(input),
      ).pipe(
        Effect.provide(
          Layer.mergeAll(
            agentSessions.services,
            modelCatalogOf(CATALOG),
            ANALYTICS.layer,
            SENTRY_CONFIGURED,
            UNREACHED,
            memorySandbox().layer,
          ),
        ),
      ),
    );

  const page = await read({ agentId: teammates.id, worker: callId });
  assert.deepEqual(
    tailOf(page).map(({ callId: named, text }) => [named, text]),
    [["call-bash", "Ran: pnpm test"]],
  );
  const [entry] = tailOf(page);

  const whole = await read({
    agentId: teammates.id,
    worker: callId,
    call: { messageId: entry?.messageId, callId: "call-bash" },
  });

  assert.deepEqual(whole, {
    status: ACTION_RESULT_STATUS.ACCEPTED,
    call: {
      tool: AGENT_TOOL.BASH,
      state: "output-available",
      input: { text: JSON.stringify({ command: "pnpm test" }), leftOutChars: 0 },
      output: { text: log, leftOutChars: 0 },
    },
  });
  // The agent's own transcript holds no such call, and no call of the agent started another worker.
  assert.equal(
    (
      await read({
        agentId: teammates.id,
        call: { messageId: entry?.messageId, callId: "call-bash" },
      })
    ).status,
    ACTION_RESULT_STATUS.REJECTED,
  );
  assert.equal(
    (await read({ agentId: teammates.id, worker: "call-other" })).status,
    ACTION_RESULT_STATUS.REJECTED,
  );
});

test("start_agent starts an agent on the caller's own task as the deployment acting for its starter, answering the title it goes by, telling it which agent started it, that it reports back with message_agent, and that threads to the developer are that agent's, leaves the starter's default as it stood, and starts once under the call's key", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const { caller } = agents;
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), caller, agentSessions.services);
  const prompt = "Write the migration that adds the invitation's expiry.";
  const startsBefore = countedWith(caller.userId, SERVER_EVENT.AGENT_START).length;

  const started = await call(
    AGENT_TOOL.START_AGENT,
    {
      ...MODE,
      runsOn: IN_THE_CLOUD,
      taskId: caller.taskId,
      branch: DEFAULT_BRANCH,
      prompt,
      model: OPUS,
      effort: "low",
    },
    "call-start",
  );

  assert.equal(started.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(started));
  assert.ok(isRecord(started.agent) && isWireString(started.agent.id));
  const startedId = started.agent.id;
  const stored = Option.getOrThrow(await database.run(readAgent(caller.userId, startedId)));
  assert.equal(stored.taskId, tasks.invitations);
  // The agent is answered with the name its starter names it by, its model's name while it has no title.
  assert.equal(started.agent.title, stored.title ?? AGENT_CHOICE_NAME);
  assert.deepEqual([stored.model, stored.effort], [OPUS, "low"]);

  assert.equal(agentSessions.sent.length, 1);
  const [opening] = agentSessions.sent;
  assert.equal(opening?.path, SESSIONS_PATH);
  assert.equal(opening?.headers.get(HEADER.ACCOUNT), caller.userId);
  const message = sentWords(opening?.body);
  assert.ok(message.startsWith(prompt), message);
  assert.ok(message.includes(START_NOTE_HEADING.AGENT), message);
  assert.ok(message.includes(`"${caller.name}"`) && message.includes(caller.id), message);
  // It reports back by message.
  assert.ok(
    message.includes(`Message it with ${AGENT_TOOL.MESSAGE_AGENT}, its agentId ${caller.id}, `),
    message,
  );
  // An agent's own pick of a model is no member's new default.
  assert.equal((await database.run(readAccountPreferences(caller.userId)))?.agent, undefined);

  const again = await call(
    AGENT_TOOL.START_AGENT,
    { ...CHOSEN, runsOn: IN_THE_CLOUD, taskId: caller.taskId, branch: DEFAULT_BRANCH, prompt },
    "call-start",
  );

  assert.ok(isRecord(again.agent));
  assert.equal(again.agent.id, startedId);
  assert.equal(agentSessions.sent.length, 1, "the same call run again starts no second agent");
  // Counted once under its starter's member, as an agent's start rather than theirs.
  assert.deepEqual(
    countedWith(caller.userId, SERVER_EVENT.AGENT_START)
      .slice(startsBefore)
      .map((properties) => ("started_by" in properties ? properties.started_by : undefined)),
    [SERVER_AGENT_STARTER.AGENT],
  );
});

/** A Manager the account started in the workspace, on no task, its session recorded as the store hook records it. */
async function managerOn(userId: string, workspaceId: string): Promise<CallingAgent> {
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
    }),
  );

  assert.ok(Option.isSome(started));
  const target = { userId, conversationId: started.value.agent.conversationId };
  const session = sessionId();
  assert.equal(await database.run(claimRuntimeSession(target, session, new Date(NOW))), true);

  return { ...target, sessionId: session };
}

test("start_agent from a Manager starts the agent as the member whose line opened its turn, and refuses one whose asker pays for none of the model rather than paying as the owner", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const owner = agents.caller.userId;
  const asker = agents.teammates.userId;
  // A member whose only key is OpenAI's, so nothing of theirs pays for Opus while the owner's would.
  const keyless = await database.createUser();
  await database.run(connectAgentApiKeys(keyless, { providers: [PROVIDER_KEY_PROVIDER.OPENAI] }));
  await database.run(joinWorkspace(workspaceId, keyless));
  const manager = await managerOn(owner, workspaceId);
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), manager, agentSessions.services);

  const start = (callId: string) =>
    call(
      AGENT_TOOL.START_AGENT,
      {
        ...CHOSEN,
        runsOn: IN_THE_CLOUD,
        taskId: tasks.invitations,
        branch: DEFAULT_BRANCH,
        prompt: "Write the migration that adds the invitation's expiry.",
      },
      callId,
    );

  await database.run(openRunningTurn(manager, [{ member: asker }]));
  const askers = await storedStart(asker, await start("call-asked"));
  assert.equal(askers.userId, asker);
  assert.equal(agentSessions.sent.at(-1)?.headers.get(HEADER.ACCOUNT), asker);

  await database.run(openRunningTurn(manager, [{ member: keyless }]));
  assert.deepEqual(await start("call-keyless"), {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason:
      "Not started: an agent you start is Test User's, who asked for this work, and no subscription or API key of theirs pays for that model, and Vespin's key pays for no agent. Start it on a model whose provider they connected, or tell them to connect one in Settings › Agents.",
  });
});

test("create_manager makes the Manager in its caller's workspace as the member whose line opened its turn", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const owner = agents.caller.userId;
  const asker = agents.teammates.userId;
  const manager = await managerOn(owner, workspaceId);
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), manager, agentSessions.services);
  await database.run(openRunningTurn(manager, [{ member: asker }]));

  const made = await storedStart(
    asker,
    await call(
      AGENT_TOOL.CREATE_MANAGER,
      { name: "Billing", repositories: [RELAY_FULL_NAME], model: OPUS, effort: "low" },
      "call-manager",
    ),
  );

  assert.equal(made.userId, asker);
  assert.equal(made.organizationId, workspaceId);
  assert.equal(made.kind, AGENT_KIND.MANAGER);
});

test("start_agent leaves an unassigned backlog task's assignee and status as they stood", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);

  const filed = await database.run(
    createTask(agents.caller.userId, {
      organizationId: workspaceId,
      name: "Metered billing",
      repository: RELAY_FULL_NAME,
      status: TASK_STATUS.BACKLOG,
    }),
  );

  const started = await call(
    AGENT_TOOL.START_AGENT,
    {
      ...CHOSEN,
      taskId: filed.id,
      branch: DEFAULT_BRANCH,
      prompt: "Bill by seat.",
      runsOn: { machine: AGENT_MACHINE.VERCEL },
    },
    "call-start-filed",
  );

  assert.equal(started.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(started));
  const stored = Option.getOrThrow(await database.run(readTask(agents.caller.userId, filed.id)));
  assert.deepEqual([stored.task.status, stored.task.assignee], [TASK_STATUS.BACKLOG, undefined]);
});

test("start_agent naming no prompt on a task whose description was never written hands the agent the task's brief, and on one whose description was cleared hands no brief", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const brief = "Bill by seat, not by workspace.";

  const filed = await database.run(
    createTask(agents.caller.userId, {
      organizationId: workspaceId,
      name: "Metered billing",
      repository: RELAY_FULL_NAME,
      status: TASK_STATUS.TODO,
      brief,
    }),
  );

  const started = await call(
    AGENT_TOOL.START_AGENT,
    { ...CHOSEN, taskId: filed.id, branch: DEFAULT_BRANCH, runsOn: IN_THE_CLOUD },
    "call-start-briefed",
  );

  assert.equal(started.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(started));
  assert.ok(sentWords(agentSessions.sent.at(-1)?.body).startsWith(brief));

  // An agent wrote the description and it was cleared since, so the brief it replaced is not brought back.
  const written = [{ agentId: agents.caller.id, at: Date.now(), notes: [] }];
  await database.run(
    saveDescriptionText(agents.caller.userId, filed.id, "", { agentEdits: written }),
  );

  const restarted = await call(
    AGENT_TOOL.START_AGENT,
    { ...CHOSEN, taskId: filed.id, branch: DEFAULT_BRANCH, runsOn: IN_THE_CLOUD },
    "call-start-cleared",
  );

  assert.equal(restarted.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(restarted));
  assert.ok(!sentWords(agentSessions.sent.at(-1)?.body).includes(brief));
});

test("start_agent naming another member's device is refused in words that name where to run it, starting nothing, and runs in the cloud once runsOn names it, kept as no pick of the member's", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const deviceId = randomUUID();

  const billing = await database.run(
    Effect.gen(function* () {
      yield* registerDevice(agents.teammates.userId, {
        id: deviceId,
        name: "Studio",
        ...DEVICE_LAYOUT,
      });

      return yield* createTask(agents.teammates.userId, {
        organizationId: workspaceId,
        name: "Metered billing",
        repository: RELAY_FULL_NAME,
      });
    }),
  );

  assert.deepEqual(
    await call(AGENT_TOOL.START_AGENT, {
      ...CHOSEN,
      taskId: billing.id,
      branch: DEFAULT_BRANCH,
      prompt: "Bill by seat.",
      runsOn: { machine: AGENT_MACHINE.DEVICE, deviceId },
    }),
    {
      status: ACTION_RESULT_STATUS.REJECTED,
      reason:
        'Not started: it would run on Studio. Only Test User can start agents on it, so ask them to, or start it in the cloud with runsOn {"machine":"vercel"}.',
    },
  );
  assert.equal(agentSessions.sent.length, 0, "nothing was started, in the cloud or anywhere");

  const inCloud = await call(
    AGENT_TOOL.START_AGENT,
    {
      ...CHOSEN,
      taskId: billing.id,
      branch: DEFAULT_BRANCH,
      prompt: "Bill by seat.",
      runsOn: { machine: AGENT_MACHINE.VERCEL },
    },
    "call-in-cloud",
  );

  assert.equal(inCloud.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(inCloud));
  assert.ok(isRecord(inCloud.agent) && isWireString(inCloud.agent.id), JSON.stringify(inCloud));

  const stored = Option.getOrThrow(
    await database.run(readAgent(agents.caller.userId, inCloud.agent.id)),
  );

  assert.deepEqual([stored.machine, stored.deviceId ?? null], [AGENT_MACHINE.VERCEL, null]);
  assert.equal(agentSessions.sent.length, 1);
  // The place a tool's call names runs that agent alone: the member's next start by hand offers no pick of it.
  assert.ok(Option.isNone(await database.run(readRunsOnPick(agents.caller.userId))));
});

test("start_agent leaving out model, effort, permissionMode, and runsOn runs on the calling agent's own, never the member's defaults, and refuses a mode the model's harness does not take; one naming neither taskId nor branch is refused naming both, starting nothing", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const studio = randomUUID();
  const { ASK } = AGENT_PERMISSION_MODE;

  // The caller runs on Opus at high effort, asking before edits, on its starter's own Mac.
  const billing = await database.run(
    Effect.gen(function* () {
      yield* registerDevice(agents.caller.userId, {
        id: studio,
        name: "Studio",
        ...DEVICE_LAYOUT,
        capabilities: [DEVICE_CAPABILITY.GITHUB_SIGN_IN],
      });
      const db = yield* Database;
      yield* db
        .update(agentTable)
        .set({ machine: AGENT_MACHINE.DEVICE, deviceId: studio, permissionMode: ASK })
        .where(eq(agentTable.id, agents.caller.id));

      return yield* createTask(agents.caller.userId, {
        organizationId: workspaceId,
        name: "Metered billing",
        repository: RELAY_FULL_NAME,
      });
    }),
  );

  const unnamed = await call(AGENT_TOOL.START_AGENT, { prompt: PROMPT }, "call-unnamed");
  assert.equal(unnamed.status, ACTION_RESULT_STATUS.REJECTED);
  const reason = String(unnamed.reason);
  assert.ok(reason.includes("as taskId") && reason.includes("as branch"), reason);

  assert.deepEqual(
    await call(
      AGENT_TOOL.START_AGENT,
      {
        taskId: billing.id,
        branch: DEFAULT_BRANCH,
        prompt: PROMPT,
        model: "cursor/grok-4.7",
        effort: "high",
      },
      "call-cursor",
    ),
    {
      status: ACTION_RESULT_STATUS.REJECTED,
      reason:
        "Not started: cursor/grok-4.7 runs on Cursor, which takes the permissionMode auto or full_access, not ask, your own, which a start leaving permissionMode out runs on. Name one of those, or start it on another model.",
    },
  );
  assert.equal(agentSessions.sent.length, 0, "no refusal opens a session");

  const own = await call(
    AGENT_TOOL.START_AGENT,
    { taskId: billing.id, branch: DEFAULT_BRANCH, prompt: PROMPT },
    "call-own",
  );

  const stored = await storedStart(agents.caller.userId, own);
  assert.deepEqual(
    [stored.model, stored.effort, stored.permissionMode, stored.machine, stored.deviceId],
    [OPUS, "high", ASK, AGENT_MACHINE.DEVICE, studio],
  );
  // The answer names every value it took from the caller, so none is chosen unseen.
  assert.ok(isRecord(own.agent), JSON.stringify(own));
  assert.deepEqual(
    [own.agent.model, own.agent.effort, own.agent.permissionMode, own.agent.runsOn],
    [OPUS, "high", ASK, { machine: AGENT_MACHINE.DEVICE, deviceId: studio }],
  );
});

test("start_agent naming a device by its name runs on the caller's member's own device of that name, any case, and refuses a name that matches more than one of theirs, or only a teammate's, listing only their own devices", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const studio = randomUUID();
  const [laptop, oldLaptop] = [randomUUID(), randomUUID()];

  const billing = await database.run(
    Effect.gen(function* () {
      yield* registerDevice(agents.teammates.userId, {
        id: randomUUID(),
        name: "Garage",
        ...DEVICE_LAYOUT,
      });

      for (const [id, name] of [
        [studio, "Studio"],
        [laptop, "Laptop"],
        [oldLaptop, "laptop"],
      ] as const) {
        // Note that each host works in every repository on its own GitHub sign-in, as every host registers it now.
        yield* registerDevice(agents.caller.userId, {
          id,
          name,
          ...DEVICE_LAYOUT,
          capabilities: [DEVICE_CAPABILITY.GITHUB_SIGN_IN],
        });
      }

      // The laptops last beat an hour and a day ago, so they read away, the latest first.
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
        branch: DEFAULT_BRANCH,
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
    reason: `Not started: 2 devices of the member's are named "Laptop", so name the one you mean by its deviceId. ${listed}`,
  });
  assert.deepEqual(await start("Garage", "call-teammates"), {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: `Not started: no device of the member's is named "Garage". ${listed}`,
  });
  assert.equal(agentSessions.sent.length, 0, "nothing was started");

  const started = await start(" studio ", "call-studio");
  assert.equal(started.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(started));
  assert.ok(isRecord(started.agent) && isWireString(started.agent.id), JSON.stringify(started));

  const stored = Option.getOrThrow(
    await database.run(readAgent(agents.caller.userId, started.agent.id)),
  );

  assert.deepEqual([stored.machine, stored.deviceId], [AGENT_MACHINE.DEVICE, studio]);
});

test("list_machines lists the cloud and the starter's own devices to start on, and only machines the agent's Mac tools may reach, a teammate's in neither", async () => {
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
  ]);
  assert.ok(Array.isArray(listed.macTools), JSON.stringify(listed));
  assert.deepEqual(
    listed.macTools.map((machine) => (isRecord(machine) ? machine.id : undefined)),
    [studio],
  );
});

test("start_agent hands over a prompt and a note each as long as a start allows, whole in the agent's first message, and refuses either past it, starting nothing", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const longest = AGENT_BOUNDS.MAX_START_WORDS_CHARS;
  const prompt = `Brief: ${"p".repeat(longest - 8)}.`;
  const note = `Note: ${"n".repeat(longest - 7)}.`;

  for (const [refused, key] of [
    [{ taskId: agents.caller.taskId, prompt: `${prompt}p`, note }, "call-long-prompt"],
    [{ taskId: agents.caller.taskId, prompt, note: `${note}n` }, "call-long-note"],
  ] as const) {
    assert.deepEqual(await call(AGENT_TOOL.START_AGENT, refused, key), {
      status: ACTION_RESULT_STATUS.REJECTED,
      reason: START_AGENT_REFUSAL.UNREADABLE,
    });
  }

  assert.equal(agentSessions.sent.length, 0, "a start past the bound starts nothing");

  const started = await call(
    AGENT_TOOL.START_AGENT,
    {
      ...CHOSEN,
      runsOn: IN_THE_CLOUD,
      taskId: agents.caller.taskId,
      branch: DEFAULT_BRANCH,
      prompt,
      note,
    },
    "call-longest",
  );

  assert.equal(started.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(started));
  assert.equal(agentSessions.sent.length, 1);
  const message = sentWords(agentSessions.sent[0]?.body);
  assert.ok(message.startsWith(prompt), "the prompt opens the first message whole");
  assert.ok(message.includes(`\n\n${note}`), "the note follows it whole");
});

/** A PNG's bytes of the size given, each a mark of its own so two pictures never share a hash. */
function pngOf(size: number, mark: number): Uint8Array {
  const bytes = new Uint8Array(size);
  bytes.set([137, 80, 78, 71, mark]);

  return bytes;
}

/** A picture kept beside the agent's conversation, as `show_media` keeps one, a PNG unless another type is given; answers its attachment id. */
async function keptPicture(
  agent: ConversationTarget,
  bytes: Uint8Array,
  contentType: "image/png" | "video/webm" = "image/png",
): Promise<string> {
  const kept = await database.run(
    keepPictureBytesOne(
      { userId: agent.userId, conversationId: agent.conversationId },
      { bytes, contentType, width: 1, height: 1 },
    ).pipe(Effect.provide(blobs.layer)),
  );

  return Option.getOrThrow(kept).id;
}

/** The file parts a message the harness was sent carries, each as the harness is handed it. */
function sentFiles(body: string | undefined): readonly unknown[] {
  const message: unknown = JSON.parse(body ?? "").message;

  return Array.isArray(message)
    ? message.filter((part) => isRecord(part) && part.type === "file")
    : [];
}

/** A file part as the harness is handed a PNG forwarded under its attachment id. */
function forwardedPng(attachmentId: string, bytes: Uint8Array) {
  return {
    type: "file",
    data: `data:image/png;base64,${Buffer.from(bytes).toString("base64")}`,
    mediaType: "image/png",
    filename: `${attachmentId}.png`,
  };
}

test("start_agent on the description with a note hands the agent the pictures images names, kept beside the caller's own conversation, as file parts of its first message", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const { caller } = agents;
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), caller, agentSessions.services);
  const shown = pngOf(64, 1);
  const other = pngOf(64, 2);
  const shownId = await keptPicture(caller, shown);
  const otherId = await keptPicture(caller, other);

  const started = await call(
    AGENT_TOOL.START_AGENT,
    {
      ...CHOSEN,
      runsOn: IN_THE_CLOUD,
      taskId: caller.taskId,
      branch: DEFAULT_BRANCH,
      note: NOTE,
      images: [shownId, otherId],
    },
    "call-images",
  );

  assert.equal(started.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(started));
  assert.equal(agentSessions.sent.length, 1);
  const [opening] = agentSessions.sent;
  const message = sentWords(opening?.body);
  assert.ok(
    message.startsWith("# Teammate invitations"),
    "a description start opens on the description",
  );
  assert.ok(message.includes(NOTE), message);
  assert.deepEqual(sentFiles(opening?.body), [
    forwardedPng(shownId, shown),
    forwardedPng(otherId, other),
  ]);

  // The same call run again answers the agent it made, though a picture it named is gone since.
  await database.run(
    Effect.gen(function* () {
      const db = yield* Database;
      yield* db.delete(attachment).where(eq(attachment.id, otherId));
    }),
  );

  const again = await call(
    AGENT_TOOL.START_AGENT,
    {
      ...CHOSEN,
      runsOn: IN_THE_CLOUD,
      taskId: caller.taskId,
      branch: DEFAULT_BRANCH,
      note: NOTE,
      images: [shownId, otherId],
    },
    "call-images",
  );

  assert.ok(isRecord(started.agent) && isRecord(again.agent), JSON.stringify(again));
  assert.equal(again.agent.id, started.agent.id);
  assert.equal(agentSessions.sent.length, 1, "the same call run again starts no second agent");
});

/** The JSON Schema goldens of this package, where a tool's input a model is shown is recorded. */
const GOLDEN_ROOT = path.join(fileURLToPath(import.meta.url), "../../../../fixtures/json-schema");

test("start_agent shows the model the recorded input, images among it", async () => {
  await settleJsonSchemaGolden(GOLDEN_ROOT, "start-agent-input", START_AGENT_TOOL.inputSchema);
});

test("run_on_mac and computer show the model the recorded input", async () => {
  await settleJsonSchemaGolden(GOLDEN_ROOT, "run-on-mac-input", RUN_ON_MAC_TOOL.inputSchema);
  await settleJsonSchemaGolden(GOLDEN_ROOT, "computer-input", COMPUTER_TOOL.inputSchema);
});

test("add_suggestion shows the model the recorded input", async () => {
  await settleJsonSchemaGolden(
    GOLDEN_ROOT,
    "add-suggestion-input",
    ADD_SUGGESTION_TOOL.inputSchema,
  );
});

test("message_agent shows the model the recorded input", async () => {
  await settleJsonSchemaGolden(GOLDEN_ROOT, "message-agent-input", MESSAGE_AGENT_TOOL.inputSchema);
});

test("chat_send shows the model the recorded input", async () => {
  await settleJsonSchemaGolden(GOLDEN_ROOT, "send-to-user-input", SEND_TO_USER_TOOL.inputSchema);
});

test("a Manager's chat reads show the model the recorded inputs", async () => {
  await settleJsonSchemaGolden(
    GOLDEN_ROOT,
    "read-chat-messages-input",
    READ_CHAT_MESSAGES_TOOL.inputSchema,
  );
  await settleJsonSchemaGolden(
    GOLDEN_ROOT,
    "read-chat-thread-input",
    READ_CHAT_THREAD_TOOL.inputSchema,
  );
  await settleJsonSchemaGolden(GOLDEN_ROOT, "search-chat-input", SEARCH_CHAT_TOOL.inputSchema);
});

test("chat_react shows the model the recorded input", async () => {
  await settleJsonSchemaGolden(GOLDEN_ROOT, "react-chat-input", REACT_CHAT_TOOL.inputSchema);
});

test("create_manager shows the model the recorded input", async () => {
  await settleJsonSchemaGolden(
    GOLDEN_ROOT,
    "create-manager-input",
    CREATE_MANAGER_TOOL.inputSchema,
  );
});

test("send_slack_message shows the model the recorded input", async () => {
  await settleJsonSchemaGolden(
    GOLDEN_ROOT,
    "send-slack-message-input",
    SEND_SLACK_MESSAGE_TOOL.inputSchema,
  );
});

test("read_slack and react_slack show the model the recorded input", async () => {
  await settleJsonSchemaGolden(GOLDEN_ROOT, "read-slack-input", READ_SLACK_TOOL.inputSchema);
  await settleJsonSchemaGolden(GOLDEN_ROOT, "react-slack-input", REACT_SLACK_TOOL.inputSchema);
});

test("list_workspace_members shows the model the recorded input", async () => {
  await settleJsonSchemaGolden(
    GOLDEN_ROOT,
    "list-workspace-members-input",
    LIST_WORKSPACE_MEMBERS_TOOL.inputSchema,
  );
});

test("list_machines shows the model the recorded input", async () => {
  await settleJsonSchemaGolden(GOLDEN_ROOT, "list-machines-input", LIST_MACHINES_TOOL.inputSchema);
});

test("list_memories and forget_memory show the model the recorded input", async () => {
  await settleJsonSchemaGolden(GOLDEN_ROOT, "list-memories-input", LIST_MEMORIES_TOOL.inputSchema);
  await settleJsonSchemaGolden(GOLDEN_ROOT, "forget-memory-input", FORGET_MEMORY_TOOL.inputSchema);
});

test("a Manager's save_memory shows the model the recorded input, its scope among it", async () => {
  await settleJsonSchemaGolden(
    GOLDEN_ROOT,
    "manager-save-memory-input",
    saveMemoryToolOf(true).inputSchema,
  );
});

test("schedule_wakeup shows the model the recorded input", async () => {
  await settleJsonSchemaGolden(
    GOLDEN_ROOT,
    "schedule-wakeup-input",
    SCHEDULE_WAKEUP_TOOL.inputSchema,
  );
});

test("edit_sandbox_setup and edit_run_action show the model the recorded input", async () => {
  await settleJsonSchemaGolden(
    GOLDEN_ROOT,
    "edit-sandbox-setup-input",
    EDIT_SANDBOX_SETUP_TOOL.inputSchema,
  );
  await settleJsonSchemaGolden(
    GOLDEN_ROOT,
    "edit-run-action-input",
    EDIT_RUN_ACTION_TOOL.inputSchema,
  );
});

test("post_pull_request_evidence shows the model the recorded input", async () => {
  await settleJsonSchemaGolden(
    GOLDEN_ROOT,
    "post-pull-request-evidence-input",
    PULL_REQUEST_EVIDENCE_TOOL.inputSchema,
  );
});

test("message_agent refuses a malformed id, empty words, and words over the bound each in its own words, the last naming the length to cut", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const length = MAX_MESSAGE_WORDS_CHARS + 1;

  assert.deepEqual(
    await call(AGENT_TOOL.MESSAGE_AGENT, {
      agentId: agents.teammates.id,
      text: "x".repeat(length),
    }),
    { status: ACTION_RESULT_STATUS.REJECTED, reason: MESSAGE_AGENT_REFUSAL.TOO_LONG(length) },
  );
  assert.deepEqual(await call(AGENT_TOOL.MESSAGE_AGENT, { agentId: "the starter", text: NOTE }), {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: MESSAGE_AGENT_REFUSAL.MALFORMED_ID,
  });
  assert.deepEqual(
    await call(AGENT_TOOL.MESSAGE_AGENT, { agentId: agents.teammates.id, text: " " }),
    {
      status: ACTION_RESULT_STATUS.REJECTED,
      reason: MESSAGE_AGENT_REFUSAL.EMPTY,
    },
  );
  assert.deepEqual(
    await call(AGENT_TOOL.MESSAGE_AGENT, { agentId: agents.teammates.id, message: NOTE }),
    {
      status: ACTION_RESULT_STATUS.REJECTED,
      reason: "Not sent: message_agent takes no message; pass what to tell the agent as text.",
    },
  );
  assert.equal(agentSessions.sent.length, 0, "a refusal sends nothing");
});

test("message_agent takes an id's first characters for the one agent of the workspace whose id opens with them", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);

  const sent = await call(AGENT_TOOL.MESSAGE_AGENT, {
    agentId: agents.teammates.id.slice(0, 8).toUpperCase(),
    text: NOTE,
  });

  assert.equal(sent.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(sent));
  assert.equal(isRecord(sent.agent) ? sent.agent.id : undefined, agents.teammates.id);
  assert.ok(sentWords(agentSessions.sent.at(-1)?.body).includes(NOTE));
});

test("message_agent refuses an id's start that opens several agents' ids, naming each, and counts none of another workspace's", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  // A head of the test's own, since the file's tests share one database.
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

test("message_agent refuses a whole id that names no agent, naming the one agent whose id opens the same", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  // A head of the test's own, since the file's tests share one database.
  const head = randomUUID().slice(0, 8);

  const meant = await agentUnderId(
    agents.teammates.userId,
    tasks.billing,
    `${head}-0000-4000-8000-000000000001`,
  );

  const refused = await call(AGENT_TOOL.MESSAGE_AGENT, {
    agentId: `${head}-0000-4000-8000-00000000000f`,
    text: NOTE,
  });

  assert.equal(refused.status, ACTION_RESULT_STATUS.REJECTED);
  assert.ok(String(refused.reason).includes(meant.id), String(refused.reason));
  assert.equal(agentSessions.sent.length, 0, "a refusal sends nothing");
});

test("start_agent refuses, in words that say why and starting nothing, a picture of another agent's conversation, a video the caller recorded, one past an image's bound, pictures past a message's bound together, and more ids than a start takes", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const { caller, teammates } = agents;
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), caller, agentSessions.services);
  const theirs = await keptPicture(teammates, pngOf(64, 4));
  const tooLarge = pngOf(AGENT_BOUNDS.MAX_IMAGE_BYTES + 1, 6);
  const tooLargeId = await keptPicture(caller, tooLarge);
  const recording = await keptPicture(caller, pngOf(64, 10), "video/webm");

  const together = await Promise.all(
    [7, 8, 9].map((mark) => keptPicture(caller, pngOf(1_200_000, mark))),
  );

  const unreached = (id: string) =>
    `Not started: attachment ${id} is no picture you can hand on. Name a picture of your own ` +
    "conversation, such as one show_media kept.";

  for (const [images, reason] of [
    [[theirs], unreached(theirs)],
    [
      [recording],
      `Not started: attachment ${recording} is a video or a sound clip, and only a picture, a ` +
        "PNG, JPEG, or WebP, is handed to another agent.",
    ],
    [
      [tooLargeId],
      `Not started: attachment ${tooLargeId} is 1.6 MB, past the 1.5 MB an image handed to ` +
        "another agent may be. It is not made smaller for you: hand on a smaller picture.",
    ],
    [
      together,
      "Not started: the images come to 3.6 MB together, past the 3 MB one message may carry: " +
        "hand on fewer.",
    ],
    [
      Array.from({ length: AGENT_BOUNDS.MAX_ATTACHMENTS + 1 }, () => randomUUID()),
      START_AGENT_REFUSAL.UNREADABLE,
    ],
  ] as const) {
    assert.deepEqual(
      await call(
        AGENT_TOOL.START_AGENT,
        {
          ...CHOSEN,
          runsOn: IN_THE_CLOUD,
          taskId: caller.taskId,
          branch: DEFAULT_BRANCH,
          prompt: PROMPT,
          note: NOTE,
          images,
        },
        `call-${randomUUID()}`,
      ),
      { status: ACTION_RESULT_STATUS.REJECTED, reason },
    );
  }

  assert.equal(agentSessions.sent.length, 0, "a start whose pictures are refused starts nothing");
});

test("start_agent with a title names the agent by it from the start, and a title generated later never covers it; an empty or over-long title starts nothing", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const { caller } = agents;
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), caller, agentSessions.services);
  const title = "start_agent takes a title";

  const started = await call(
    AGENT_TOOL.START_AGENT,
    {
      ...CHOSEN,
      runsOn: IN_THE_CLOUD,
      taskId: caller.taskId,
      branch: DEFAULT_BRANCH,
      prompt: "Add a title to start_agent.",
      title: `  ${title}  `,
    },
    "call-titled",
  );

  assert.equal(started.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(started));
  assert.ok(isRecord(started.agent) && isWireString(started.agent.id));
  const startedId = started.agent.id;
  // The agent goes by its title from the start.
  const named = Option.getOrThrow(await database.run(readAgent(caller.userId, startedId)));
  assert.equal(named.title, title);
  assert.equal(started.agent.title, named.title);

  // The title generated as the agent's words arrive is filled only where none stands.
  assert.equal(
    await database.run(fillAgentTitle(caller.userId, startedId, "Generated name")),
    false,
  );
  const stored = Option.getOrThrow(await database.run(readAgent(caller.userId, startedId)));
  assert.equal(stored.title, title);

  for (const [refused, key] of [
    ["   ", "call-empty"],
    ["a".repeat(AGENT_BOUNDS.MAX_TITLE_CHARS + 1), "call-long"],
  ] as const) {
    assert.deepEqual(
      await call(
        AGENT_TOOL.START_AGENT,
        { ...CHOSEN, runsOn: IN_THE_CLOUD, taskId: caller.taskId, title: refused },
        key,
      ),
      {
        status: ACTION_RESULT_STATUS.REJECTED,
        reason: START_AGENT_REFUSAL.UNREADABLE,
      },
    );
  }
});

test("an agent stored as a pilot, on a task stored in pilot mode, makes a child task asking pilot mode and starts an agent on it, a coder on a task its agents work", async () => {
  const { workspaceId, plans, agents } = await openWorkspaces();
  const alice = agents.caller.userId;
  const agentSessions = await fakeCoderSessions(workspaceId);

  const pilot = await claimed(alice, {
    ...AGENT_CHOICE,
    idempotencyKey: randomUUID(),
    taskId: plans.billing,
    descriptionSnapshot: "# Billing",
    prompt: null,
    runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
  });

  // Note that nothing writes a pilot now, so both rows are made one in place, as a release before stored them.
  await database.run(
    Effect.flatMap(Database, (db) =>
      Effect.andThen(
        db.update(task).set({ mode: TASK_MODE.PILOT }).where(eq(task.id, plans.billing)),
        db.update(agentTable).set({ kind: AGENT_KIND.PILOT }).where(eq(agentTable.id, pilot.id)),
      ),
    ),
  );
  const call = await peerCaller(hostOf(), pilot, agentSessions.services);

  const made = await call(
    AGENT_TOOL.CREATE_TASK,
    {
      name: "Meter usage",
      status: TASK_STATUS.TODO,
      parentTaskId: plans.billing,
      mode: TASK_MODE.PILOT,
    },
    "call-make",
  );

  assert.ok(isRecord(made.task) && isWireString(made.task.id), JSON.stringify(made));

  const started = await call(
    AGENT_TOOL.START_AGENT,
    {
      ...CHOSEN,
      runsOn: IN_THE_CLOUD,
      taskId: made.task.id,
      branch: DEFAULT_BRANCH,
      prompt: "Meter usage per workspace.",
    },
    "call-start",
  );

  assert.equal(started.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(started));
  assert.ok(isRecord(started.agent) && isWireString(started.agent.id));
  const child = Option.getOrThrow(await database.run(readTask(alice, made.task.id)));
  const coder = Option.getOrThrow(await database.run(readAgent(alice, started.agent.id)));
  assert.deepEqual(
    [child.task.mode, child.task.parentTaskId, coder.kind, coder.startedByAgentId],
    [TASK_MODE.AGENT, plans.billing, AGENT_KIND.CODER, pilot.id],
  );
});

test("start_agent with a branch starts an agent whose checkout is cloned at that branch and who is told to cut its own from it, and a branch GitHub does not hold is refused before anything starts", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const { caller } = agents;
  const branches = [STACKED_BRANCH];
  const agentSessions = await fakeCoderSessions(workspaceId, branches);
  const host = hostOf();
  const call = await peerCaller(host, caller, agentSessions.services);
  const prompt = "Send the reminder before the invitation expires.";

  assert.deepEqual(
    await call(
      AGENT_TOOL.START_AGENT,
      {
        ...CHOSEN,
        runsOn: IN_THE_CLOUD,
        taskId: caller.taskId,
        prompt,
        branch: "luke/never-pushed",
      },
      "call-missing",
    ),
    { status: ACTION_RESULT_STATUS.REJECTED, reason: START_AGENT_REFUSAL.NO_BRANCH },
  );
  assert.equal(agentSessions.sent.length, 0, "a branch GitHub does not hold starts nothing");

  // A fresh start on a task with a repository names its branch, never left to the default.
  const branchless = await call(
    AGENT_TOOL.START_AGENT,
    { ...CHOSEN, runsOn: IN_THE_CLOUD, taskId: caller.taskId, prompt },
    "call-branchless",
  );

  assert.equal(branchless.status, ACTION_RESULT_STATUS.REJECTED);
  assert.match(String(branchless.reason), new RegExp(`${RELAY_FULL_NAME}.*branch`, "u"));
  assert.equal(agentSessions.sent.length, 0, "a start naming no branch starts nothing");
  assert.deepEqual(
    await call(
      AGENT_TOOL.START_AGENT,
      { ...CHOSEN, runsOn: IN_THE_CLOUD, taskId: caller.taskId, prompt, branch: "two words" },
      "call-unreadable",
    ),
    { status: ACTION_RESULT_STATUS.REJECTED, reason: START_AGENT_REFUSAL.UNREADABLE },
  );

  const started = await call(
    AGENT_TOOL.START_AGENT,
    { ...CHOSEN, runsOn: IN_THE_CLOUD, taskId: caller.taskId, prompt, branch: STACKED_BRANCH },
    "call-stacked",
  );

  assert.equal(started.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(started));
  assert.ok(isRecord(started.agent) && isWireString(started.agent.id));
  assert.equal(agentSessions.sent.length, 1);

  const stored = Option.getOrThrow(await database.run(readAgent(caller.userId, started.agent.id)));
  assert.equal(stored.startBranch, STACKED_BRANCH);

  // The same call run again once the branch is gone answers the agent its start made.
  branches.length = 0;

  const again = await call(
    AGENT_TOOL.START_AGENT,
    { ...CHOSEN, runsOn: IN_THE_CLOUD, taskId: caller.taskId, prompt, branch: STACKED_BRANCH },
    "call-stacked",
  );

  assert.ok(isRecord(again.agent), JSON.stringify(again));
  assert.equal(again.agent.id, stored.id);
  assert.equal(agentSessions.sent.length, 1, "the call run again starts nothing");
});

test("list_models answers exactly the choices start_agent takes, as the caller's starter is offered them: every model and effort it lists starts an agent, a fast version the starter's key may not run is neither listed nor started on", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);

  const offered: readonly OfferedModel[] = [
    ...CATALOG,
    {
      id: OPUS_FAST,
      name: "Claude Opus 5.5 Fast",
      provider: MODEL_PROVIDER.ANTHROPIC,
      efforts: ["high"],
    },
    { id: SOL, name: "GPT-6.1 Sol", provider: MODEL_PROVIDER.OPENAI, efforts: ["low", "high"] },
  ];

  // The starter's own Anthropic key, which its agents run on, was never granted fast mode.
  const owner = agents.caller.userId;

  const [anthropicRow] = (
    await database.run(listProviderKeyRows(owner, PROVIDER_KEY_KIND.API_KEY))
  ).filter((row) => row.provider === PROVIDER_KEY_PROVIDER.ANTHROPIC);

  assert.ok(anthropicRow !== undefined);
  await database.run(
    setProviderKeyFastAccess(
      owner,
      PROVIDER_KEY_PROVIDER.ANTHROPIC,
      anthropicRow.sealedKey,
      FAST_ACCESS.NOT_ENABLED,
    ),
  );
  const catalog = modelCatalogOf(offered);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services, catalog);

  const listed = await call(AGENT_TOOL.LIST_MODELS, {});
  assert.deepEqual(listed, {
    status: ACTION_RESULT_STATUS.ACCEPTED,
    models: [
      {
        id: OPUS,
        name: "Opus 5.5",
        efforts: ["low", "medium", "high", "max"],
        contextWindows: [],
        payers: ["api_key"],
      },
      {
        id: SOL,
        name: "GPT-6.1 Sol",
        efforts: ["low", "high"],
        contextWindows: [],
        payers: ["api_key"],
      },
    ],
    default: {
      model: OPUS,
      modelName: "Opus 5.5",
      effort: "high",
      contextWindow: null,
      offered: true,
    },
  });

  let calls = 0;

  for (const model of [OPUS, SOL]) {
    for (const effort of model === OPUS ? ["low", "medium", "high", "max"] : ["low", "high"]) {
      calls += 1;

      const started = await call(
        AGENT_TOOL.START_AGENT,
        {
          ...MODE,
          runsOn: IN_THE_CLOUD,
          taskId: agents.caller.taskId,
          branch: DEFAULT_BRANCH,
          prompt: PROMPT,
          model,
          effort,
        },
        `call-${calls}`,
      );

      assert.equal(started.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(started));
      assert.ok(isRecord(started.agent));
      assert.deepEqual([started.agent.model, started.agent.effort], [model, effort]);
    }
  }

  const fast = await call(
    AGENT_TOOL.START_AGENT,
    {
      ...MODE,
      runsOn: IN_THE_CLOUD,
      taskId: agents.caller.taskId,
      branch: DEFAULT_BRANCH,
      prompt: PROMPT,
      model: OPUS_FAST,
      effort: "high",
    },
    "call-fast",
  );

  assert.equal(fast.status, ACTION_RESULT_STATUS.REJECTED);
  // The refusal lists the choices list_models does, and not the version it refused.
  assert.ok(
    String(fast.reason).endsWith(
      "The choices are: anthropic/claude-opus-5.5 (low, medium, high, max); openai/gpt-6.1-sol (low, high).",
    ),
    String(fast.reason),
  );

  // A Claude subscription the starter adds beside its key is a second payer of Claude's models alone, named by kind.
  await database.run(
    saveProviderKey(
      owner,
      PROVIDER_KEY_PROVIDER.ANTHROPIC,
      PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
      { keyVersion: 1, sealedDataKey: "sealed-data-key", sealedKey: "sealed-setup-token" },
      "sk-ant-oat01…fake",
      null,
      new Date(0),
    ),
  );
  const withPlan = await call(AGENT_TOOL.LIST_MODELS, {});
  assert.deepEqual(
    Array.isArray(withPlan.models)
      ? withPlan.models.map((model) => isRecord(model) && [model.id, model.payers])
      : [],
    [
      [OPUS, ["subscription", "api_key"]],
      [SOL, ["api_key"]],
    ],
  );
});

test("list_models says the default is no longer offered where the catalog dropped it, a start on a model it does not offer is refused with the choices, and it refuses to list from a catalog it cannot read", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);

  const sol: OfferedModel = {
    id: SOL,
    name: "GPT-6.1 Sol",
    provider: MODEL_PROVIDER.OPENAI,
    efforts: ["low", "high"],
  };

  const call = await peerCaller(
    hostOf(),
    agents.caller,
    agentSessions.services,
    modelCatalogOf([sol]),
  );

  const listed = await call(AGENT_TOOL.LIST_MODELS, {});
  assert.deepEqual(listed.default, {
    model: OPUS,
    modelName: "Opus 5.5",
    effort: "high",
    contextWindow: null,
    offered: false,
  });

  // A refusal lists the models the start was checked against, even where the catalog fails on any later read.
  let reads = 0;

  const flaky = Layer.succeed(ModelCatalog, {
    read: Effect.suspend(() => {
      reads += 1;

      return reads === 1
        ? Effect.succeed([sol])
        : Effect.fail(new ModelCatalogUnavailable({ cause: "offline" }));
    }),
    held: Effect.succeed([sol]),
  });

  const once = await peerCaller(hostOf(), agents.caller, agentSessions.services, flaky);

  const refused = await once(
    AGENT_TOOL.START_AGENT,
    {
      ...MODE,
      runsOn: IN_THE_CLOUD,
      taskId: agents.caller.taskId,
      branch: DEFAULT_BRANCH,
      prompt: PROMPT,
      model: SOL,
      effort: "max",
    },
    "call-max",
  );

  assert.equal(refused.status, ACTION_RESULT_STATUS.REJECTED);
  assert.ok(String(refused.reason).endsWith("The choices are: openai/gpt-6.1-sol (low, high)."));

  const unreadable = Layer.succeed(ModelCatalog, {
    read: Effect.fail(new ModelCatalogUnavailable({ cause: "offline" })),
    held: Effect.succeed([]),
  });

  const blind = await peerCaller(hostOf(), agents.caller, agentSessions.services, unreadable);
  assert.deepEqual(await blind(AGENT_TOOL.LIST_MODELS, {}), {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: LIST_MODELS_REFUSAL.UNAVAILABLE,
  });
});

/** An agent's turn that ended on the words given, so the agent reads as done and has a message to fork at. */
async function saidTurnOn(agent: StartedAgent, words: string): Promise<void> {
  const answer = new AssistantMessageBuilder();
  answer.stepStart();
  answer.text(words);
  await answeredTurnOn(agent, answer);
}

/** The words of the newest session the harness was asked to open. */
function openingWords(sent: Awaited<ReturnType<typeof fakeCoderSessions>>["sent"]): string {
  const opening = sent.findLast((each) => each.path === SESSIONS_PATH);

  return JSON.stringify(JSON.parse(opening?.body ?? "{}").message);
}

/** The agent a start answered, as the store holds it. */
async function storedStart(userId: string, started: WireRecord) {
  assert.equal(started.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(started));
  assert.ok(isRecord(started.agent) && isWireString(started.agent.id));

  return Option.getOrThrow(await database.run(readAgent(userId, started.agent.id)));
}

test("start_agent continues a teammate's agent that ended, on that agent's own task, handed its transcript and named after it; the same call run again answers the agent it made, and a second continue starts another, its answer, and that call's run again, naming the first", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const { caller, teammates } = agents;
  await database.run(fillAgentTitle(teammates.userId, teammates.id, "Invoice export"));
  await saidTurnOn(teammates, "The export is half done; the CSV writer is next.");
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), caller, agentSessions.services);

  const from = { agentId: teammates.id, mode: "continue" };
  const taskId = teammates.taskId;

  const started = await call(
    AGENT_TOOL.START_AGENT,
    { ...MODE, taskId, from, note: NOTE },
    "call-continue",
  );

  const stored = await storedStart(caller.userId, started);
  assert.equal(stored.taskId, tasks.billing, "the task is the source's own");
  assert.equal(stored.startedFrom?.agentId, teammates.id);
  assert.equal(stored.startedFrom?.messageId, undefined);
  assert.equal(stored.title, "Invoice export (continued)");
  const words = openingWords(agentSessions.sent);
  assert.ok(words.includes("the CSV writer is next"), words);
  assert.ok(words.includes(NOTE) && words.includes(caller.id), words);

  const again = await call(
    AGENT_TOOL.START_AGENT,
    { ...MODE, taskId, from, note: NOTE },
    "call-continue",
  );

  assert.ok(isRecord(again.agent), JSON.stringify(again));
  assert.equal(again.agent.id, stored.id);
  const openings = agentSessions.sent.filter((each) => each.path === SESSIONS_PATH).length;

  assert.equal(
    agentSessions.sent.filter((each) => each.path === SESSIONS_PATH).length,
    openings,
    "the call run again opens no session",
  );
  assert.equal(again.earlierContinuations, undefined, "the first continue names none before it");

  const second = await call(
    AGENT_TOOL.START_AGENT,
    { ...MODE, taskId, from },
    "call-continue-again",
  );

  const secondStored = await storedStart(caller.userId, second);
  assert.notEqual(secondStored.id, stored.id, "a second continue is an agent of its own");
  assert.equal(secondStored.startedFrom?.agentId, teammates.id);
  assert.equal(secondStored.taskId, tasks.billing);
  assert.equal(
    agentSessions.sent.filter((each) => each.path === SESSIONS_PATH).length,
    openings + 1,
    "and opens a session of its own",
  );
  const first = { id: stored.id, title: "Invoice export (continued)" };
  assert.deepEqual(second.earlierContinuations, [first]);

  const secondAgain = await call(
    AGENT_TOOL.START_AGENT,
    { ...MODE, taskId, from },
    "call-continue-again",
  );

  assert.ok(isRecord(secondAgain.agent), JSON.stringify(secondAgain));
  assert.equal(secondAgain.agent.id, secondStored.id, "the call run again answers what it made");
  assert.deepEqual(secondAgain.earlierContinuations, [first], "naming the first as it did");
});

test("start_agent forks an agent at one of its messages that read_agent names, while that agent still works, and leaves the agent going on", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const { caller, teammates } = agents;
  await saidTurnOn(teammates, "First I tried the streaming writer.");
  await saidTurnOn(teammates, "Then I switched to a buffered one.");
  await turnOn(teammates, false);
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), caller, agentSessions.services);

  const read = await call(AGENT_TOOL.READ_AGENT, { agentId: teammates.id });
  const [messageId] = tailMessageIds(read);
  assert.ok(messageId !== undefined);

  const started = await call(
    AGENT_TOOL.START_AGENT,
    { ...MODE, taskId: teammates.taskId, from: { agentId: teammates.id, mode: "fork", messageId } },
    "call-fork",
  );

  const stored = await storedStart(caller.userId, started);
  assert.equal(stored.taskId, tasks.billing);
  assert.deepEqual(stored.startedFrom?.messageId, messageId);
  const words = openingWords(agentSessions.sent);
  assert.ok(words.includes("streaming writer"), words);
  assert.ok(!words.includes("buffered one"), "a fork is handed the transcript up to its message");
  assert.ok(
    !agentSessions.sent.some((each) => each.path.endsWith("/cancel")),
    "a fork leaves its source going on",
  );
});

test("start_agent from another agent refuses, in words the model acts on and starting nothing, an agent of no workspace of the caller's, a message none of the source's, a prompt, a branch, or a new task beside it, the caller continuing itself, a source still working, no task named, a task other than the source's, and an archived task", async () => {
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
  // A from must say how it takes the agent over, and a fork where.
  await refused({ taskId: teammates.taskId, from: { agentId: teammates.id } }, R.FROM_UNREADABLE);
  const forkNowhere = { agentId: teammates.id, mode: "fork" };
  await refused({ taskId: teammates.taskId, from: forkNowhere }, R.FROM_UNREADABLE);
  await refused({ ...theirs, prompt: "Do it again." }, R.FROM_WITH_PROMPT);
  await refused({ ...theirs, branch: STACKED_BRANCH }, R.FROM_WITH_PROMPT);
  await refused(
    { taskId: caller.taskId, from: { agentId: caller.id, mode: "continue" } },
    R.SELF_CONTINUE,
  );
  // A teammate's agent with no turn yet is still starting, and one whose turn runs is working.
  await refused(theirs, R.SOURCE_RUNNING);
  await turnOn(teammates, false);
  await refused(theirs, R.SOURCE_RUNNING);
  await saidTurnOn(teammates, "Stopped for the day.");
  // A start names its task, from another agent as on its own, rather than landing on the caller's.
  await refused({ from: { agentId: teammates.id, mode: "continue" } }, R.NO_TASK);
  await refused({ prompt: "Do it again.", branch: DEFAULT_BRANCH }, R.NO_TASK);
  await refused(
    { from: { agentId: teammates.id, mode: "continue" }, taskId: tasks.invitations },
    R.SOURCE_OTHER_TASK,
  );
  assert.equal(agentSessions.sent.length, 0, "no refusal opens a session");
});

test("start_agent refuses a coder continuing the agent that started it, directly or through the coder between them, starting nothing, and still forks it", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const { caller } = agents;

  const starter = await claimed(caller.userId, {
    ...AGENT_CHOICE,
    idempotencyKey: randomUUID(),
    taskId: tasks.invitations,
    descriptionSnapshot: "# Teammate invitations",
    prompt: null,
    runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
  });

  const coder = await claimed(caller.userId, {
    ...AGENT_CHOICE,
    idempotencyKey: randomUUID(),
    taskId: tasks.invitations,
    descriptionSnapshot: "# Teammate invitations",
    prompt: null,
    startedByAgentId: starter.id,
    runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
  });

  const grandchild = await claimed(caller.userId, {
    ...AGENT_CHOICE,
    idempotencyKey: randomUUID(),
    taskId: tasks.invitations,
    descriptionSnapshot: "# Teammate invitations",
    prompt: null,
    startedByAgentId: coder.id,
    runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
  });

  await saidTurnOn(starter, "Handed the invitations on.");
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), coder, agentSessions.services);
  const deepCall = await peerCaller(hostOf(), grandchild, agentSessions.services);
  const [messageId] = tailMessageIds(await call(AGENT_TOOL.READ_AGENT, { agentId: starter.id }));
  assert.ok(messageId !== undefined);

  assert.deepEqual(
    await call(
      AGENT_TOOL.START_AGENT,
      { ...MODE, taskId: starter.taskId, from: { agentId: starter.id, mode: "continue" } },
      "call-up",
    ),
    {
      status: ACTION_RESULT_STATUS.REJECTED,
      reason: START_AGENT_REFUSAL.STARTER_CONTINUE,
    },
  );
  assert.deepEqual(
    await deepCall(
      AGENT_TOOL.START_AGENT,
      { ...MODE, taskId: starter.taskId, from: { agentId: starter.id, mode: "continue" } },
      "call-up-deep",
    ),
    { status: ACTION_RESULT_STATUS.REJECTED, reason: START_AGENT_REFUSAL.STARTER_CONTINUE },
  );
  assert.equal(agentSessions.sent.length, 0, "no refusal opens a session");

  const forked = await call(AGENT_TOOL.START_AGENT, {
    ...MODE,
    taskId: starter.taskId,
    from: { agentId: starter.id, mode: "fork", messageId },
  });

  assert.equal(forked.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(forked));
});

/** A teammate's agent on the task given, started on the branch given, its session recorded. */
async function agentOnBranch(
  userId: string,
  taskId: string,
  branch: string,
): Promise<StartedAgent> {
  return claimed(userId, {
    ...AGENT_CHOICE,
    idempotencyKey: randomUUID(),
    taskId: taskId,
    descriptionSnapshot: "# Billing",
    prompt: null,
    startBranch: branch,
    runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
  });
}

test("start_agent continuing an agent started on a branch clones the new agent at that branch, or at the default branch where GitHub no longer holds it", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const { caller, teammates } = agents;
  const held = await agentOnBranch(teammates.userId, tasks.billing, STACKED_BRANCH);
  const gone = await agentOnBranch(teammates.userId, tasks.billing, "luke/merged-and-deleted");
  await saidTurnOn(held, "The base is in review.");
  await saidTurnOn(gone, "The base merged.");
  const agentSessions = await fakeCoderSessions(workspaceId, [STACKED_BRANCH]);
  const call = await peerCaller(hostOf(), caller, agentSessions.services);

  const onHeld = await call(
    AGENT_TOOL.START_AGENT,
    { ...MODE, taskId: held.taskId, from: { agentId: held.id, mode: "continue" } },
    "call-held",
  );

  const stored = await storedStart(caller.userId, onHeld);
  assert.equal(stored.startedFrom?.agentId, held.id);
  assert.equal(stored.startBranch, STACKED_BRANCH);

  const onGone = await call(
    AGENT_TOOL.START_AGENT,
    { ...MODE, taskId: gone.taskId, from: { agentId: gone.id, mode: "continue" } },
    "call-gone",
  );

  assert.equal((await storedStart(caller.userId, onGone)).startBranch, null);
});

test("start_agent refuses to continue an agent whose session died while it still reads running, until stop_agent settles it, and then continues it", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const { caller, teammates } = agents;
  await saidTurnOn(teammates, "Halfway through the CSV writer.");
  await turnOn(teammates, false);
  const agentSessions = await fakeCoderSessions(workspaceId, [], undefined, "no_active_turn");
  const call = await peerCaller(hostOf(), caller, agentSessions.services);
  const from = { agentId: teammates.id, mode: "continue" };
  const taskId = teammates.taskId;

  assert.deepEqual(await call(AGENT_TOOL.START_AGENT, { ...MODE, taskId, from }, "call-1"), {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: START_AGENT_REFUSAL.SOURCE_RUNNING,
  });
  // The harness runs no turn on the dead session, so the Stop stops nothing there, yet the turn reads canceled.
  const stopped = await call(AGENT_TOOL.STOP_AGENT, { agentId: teammates.id }, "call-2");
  assert.equal(stopped.stopped, false, JSON.stringify(stopped));
  assert.ok(isRecord(stopped.agent));
  assert.equal(stopped.agent.status, AGENT_STATUS.CANCELED);

  const continued = await call(AGENT_TOOL.START_AGENT, { ...MODE, taskId, from }, "call-3");
  const stored = await storedStart(caller.userId, continued);
  assert.equal(stored.taskId, tasks.billing);
  assert.equal(stored.startedFrom?.agentId, teammates.id);
  assert.ok(openingWords(agentSessions.sent).includes("CSV writer"));
});

test("start_agent from a source whose transcript does not fit the new agent's window hands it Vespin's summary of the steps left out, written on the deployment's summary model", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const { caller, teammates } = agents;
  await database.run(
    Effect.flatMap(Database, (db) =>
      db
        .update(agentTable)
        .set({ model: SMALL_WINDOW.model })
        .where(eq(agentTable.id, teammates.id)),
    ),
  );

  for (let turn = 0; turn < 30; turn += 1) {
    await saidTurnOn(teammates, `Step ${turn}. ${"x".repeat(5_000)}`);
  }

  const recap = "Recap: the teammate asked for step after step.";

  const summaryModel: SummaryModelOf = () =>
    Effect.succeed({
      model: new MockLanguageModelV4({
        doGenerate: async () => ({
          content: [{ type: "text", text: recap }],
          finishReason: { unified: "stop", raw: "stop" },
          usage: {
            inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
            outputTokens: { total: 1, text: 1, reasoning: 0 },
          },
          warnings: [],
        }),
      }),
      providerOptions: {},
    });

  const agentSessions = await fakeCoderSessions(workspaceId);

  const small: OfferedModel = {
    id: SMALL_WINDOW.model,
    name: "Claude Sonnet 4.9",
    provider: MODEL_PROVIDER.ANTHROPIC,
    efforts: ["low", "high"],
    contextWindow: SMALL_WINDOW.tokens,
  };

  const catalog = modelCatalogOf([...CATALOG, small]);
  const call = await peerCaller(hostOf(summaryModel), caller, agentSessions.services, catalog);

  await storedStart(
    caller.userId,
    await call(
      AGENT_TOOL.START_AGENT,
      { ...MODE, taskId: teammates.taskId, from: { agentId: teammates.id, mode: "continue" } },
      "call-long",
    ),
  );
  const words = openingWords(agentSessions.sent);
  assert.ok(words.includes(recap), "the steps left out are summarized");
  assert.ok(words.includes("Step 29."), "the newest steps are kept whole");
});

test("list_tasks names the open tasks of the caller's workspace, its own marked, and none of another's; start_agent starts on another of them by its taskId, refuses one of another workspace, and one a run's agent starts beside itself belongs to that run, or to a later run handed that agent", async () => {
  const { workspaceId, elsewhere, plans: taskIds, agents } = await openWorkspaces();
  const { caller } = agents;
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), caller, agentSessions.services);

  const listed = await call(AGENT_TOOL.LIST_TASKS, {});
  assert.equal(listed.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(listed));
  assert.ok(Array.isArray(listed.tasks));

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

  // Narrowed by words of a name, whatever their case, and paged by an offset.
  const billing = await call(AGENT_TOOL.LIST_TASKS, { nameContains: "BILL" });
  assert.deepEqual(
    Array.isArray(billing.tasks) ? billing.tasks.map((task) => isRecord(task) && task.id) : [],
    [taskIds.billing],
  );
  assert.equal(billing.nextOffset, null);
  const paged = await call(AGENT_TOOL.LIST_TASKS, { offset: 1 });
  assert.equal(Array.isArray(paged.tasks) ? paged.tasks.length : -1, 1);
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
      branch: DEFAULT_BRANCH,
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

  // The same call run again answers the agent it made, and starts nothing.
  const again = await call(
    AGENT_TOOL.START_AGENT,
    {
      ...CHOSEN,
      runsOn: IN_THE_CLOUD,
      taskId: taskIds.billing,
      branch: DEFAULT_BRANCH,
      prompt: "Add the invoice export.",
    },
    "call-billing",
  );

  assert.ok(isRecord(again.agent), JSON.stringify(again));
  assert.equal(again.agent.id, started.agent.id);
  // Once its task has moved to another workspace, its agents with it as a move takes them, the call
  // tells nothing of that agent and still starts none.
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
        branch: DEFAULT_BRANCH,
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
        branch: DEFAULT_BRANCH,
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

  // A run's agent on the task its run made starts one beside itself there, which belongs to its run too.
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
          branch: DEFAULT_BRANCH,
          prompt: "Sweep.",
        },
        "call-beside",
      ),
    ),
    [taskIds.invitations, workspaceId, RELAY_FULL_NAME, run],
  );

  // A later run handed to the same agent, as a same-agent automation hands each run, owns the
  // agents it starts from then on, from the run's claim on, before the run holds the agent.
  assert.ok(await database.run(claimAutomationRun(later, runAgent.id)));
  assert.deepEqual(
    await placeOf(
      await fromRunTask(
        AGENT_TOOL.START_AGENT,
        {
          ...CHOSEN,
          runsOn: IN_THE_CLOUD,
          taskId: runAgent.taskId,
          branch: DEFAULT_BRANCH,
          prompt: "Sweep.",
        },
        "call-later",
      ),
    ),
    [taskIds.invitations, workspaceId, RELAY_FULL_NAME, later],
  );
  assert.equal(agentSessions.sent.length, 3);
});

/** The ids of the tasks of the workspace the account reads under the name, newest first. */
async function tasksNamed(userId: string, workspaceId: string, name: string): Promise<string[]> {
  const listed = await database.run(listTasks(userId));

  return listed
    .filter((each) => each.workspaceId === workspaceId && each.name === name)
    .map((each) => each.id);
}

test("create_task makes a task in the caller's workspace for the member the agent acts for, on the repository named or none, refusing one that names no repository or status, with the brief and description given and no agent on it, once under the call's key; start_agent then starts on it by its id", async () => {
  const { workspaceId, elsewhere, plans: tasks, agents } = await openWorkspaces();
  // Bob's agent on Alice's task: the task it makes is Bob's, not the owner's of the task it works on.
  const bob = agents.teammates.userId;
  const caller = await agentOn(bob, tasks.invitations);
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), caller, agentSessions.services);
  const name = "Invite expiry migration";
  // A description handed with its # title keeps its body alone, the task's name standing for the title.
  const body = "## Goal\n\nAdd the invitation's expiry.";
  const description = `# ${name}\n\n${body}`;
  const countedBefore = tasksCounted(bob);

  const made = await call(
    AGENT_TOOL.CREATE_TASK,
    {
      name: ` ${name} `,
      repository: RELAY_FULL_NAME,
      status: TASK_STATUS.TODO,
      brief: "Invites should lapse after a week.",
      description,
    },
    "call-new",
  );

  assert.equal(made.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(made));
  assert.ok(isRecord(made.task) && isWireString(made.task.id), JSON.stringify(made));
  const taskId = made.task.id;
  const stored = Option.getOrThrow(await database.run(readTask(bob, taskId)));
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
    [stored.ownerId, stored.task.workspaceId, stored.task.repository, stored.text, stored.brief],
    [bob, workspaceId, RELAY_FULL_NAME, body, "Invites should lapse after a week."],
  );
  // Its description's first revision is the calling agent's, as its history shows it.
  const history = await database.run(listRevisions(bob, taskId));
  assert.deepEqual(
    history.revisions.map((revision) => revision.agentId),
    [caller.id],
  );
  // It names the agent that made it for Bob, which the window draws apart from a task Bob made by hand.
  assert.deepEqual(stored.task.origin, { actor: DESCRIPTION_ACTOR.AGENT, agentId: caller.id });
  assert.equal(agentSessions.sent.length, 0, "a task is made with no agent on it");
  // It stands in the workspace's list as any task does, for a teammate too, and in no other workspace.
  const alice = agents.caller.userId;
  assert.deepEqual(await tasksNamed(alice, workspaceId, name), [taskId]);
  assert.deepEqual(await tasksNamed(alice, elsewhere, name), []);

  // A call naming the field as it was named before the rename makes nothing, and says what it is named now.
  const retired = await call(
    AGENT_TOOL.CREATE_TASK,
    { name: "Seats", status: TASK_STATUS.TODO, plan: "## Goal" },
    "call-plan",
  );

  assert.equal(retired.status, ACTION_RESULT_STATUS.REJECTED);
  assert.equal(retired.reason, CREATE_TASK_REFUSAL.RENAMED_DESCRIPTION);

  // A title in a description written with CRLF line ends is dropped as well.
  const crlf = await call(
    AGENT_TOOL.CREATE_TASK,
    {
      name: "Seats",
      repository: null,
      status: TASK_STATUS.TODO,
      description: "\r\n# Seats\r\n\r\n## Goal\r\n\r\nBill by seat.",
    },
    "call-crlf",
  );

  assert.ok(isRecord(crlf.task) && isWireString(crlf.task.id), JSON.stringify(crlf));
  assert.equal(
    Option.getOrThrow(await database.run(readTask(bob, crlf.task.id))).text,
    "## Goal\r\n\r\nBill by seat.",
  );

  // A line opening on # that is no Markdown title is the description's own, and stays.
  const kept = await call(
    AGENT_TOOL.CREATE_TASK,
    {
      name: "Limits",
      repository: null,
      status: TASK_STATUS.TODO,
      description: "#define MAX 10\n\n## Goal\n\nUpdate limits.",
    },
    "call-define",
  );

  assert.ok(isRecord(kept.task) && isWireString(kept.task.id), JSON.stringify(kept));
  assert.equal(
    Option.getOrThrow(await database.run(readTask(bob, kept.task.id))).text,
    "#define MAX 10\n\n## Goal\n\nUpdate limits.",
  );

  // The same call run again, even twice at once, answers the task it made, and makes no second.
  const sameAsked = { name, repository: RELAY_FULL_NAME, status: TASK_STATUS.TODO };

  const again = await Promise.all([
    call(AGENT_TOOL.CREATE_TASK, sameAsked, "call-new"),
    call(AGENT_TOOL.CREATE_TASK, sameAsked, "call-new"),
  ]);

  assert.deepEqual(again, [made, made]);

  const raced = { name: "Raced", repository: null, status: TASK_STATUS.TODO };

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

  // A start on it by its id, as any other task of the workspace.
  const started = await call(
    AGENT_TOOL.START_AGENT,
    {
      ...CHOSEN,
      runsOn: IN_THE_CLOUD,
      taskId,
      branch: DEFAULT_BRANCH,
      prompt: "Write the migration.",
    },
    "call-start",
  );

  assert.ok(isRecord(started.agent) && isWireString(started.agent.id), JSON.stringify(started));
  assert.equal(
    Option.getOrThrow(await database.run(readAgent(bob, started.agent.id))).taskId,
    taskId,
  );

  // None names no repository, and one the installation does not reach makes nothing.
  const bare = await call(
    AGENT_TOOL.CREATE_TASK,
    { name: "Bare", repository: null, status: TASK_STATUS.TODO },
    "call-bare",
  );

  assert.ok(isRecord(bare.task), JSON.stringify(bare));
  assert.equal(bare.task.repository, null);
  assert.deepEqual(
    await call(
      AGENT_TOOL.CREATE_TASK,
      { name: "Away", repository: "Acme/Elsewhere", status: TASK_STATUS.TODO },
      "call-away",
    ),
    { status: ACTION_RESULT_STATUS.REJECTED, reason: UPDATE_TASK_REFUSAL.NOT_REACHABLE },
  );
  assert.deepEqual(await tasksNamed(bob, workspaceId, "Away"), []);

  // A make that names no repository is refused, rather than given the one the agent works in, as is one that names no status.
  assert.deepEqual(
    await call(
      AGENT_TOOL.CREATE_TASK,
      { name: "Unplaced", status: TASK_STATUS.TODO },
      "call-unplaced",
    ),
    { status: ACTION_RESULT_STATUS.REJECTED, reason: CREATE_TASK_REFUSAL.NO_REPOSITORY },
  );
  assert.deepEqual(
    await call(AGENT_TOOL.CREATE_TASK, { name: "Unplaced", repository: null }, "call-unstanding"),
    { status: ACTION_RESULT_STATUS.REJECTED, reason: CREATE_TASK_REFUSAL.NO_STATUS },
  );
  assert.deepEqual(await tasksNamed(bob, workspaceId, "Unplaced"), []);

  const valid = { repository: null, status: TASK_STATUS.TODO };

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

  // A start naming a key the tool's earlier words taught is refused with the key it meant.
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

  // An agent on no task has none to start beside, so a start naming no task is refused rather than made one.
  await database.run(
    Effect.flatMap(Database, (db) =>
      db.update(agentTable).set({ taskId: null }).where(eq(agentTable.id, caller.id)),
    ),
  );
  assert.deepEqual(
    await call(AGENT_TOOL.START_AGENT, { prompt: "Sweep the invites." }, "call-taskless"),
    { status: ACTION_RESULT_STATUS.REJECTED, reason: START_AGENT_REFUSAL.NO_OWN_TASK_NOR_BRANCH },
  );
  assert.equal(
    agentSessions.sent.length,
    1,
    "a taskless agent's start naming no task starts nothing",
  );
});

test("a Manager's create_task in a turn a teammate opened starts the task for them, assigned to them and under the Manager, its owner following nothing", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const alice = agents.caller.userId;
  const bob = agents.teammates.userId;
  const manager = await agentOn(alice, tasks.invitations);

  await database.run(
    Effect.gen(function* () {
      yield* (yield* Database)
        .update(agentTable)
        .set({
          kind: AGENT_KIND.MANAGER,
          taskId: null,
          face: { character: MANAGER_FACE_CHARACTER.CAT, color: MANAGER_FACE_COLOR.TEAL },
        })
        .where(eq(agentTable.id, manager.id));
      yield* openRunningTurn(manager, [{ member: bob }]);
    }),
  );

  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), manager, agentSessions.services);

  const made = await call(
    AGENT_TOOL.CREATE_TASK,
    { name: "Invite expiry", repository: null, status: TASK_STATUS.TODO },
    "call-asked",
  );

  assert.ok(isRecord(made.task) && isWireString(made.task.id), JSON.stringify(made));
  const stored = Option.getOrThrow(await database.run(readTask(bob, made.task.id)));
  assert.deepEqual(
    [stored.ownerId, stored.task.assignee?.userId, stored.task.origin],
    [bob, bob, { actor: DESCRIPTION_ACTOR.AGENT, agentId: manager.id }],
  );
  // A task a Manager makes naming no Manager is its own, and the answer names it by its agent link.
  assert.equal(stored.task.manager?.agentId, manager.id);
  assert.ok(
    isWireString(made.task.manager) && made.task.manager.endsWith(`/agent/${manager.id})`),
    JSON.stringify(made),
  );
  const followers = Option.getOrThrow(await database.run(listTaskFollowers(bob, made.task.id)));
  assert.deepEqual(
    followers.map((each) => each.userId),
    [bob],
  );
});

test("an agent whose starter has left the workspace makes no task in it", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.teammates, agentSessions.services);
  await database.run(leaveWorkspace(workspaceId, agents.teammates.userId));

  const refused = await call(AGENT_TOOL.CREATE_TASK, {
    name: "Left behind",
    repository: null,
    status: TASK_STATUS.TODO,
  });

  assert.equal(refused.status, ACTION_RESULT_STATUS.REJECTED, JSON.stringify(refused));
  assert.deepEqual(await tasksNamed(agents.caller.userId, workspaceId, "Left behind"), []);
});

test("create_task makes a task with its parent, sub-tasks, and blocks in one write, refusing a retired relation and taking the task back with one refused", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const alice = agents.caller.userId;

  const made = await call(
    AGENT_TOOL.CREATE_TASK,
    {
      name: "Invite expiry",
      repository: null,
      status: TASK_STATUS.TODO,
      blocks: [tasks.invitations],
    },
    "call-blocks",
  );

  assert.ok(isRecord(made.task) && isWireString(made.task.id), JSON.stringify(made));
  const read = await call(AGENT_TOOL.READ_TASK, { taskId: tasks.invitations });
  assert.ok(isRecord(read.task) && Array.isArray(read.task.blockedBy), JSON.stringify(read));
  assert.deepEqual(
    read.task.blockedBy.map((each) => (isRecord(each) ? each.id : undefined)),
    [made.task.id],
  );

  // A session that listed the tool when it took one relation is told the fields it takes now, and nothing is made.
  assert.deepEqual(
    await call(
      AGENT_TOOL.CREATE_TASK,
      {
        name: "Old relation",
        relation: { kind: TASK_CREATE_RELATION_KIND.BLOCKS, taskId: tasks.invitations },
      },
      "call-relation",
    ),
    { status: ACTION_RESULT_STATUS.REJECTED, reason: CREATE_TASK_REFUSAL.RENAMED_RELATION },
  );
  assert.deepEqual(await tasksNamed(alice, workspaceId, "Old relation"), []);

  // A task with a parent already takes no new one, and the task asked to be it is not left behind.
  const child = await call(
    AGENT_TOOL.CREATE_TASK,
    { name: "Child", status: TASK_STATUS.TODO, parentTaskId: tasks.invitations },
    "call-child",
  );

  assert.ok(isRecord(child.task) && isWireString(child.task.id), JSON.stringify(child));
  assert.deepEqual(
    await call(
      AGENT_TOOL.CREATE_TASK,
      { name: "Usurper", status: TASK_STATUS.TODO, subTaskIds: [child.task.id] },
      "call-usurper",
    ),
    { status: ACTION_RESULT_STATUS.REJECTED, reason: CREATE_TASK_REFUSAL.PARENT_HELD },
  );
  assert.deepEqual(await tasksNamed(alice, workspaceId, "Usurper"), []);

  // A child that waits on a sibling lands with both its parent and its block.
  const waiting = await call(
    AGENT_TOOL.CREATE_TASK,
    {
      name: "Waits on a sibling",
      status: TASK_STATUS.TODO,
      parentTaskId: tasks.invitations,
      blockedBy: [child.task.id],
    },
    "call-parent-and-block",
  );

  assert.ok(isRecord(waiting.task) && isWireString(waiting.task.id), JSON.stringify(waiting));
  const waited = await call(AGENT_TOOL.READ_TASK, { taskId: waiting.task.id });
  assert.ok(isRecord(waited.task) && Array.isArray(waited.task.blockedBy), JSON.stringify(waited));
  assert.deepEqual(
    [
      Option.getOrThrow(await database.run(readTaskHeader(alice, waiting.task.id))).parentTaskId,
      waited.task.blockedBy.map((each) => (isRecord(each) ? each.id : undefined)),
    ],
    [tasks.invitations, [child.task.id]],
  );
});

test("an agent whose starter has left the workspace reaches no other agent", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const host = hostOf();
  const call = await peerCaller(host, agents.teammates, agentSessions.services);
  await database.run(leaveWorkspace(workspaceId, agents.teammates.userId));

  // Its own agent is read on the same standing, so the call is refused as one that is no agent's.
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

test("an agent whose starter no longer sees its task keeps its own tools: it reads itself and messages an agent its starter still sees, while another agent of that starter reads it no longer", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const host = hostOf();
  const onBilling = await agentOn(agents.caller.userId, tasks.billing);
  // The task moves onto its owner's own token, which the caller's starter keeps none to read through.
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
});

test("archive_agent archives a teammate's idle agent on another task for the caller's starter, recording the calling agent and its reason, answers a call run again as done with the first record kept, and unarchive_agent brings it back with the record cleared", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  await turnOn(agents.teammates, true);
  const reason = "Its pull request merged.";

  const row = async () =>
    Option.getOrThrow(await database.run(readAgent(agents.teammates.userId, agents.teammates.id)));

  const archivedAs = (answer: WireRecord) => {
    assert.equal(answer.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(answer));

    return isRecord(answer.agent) ? answer.agent.archived : undefined;
  };

  const agentId = agents.teammates.id;

  const archive = (why: string, callId?: string) =>
    call(AGENT_TOOL.ARCHIVE_AGENT, { agentId, reason: why }, callId);

  const unarchive = (callId: string) => call(AGENT_TOOL.UNARCHIVE_AGENT, { agentId }, callId);

  assert.equal(archivedAs(await archive(reason)), true);

  const record = {
    by: AGENT_ARCHIVER.AGENT,
    userId: agents.caller.userId,
    agentId: agents.caller.id,
    agentName: agents.caller.name,
    reason,
  };

  assert.ok((await row()).archivedAt !== null);
  assert.deepEqual((await row()).archivedBy, record);
  assert.equal(archivedAs(await archive("Again.", "call-2")), true);
  assert.deepEqual((await row()).archivedBy, record, "a second archive keeps the first record");

  // An unarchive brings it back with the record cleared, and again is done.
  assert.equal(archivedAs(await unarchive("call-3")), false);
  assert.deepEqual([(await row()).archivedAt, (await row()).archivedBy], [null, null]);
  assert.equal(archivedAs(await unarchive("call-4")), false);
});

test("archive_agent's archive of a teammate's agent on its starter's device queues that device a discard line", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const { teammates } = agents;
  const deviceId = randomUUID();
  await database.run(
    Effect.gen(function* () {
      yield* registerDevice(teammates.userId, {
        id: deviceId,
        name: "Studio",
        ...DEVICE_LAYOUT,
        capabilities: [DEVICE_CAPABILITY.DISCARD],
      });
      const db = yield* Database;
      yield* db
        .update(agentTable)
        .set({ machine: AGENT_MACHINE.DEVICE, deviceId })
        .where(eq(agentTable.id, teammates.id));
    }),
  );
  await turnOn(teammates, true);

  await call(AGENT_TOOL.ARCHIVE_AGENT, { agentId: teammates.id, reason: "Merged." });

  const waiting = await database.run(deviceAgentLinesWaiting(teammates.userId, deviceId));
  assert.deepEqual(
    waiting.map((line) => [line.agentId, line.kind]),
    [[teammates.id, DEVICE_AGENT_LINE_KIND.DISCARD]],
  );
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

test("archive_agent and update_agent leave a member's Chief of Staff unarchived and under its fixed name", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const chief = await database.run(openChiefOfStaff(agents.caller.userId, workspaceId));

  assert.deepEqual(await call(AGENT_TOOL.ARCHIVE_AGENT, { agentId: chief.id, reason: "Done." }), {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: ARCHIVE_AGENT_REFUSAL.CHIEF_OF_STAFF,
  });
  assert.deepEqual(await call(AGENT_TOOL.UPDATE_AGENT, { agentId: chief.id, title: "Ops" }), {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: UPDATE_AGENT_REFUSAL.CHIEF_OF_STAFF_NAME,
  });

  const read = Option.getOrThrow(await database.run(readAgent(chief.userId, chief.id)));
  assert.deepEqual(
    { archivedAt: read.archivedAt, title: read.title },
    { archivedAt: null, title: chief.title },
  );
});

test("update_task marks a task done as the member's menu does, withdrawing the asks still open on its threads", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const owner = agents.teammates.userId;
  await database.run(
    postInboxThread(
      { userId: owner, taskId: tasks.billing, agentId: agents.teammates.id },
      {
        key: "try-billing",
        title: "Try seat billing by hand",
        body: "No agent could run the app.",
        ask: { type: INBOX_ASK.DO, steps: ["Add a seat and open the invoice."] },
      },
    ),
  );

  const threadStatus = async () =>
    (await database.run(taskInboxItems(owner, tasks.billing))).find(
      ({ key }) => key === "try-billing",
    )?.status;

  assert.equal(await threadStatus(), INBOX_STATUS.OPEN);

  const done = await call(AGENT_TOOL.UPDATE_TASK, {
    taskId: tasks.billing,
    status: TASK_STATUS.DONE,
  });

  assert.equal(done.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(done));
  assert.equal(
    Option.getOrThrow(await database.run(readTask(owner, tasks.billing))).task.status,
    TASK_STATUS.DONE,
  );
  assert.equal(await threadStatus(), INBOX_STATUS.CLOSED);
});

test("update_task renames a task, pins it for the caller's starter alone, sets its repository only where the workspace's installation reaches it and clears it, and renames the caller's own task, as the member's menu does", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);

  const update = (changes: WireRecord, key: string) =>
    call(AGENT_TOOL.UPDATE_TASK, { taskId: tasks.billing, ...changes }, key);

  const readBy = async (userId: string) =>
    Option.getOrThrow(await database.run(readTask(userId, tasks.billing))).task;

  const renamed = await update({ name: "Seat billing", pinned: true }, "call-1");
  assert.equal(renamed.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(renamed));
  assert.deepEqual(
    isRecord(renamed.task) ? [renamed.task.name, renamed.task.pinned, renamed.already] : [],
    ["Seat billing", true, false],
  );
  assert.equal((await readBy(agents.teammates.userId)).name, "Seat billing");
  assert.ok((await readBy(agents.caller.userId)).pinnedAt !== undefined);
  assert.equal((await readBy(agents.teammates.userId)).pinnedAt, undefined, "the owner's own pin");
  assert.equal(
    (await update({ name: "Seat billing", pinned: true }, "call-2")).already,
    true,
    "a change already standing answers as done",
  );

  assert.deepEqual(await update({ repository: "Acme/Elsewhere" }, "call-3"), {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: UPDATE_TASK_REFUSAL.NOT_REACHABLE,
  });
  assert.equal((await readBy(agents.caller.userId)).repository, RELAY_FULL_NAME);
  const cleared = await update({ repository: null }, "call-4");
  assert.equal(isRecord(cleared.task) && cleared.task.repository, null, JSON.stringify(cleared));
  const set = await update({ repository: RELAY_FULL_NAME }, "call-5");
  assert.equal(isRecord(set.task) && set.task.repository, RELAY_FULL_NAME, JSON.stringify(set));
  // The repository named in another casing is GitHub's same one, which already stands.
  const again = await update({ repository: RELAY_FULL_NAME.toLowerCase() }, "call-5b");
  assert.deepEqual(
    [isRecord(again.task) && again.task.repository, again.already],
    [RELAY_FULL_NAME, true],
    JSON.stringify(again),
  );

  // The caller's own task, recorded as reached on its owner's token, is confirmed again through the App.
  const ownRepository = (key: string) =>
    call(AGENT_TOOL.UPDATE_TASK, { taskId: tasks.invitations, repository: RELAY_FULL_NAME }, key);

  await database.run(
    updateTask(agents.caller.userId, tasks.invitations, {
      repository: RELAY_FULL_NAME,
      githubAccess: GITHUB_ACCESS.TOKEN,
    }),
  );
  const reached = await ownRepository("call-5c");
  assert.equal(reached.already, false, JSON.stringify(reached));

  const recorded = Option.getOrThrow(
    await database.run(readTask(agents.caller.userId, tasks.invitations)),
  );

  assert.equal(recorded.githubAccess, GITHUB_ACCESS.APP);
  assert.equal((await ownRepository("call-5d")).already, true);

  const own = await call(
    AGENT_TOOL.UPDATE_TASK,
    { taskId: tasks.invitations, name: "Invitations" },
    "call-6",
  );

  assert.equal(own.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(own));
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
  // A session offered the tool's earlier words may still send archived, which is refused rather than dropped.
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
    const read = Option.getOrThrow(await database.run(readTask(userId, taskId)));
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
      Array.isArray(side) ? side.map((each) => (isRecord(each) ? each.id : undefined)) : side;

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
    await database.run(readTask(agents.caller.userId, tasks.billing)),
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

test("update_task puts a task under a parent and takes it out with null, answering the parent as it then stands, and refuses a parent out of the workspace, in another repository, or under which the task would descend from itself, taking back the call's every change", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const { userId } = agents.caller;

  const apart = await database.run(
    createTask(userId, { organizationId: workspaceId, name: "Apart", repository: "acme/apart" }),
  );

  const rejected = (reason: string) => ({ status: ACTION_RESULT_STATUS.REJECTED, reason });

  const parentOf = async (taskId: string) =>
    Option.getOrThrow(await database.run(readTaskHeader(userId, taskId))).parentTaskId;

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
  const invitations = Option.getOrThrow(await database.run(readTask(userId, tasks.invitations)));
  assert.notEqual(
    invitations.task.name,
    "Seat invitations",
    "the refused parent took the rename back",
  );
  assert.deepEqual(
    await call(AGENT_TOOL.UPDATE_TASK, { taskId: tasks.billing, parentTaskId: apart.id }),
    rejected(UPDATE_TASK_REFUSAL.PARENT_REPOSITORY),
  );
  assert.deepEqual(
    await call(AGENT_TOOL.UPDATE_TASK, { taskId: tasks.billing, parentTaskId: tasks.elsewhere }),
    rejected(UPDATE_TASK_REFUSAL.NO_PARENT),
  );
  assert.equal(await parentOf(tasks.billing), tasks.invitations);

  const out = await call(
    AGENT_TOOL.UPDATE_TASK,
    { taskId: tasks.billing, parentTaskId: null },
    "call-3",
  );

  assert.ok(isRecord(out.task), JSON.stringify(out));
  assert.deepEqual([out.already, out.task.parentTaskId], [false, null]);
  assert.equal(await parentOf(tasks.billing), null);
});

/** The agent as the caller's `list_agents` and `read_agent` read it: its status, and why where it failed. */
async function standingAsRead(
  call: Awaited<ReturnType<typeof peerCaller>>,
  agentId: string,
): Promise<readonly unknown[]> {
  const listed = await call(AGENT_TOOL.LIST_AGENTS, {});

  const row = (Array.isArray(listed.agents) ? listed.agents : []).find(
    (agent) => isRecord(agent) && agent.id === agentId,
  );

  const read = await call(AGENT_TOOL.READ_AGENT, { agentId });
  const agent = isRecord(read.agent) ? read.agent : {};

  return [
    isRecord(row) ? row.status : undefined,
    isRecord(row) ? row.failureReason : undefined,
    agent.status,
    agent.failureReason,
  ];
}

/** The agent's turns, oldest first, each as its id, status, and failure word. */
async function turnsOf(agent: StartedAgent): Promise<readonly (readonly unknown[])[]> {
  const rows = await database.run(
    Database.use((db) =>
      db
        .select({ id: turns.id, status: turns.status, failure: turns.failure })
        .from(turns)
        .where(eq(turns.conversationId, agent.conversationId))
        .orderBy(asc(turns.queuedAt), asc(turns.id)),
    ),
  );

  return rows.map((row) => [row.id, row.status, row.failure ?? undefined]);
}

/** The openings the harness was asked for, each as the conversation it names and the words it carries. */
function openingsOf(
  agentSessions: Awaited<ReturnType<typeof fakeCoderSessions>>,
): readonly (readonly [string | null, string | null, string])[] {
  return agentSessions.sent
    .filter((sent) => sent.path === SESSIONS_PATH)
    .map(
      (sent) =>
        [
          sent.headers.get(HEADER.CONVERSATION),
          sent.headers.get(HEADER.TURN),
          JSON.stringify(JSON.parse(sent.body).message),
        ] as const,
    );
}

test("message_agent hands another agent of the workspace the words under the sender's mention link, closing on how to answer it by its id, and refuses the sender's own id and another workspace's agent", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const host = hostOf();

  const sent = await directMessage(host, agents.caller, agents.teammates, agentSessions.services);

  assert.equal(sent.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(sent));
  const words = sentWords(agentSessions.sent.at(-1)?.body);
  assert.match(
    words,
    new RegExp(
      `^${AGENT_MESSAGE_LEAD} · \\[@[^\\]]+\\]\\(https://vespin\\.dev/[^)]+/agent/${agents.caller.id}\\) to you:\\n\\n`,
      "u",
    ),
    words,
  );
  assert.ok(words.endsWith(`${NOTE}\n\n${agentMessageReplyLine(agents.caller.id)}`), words);

  // The other agent's row says another agent wrote it, so its window draws it as the sender's and no title is named from it.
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

  // An agent of another workspace is none of the caller's, even one its starter is also in.
  const sentBefore = agentSessions.sent.length;

  for (const other of [agents.otherWorkspaces, agents.strangers]) {
    assert.deepEqual(
      await directMessage(host, agents.caller, other, agentSessions.services, other.id),
      { status: ACTION_RESULT_STATUS.REJECTED, reason: MESSAGE_AGENT_REFUSAL.NO_AGENT },
    );
  }

  assert.equal(agentSessions.sent.length, sentBefore);
});

test("message_agent hands another member's Chief of Staff the words by its whole id, though list_agents lists it not and read_agent reads it not", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const host = hostOf();
  const chief = agents.teammates;
  await database.run(
    Database.use((db) =>
      db
        .update(agentTable)
        .set({
          kind: AGENT_KIND.MANAGER,
          taskId: null,
          managerRole: MANAGER_ROLE.CHIEF_OF_STAFF,
          servesUserId: chief.userId,
        })
        .where(eq(agentTable.id, chief.id)),
    ),
  );
  const call = await peerCaller(host, agents.caller, agentSessions.services);

  const listed = await call(AGENT_TOOL.LIST_AGENTS, {});
  assert.ok(Array.isArray(listed.agents), JSON.stringify(listed));
  assert.ok(
    !listed.agents.some((agent) => isRecord(agent) && agent.id === chief.id),
    JSON.stringify(listed),
  );
  assert.deepEqual(await call(AGENT_TOOL.READ_AGENT, { agentId: chief.id }), {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: AGENT_TOOL_REFUSAL.NO_AGENT,
  });

  const sent = await directMessage(host, agents.caller, chief, agentSessions.services);

  assert.equal(sent.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(sent));
  assert.ok(sentWords(agentSessions.sent.at(-1)?.body).includes(NOTE));

  // On a plan its member's alone, the teammate's message is refused rather than spending it.
  await database.run(
    Database.use((db) =>
      db
        .update(agentTable)
        .set({ payer: AGENT_PAYER.GEMINI_SUBSCRIPTION })
        .where(eq(agentTable.id, chief.id)),
    ),
  );
  assert.deepEqual(
    await directMessage(host, agents.caller, chief, agentSessions.services, "call-2"),
    { status: ACTION_RESULT_STATUS.REJECTED, reason: MESSAGE_AGENT_REFUSAL.NOT_PERMITTED },
  );
});

test("add_suggestion keeps the start or the send a suggestion runs, answers the link the agent writes it by, and refuses a send to the agent itself a field its kind does not take, or a start naming no model", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const owner = agents.caller.userId;
  await turnExperiment(workspaceId, owner, EXPERIMENT.REPLY_BUTTONS, true);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);

  const start = {
    kind: REPLY_BUTTON_ACTION.START,
    prompt: PROMPT,
    branch: DEFAULT_BRANCH,
    model: OPUS,
    effort: "high",
  };

  const send = { kind: REPLY_BUTTON_ACTION.SEND, agentId: agents.teammates.id, text: NOTE };

  for (const [label, action] of [
    ["Send the reminder", start],
    ["Tell billing", send],
  ] as const) {
    const made = await call(AGENT_TOOL.ADD_SUGGESTION, { label, action }, label);
    assert.equal(made.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(made));
    const link = readReplyButtonLink(String(made.link));
    assert.equal(link?.agentId, agents.caller.id);

    const kept = Option.getOrThrow(
      await database.run(readReplyButton(owner, link?.buttonId ?? "")),
    );

    assert.deepEqual({ label: kept.label, action: kept.action }, { label, action });
  }

  assert.deepEqual(
    await call(
      AGENT_TOOL.ADD_SUGGESTION,
      { label: "Tell myself", action: { ...send, agentId: agents.caller.id } },
      "self",
    ),
    { status: ACTION_RESULT_STATUS.REJECTED, reason: ADD_SUGGESTION_REFUSAL.SELF },
  );

  // A start on a task with a repository names its branch, never left to the default.
  const branchless = await call(
    AGENT_TOOL.ADD_SUGGESTION,
    {
      label: "Send it",
      action: { kind: REPLY_BUTTON_ACTION.START, prompt: PROMPT, model: OPUS, effort: "high" },
    },
    "branchless",
  );

  assert.equal(branchless.status, ACTION_RESULT_STATUS.REJECTED);
  assert.match(String(branchless.reason), new RegExp(`${RELAY_FULL_NAME}.*branch`, "u"));

  // A field the action's kind does not take is refused by where it stands, never dropped.
  const mixed = await call(
    AGENT_TOOL.ADD_SUGGESTION,
    { label: "Send it", action: { ...send, prompt: PROMPT } },
    "mixed",
  );

  assert.equal(mixed.status, ACTION_RESULT_STATUS.REJECTED);
  assert.match(String(mixed.reason), /at action\b.*kind: "send", agentId, text/u);

  // A start names its model and effort, rather than run on the default of whoever presses it.
  const unchosen = await call(
    AGENT_TOOL.ADD_SUGGESTION,
    {
      label: "Send it",
      action: { kind: REPLY_BUTTON_ACTION.START, prompt: PROMPT, branch: DEFAULT_BRANCH },
    },
    "unchosen",
  );

  assert.equal(unchosen.status, ACTION_RESULT_STATUS.REJECTED);
  assert.match(String(unchosen.reason), /at action\b.*kind: "start", prompt, model and effort/u);
});

test("message_agent refuses an archived agent, naming unarchive_agent, and leaves it archived", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  await database.run(archiveAgent(agents.teammates.userId, agents.teammates.id, true));

  const sent = await directMessage(
    hostOf(),
    agents.caller,
    agents.teammates,
    agentSessions.services,
  );

  assert.equal(sent.status, ACTION_RESULT_STATUS.REJECTED, JSON.stringify(sent));
  assert.match(String(sent.reason), new RegExp(AGENT_TOOL.UNARCHIVE_AGENT, "u"));
  assert.equal(agentSessions.sent.length, 0);
  const read = await database.run(readAgent(agents.teammates.userId, agents.teammates.id));
  assert.notEqual(Option.getOrThrow(read).archivedAt, null);
});

test("message_agent refuses an agent whose task is done, naming update_task, and leaves the task done", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  await database.run(
    updateTask(agents.teammates.userId, tasks.billing, { status: TASK_STATUS.DONE }),
  );

  const sent = await directMessage(
    hostOf(),
    agents.caller,
    agents.teammates,
    agentSessions.services,
  );

  assert.equal(sent.status, ACTION_RESULT_STATUS.REJECTED, JSON.stringify(sent));
  assert.match(
    String(sent.reason),
    new RegExp(`${AGENT_TOOL.UPDATE_TASK} \\(taskId ${tasks.billing}`, "u"),
  );
  assert.equal(agentSessions.sent.length, 0);

  const task = Option.getOrThrow(
    await database.run(readTaskHeader(agents.caller.userId, tasks.billing)),
  );

  assert.equal(task.status, TASK_STATUS.DONE);
});

test("a message to an agent whose session its harness no longer runs opens a fresh session over its conversation rather than being refused, and settles the turn the ended session was running as failed for its session's end, once", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId, [], undefined, "no_active_turn", true);
  const host = hostOf();
  const turnId = await turnOn(agents.teammates, false);

  const sent = await directMessage(host, agents.caller, agents.teammates, agentSessions.services);

  assert.equal(sent.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(sent));
  const opened = openingsOf(agentSessions);
  assert.equal(opened.length, 1);
  assert.deepEqual(opened[0]?.slice(0, 2), [agents.teammates.conversationId, SESSION_TURN.TYPED]);
  assert.match(String(opened[0]?.[2]), new RegExp(NOTE, "u"));
  const settled = [turnId, TURN_STATUS.FAILED, TURN_FAILURE.SESSION_ENDED];
  // The words the fresh session took await a turn of their own, queued behind the one that ended.
  const [ended, queued] = await turnsOf(agents.teammates);
  assert.deepEqual(ended, settled);
  assert.equal(queued?.[1], TURN_STATUS.QUEUED);
  // Counted as failed, with why.
  assert.deepEqual(
    countedWith(agents.teammates.userId, SERVER_EVENT.TURN_END).map((properties) =>
      "outcome" in properties && "failure" in properties
        ? [properties.outcome, properties.failure]
        : undefined,
    ),
    [[SERVER_TURN_OUTCOME.FAILED, TURN_FAILURE.SESSION_ENDED]],
  );

  const again = await directMessage(
    host,
    agents.caller,
    agents.teammates,
    agentSessions.services,
    "call-2",
  );

  assert.equal(again.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(again));

  const followUps = agentSessions.sent
    .map((each) => each.path)
    .filter((path) => path.startsWith(`${SESSIONS_PATH}/`));

  assert.equal(followUps.length, 2);
  assert.notEqual(
    followUps[1],
    followUps[0],
    "the second message goes to the fresh session, which claimed the record",
  );
  assert.deepEqual(
    (await turnsOf(agents.teammates))[0],
    settled,
    "a second message settles nothing again",
  );
});

/** A turn of the agent's that its harness began and that failed on its model call, as the store writer ends one. */
async function failedTurnOn(agent: StartedAgent): Promise<void> {
  const target = { userId: agent.userId, conversationId: agent.conversationId };
  const turnId = randomUUID();
  const turn = { conversationId: sessionKey(target.conversationId), turnId };
  await database.run(
    Effect.gen(function* () {
      yield* writer.enqueueTurn(target, {
        turnId,
        origin: TURN_ORIGIN.TYPED,
        runtimeTurnId: "turn_1",
      });
      yield* writer.consume(target, {
        ...turn,
        kind: RUN_EVENT.TURN_STARTED,
        sequence: 1,
        origin: RUN_TURN_ORIGIN.TYPED,
        trigger: TURN_TRIGGER.ASK,
        at: NOW + 1,
      });
      yield* writer.consume(target, {
        ...turn,
        kind: RUN_EVENT.TURN_ENDED,
        sequence: 2,
        status: RUN_STATUS.FAILED,
        failure: TURN_FAILURE.MODEL,
        responseIds: [],
        at: NOW + 2,
      });
    }),
  );
}

test("list_agents and read_agent say why each failed agent failed: a turn failed midway, a session that never started, and a failure after an earlier turn completed", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const bob = agents.teammates.userId;
  const midway = agents.teammates;
  await failedTurnOn(midway);
  const unstarted = await agentOn(bob, tasks.billing);
  await database.run(
    Effect.flatMap(Database, (db) =>
      db
        .update(agentTable)
        .set({ createdAt: new Date(0) })
        .where(eq(agentTable.id, unstarted.id)),
    ),
  );
  const afterCompleted = await agentOn(bob, tasks.billing);
  await turnOn(afterCompleted, true);
  await failedTurnOn(afterCompleted);

  const failed = (failure: string) => [AGENT_STATUS.FAILED, failure, AGENT_STATUS.FAILED, failure];
  assert.deepEqual(await standingAsRead(call, midway.id), failed(AGENT_FAILURE.MODEL));
  assert.deepEqual(await standingAsRead(call, unstarted.id), failed(AGENT_FAILURE.NOT_STARTED));
  assert.deepEqual(await standingAsRead(call, afterCompleted.id), failed(AGENT_FAILURE.MODEL));
});

test("a message to an agent whose turn had already ended before its session did opens a fresh session and leaves that turn as it ended", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId, [], undefined, "accepted", true);
  const turnId = await turnOn(agents.teammates, true);

  const sent = await directMessage(
    hostOf(),
    agents.caller,
    agents.teammates,
    agentSessions.services,
  );

  assert.equal(sent.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(sent));
  assert.equal(openingsOf(agentSessions).length, 1);
  // The ended turn keeps its end, and the message awaits the turn its send queued.
  assert.deepEqual(
    (await turnsOf(agents.teammates)).map(([id, status]) => [id === turnId, status]),
    [
      [true, TURN_STATUS.SETTLED],
      [false, TURN_STATUS.QUEUED],
    ],
  );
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

test("stop_agent stops a teammate's running agent on another task by its harness's cancel of its turn, which the list then reads as canceled, and answers a call run again as stopped with no second cancel", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  await turnOn(agents.teammates, false);

  const stopped = {
    status: ACTION_RESULT_STATUS.ACCEPTED,
    agent: {
      id: agents.teammates.id,
      title: OPUS,
      task: { id: tasks.billing, name: "Billing" },
      onYourTask: false,
      status: AGENT_STATUS.CANCELED,
    },
    stopped: true,
  };

  const cancels = () => agentSessions.sent.filter((sent) => sent.path.endsWith("/cancel"));

  assert.deepEqual(await call(AGENT_TOOL.STOP_AGENT, { agentId: agents.teammates.id }), stopped);
  assert.deepEqual(
    cancels().map((sent) => [sent.path, JSON.parse(sent.body)]),
    [[`${SESSIONS_PATH}/${agents.teammates.sessionId}/cancel`, { turnId: "turn_0" }]],
  );
  const listed = await call(AGENT_TOOL.LIST_AGENTS, { taskId: tasks.billing });
  const agentsListed = Array.isArray(listed.agents) ? listed.agents : [];
  assert.deepEqual(
    agentsListed.map((agent) => (isRecord(agent) ? [agent.id, agent.status] : [])),
    [[agents.teammates.id, AGENT_STATUS.CANCELED]],
  );
  assert.deepEqual(
    await call(AGENT_TOOL.STOP_AGENT, { agentId: agents.teammates.id }, "call-2"),
    stopped,
  );
  assert.equal(cancels().length, 1, "a stop already standing sends the harness no second cancel");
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

test("stop_agent run again under its key after the turn it stopped ended answers as stopped and cancels nothing, so a turn a message began since runs on", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const cancels = () => agentSessions.sent.filter((sent) => sent.path.endsWith("/cancel"));
  const first = await turnOn(agents.teammates, false);

  const stopped = await call(AGENT_TOOL.STOP_AGENT, { agentId: agents.teammates.id }, "call-1");
  assert.equal(stopped.stopped, true, JSON.stringify(stopped));
  await canceledTurnEnds(agents.teammates, first);
  await turnOn(agents.teammates, false);

  const again = await call(AGENT_TOOL.STOP_AGENT, { agentId: agents.teammates.id }, "call-1");
  assert.equal(again.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(again));
  assert.equal(again.stopped, true);
  assert.equal(cancels().length, 1, "the call run again sends the harness no cancel");
  const listed = await call(AGENT_TOOL.LIST_AGENTS, { taskId: tasks.billing }, "call-2");
  const agentsListed = Array.isArray(listed.agents) ? listed.agents : [];
  assert.deepEqual(
    agentsListed.map((agent) => (isRecord(agent) ? [agent.id, agent.status] : [])),
    [[agents.teammates.id, AGENT_STATUS.RUNNING]],
    "the turn begun since runs on",
  );
});

test("stop_agent answers a turn its harness says ended before its cancel as not stopped by it, and so again when the call is run again once the turn settled", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId, [], undefined, "no_active_turn");
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);
  const turnId = await turnOn(agents.teammates, false);

  const answer = await call(AGENT_TOOL.STOP_AGENT, { agentId: agents.teammates.id }, "call-1");
  assert.equal(answer.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(answer));
  assert.equal(answer.stopped, false);
  await database.run(
    writer.consume(
      { userId: agents.teammates.userId, conversationId: agents.teammates.conversationId },
      {
        conversationId: sessionKey(agents.teammates.conversationId),
        turnId,
        kind: RUN_EVENT.TURN_ENDED,
        sequence: 2,
        status: RUN_STATUS.SUCCEEDED,
        responseIds: [],
        at: NOW,
      },
    ),
  );
  const again = await call(AGENT_TOOL.STOP_AGENT, { agentId: agents.teammates.id }, "call-1");
  assert.equal(again.stopped, false, JSON.stringify(again));
});

test("read_page reads a page a teammate showed on another task of the caller's workspace, its newest version or one named, its HTML cut on a line to the bound, and nothing of another workspace's, a version never written, or a call naming no version", async () => {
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

  const newest = await call(AGENT_TOOL.READ_PAGE, { pageId: shown.id, version: "newest" });
  assert.equal(newest.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(newest));
  const read = page(newest);
  assert.deepEqual(
    [read.title, read.version, read.newestVersion, read.task, read.isYourTask],
    ["Seats by month", 2, 2, { id: tasks.billing, name: "Billing" }, false],
  );
  assert.ok(isWireString(read.html) && read.html.length <= 40_000 && read.html.endsWith("</p>"));
  assert.equal(
    (isWireString(read.html) ? read.html.length : 0) + Number(read.leftOutChars),
    rows.length,
  );
  const first = page(await call(AGENT_TOOL.READ_PAGE, { pageId: shown.id, version: 1 }));
  assert.deepEqual([first.version, first.html, first.leftOutChars], [1, "<h1>One</h1>", 0]);

  const refused = { status: ACTION_RESULT_STATUS.REJECTED, reason: READ_PAGE_REFUSAL.NO_PAGE };
  assert.deepEqual(await call(AGENT_TOOL.READ_PAGE, { pageId: shown.id, version: 3 }), refused);
  // The caller's starter is a member of the other workspace too, but the caller is not of it.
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
});

test("create_section, update_task's sectionId, and delete_section keep the caller's starter's own sidebar sections of its workspace, as list_tasks then names them and the Mac reads them, once under the call's key, and reach no section or task of another workspace", async () => {
  const { workspaceId, elsewhere, plans: taskIds, agents } = await openWorkspaces();
  const { caller, teammates } = agents;
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), caller, agentSessions.services);

  const sectionsOf = async (userId: string, inWorkspace: string) => {
    const kept = await database.run(listTaskSections(userId));
    const sections = kept.sections.filter((section) => section.workspaceId === inWorkspace);
    const ids = new Set(sections.map((section) => section.id));

    return { sections, entries: kept.entries.filter((entry) => ids.has(entry.sectionId)) };
  };

  const made = await call(AGENT_TOOL.CREATE_SECTION, { title: " Growth ", emoji: "🚀" }, "call-1");
  assert.equal(made.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(made));
  assert.ok(isRecord(made.section) && isWireString(made.section.id));
  const growth = made.section.id;
  assert.equal(made.section.title, "Growth");
  // The same call run again names the section it made, as it was made, and makes no second one.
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

  // A teammate's task moves into it, which list_tasks then names, and the teammate's own sidebar wears nothing.
  const move = (taskId: string, sectionId: string | null, callId?: string) =>
    call(AGENT_TOOL.UPDATE_TASK, { taskId, sectionId }, callId);

  const moved = await move(taskIds.billing, growth);
  assert.equal(moved.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(moved));
  assert.ok(isRecord(moved.task));
  assert.deepEqual(
    [moved.task.name, moved.task.section, moved.already],
    ["Billing", { id: growth, title: "Growth" }, false],
  );
  // A move to where it already stands is done.
  assert.equal((await move(taskIds.billing, growth, "call-again")).already, true);
  const listed = await call(AGENT_TOOL.LIST_TASKS, {});
  assert.deepEqual(listed.sections, [{ id: growth, title: "Growth" }]);
  assert.ok(Array.isArray(listed.tasks));
  assert.deepEqual(
    Object.fromEntries(
      listed.tasks.flatMap((task) => (isRecord(task) ? [[task.id, task.sectionId]] : [])),
    ),
    { [taskIds.billing]: growth, [taskIds.invitations]: null },
  );
  assert.deepEqual((await sectionsOf(teammates.userId, workspaceId)).sections, []);

  // A section or a task of another workspace the starter is also in is none of the caller's.
  const theirs = randomUUID();

  const madeElsewhere = await database.run(
    writeTaskSections(caller.userId, {
      kind: TASK_SECTION_WRITE.CREATE,
      id: theirs,
      workspaceId: elsewhere,
      title: "Elsewhere",
    }),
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
  assert.deepEqual((await call(AGENT_TOOL.LIST_TASKS, {})).sections, [
    { id: growth, title: "Growth" },
  ]);
  assert.equal((await sectionsOf(caller.userId, elsewhere)).sections.length, 1);

  // Moved out under null, it stands under Tasks again; moved back in beside a rename, a delete puts it there too.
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
  const stillThere = await database.run(readTask(teammates.userId, taskIds.billing));
  assert.ok(Option.isSome(stillThere), "deleting a section deletes none of its tasks");
  assert.deepEqual(await call(AGENT_TOOL.DELETE_SECTION, { sectionId: growth }), {
    ...NO_SECTION_DELETED,
  });
});

test("update_agent renames a teammate's agent on the retired runtime, moves it to a model the catalog offers as the catalog reads the choice, and switches its servers, pins an agent on a task, refuses a model the catalog refuses with nothing written, changes no agent of another workspace, and changes a Manager's face but refuses a coder one", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const { caller, otherWorkspaces } = agents;
  // Note that only an agent on the retired runtime moves to another provider's model and takes a window, so the teammate's is one.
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
  // A model with one window runs on its whole one.
  const after = await stored();
  assert.deepEqual(
    [after.title, after.model, after.effort, after.contextWindow, after.disabledServers],
    ["Billing export", SOL, "low", "long", ["notion"]],
  );

  // A pin is the caller's developer's alone, on a task's agent as on one with none.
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

  // A refused model is said with the choices, and nothing else asked beside it is written.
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

  // An empty title clears it, so the tab falls back to the model's name.
  const cleared = await call(AGENT_TOOL.UPDATE_AGENT, { agentId: teammates.id, title: "" });
  assert.equal(isRecord(cleared.agent) && cleared.agent.title, SOL);
  assert.equal((await stored()).title, null);

  for (const input of [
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

  // A Manager's face is changed as its Settings change it, and a coder asked for one is refused with nothing written.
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

/**
 * The catalog the runtime tests read: a Claude model with its fast version
 * and two windows, another Claude model, and a GPT model with its fast
 * version, as the panel's
 * chip test reads the same (`packages/panel/src/tasks/agent-model-chip.test.ts`).
 */
const SONNET = "anthropic/claude-sonnet-5.5";
const SOL_FAST = "openai/gpt-6.1-sol-fast";
const SOL_ULTRAFAST = "openai/gpt-6.1-sol-ultrafast";

const RUNTIME_CATALOG: readonly OfferedModel[] = [
  {
    id: OPUS,
    name: "Claude Opus 5.5",
    provider: MODEL_PROVIDER.ANTHROPIC,
    efforts: ["low", "medium", "high", "max"],
    contextWindows: { standardTokens: 200_000, longTokens: 1_000_000 },
  },
  {
    id: OPUS_FAST,
    name: "Claude Opus 5.5 Fast",
    provider: MODEL_PROVIDER.ANTHROPIC,
    efforts: ["high"],
  },
  {
    id: SONNET,
    name: "Claude Sonnet 5.5",
    provider: MODEL_PROVIDER.ANTHROPIC,
    efforts: ["low", "high"],
  },
  { id: SOL, name: "GPT-6.1 Sol", provider: MODEL_PROVIDER.OPENAI, efforts: ["low", "high"] },
  {
    id: SOL_FAST,
    name: "GPT-6.1 Sol Fast",
    provider: MODEL_PROVIDER.OPENAI,
    efforts: ["low", "high"],
  },
  {
    id: SOL_ULTRAFAST,
    name: "GPT-6.1 Sol (Ultrafast)",
    provider: MODEL_PROVIDER.OPENAI,
    efforts: ["low", "high"],
  },
];

/** An agent of the account's on the task, on Claude Code and paid for by the account's Claude plan. */
async function claudeCodeAgentOn(userId: string, taskId: string): Promise<StartedAgent> {
  return claimed(userId, {
    ...AGENT_CHOICE,
    idempotencyKey: randomUUID(),
    taskId,
    descriptionSnapshot: "# Billing",
    prompt: null,
    runtime: AGENT_RUNTIME.CLAUDE_CODE,
    payer: AGENT_PAYER.CLAUDE_SUBSCRIPTION,
  });
}

/** An agent of the account's on the task on the retired runtime, as a row from before the native harnesses still reads. */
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

test("list_models for a Claude Code agent lists its Claude models alone, their fast versions among them and no choice of context window, while a start's list and the list of an agent on the retired runtime name every model and the windows each offers, as they did", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const onClaudeCode = await claudeCodeAgentOn(agents.teammates.userId, tasks.billing);
  const onRetired = await retiredAgentOn(agents.teammates.userId, tasks.billing);

  const call = await peerCaller(
    hostOf(),
    agents.caller,
    agentSessions.services,
    modelCatalogOf(RUNTIME_CATALOG),
  );

  const ids = (listed: WireRecord) =>
    Array.isArray(listed.models) ? listed.models.map((model) => isRecord(model) && model.id) : [];

  const forStart = await call(AGENT_TOOL.LIST_MODELS, {});
  const forEve = await call(AGENT_TOOL.LIST_MODELS, { agentId: onRetired.id });
  const forClaudeCode = await call(AGENT_TOOL.LIST_MODELS, { agentId: onClaudeCode.id });

  assert.deepEqual(ids(forStart), [OPUS, OPUS_FAST, SONNET, SOL, SOL_FAST, SOL_ULTRAFAST]);
  assert.deepEqual(forEve, forStart);
  assert.deepEqual(ids(forClaudeCode), [OPUS, OPUS_FAST, SONNET]);

  const windows = (listed: WireRecord) =>
    Array.isArray(listed.models)
      ? listed.models.map((model) => isRecord(model) && model.contextWindows)
      : [];

  const opusWindows = [
    { window: CONTEXT_WINDOW.STANDARD, tokens: 200_000 },
    { window: CONTEXT_WINDOW.LONG, tokens: 1_000_000 },
  ];

  assert.deepEqual(windows(forStart), [opusWindows, [], [], [], [], []]);
  assert.deepEqual(windows(forClaudeCode), [[], [], []]);
  // The default runs on Opus's whole window, which a Claude Code agent takes no choice of.
  assert.deepEqual(forStart.default, {
    model: OPUS,
    modelName: "Opus 5.5",
    effort: "high",
    contextWindow: CONTEXT_WINDOW.LONG,
    offered: true,
  });
  assert.deepEqual(forClaudeCode.default, {
    model: OPUS,
    modelName: "Opus 5.5",
    effort: "high",
    contextWindow: null,
    offered: true,
  });

  // A GPT default is offered to a start, and is not one a Claude Code agent may move to.
  await database.run(
    writeAccountPreferences(agents.caller.userId, { agent: { model: SOL, effort: "low" } }),
  );

  const offeredFor = async (input: WireBoundaryInput) => {
    const listed = await call(AGENT_TOOL.LIST_MODELS, input);

    return isRecord(listed.default) ? listed.default.offered : undefined;
  };

  assert.deepEqual(
    [await offeredFor({}), await offeredFor({ agentId: onClaudeCode.id })],
    [true, false],
  );
  assert.deepEqual(await call(AGENT_TOOL.LIST_MODELS, { agentId: agents.otherWorkspaces.id }), {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: AGENT_TOOL_REFUSAL.NO_AGENT,
  });
});

test("update_agent refuses a Claude Code agent a GPT model and a context window, each in words and with nothing written, takes a Claude model or its fast version, and requires an agent on the retired runtime to name a window exactly where the model lists two", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const onClaudeCode = await claudeCodeAgentOn(agents.teammates.userId, tasks.billing);
  const onRetired = await retiredAgentOn(agents.teammates.userId, tasks.billing);

  const call = await peerCaller(
    hostOf(),
    agents.caller,
    agentSessions.services,
    modelCatalogOf(RUNTIME_CATALOG),
  );

  const stored = async (agent: StartedAgent) =>
    Option.getOrThrow(await database.run(readAgent(agent.userId, agent.id)));

  const refusals = [];

  for (const change of [
    { model: SOL, effort: "high" },
    { model: OPUS, effort: "high", contextWindow: "standard" },
    { model: SONNET, effort: "low", contextWindow: "long" },
  ]) {
    refusals.push(
      await call(AGENT_TOOL.UPDATE_AGENT, {
        agentId: onClaudeCode.id,
        title: "Not this",
        ...change,
      }),
    );
  }

  assert.deepEqual(refusals, [
    {
      status: ACTION_RESULT_STATUS.REJECTED,
      reason:
        "Not changed: that agent runs on Claude, which runs Claude models alone; choose one of those, or start a new agent on another model.",
    },
    {
      status: ACTION_RESULT_STATUS.REJECTED,
      reason:
        "Not changed: that agent runs on Claude, which manages its own context; leave contextWindow out.",
    },
    {
      status: ACTION_RESULT_STATUS.REJECTED,
      reason:
        "Not changed: that agent runs on Claude, which manages its own context; leave contextWindow out.",
    },
  ]);
  const unchanged = await stored(onClaudeCode);
  assert.deepEqual([unchanged.title, unchanged.model, unchanged.effort], [null, OPUS, "high"]);

  const fast = await call(AGENT_TOOL.UPDATE_AGENT, {
    agentId: onClaudeCode.id,
    model: OPUS_FAST,
    effort: "high",
  });

  assert.equal(fast.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(fast));
  assert.equal((await stored(onClaudeCode)).model, OPUS_FAST);

  const moved = await call(AGENT_TOOL.UPDATE_AGENT, {
    agentId: onClaudeCode.id,
    model: SONNET,
    effort: "low",
  });

  assert.equal(moved.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(moved));
  const after = await stored(onClaudeCode);
  assert.deepEqual([after.model, after.effort], [SONNET, "low"]);

  // An agent on the retired runtime is refused a move to a model with two windows that names neither, and a window for a model with one.
  const windowRefusals = [];

  for (const change of [
    { model: OPUS, effort: "high" },
    { model: SOL, effort: "low", contextWindow: "long" },
  ]) {
    windowRefusals.push(
      await call(AGENT_TOOL.UPDATE_AGENT, { agentId: onRetired.id, title: "Not this", ...change }),
    );
  }

  assert.deepEqual(windowRefusals, [
    {
      status: ACTION_RESULT_STATUS.REJECTED,
      reason: `Not changed: ${OPUS} offers two context windows, so name contextWindow: standard (200000 tokens) or long (1000000 tokens), as list_models lists them.`,
    },
    {
      status: ACTION_RESULT_STATUS.REJECTED,
      reason: `Not changed: ${SOL} runs on one context window, so its list_models contextWindows are empty; leave contextWindow out.`,
    },
  ]);
  assert.equal((await stored(onRetired)).title, null);

  // It still moves to a fast version, another provider's model, and either window.
  for (const change of [
    { model: OPUS_FAST, effort: "high" },
    { model: OPUS, effort: "high", contextWindow: "standard" },
    { model: OPUS, effort: "high", contextWindow: "long" },
    { model: SOL, effort: "low" },
  ]) {
    const changed = await call(AGENT_TOOL.UPDATE_AGENT, {
      agentId: onRetired.id,
      ...change,
    });

    assert.equal(changed.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(changed));
  }

  assert.equal((await stored(onRetired)).model, SOL);
});

test("a Codex agent on its Mac's own sign-in lists its GPT models alone with no fast or Ultrafast version, and update_agent refuses it a Claude model, a fast version, an Ultrafast one, and a context window in words and takes a GPT one, while one its ChatGPT plan pays for lists and takes the fast version and is refused the Ultrafast one, and one its OpenAI API key pays for lists and takes both", async () => {
  const { workspaceId, plans: tasks, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);

  const onCodex = await claimed(agents.teammates.userId, {
    ...AGENT_CHOICE,
    model: SOL,
    idempotencyKey: randomUUID(),
    taskId: tasks.billing,
    descriptionSnapshot: "# Billing",
    prompt: null,
    runtime: AGENT_RUNTIME.CODEX,
    payer: AGENT_PAYER.MAC_SIGN_IN,
  });

  const call = await peerCaller(
    hostOf(),
    agents.caller,
    agentSessions.services,
    modelCatalogOf(RUNTIME_CATALOG),
  );

  const listed = await call(AGENT_TOOL.LIST_MODELS, { agentId: onCodex.id });
  assert.deepEqual(
    Array.isArray(listed.models) ? listed.models.map((model) => isRecord(model) && model.id) : [],
    [SOL],
  );
  const refusals = [];

  for (const change of [
    { model: OPUS, effort: "high" },
    { model: SOL_FAST, effort: "high" },
    { model: SOL_ULTRAFAST, effort: "high" },
    { model: SOL, effort: "high", contextWindow: "standard" },
  ]) {
    refusals.push(await call(AGENT_TOOL.UPDATE_AGENT, { agentId: onCodex.id, ...change }));
  }

  assert.deepEqual(refusals, [
    {
      status: ACTION_RESULT_STATUS.REJECTED,
      reason:
        "Not changed: that agent runs on Codex, which runs GPT models alone; choose one of those, or start a new agent on another model.",
    },
    {
      status: ACTION_RESULT_STATUS.REJECTED,
      reason:
        "Not changed: that agent runs on Codex, which runs a fast version on the Codex plan or an OpenAI API key alone; choose the model itself.",
    },
    {
      status: ACTION_RESULT_STATUS.REJECTED,
      reason:
        "Not changed: that agent runs on Codex, which runs an Ultrafast version on an OpenAI API key alone; choose the model itself.",
    },
    {
      status: ACTION_RESULT_STATUS.REJECTED,
      reason:
        "Not changed: that agent runs on Codex, which manages its own context; leave contextWindow out.",
    },
  ]);

  const moved = await call(AGENT_TOOL.UPDATE_AGENT, {
    agentId: onCodex.id,
    model: SOL,
    effort: "low",
  });

  assert.equal(moved.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(moved));
  const after = Option.getOrThrow(await database.run(readAgent(onCodex.userId, onCodex.id)));
  assert.deepEqual([after.model, after.effort], [SOL, "low"]);

  const onPlan = await claimed(agents.teammates.userId, {
    ...AGENT_CHOICE,
    model: SOL,
    idempotencyKey: randomUUID(),
    taskId: tasks.billing,
    descriptionSnapshot: "# Billing",
    prompt: null,
    runtime: AGENT_RUNTIME.CODEX,
    payer: AGENT_PAYER.CHATGPT_SUBSCRIPTION,
  });

  const listedOnPlan = await call(AGENT_TOOL.LIST_MODELS, { agentId: onPlan.id });
  assert.deepEqual(
    Array.isArray(listedOnPlan.models)
      ? listedOnPlan.models.map((model) => isRecord(model) && model.id)
      : [],
    [SOL, SOL_FAST],
  );

  const fast = await call(AGENT_TOOL.UPDATE_AGENT, {
    agentId: onPlan.id,
    model: SOL_FAST,
    effort: "high",
  });

  assert.equal(fast.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(fast));
  assert.equal(
    Option.getOrThrow(await database.run(readAgent(onPlan.userId, onPlan.id))).model,
    SOL_FAST,
  );
  assert.deepEqual(
    await call(AGENT_TOOL.UPDATE_AGENT, {
      agentId: onPlan.id,
      model: SOL_ULTRAFAST,
      effort: "high",
    }),
    {
      status: ACTION_RESULT_STATUS.REJECTED,
      reason:
        "Not changed: that agent runs on Codex, which runs an Ultrafast version on an OpenAI API key alone; choose the model itself.",
    },
  );

  const onApiKey = await claimed(agents.teammates.userId, {
    ...AGENT_CHOICE,
    model: SOL,
    idempotencyKey: randomUUID(),
    taskId: tasks.billing,
    descriptionSnapshot: "# Billing",
    prompt: null,
    runtime: AGENT_RUNTIME.CODEX,
    payer: AGENT_PAYER.API_KEY,
  });

  const listedOnApiKey = await call(AGENT_TOOL.LIST_MODELS, { agentId: onApiKey.id });
  assert.deepEqual(
    Array.isArray(listedOnApiKey.models)
      ? listedOnApiKey.models.map((model) => isRecord(model) && model.id)
      : [],
    [SOL, SOL_FAST, SOL_ULTRAFAST],
  );

  const ultrafast = await call(AGENT_TOOL.UPDATE_AGENT, {
    agentId: onApiKey.id,
    model: SOL_ULTRAFAST,
    effort: "high",
  });

  assert.equal(ultrafast.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(ultrafast));
  assert.equal(
    Option.getOrThrow(await database.run(readAgent(onApiKey.userId, onApiKey.id))).model,
    SOL_ULTRAFAST,
  );
});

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

  // A key of another prefix names another workspace's task by its number, so it is refused, naming the caller's.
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

test("read_task reads a teammate's task of the caller's workspace by its id or its key with its description as saved, cuts a long description on a line, and reads no task of another workspace", async () => {
  const { workspaceId, plans: taskIds, agents } = await openWorkspaces();
  const { caller, teammates } = agents;
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), caller, agentSessions.services);
  const description = "# Billing\n\nCharge by seat.";
  assert.ok(
    Option.isSome(
      await database.run(saveDescriptionText(teammates.userId, taskIds.billing, description)),
    ),
  );

  const read = await call(AGENT_TOOL.READ_TASK, { taskId: taskIds.billing });
  assert.equal(read.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(read));
  assert.ok(isRecord(read.task) && isRecord(read.description));
  // Bob made the Billing task, so it is answered as his, by the account his link names him by.
  assert.deepEqual(
    [read.task.name, read.task.isYourTask, read.task.startedByUserId],
    ["Billing", false, teammates.userId],
  );
  assert.deepEqual(read.description, { text: description, saved: true, leftOutChars: 0 });
  const own = await call(AGENT_TOOL.READ_TASK, { taskId: taskIds.invitations });
  assert.equal(isRecord(own.task) && own.task.isYourTask, true, JSON.stringify(own));

  // A key names the same task by its number in the caller's workspace.
  const byKey = await call(AGENT_TOOL.READ_TASK, { taskId: read.task.key });
  assert.equal(isRecord(byKey.task) && byKey.task.id, taskIds.billing, JSON.stringify(byKey));

  // A key of another workspace's prefix is refused, naming the caller's, rather than read by its number here.
  assert.ok(isWireString(read.task.key));
  const [prefix, number] = read.task.key.split("-");
  const otherPrefix = prefix === "ZZZZ" ? "YYYY" : "ZZZZ";
  assert.deepEqual(await call(AGENT_TOOL.READ_TASK, { taskId: `${otherPrefix}-${number}` }), {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: readTaskOtherPrefixRefusal({ prefix: String(prefix), key: read.task.key }),
  });

  // A description past the bound is cut on a line, and what was left out is counted.
  const line = `${"x".repeat(999)}\n`;
  const long = line.repeat(41);
  await database.run(saveDescriptionText(teammates.userId, taskIds.billing, long));
  const cut = await call(AGENT_TOOL.READ_TASK, { taskId: taskIds.billing });
  assert.ok(
    isRecord(cut.description) && isWireString(cut.description.text),
    JSON.stringify(cut).slice(0, 200),
  );
  assert.equal(cut.description.text, line.repeat(40).slice(0, -1));
  assert.equal(cut.description.leftOutChars, long.length - (line.length * 40 - 1));

  // A task started from a brief, its description still untouched, is read with the developer's words.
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

test("create_task, update_task, list_tasks, and read_task carry a task's status, priority, and key, list_tasks narrows by status, and an unknown status is refused", async () => {
  const { workspaceId, plans: taskIds, agents } = await openWorkspaces();
  const { caller } = agents;
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), caller, agentSessions.services);

  const taskOf = (answer: WireRecord) =>
    isRecord(answer.task) ? answer.task : assert.fail(JSON.stringify(answer));

  const listedIds = async (input: WireBoundaryInput) => {
    const listed = await call(AGENT_TOOL.LIST_TASKS, input);
    assert.ok(Array.isArray(listed.tasks), JSON.stringify(listed));

    return listed.tasks.map((each) => (isRecord(each) ? each.id : undefined));
  };

  const filed = taskOf(
    await call(
      AGENT_TOOL.CREATE_TASK,
      {
        name: "Refund export",
        repository: null,
        status: TASK_STATUS.BACKLOG,
        priority: TASK_PRIORITY.HIGH,
      },
      "call-filed",
    ),
  );

  assert.ok(isWireString(filed.id) && isWireString(filed.key), JSON.stringify(filed));
  assert.match(filed.key, /^TW-\d+$/u);
  assert.deepEqual([filed.status, filed.priority], [TASK_STATUS.BACKLOG, TASK_PRIORITY.HIGH]);
  const stored = Option.getOrThrow(await database.run(readTask(caller.userId, filed.id)));
  assert.deepEqual(
    [stored.task.status, stored.task.priority, `TW-${stored.task.number}`],
    [TASK_STATUS.BACKLOG, TASK_PRIORITY.HIGH, filed.key],
  );

  assert.deepEqual(await listedIds({ status: TASK_STATUS.BACKLOG }), [filed.id]);
  const listed = await call(AGENT_TOOL.LIST_TASKS, { nameContains: "Billing" });
  assert.ok(Array.isArray(listed.tasks) && isRecord(listed.tasks[0]), JSON.stringify(listed));
  assert.deepEqual(
    [listed.tasks[0].id, listed.tasks[0].status, listed.tasks[0].priority],
    [taskIds.billing, TASK_STATUS.TODO, TASK_PRIORITY.NONE],
  );
  assert.match(String(listed.tasks[0].key), /^TW-\d+$/u);

  const changed = await call(
    AGENT_TOOL.UPDATE_TASK,
    { taskId: filed.id, status: TASK_STATUS.DONE, priority: TASK_PRIORITY.LOW },
    "call-done",
  );

  assert.equal(changed.already, false, JSON.stringify(changed));
  assert.deepEqual(
    [taskOf(changed).status, taskOf(changed).priority, taskOf(changed).key],
    [TASK_STATUS.DONE, TASK_PRIORITY.LOW, filed.key],
  );

  const again = await call(
    AGENT_TOOL.UPDATE_TASK,
    { taskId: filed.id, status: TASK_STATUS.DONE },
    "call-again",
  );

  assert.equal(again.already, true, JSON.stringify(again));
  assert.deepEqual(await listedIds({ status: TASK_STATUS.BACKLOG }), []);

  const read = taskOf(await call(AGENT_TOOL.READ_TASK, { taskId: filed.id }));
  assert.deepEqual(
    [read.key, read.status, read.priority],
    [filed.key, TASK_STATUS.DONE, TASK_PRIORITY.LOW],
  );

  assert.deepEqual(await call(AGENT_TOOL.UPDATE_TASK, { taskId: filed.id, status: "started" }), {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: UPDATE_TASK_REFUSAL.UNREADABLE,
  });
  assert.deepEqual(await call(AGENT_TOOL.LIST_TASKS, { status: "started" }), {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: AGENT_TOOL_REFUSAL.UNREADABLE_TASKS,
  });
  assert.deepEqual(
    await call(
      AGENT_TOOL.CREATE_TASK,
      { name: "Odd", repository: null, status: TASK_STATUS.TODO, priority: "p0" },
      "call-odd",
    ),
    { status: ACTION_RESULT_STATUS.REJECTED, reason: CREATE_TASK_REFUSAL.UNREADABLE },
  );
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
    assert.ok(Array.isArray(listed.tasks), JSON.stringify(listed));

    return listed.tasks.map((each) => (isRecord(each) ? each.id : undefined));
  };

  const personLink = (userId: string) =>
    `https://vespin.dev/workspace-${workspaceId}/person/${userId}`;

  const filed = taskOf(
    await call(
      AGENT_TOOL.CREATE_TASK,
      {
        name: "Refund export",
        repository: null,
        status: TASK_STATUS.TODO,
        assignee: `[@Bob](${personLink(teammates.userId)})`,
      },
      "call-assigned",
    ),
  );

  assert.ok(isWireString(filed.id) && isWireString(filed.assignee), JSON.stringify(filed));
  assert.ok(filed.assignee.endsWith(`(${personLink(teammates.userId)})`), filed.assignee);
  const stored = Option.getOrThrow(await database.run(readTask(caller.userId, filed.id)));
  assert.equal(stored.task.assignee?.userId, teammates.userId);

  // The link a read hands back is one a call may name, whole or as its bare address.
  assert.deepEqual(await listedIds({ assignee: filed.assignee }), [filed.id]);
  assert.deepEqual(await listedIds({ assignee: personLink(teammates.userId) }), [filed.id]);
  const unassigned = await listedIds({ assignee: null });
  assert.ok(unassigned.includes(taskIds.billing) && !unassigned.includes(filed.id));
  assert.equal(
    taskOf(await call(AGENT_TOOL.READ_TASK, { taskId: filed.id })).assignee,
    filed.assignee,
  );

  // A child made with no assignee named is no one's, though its parent has one.
  const child = taskOf(
    await call(
      AGENT_TOOL.CREATE_TASK,
      { name: "Child", status: TASK_STATUS.TODO, parentTaskId: filed.id },
      "call-child",
    ),
  );

  assert.ok(isWireString(child.id), JSON.stringify(child));
  assert.equal(
    Option.getOrThrow(await database.run(readTask(caller.userId, child.id))).task.assignee,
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

  // A move into progress leaves a task no one is on unassigned, since only `assignee` names who is.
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

  // Carol is a member of another workspace of Alice's, not this one.
  assert.deepEqual(
    await call(
      AGENT_TOOL.CREATE_TASK,
      {
        name: "Elsewhere's",
        repository: null,
        status: TASK_STATUS.TODO,
        assignee: personLink(otherWorkspaces.userId),
      },
      "call-elsewhere",
    ),
    { status: ACTION_RESULT_STATUS.REJECTED, reason: CREATE_TASK_REFUSAL.NOT_MEMBER },
  );
  assert.equal(
    Option.getOrThrow(await database.run(readTask(caller.userId, filed.id))).task.assignee,
    undefined,
  );
});

test("update_task puts a task under a Manager by its agent link, which read_task and list_tasks answer back unless the Manager is its starter's alone to see, and refuses any agent that is no Manager of the workspace", async () => {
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
    Option.getOrThrow(await database.run(readTask(alice, tasks.invitations))).task.manager?.agentId,
    release.id,
  );

  // The link a read hands back is the one a call may name.
  assert.equal(
    taskOf(await call(AGENT_TOOL.READ_TASK, { taskId: tasks.invitations })).manager,
    put.manager,
  );
  const listed = await call(AGENT_TOOL.LIST_TASKS, {});
  assert.ok(Array.isArray(listed.tasks), JSON.stringify(listed));
  assert.deepEqual(
    listed.tasks
      .filter((each) => isRecord(each) && each.id === tasks.invitations)
      .map((each) => (isRecord(each) ? each.manager : undefined)),
    [put.manager],
  );

  // A coding agent, another workspace's Manager, and words naming no agent are each no Manager of this one.
  for (const manager of [
    agentLink(agents.teammates.id),
    agentLink(foreign.id),
    "Release, please",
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

  // A Manager reached through Alice's own GitHub token is hers to see, but not every teammate who reads this agent's transcript.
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
    Option.getOrThrow(await database.run(readTask(alice, tasks.invitations))).task.manager?.agentId,
    own.id,
  );
});

test("list_workspace_members answers the members of the agent's own workspace alone, each by a mention link update_task takes as its assignee", async () => {
  const { workspaceId, plans, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);

  const listed = await call(AGENT_TOOL.LIST_WORKSPACE_MEMBERS, {});

  assert.equal(listed.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(listed));
  assert.ok(Array.isArray(listed.members));
  // Note that Alice is in Carol's workspace too, so only the agent's own workspace keeps Carol out.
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
    Option.getOrThrow(await database.run(readTask(agents.caller.userId, plans.invitations))).task
      .assignee?.userId,
    agents.teammates.userId,
  );
});

test("list_automations, create_automation, update_automation, and delete_automation keep the automations of the caller's workspace as its starter may, under the automations page's own checks and access, once under the call's key, never as a webhook, and reach none of another workspace", async () => {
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
    slackDelivery: false,
    runsOn: { machine: AGENT_MACHINE.VERCEL },
  };

  const automationOf = (answer: WireRecord) =>
    isRecord(answer.automation) ? answer.automation : {};

  const rejected = (reason: string) => ({ status: ACTION_RESULT_STATUS.REJECTED, reason });

  assert.deepEqual(await call(AGENT_TOOL.LIST_AUTOMATIONS, {}), {
    status: ACTION_RESULT_STATUS.ACCEPTED,
    automations: [],
  });
  const created = await call(AGENT_TOOL.CREATE_AUTOMATION, made, "call-make");
  assert.equal(created.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(created));
  const automation = automationOf(created);
  // It works in the repository named, lands on a new agent each run, and is due.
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
  // The answer carries the start of the prompt, as the list does, not the whole of it.
  assert.ok(
    isWireString(automation.prompt) && automation.prompt.length === 301,
    JSON.stringify(automation.prompt),
  );
  assert.ok(isWireString(automation.id));
  const id = automation.id;
  // The same call run again names the automation it made, and makes no second one.
  assert.equal(automationOf(await call(AGENT_TOOL.CREATE_AUTOMATION, made, "call-make")).id, id);
  // Counted once, as the agent's automation rather than its starter's own.
  assert.deepEqual(countedWith(agents.caller.userId, SERVER_EVENT.AUTOMATION_CREATE), [
    { trigger_kind: "schedule", source: SERVER_AUTOMATION_SOURCE.AGENT },
  ]);
  const listed = await call(AGENT_TOOL.LIST_AUTOMATIONS, {});
  assert.ok(Array.isArray(listed.automations));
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

  // What a write checks, said so the model can act on it; a webhook is never made here.
  const make = (asked: WireRecord, key: string) =>
    call(AGENT_TOOL.CREATE_AUTOMATION, { ...made, ...asked }, key);

  assert.deepEqual(
    await make({ trigger: { kind: "webhook" } }, "webhook"),
    rejected(AUTOMATION_TOOL_REFUSAL.UNREADABLE_CREATE),
  );
  assert.deepEqual(
    await make({ trigger: { ...weekly, cron: "every monday" } }, "cron"),
    rejected(AUTOMATION_TOOL_REFUSAL.CRON),
  );
  assert.deepEqual(
    await make({ trigger: { ...weekly, cron: "* * * * *" } }, "often"),
    rejected(AUTOMATION_TOOL_REFUSAL.TOO_FREQUENT),
  );
  assert.deepEqual(
    await make({ trigger: { ...weekly, timezone: "Mars/Olympus" } }, "zone"),
    rejected(AUTOMATION_TOOL_REFUSAL.TIMEZONE),
  );
  // A GitHub trigger names its event's flags, each left out named, and none its event does not take.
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
  // Nothing is taken from where the caller works or its starter's defaults: each one left out is named.
  assert.deepEqual(
    await call(
      AGENT_TOOL.CREATE_AUTOMATION,
      { name: made.name, prompt, trigger: weekly, model: OPUS },
      "unnamed",
    ),
    rejected(
      `${AUTOMATION_TOOL_REFUSAL.MISSING_CREATE} repositories, effort, scope, archiveSuccessful, slackDelivery, runsOn.`,
    ),
  );
  // Its runs start as the starter, so a device is theirs alone: a teammate's is refused with theirs listed, and theirs is kept by its id.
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
  // Note that it is deleted in the store, because the tool's delete is counted below as the one it makes.
  const onStudioId = automationOf(onStudio).id;
  assert.ok(isWireString(onStudioId));
  assert.ok(await database.run(deleteAutomation(agents.caller.userId, onStudioId)));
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
  const afterRefusals = await call(AGENT_TOOL.LIST_AUTOMATIONS, {});
  assert.equal(Array.isArray(afterRefusals.automations) && afterRefusals.automations.length, 1);

  assert.deepEqual(
    await make({ disabledServers: ["neon", "not-a-server"] }, "unknown-server"),
    rejected(`${AUTOMATION_TOOL_REFUSAL.UNKNOWN_SERVERS} not-a-server.`),
  );

  // Run now: one run under the call's key, started as a scheduled run starts, and the same call again names it.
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

  // A change: paused, its next due cleared; a new prompt and model, and every run handed to one agent.
  const update = (asked: WireRecord, by = call, key = "call-change") =>
    by(AGENT_TOOL.UPDATE_AUTOMATION, { automationId: id, ...asked }, key);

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
    [changed.prompt, changed.model, changed.effort, changed.runsLandOn, changed.name],
    [
      "Audit the prompts.",
      OPUS,
      "max",
      { kind: "same-agent", agentId: agents.teammates.id },
      "Agent audit",
    ],
  );

  // An agentId lists only the automations whose runs land on that agent.
  const landingOn = async (agentId: string) => {
    const answer = await call(AGENT_TOOL.LIST_AUTOMATIONS, { agentId });

    return Array.isArray(answer.automations)
      ? answer.automations.map((each) => (isRecord(each) ? each.id : undefined))
      : answer;
  };

  assert.deepEqual(
    [await landingOn(agents.teammates.id), await landingOn(agents.caller.id)],
    [[id], []],
  );
  assert.deepEqual(await update({}), rejected(AUTOMATION_TOOL_REFUSAL.UNREADABLE_UPDATE));

  // A change moves its runs to another machine of the starter's, never a teammate's, and what it leaves out keeps the machine.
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

  // A teammate reads a personal automation of the starter's not at all, then a workspace's, which it may turn on but not change or delete.
  assert.deepEqual((await teammate(AGENT_TOOL.LIST_AUTOMATIONS, {})).automations, []);
  assert.equal(
    automationOf(
      await update({
        scope: "workspace",
        agentId: null,
      }),
    ).scope,
    "workspace",
  );
  assert.deepEqual(
    await update({ name: "Mine now" }, teammate, "teammate-change"),
    rejected(AUTOMATION_TOOL_REFUSAL.NOT_PERMITTED),
  );
  // Note that a machine it may not change is refused before the creator's devices are read, so none is listed.
  assert.deepEqual(
    await update(
      { runsOn: { machine: AGENT_MACHINE.DEVICE, device: "Nowhere" } },
      teammate,
      "teammate-machine",
    ),
    rejected(AUTOMATION_TOOL_REFUSAL.NOT_PERMITTED),
  );
  assert.equal(
    automationOf(await update({ enabled: true }, teammate, "teammate-toggle")).enabled,
    true,
  );

  // A teammate runs a workspace's automation as its creator: the run starts the creator's agent.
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
  // The harness is reached as the creator the run starts as, not as the teammate who fired it.
  assert.equal(agentSessions.sent.at(-1)?.headers.get(HEADER.ACCOUNT), agents.caller.userId);
  assert.deepEqual(
    await teammate(AGENT_TOOL.DELETE_AUTOMATION, { automationId: id }, "teammate-delete"),
    rejected(AUTOMATION_TOOL_REFUSAL.NOT_PERMITTED),
  );

  // Another workspace's agent reaches none of it.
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
  // An agent's own edits and delete are counted as its, once each, and a delete that found nothing is not.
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

test("a Manager's create_automation in a turn a teammate opened makes the teammate's automation, aimed at the Manager, which update_automation then changes as theirs", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const { caller: manager, teammates } = agents;
  const agentSessions = await fakeCoderSessions(workspaceId);

  await database.run(
    Effect.flatMap(Database, (db) =>
      Effect.andThen(
        db
          .update(agentTable)
          .set({ kind: AGENT_KIND.MANAGER })
          .where(eq(agentTable.id, manager.id)),
        openRunningTurn(manager, [{ member: teammates.userId }]),
      ),
    ),
  );
  const call = await peerCaller(hostOf(), manager, agentSessions.services);

  const created = await call(
    AGENT_TOOL.CREATE_AUTOMATION,
    {
      name: "Morning sweep",
      prompt: "Look over what changed overnight.",
      trigger: { kind: "schedule", cron: "0 9 * * 1", timezone: "Europe/London" },
      repositories: [],
      model: OPUS,
      effort: "high",
      scope: "personal",
      archiveSuccessful: true,
      slackDelivery: false,
      runsOn: { machine: AGENT_MACHINE.VERCEL },
      agentId: manager.id,
    },
    "manager-make",
  );

  assert.equal(created.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(created));
  const id = isRecord(created.automation) ? created.automation.id : undefined;
  assert.ok(isWireString(id));
  const kept = await database.run(readAutomation(teammates.userId, id));

  assert.deepEqual(
    Option.map(kept, (automation) => [automation.userId, automation.targetAgentId]),
    Option.some([teammates.userId, manager.id]),
  );

  const changed = await call(
    AGENT_TOOL.UPDATE_AUTOMATION,
    { automationId: id, name: "Evening sweep" },
    "manager-change",
  );

  assert.equal(changed.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(changed));
  const renamed = await database.run(readAutomation(teammates.userId, id));
  assert.deepEqual(
    Option.map(renamed, (automation) => automation.name),
    Option.some("Evening sweep"),
  );
});

test("create_automation and update_automation take a Sentry trigger once the workspace installed Vespin's Sentry integration, with its filters, and refuse one where the deployment configures no Sentry integration or the workspace installed none", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const call = await peerCaller(hostOf(), agents.caller, agentSessions.services);

  const unconfigured = await peerCaller(
    hostOf(),
    agents.caller,
    agentSessions.services,
    modelCatalogOf(CATALOG),
    Layer.succeed(SentryApp, sentryAppService(undefined, ["SENTRY_APP_CLIENT_SECRET"])),
  );

  const alerts = {
    kind: "integration",
    provider: "sentry",
    event: "alert-triggered",
    filters: { project: ["web"], level: ["error", "fatal"] },
  };

  const made = {
    name: "Fix Sentry alerts",
    prompt: "Fix the error the alert names.",
    trigger: alerts,
    repositories: [],
    model: OPUS,
    effort: "high",
    scope: "personal",
    archiveSuccessful: false,
    slackDelivery: false,
    runsOn: { machine: AGENT_MACHINE.VERCEL },
  };

  const automationOf = (answer: WireRecord) =>
    isRecord(answer.automation) ? answer.automation : {};

  const rejected = (reason: string) => ({ status: ACTION_RESULT_STATUS.REJECTED, reason });

  assert.deepEqual(
    await unconfigured(AGENT_TOOL.CREATE_AUTOMATION, made, "unconfigured"),
    rejected(AUTOMATION_TOOL_REFUSAL.SENTRY_UNCONFIGURED),
  );
  assert.deepEqual(
    await call(AGENT_TOOL.CREATE_AUTOMATION, made, "uninstalled"),
    rejected(AUTOMATION_TOOL_REFUSAL.SENTRY_NOT_INSTALLED),
  );

  const weekly = automationOf(
    await call(
      AGENT_TOOL.CREATE_AUTOMATION,
      {
        name: "Weekly audit",
        prompt: "Audit the errors.",
        trigger: { kind: "schedule", cron: "0 9 * * 1", timezone: "Europe/London" },
        repositories: [],
        model: OPUS,
        effort: "high",
        scope: "personal",
        archiveSuccessful: false,
        slackDelivery: false,
        runsOn: { machine: AGENT_MACHINE.VERCEL },
      },
      "weekly",
    ),
  );

  assert.ok(isWireString(weekly.id), JSON.stringify(weekly));

  const toSentry = {
    automationId: weekly.id,
    trigger: { kind: "integration", provider: "sentry", event: "issue-created" },
  };

  assert.deepEqual(
    await call(AGENT_TOOL.UPDATE_AUTOMATION, toSentry, "switch-uninstalled"),
    rejected(AUTOMATION_TOOL_REFUSAL.SENTRY_NOT_INSTALLED),
  );

  await database.run(
    linkIntegrationInstallation({
      provider: "sentry",
      externalId: "sentry-installation",
      organizationId: workspaceId,
      userId: agents.caller.userId,
      accountLabel: "acme",
    }),
  );
  assert.deepEqual(
    await unconfigured(AGENT_TOOL.UPDATE_AUTOMATION, toSentry, "switch-unconfigured"),
    rejected(AUTOMATION_TOOL_REFUSAL.SENTRY_UNCONFIGURED),
  );

  const created = await call(AGENT_TOOL.CREATE_AUTOMATION, made, "installed");

  assert.equal(created.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(created));
  assert.deepEqual(automationOf(created).trigger, alerts);
  const switched = await call(AGENT_TOOL.UPDATE_AUTOMATION, toSentry, "switch-installed");
  assert.equal(switched.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(switched));
  assert.deepEqual(automationOf(switched).trigger, toSentry.trigger);
});

/** Turns the experiment on or off for everyone in the workspace, as the admin named would. */
async function turnExperiment(
  organizationId: string,
  by: string,
  experiment: WorkspaceExperiment,
  on: boolean,
): Promise<void> {
  await database.run(setWorkspaceExperiment({ organizationId, experiment, on, by }));
}

/** The words of the memories a recall answered. */
function recalledWords(answer: WireRecord): readonly unknown[] {
  assert.equal(answer.status, ACTION_RESULT_STATUS.ACCEPTED);
  assert.ok(Array.isArray(answer.memories));

  return answer.memories.map((memory) => (isRecord(memory) ? memory.text : memory));
}

test("a coding agent remembers for its workspace, as its starter's words: a teammate's agent there recalls it, an agent of another workspace recalls nothing, and a workspace or account the call names is ignored", async () => {
  const { workspaceId, elsewhere, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const host = hostOf();
  const fact = "Every hosted route is an oRPC procedure declared in the features contract.";
  const asCaller = await peerCaller(host, agents.caller, agentSessions.services);

  const kept = await asCaller(AGENT_TOOL.SAVE_MEMORY, {
    text: fact,
    workspaceId: elsewhere,
    userId: agents.strangers.userId,
  });

  const asTeammate = await peerCaller(host, agents.teammates, agentSessions.services);
  const asOtherWorkspace = await peerCaller(host, agents.otherWorkspaces, agentSessions.services);

  assert.equal(kept.status, ACTION_RESULT_STATUS.ACCEPTED);
  assert.deepEqual(
    recalledWords(await asTeammate(AGENT_TOOL.SEARCH_MEMORY, { query: "hosted routes" })),
    [fact],
  );
  assert.deepEqual(
    recalledWords(await asOtherWorkspace(AGENT_TOOL.SEARCH_MEMORY, { query: "hosted routes" })),
    [],
  );
  assert.deepEqual(
    (await database.run(listMemories(workspaceId))).map((memory) => [memory.text, memory.userId]),
    [[fact, agents.caller.userId]],
  );
  assert.deepEqual(await database.run(listMemories(elsewhere)), []);
});

test("a teammate's agent corrects a memory in place as its own starter's words, and a credential is never kept", async () => {
  const { workspaceId, agents } = await openWorkspaces();
  const agentSessions = await fakeCoderSessions(workspaceId);
  const host = hostOf();
  const asCaller = await peerCaller(host, agents.caller, agentSessions.services);
  const asTeammate = await peerCaller(host, agents.teammates, agentSessions.services);
  const kept = await asCaller(AGENT_TOOL.SAVE_MEMORY, { text: "Deploys go out from main." });
  assert.ok(isRecord(kept.memory) && isWireString(kept.memory.id));

  const corrected = await asTeammate(AGENT_TOOL.SAVE_MEMORY, {
    text: "Deploys go out from the release branch.",
    replaces: kept.memory.id,
  });

  const refused = await asTeammate(AGENT_TOOL.SAVE_MEMORY, {
    text: `The deploy key is ${["ghp", "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"].join("_")}.`,
  });

  assert.equal(corrected.outcome, "corrected");
  assert.equal(refused.status, ACTION_RESULT_STATUS.REJECTED);
  assert.deepEqual(
    (await database.run(listMemories(workspaceId))).map((memory) => [memory.text, memory.userId]),
    [["Deploys go out from the release branch.", agents.teammates.userId]],
  );
});

/** A time a week before now, as list_memories reads one: to the minute, with its offset. */
function weekAgo(): string {
  return `${new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 16)}+00:00`;
}

/** A memory written straight into a workspace, last kept a month ago. */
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
  await asCaller(AGENT_TOOL.SAVE_MEMORY, { text: "Deploys go out from main." });
  await keepLastMonth(workspaceId, agents.caller.userId, "Tests run on PGlite.");
  // Note that the caller's starter is a member of the other workspace too, so only the agent's own workspace keeps this out.
  await asOtherWorkspace(AGENT_TOOL.SAVE_MEMORY, { text: "Docs build with Astro." });

  const listed = await asCaller(AGENT_TOOL.LIST_MEMORIES, {
    since: weekAgo(),
    workspaceId: elsewhere,
  });

  assert.equal(listed.status, ACTION_RESULT_STATUS.ACCEPTED);
  assert.ok(Array.isArray(listed.memories));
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
  const kept = await asCaller(AGENT_TOOL.SAVE_MEMORY, { text: "Deploys go out from main." });
  assert.ok(isRecord(kept.memory) && isWireString(kept.memory.id));

  const refused = await asTeammate(AGENT_TOOL.FORGET_MEMORY, { memoryId: kept.memory.id });

  assert.equal(refused.status, ACTION_RESULT_STATUS.REJECTED);
  assert.deepEqual(
    (await database.run(listMemories(workspaceId))).map((each) => each.text),
    ["Deploys go out from main."],
  );
});

/**
 * A task of the account's reached on its own GitHub token, in the
 * repository named, with an agent of the account's on it reached the same
 * way: rows the account sees, but no teammate of its without that token.
 */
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

/** The ids a list answered under its key. */
function listedIds(answer: WireRecord, key: string): readonly unknown[] {
  const listed = answer[key];
  assert.ok(Array.isArray(listed), JSON.stringify(answer));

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

  // Whoever reads the token agent's own transcript is Alice or reads acme/private, and so sees its sibling there.
  const sibling = await openTokenTask(alice, workspaceId, "Acme/Private");
  const inside = await peerCaller(hostOf(), hidden.agent, agentSessions.services);

  assert.ok(
    listedIds(await inside(AGENT_TOOL.LIST_AGENTS, {}), "agents").includes(sibling.agent.id),
  );
  assert.equal(
    (await inside(AGENT_TOOL.READ_AGENT, { agentId: sibling.agent.id })).status,
    ACTION_RESULT_STATUS.ACCEPTED,
  );

  // A caller reached through the App names none of them even on a task of that token, since the task may move back onto the App and open its transcript.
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

test("list_tasks, read_task, read_page, and update_task's blocks never name a task its starter reached on their own GitHub token to an agent whose transcript every teammate reads, while an agent on it reads it and its repository's other tasks", async () => {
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

  // A block on the token task stands, but neither the change's answer nor a read names it.
  const blocked = await call(AGENT_TOOL.UPDATE_TASK, {
    taskId: tasks.invitations,
    blockedBy: { add: [hidden.taskId, tasks.billing] },
  });

  assert.ok(isRecord(blocked.task), JSON.stringify(blocked));
  assert.deepEqual(listedIds(blocked.task, "blockedBy"), [tasks.billing]);
  const read = await call(AGENT_TOOL.READ_TASK, { taskId: tasks.invitations });
  assert.ok(isRecord(read.task), JSON.stringify(read));
  assert.deepEqual(listedIds(read.task, "blockedBy"), [tasks.billing]);

  // The token agent's own readers all see its task and that repository's others, but not another repository's.
  const sibling = await openTokenTask(alice, workspaceId, "acme/private");
  const inside = await peerCaller(hostOf(), hidden.agent, agentSessions.services);
  const insideListed = listedIds(await inside(AGENT_TOOL.LIST_TASKS, {}), "tasks");

  assert.ok(insideListed.includes(hidden.taskId) && insideListed.includes(sibling.taskId));
  assert.ok(!insideListed.includes(elsewhere.taskId));
  assert.equal(
    (await inside(AGENT_TOOL.READ_TASK, { taskId: hidden.taskId })).status,
    ACTION_RESULT_STATUS.ACCEPTED,
  );
});
