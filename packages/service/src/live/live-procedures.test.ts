import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import type { LiveStatement } from "@repo/database/core/live-statement";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { settleRunnerLostTurns } from "@repo/database/models/abandoned-turns";
import { addSound } from "@repo/database/models/account-sounds";
import {
  writeAccountPreferences,
  writeMemberPreferences,
} from "@repo/database/models/account-store";
import { beginAgentBoot } from "@repo/database/models/agent-boot-store";
import {
  closeBrowserTab,
  pointBrowserTab,
  upsertBrowserTab,
} from "@repo/database/models/agent-browser-tabs";
import { followAgent, unfollowAgent } from "@repo/database/models/agent-follower-store";
import { reactAgentMessage } from "@repo/database/models/agent-message-reactions";
import { createAgent, renameAgentCommitted } from "@repo/database/models/agent-store";
import {
  DESCRIPTION_COMMENT_OUTCOME,
  type DescriptionCommentOutcome,
} from "@repo/database/models/comment-thread-writes";
import {
  actOnDescriptionCommentThread,
  startDescriptionCommentThread,
} from "@repo/database/models/description-comments";
import { registerDevice } from "@repo/database/models/device-store";
import {
  notePullRequestsMoved,
  PULL_REQUEST_MOVE,
} from "@repo/database/models/github-pull-request-moves";
import { noteGitHubRepository } from "@repo/database/models/github-repositories";
import {
  approveHostPairing,
  openHostPairing,
  pollHostPairing,
} from "@repo/database/models/host-pairing-store";
import { enrollOwnDevice, removeHost } from "@repo/database/models/host-store";
import { childConversationId } from "@repo/database/models/ids";
import {
  type InstalledSkillOwner,
  installSkill,
} from "@repo/database/models/installed-skill-store";
import {
  linkIntegrationInstallation,
  markIntegrationInstallationDeleted,
} from "@repo/database/models/integration-installation-store";
import { postMachineAsk } from "@repo/database/models/machine-command-ask-store";
import {
  claimMachineCommand,
  queueMachineCommand,
} from "@repo/database/models/machine-command-store";
import {
  deleteDroppedManagerChat,
  editManagerSaid,
  writeManagerChatMessage,
} from "@repo/database/models/manager-chat-messages";
import { pinManagerChat, pinMessage } from "@repo/database/models/manager-chat-pins";
import { reactManagerChat, reactMessage } from "@repo/database/models/manager-chat-reactions";
import { startMediaCommentThread } from "@repo/database/models/media-comments";
import { rememberMemory } from "@repo/database/models/memory-store";
import { parseKeyRing } from "@repo/database/models/provider-key-seal";
import { claimChapterGeneration } from "@repo/database/models/pull-request-chapters-store";
import { keepRunsOnPick } from "@repo/database/models/runs-on-pick";
import {
  claimSlackThreadChatRoot,
  linkSlackInstallation,
  recordSlackAgentThread,
} from "@repo/database/models/slack-installation-store";
import { writePage } from "@repo/database/models/task-pages";
import { markThreadUnread } from "@repo/database/models/thread-reads";
import {
  setInstallScript,
  setRepositorySetup,
  setRunActions,
} from "@repo/database/models/workspace-sandbox-script-store";
import { setWorkspaceSandboxVcpus } from "@repo/database/models/workspace-sandbox-size-store";
import { ensurePersonalWorkspace } from "@repo/database/models/workspace-store";
import { storeWriter } from "@repo/database/models/writer";
import { accountViewChoice } from "@repo/database/schemas";
import { agentDelegationTable, agentTable } from "@repo/database/schemas/agent";
import { agentBrowserTab } from "@repo/database/schemas/agent-browser-tab";
import { attachment } from "@repo/database/schemas/attachment";
import { member, user } from "@repo/database/schemas/auth";
import { descriptionRevision } from "@repo/database/schemas/description-revision";
import { device } from "@repo/database/schemas/device";
import { inboxItem } from "@repo/database/schemas/inbox";
import { inboxMessage } from "@repo/database/schemas/inbox-message";
import { managerChatPin } from "@repo/database/schemas/manager-chat-pin";
import { managerMember } from "@repo/database/schemas/manager-member";
import { repositoryPin } from "@repo/database/schemas/repository-pin";
import { conversations, messages, turns } from "@repo/database/schemas/storage";
import { task } from "@repo/database/schemas/task";
import { taskBlock } from "@repo/database/schemas/task-block";
import { taskSection } from "@repo/database/schemas/task-section";
import {
  CONVERSATION_KIND,
  CONVERSATION_RUNTIME,
  INBOX_ATTACHMENT_KIND,
  MESSAGE_SENDER,
  SLACK_THREAD_ORIGIN,
} from "@repo/database/storage-vocabulary";
import { inboxItemSync } from "@repo/database/sync/tables";
import {
  acceptInvitation,
  asMember,
  createTask,
  DEVICE_LAYOUT,
  deleteTask,
  fakeWorkspaceSeams,
  getTestDB,
  joinManager,
  joinWorkspace,
  leaveWorkspace,
  madeChiefOfStaffInPlace,
  openChiefOfStaff,
  openManagerAgent,
  openPrivateManager,
  openPrivateTask,
  openTaskAgent,
  openWorkspace,
  startTask,
  workspaceDb,
} from "@repo/database/testing";
import { THREAD_KIND } from "@repo/database/thread-read-vocabulary";
import {
  ACCOUNT_PREFERENCES_READ,
  accountPreferencesOfLiveRows,
  accountSoundsOfLiveRows,
} from "@repo/features/account-preferences-live";
import { AGENT_PERMISSION_MODE } from "@repo/features/agent-approval-wire";
import { AGENT_BROWSER_TAB_OPENER } from "@repo/features/agent-browser-tab-wire";
import { AGENT_FOLLOWERS_READ } from "@repo/features/agent-followers-live";
import { AGENT_ORIGIN_READ, agentOriginOfLive } from "@repo/features/agent-origin-live";
import { STARTING_GRACE_MILLIS } from "@repo/features/agent-status";
import { AGENT_SUGGESTION_READ, agentSuggestionOfLive } from "@repo/features/agent-suggestion-live";
import {
  AGENT_TRANSCRIPT_READ,
  TRANSCRIPT_HEAD,
  type TranscriptHead,
} from "@repo/features/agent-transcript-live";
import {
  AGENT_CURSOR_START,
  AGENT_KIND,
  AGENT_MACHINE,
  AGENT_PAYER,
  AGENT_STATUS,
} from "@repo/features/agent-wire";
import { AUTOMATION_FIRING } from "@repo/features/automation-wire";
import { BROWSER_CURSOR_KIND } from "@repo/features/browser-agent-actions";
import { AGENT_BROWSER_TABS_READ, TASK_BROWSER_TABS_READ } from "@repo/features/browser-tabs-live";
import { CHAPTERS_MODEL } from "@repo/features/chapters-model-choice";
import { CLIENT_HEADER, HOSTED_API_VERSION } from "@repo/features/client-identity";
import { MEDIA_COMMENTS_READ, TASK_COMMENTS_READ } from "@repo/features/description-comment-live";
import {
  DESCRIPTION_COMMENT_ACTION,
  DESCRIPTION_COMMENT_ACTOR,
} from "@repo/features/description-comment-wire";
import {
  DEVICE_ARCH,
  DEVICE_LAUNCH_STEP,
  DEVICE_LAUNCH_UNSTARTED,
  DEVICE_PLATFORM,
} from "@repo/features/device-agent-wire";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { HOSTS_READ, hostsOfLiveRows } from "@repo/features/host-live";
import { HOST_PAIRING_POLL_STATUS } from "@repo/features/host-wire";
import { INBOX_ITEMS_READ, INBOX_THREAD_READ, TASK_INBOX_READ } from "@repo/features/inbox-live";
import { INBOX_ASK, INBOX_BOUNDS, INBOX_STATUS } from "@repo/features/inbox-wire";
import {
  INSTALLED_SKILLS_READ,
  installedSkillSummaryOf,
} from "@repo/features/installed-skill-live";
import { INSTALLED_SKILL_SCOPE, INSTALLED_SKILL_SOURCE } from "@repo/features/installed-skill-wire";
import { INTEGRATION_STATUSES_READ, integrationLiveRowsOf } from "@repo/features/integration-live";
import { INTEGRATION_PROVIDER, INTEGRATION_STATUS } from "@repo/features/integration-wire";
import { type AnyLiveRead, orderedLiveParts, orderedLiveRows } from "@repo/features/live-read";
import {
  INBOX_RECENT,
  INBOX_THREADS,
  LIVE_FIRST_PAGE,
  LIVE_POLL,
  LIVE_POLL_URL,
  LIVE_READ_HOLD,
  LIVE_USER_QUERY,
  liveDigestOf,
  type SealedLiveQueryWire,
} from "@repo/features/live-wire";
import { MACHINE_ASKS_READ } from "@repo/features/machine-ask-live";
import {
  MACHINE_COMMANDS_READ,
  machineCommandsOfLiveRows,
} from "@repo/features/machine-command-live";
import { MACHINE_COMMAND_KIND } from "@repo/features/machine-command-wire";
import {
  MANAGER_CHAT_AUTHOR,
  MANAGER_CHAT_REACTION,
  MANAGER_CHAT_READ,
} from "@repo/features/manager-chat-live";
import { MANAGER_CHAT_PINS_SHOWN } from "@repo/features/manager-threads-live";
import { memorySummaryOf, WORKSPACE_MEMORIES_READ } from "@repo/features/memory-live";
import {
  MANAGER_CHAT_PIN_ROWS_READ,
  MANAGER_THREAD_ROWS_READ,
  MESSAGES_PAGE,
  MESSAGES_READ,
  type MessageRow,
  THREAD_KEY,
} from "@repo/features/messages-live";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { agentPageOwner, PAGE_SHOWER, taskPageOwner } from "@repo/features/page-wire";
import {
  PULL_REQUEST_CHAPTERS_READ,
  pullRequestChaptersOfLive,
  REPOSITORY_PULL_REQUEST_CHAPTERS_READ,
} from "@repo/features/pull-request-chapters-live";
import {
  pullRequestMovedOfLive,
  REPOSITORY_PULL_REQUEST_MOVED_READ,
} from "@repo/features/pull-request-moved-live";
import { SIDEBAR_READ } from "@repo/features/sidebar-live";
import { SOUND_CLIP_SLOT, SOUND_CLIP_TYPE } from "@repo/features/sound-clip-wire";
import { TASK_HISTORY_READ } from "@repo/features/task-history-live";
import {
  PERSON_PAGE_READ,
  TASK_LIST_READ,
  TASK_PAGE_READ,
  TASK_RELATIONS_READ,
  TASK_ROWS_READ,
} from "@repo/features/task-list-live";
import { AGENT_PAGES_READ, TASK_PAGES_READ } from "@repo/features/task-pages-live";
import { TASK_RECORD_READ } from "@repo/features/task-record-live";
import { DESCRIPTION_ACTOR, TASK_STATUS } from "@repo/features/task-wire";
import { TRIGGER_PROVIDER } from "@repo/features/trigger-catalog";
import { VIEW_CHOICES_READ } from "@repo/features/view-choice-live";
import { VIEW_CHOICE_KEY, type ViewChoiceKey } from "@repo/features/view-choice-wire";
import {
  WORKSPACE_ENVIRONMENT_READ,
  workspaceVariablesOf,
} from "@repo/features/workspace-environment-live";
import {
  WORKSPACE_INTEGRATIONS_READ,
  workspaceIntegrationsOfLive,
} from "@repo/features/workspace-integrations-live";
import {
  WORKSPACE_INVITATIONS_READ,
  WORKSPACE_MEMBERS_READ,
  WORKSPACES_READ,
  workspacesOf,
} from "@repo/features/workspace-live";
import { WORKSPACE_SANDBOX_MOVED_READ } from "@repo/features/workspace-sandbox-moved-live";
import { REPOSITORY_SCRIPT_KIND } from "@repo/features/workspace-sandbox-setup-wire";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { EXPERIMENT } from "@repo/settings";
import {
  MESSAGE_CHANNEL,
  MESSAGE_ROLE,
  TURN_ORIGIN,
  TURN_STATUS,
  type WireBoundaryInput,
} from "@repo/wire";
import { MockLanguageModelV4 } from "ai/test";
import { and, eq, inArray, sql } from "drizzle-orm";
import {
  Clock,
  Deferred,
  Duration,
  Effect,
  Fiber,
  Layer,
  Logger,
  Option,
  Queue,
  Redacted,
  Result,
  Schema,
} from "effect";
import { SqlClient } from "effect/sql";
import { SqlError, UnknownError } from "effect/sql/SqlError";
import { TestClock } from "effect/testing";
import { listAgentFollowersAsked } from "../agents/agent-following.js";
import { HOST_VM_AWAY_DETAIL, launchStoppedDetail } from "../agents/coder-host/status.js";
import { startThreadSuggestion } from "../agents/coder-host/suggestion.js";
import { CODER_TOOL_SET } from "../agents/coder-host/tool-set.js";
import { HostedEnvironment, type HostedEnvironmentValues } from "../environment.js";
import { HOSTED_API_ERROR, HOSTED_HTTP_STATUS } from "../http/http.js";
import { HOSTED_REFUSAL } from "../http/http-effect.js";
import {
  closeInboxItemAsMember,
  markInboxItemRead,
  postInboxMessage,
  postInboxThread,
  withdrawInboxMessage,
} from "../inbox/inbox-store.js";
import {
  beginIntegrationSignIn,
  completeIntegrationSignIn,
} from "../integrations/integration-store.js";
import { modelCatalogOf } from "../providers/model-catalog.js";
import { SlackBot, slackBotOver } from "../slack/slack-bot.js";
import type { SyncMoved } from "../sync/live-query.js";
import { Sync, type SyncService } from "../sync/watch.js";
import { AGENT_KEY_RING, connectAgentApiKeys } from "../testing/agent-credentials.js";
import {
  connectWorkspaceGitHub,
  type FakeGitHub,
  githubReaching,
  type InstallationFixture,
  repositoryIdOf,
} from "../testing/github-app-fake.js";
import { movedOntoHostVm } from "../testing/host-vm-agent.js";
import { noHostedEnvironment } from "../testing/hosted-environment.js";
import { hostedAnswer } from "../testing/hosted-route.js";
import {
  CONNECTOR_ASKED_NOTHING,
  firstIntegrationAccount,
  integrationConnectOf,
  openIntegrationOwner,
} from "../testing/integration-connect.js";
import { LinearApp, linearAppService } from "../triggers/linear/linear-app-config.js";
import { SentryApp, sentryAppService } from "../triggers/sentry/sentry-app-config.js";
import { saveWorkspaceVariables } from "../workspace-environment/workspace-environment.js";
import { liveProcedures } from "./live-procedures.js";
import { WithheldHealedAt } from "./live-read-binding.js";
import { agentOriginRead } from "./reads/agent-origin.js";
import { agentTranscriptRead } from "./reads/agent-transcript.js";
import { repositoryPullRequestMovedRead } from "./reads/pull-request-moved.js";
import { taskInboxRead } from "./reads/scope-inbox.js";
import { workspaceMembersRead } from "./reads/workspace-members.js";

const ORIGIN = "https://app.test";
const LIVE_INBOX = "/api/live/inbox";

const clipOf = (mark: number) => ({
  contentType: SOUND_CLIP_TYPE.WAV,
  bytes: new Uint8Array([0x52, 0x49, 0x46, 0x46, 4, 0, 0, 0, 0x57, 0x41, 0x56, 0x45, mark]),
});

function readOf(path: string, forUser: string | undefined): URL {
  const url = new URL(path, ORIGIN);

  if (forUser !== undefined) url.searchParams.set(LIVE_USER_QUERY, forUser);

  return url;
}

const INTEGRATION_CONNECT = integrationConnectOf((provider) => ({
  ...CONNECTOR_ASKED_NOTHING,
  configured: provider !== INTEGRATION_PROVIDER.GRANOLA,
  multipleAccounts: provider === INTEGRATION_PROVIDER.NOTION,
}));

const SENTRY_HELD_SLACK_NOT = Layer.mergeAll(
  Layer.succeed(
    SentryApp,
    sentryAppService(
      {
        slug: "vespin-fixture",
        clientId: "client-fixture",
        clientSecret: Redacted.make("secret-fixture"),
      },
      [],
    ),
  ),
  Layer.succeed(SlackBot, slackBotOver(undefined)),
  Layer.succeed(LinearApp, linearAppService(undefined, ["LINEAR_APP_CLIENT_ID"])),
);

const ask = (options: {
  readonly bearer?: string;
  readonly method?: string;
  readonly path?: string;
  readonly forUser?: string;
}) =>
  Effect.gen(function* () {
    const services = Layer.mergeAll(
      Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
      Layer.succeed(Database, yield* Database),
      INTEGRATION_CONNECT,
      SENTRY_HELD_SLACK_NOT,
    );

    const procedures = liveProcedures({
      resolveUserId: (incoming) => {
        const bearer = incoming.headers.get("authorization") ?? "";

        return Effect.succeed(
          bearer.startsWith("Bearer ") ? Option.some(bearer.slice(7)) : Option.none(),
        );
      },
      workspaces: yield* fakeWorkspaceSeams,
    });

    const response = yield* hostedAnswer(
      { live: procedures },
      services,
      new Request(readOf(options.path ?? LIVE_INBOX, options.forUser ?? options.bearer), {
        method: options.method ?? "GET",
        headers: options.bearer === undefined ? {} : { authorization: `Bearer ${options.bearer}` },
      }),
    );

    const text = yield* Effect.promise(() => response.text());
    // SAFETY: the route answers JSON; the test compares it as the wire value it is.
    const body = JSON.parse(text) as WireBoundaryInput;

    return { status: response.status, body };
  });

const openUser = Effect.gen(function* () {
  const db = yield* Database;
  const userId = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` });

  return userId;
});

it.layer(getTestDB())("the account's live reads", (it) => {
  it.effect("a request without a bearer is refused, and one by another method is not taken", () =>
    Effect.gen(function* () {
      assert.deepEqual(yield* ask({}), {
        status: HOSTED_HTTP_STATUS.UNAUTHORIZED,
        body: { error: HOSTED_API_ERROR.INVALID_TOKEN },
      });
      assert.deepEqual(yield* ask({ bearer: "user-dana", method: "POST" }), {
        status: HOSTED_HTTP_STATUS.METHOD_NOT_ALLOWED,
        body: { error: HOSTED_API_ERROR.METHOD_NOT_ALLOWED },
      });
    }),
  );

  it.effect(
    "the commands no Mac has claimed are answered polled for the bearer's own account, of the kinds the read names that this service queues, and a read naming another account is signed out",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const dana = yield* openUser;

        const shell = {
          id: randomUUID(),
          kind: MACHINE_COMMAND_KIND.SHELL,
          command: "git branch --show-current",
          timeoutSeconds: 60,
        };

        yield* queueMachineCommand(dana, shell);
        const queuedAt = new Date(yield* Clock.currentTimeMillis).toISOString();
        yield* db.execute(
          sql`INSERT INTO machine_command (id, user_id, kind, timeout_seconds, queued_at)
              VALUES (${randomUUID()}, ${dana}, 'browser', 30, ${queuedAt})`,
        );

        const answered = yield* ask({
          bearer: dana,
          path: "/api/live/mac-commands?kinds=shell,browser",
        });

        assert.equal(answered.status, HOSTED_HTTP_STATUS.OK);
        const answer = Schema.decodeUnknownSync(MACHINE_COMMANDS_READ.answer)(answered.body);
        assert.equal(answer.url, LIVE_POLL_URL);
        assert.deepEqual(
          machineCommandsOfLiveRows(
            Schema.decodeUnknownSync(MACHINE_COMMANDS_READ.rows)({
              commands: answer.queries.commands.rows,
            }),
          ),
          [shell],
          "a kind this service no longer queues is passed over",
        );
        assert.deepEqual(
          yield* ask({ bearer: dana, forUser: "user-eli", path: "/api/live/mac-commands" }),
          {
            status: HOSTED_HTTP_STATUS.UNAUTHORIZED,
            body: { error: HOSTED_API_ERROR.INVALID_TOKEN },
          },
          "a read naming another account is signed out",
        );
      }),
  );

  it.effect(
    "the account's preferences are answered polled for the bearer's own account and carry none of another account's row",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const danaHome = yield* openWorkspace(dana);
        yield* TestClock.adjust("1 second");
        const danaOther = yield* openWorkspace(dana);
        yield* writeMemberPreferences(yield* memberDb(dana), danaHome, {
          agent: { model: "openai/gpt-6.1-sol", effort: "medium" },
          chaptersModel: CHAPTERS_MODEL.SONNET,
        });
        yield* writeMemberPreferences(yield* memberDb(dana), danaOther, {
          agent: { model: "anthropic/claude-opus-5.5", effort: "low" },
        });
        yield* writeMemberPreferences(yield* memberDb(eli), yield* openWorkspace(eli), {
          agent: { model: "anthropic/claude-opus-5.5", effort: "high" },
          chaptersModel: CHAPTERS_MODEL.OPUS,
        });

        const danaSound = yield* addSound(
          yield* memberDb(dana),
          "Glass",
          clipOf(1),
          SOUND_CLIP_SLOT.ASK,
        );

        yield* addSound(yield* memberDb(eli), "Knock", clipOf(2), SOUND_CLIP_SLOT.FINISH);
        yield* keepRunsOnPick(dana, { machine: AGENT_MACHINE.VERCEL });
        const studio = randomUUID();
        yield* registerDevice(eli, { id: studio, name: "Studio", ...DEVICE_LAYOUT });
        yield* keepRunsOnPick(eli, { machine: AGENT_MACHINE.DEVICE, deviceId: studio });

        const answered = yield* ask({ bearer: dana, path: "/api/live/account-preferences" });
        assert.equal(answered.status, HOSTED_HTTP_STATUS.OK);
        const answer = Schema.decodeUnknownSync(ACCOUNT_PREFERENCES_READ.answer)(answered.body);

        const {
          preferences: rows,
          sounds,
          soundChoices,
        } = Schema.decodeUnknownSync(ACCOUNT_PREFERENCES_READ.rows)({
          preferences: answer.queries.preferences.rows,
          sounds: answer.queries.sounds.rows,
          soundChoices: answer.queries.soundChoices.rows,
        });

        assert.equal(rows.length, 1, "one row, the account's own");
        assert.deepEqual(
          accountPreferencesOfLiveRows(rows, accountSoundsOfLiveRows(sounds, soundChoices)),
          {
            agent: { model: "openai/gpt-6.1-sol", effort: "medium" },
            chaptersModel: CHAPTERS_MODEL.SONNET,
            sounds: {
              list: [danaSound],
              choices: { [SOUND_CLIP_SLOT.FINISH]: undefined, [SOUND_CLIP_SLOT.ASK]: danaSound.id },
            },
            runsOn: { machine: AGENT_MACHINE.VERCEL },
          },
          "dana's own row, clip, and last Runs on pick alone",
        );

        const inOther = yield* ask({
          bearer: dana,
          path: `/api/live/account-preferences?workspaceId=${danaOther}`,
        });

        const otherAnswer = Schema.decodeUnknownSync(ACCOUNT_PREFERENCES_READ.answer)(inOther.body);

        const { preferences: otherRows } = Schema.decodeUnknownSync(ACCOUNT_PREFERENCES_READ.rows)({
          preferences: otherAnswer.queries.preferences.rows,
          sounds: [],
          soundChoices: [],
        });

        assert.deepEqual(
          accountPreferencesOfLiveRows(otherRows, accountSoundsOfLiveRows([], [])).agent,
          { model: "anthropic/claude-opus-5.5", effort: "low" },
          "dana's default in the workspace the read names",
        );
      }),
  );

  it.effect(
    "a write to a setting the desktop keeps apart from this read still moves the account's preferences answer",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const workspaceId = yield* openWorkspace(dana);
        yield* writeMemberPreferences(yield* memberDb(dana), workspaceId, {
          agentPermissionMode: AGENT_PERMISSION_MODE.FULL_ACCESS,
        });

        const digest = () =>
          Effect.map(ask({ bearer: dana, path: "/api/live/account-preferences" }), (answered) => {
            const answer = Schema.decodeUnknownSync(ACCOUNT_PREFERENCES_READ.answer)(answered.body);

            return answer.queries.preferences.digest;
          });

        const before = yield* digest();
        yield* writeMemberPreferences(yield* memberDb(dana), workspaceId, {
          agentPermissionMode: AGENT_PERMISSION_MODE.AUTO,
        });

        assert.notEqual(yield* digest(), before);
      }),
  );
});

const askTask = (options: {
  readonly bearer: string;
  readonly forUser?: string;
  readonly taskId?: string;
  readonly path?: string;
  readonly page?: string;
  readonly poll?: boolean;
  readonly after?: string;
  readonly sync?: string;
  readonly sql?: SqlClient.SqlClient;
  readonly hub?: SyncService;
}) =>
  Effect.gen(function* () {
    const services = Layer.mergeAll(
      Layer.succeed(SqlClient.SqlClient, options.sql ?? (yield* SqlClient.SqlClient)),
      Layer.succeed(Database, yield* Database),
      Layer.succeed(Clock.Clock, yield* Clock.Clock),
      options.hub === undefined ? Layer.empty : Layer.succeed(Sync, options.hub),
    );

    const procedures = liveProcedures({
      resolveUserId: () => Effect.succeed(Option.some(options.bearer)),
      workspaces: yield* fakeWorkspaceSeams,
    });

    const url = readOf(
      options.taskId === undefined ? LIVE_INBOX : (options.path ?? "/api/live/task-record"),
      options.forUser ?? options.bearer,
    );

    if (options.taskId !== undefined) url.searchParams.set("id", options.taskId);

    if (options.page !== undefined) url.searchParams.set("page", options.page);

    if (options.poll === true) url.searchParams.set(LIVE_POLL.QUERY, LIVE_POLL.ON);

    if (options.after !== undefined) url.searchParams.set(LIVE_POLL.AFTER, options.after);

    if (options.sync !== undefined) url.searchParams.set(LIVE_POLL.SYNC, options.sync);

    const response = yield* hostedAnswer(
      { live: procedures },
      services,
      new Request(url, { headers: { authorization: `Bearer ${options.bearer}` } }),
    );

    const text = yield* Effect.promise(() => response.text());
    // SAFETY: the route answers JSON; the test compares it as the wire value it is.
    const body = JSON.parse(text) as WireBoundaryInput;

    return { status: response.status, body };
  });

it.layer(getTestDB())("a task's live reads", (it) => {
  it.effect(
    "a task's pages and calls are answered polled a part each for an account that reaches it, and not found for one that does not",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const started = yield* startTask(dana, { name: "Teammate invitations" });
        const ask = (bearer: string) => askTask({ bearer, taskId: started.id });

        const own = yield* ask(dana);
        assert.equal(own.status, HOSTED_HTTP_STATUS.OK);
        const answer = Schema.decodeUnknownSync(TASK_RECORD_READ.answer)(own.body);
        assert.equal(answer.url, LIVE_POLL_URL);

        for (const query of [answer.queries.pages, answer.queries.calls]) {
          assert.deepEqual(query.rows, [], "the task holds no pages or calls yet");
        }

        const notFound = {
          status: HOSTED_HTTP_STATUS.NOT_FOUND,
          body: { error: HOSTED_API_ERROR.NOT_FOUND },
        };

        assert.deepEqual(yield* ask(eli), notFound);
        assert.deepEqual(yield* askTask({ bearer: dana, taskId: "not-a-task" }), notFound);
      }),
  );

  it.effect("a live statement that fails logs its cause once and is answered unavailable", () =>
    Effect.gen(function* () {
      const dana = yield* openUser;
      const started = yield* startTask(dana, { name: "Teammate invitations" });
      const client = yield* SqlClient.SqlClient;
      const logged: string[] = [];
      let broken = false;

      const breaking = new Proxy(client, {
        get: (target, key) => {
          if (key !== "unsafe" || broken) {
            // SAFETY: a proxy is asked only for the client's own keys.
            return target[key as keyof SqlClient.SqlClient];
          }

          broken = true;

          return () => target.unsafe("select 1 / 0");
        },
      });

      const answered = yield* askTask({ bearer: dana, taskId: started.id, sql: breaking }).pipe(
        Effect.provide(
          Logger.layer([
            Logger.make(({ message }) => {
              logged.push([message].flat().map(String).join(" "));
            }),
          ]),
        ),
      );

      expect(answered).toEqual({
        status: HOSTED_HTTP_STATUS.SERVICE_UNAVAILABLE,
        body: { error: HOSTED_API_ERROR.UNAVAILABLE },
      });
      expect(logged).toEqual(["Hosted store unavailable: SqlError: UnknownError (code 22012)"]);
    }),
  );

  it.effect(
    "a held reader no notice wakes is answered the hold's last reading at its end, and a change made unannounced meanwhile by its next ask at once",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const started = yield* startTask(dana, { name: "Teammate invitations" });
        const waiting = yield* Queue.unbounded<void>();

        const hub: SyncService = {
          watch: () =>
            Effect.succeed({
              next: Effect.andThen(Queue.offer(waiting, undefined), Effect.never),
              heardAt: Effect.succeed(Option.none()),
            }),
        };

        const ask = (after?: string) =>
          Effect.map(
            askTask({
              bearer: dana,
              taskId: started.id,
              poll: true,
              hub,
              ...(after === undefined ? undefined : { after }),
            }),
            ({ body }) => Schema.decodeUnknownSync(TASK_RECORD_READ.answer)(body).queries,
          );

        const first = yield* ask();
        const after = liveDigestOf(first);
        assert.ok(after !== undefined);
        const held = yield* Effect.forkChild(ask(after));
        yield* Queue.take(waiting);
        const db = yield* Database;
        const savedAt = new Date(Date.UTC(2026, 11, 4, 10, 30));
        yield* db.update(task).set({ updatedAt: savedAt }).where(eq(task.id, started.id));
        yield* TestClock.adjust(LIVE_READ_HOLD);
        const ended = yield* Fiber.join(held);
        assert.equal(liveDigestOf(ended), after, "the hold's last reading, unmoved");
        assert.equal(ended.description.rows, undefined);

        const next = yield* ask(after);
        assert.deepEqual(
          next.description.rows?.map((row) =>
            Schema.decodeUnknownSync(
              Schema.Struct({ taskId: Schema.String, savedAt: Schema.Number }),
            )(row),
          ),
          [{ taskId: started.id, savedAt: savedAt.getTime() }],
        );
      }),
  );

  it.effect(
    "an agent's pages on no task are answered polled to every member of its workspace who reaches the agent, and a Chief of Staff's are not found for a teammate or an outsider",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const outsider = yield* openUser;
        const workspace = yield* openWorkspace(dana);
        yield* joinWorkspace(workspace, eli);
        yield* openWorkspace(outsider);
        const chief = yield* openChiefOfStaff(dana, workspace);

        const shown = Option.getOrThrow(
          yield* writePage(
            dana,
            agentPageOwner(chief.id),
            { title: "Week ahead", html: "<p>Week</p>" },
            { kind: PAGE_SHOWER.AGENT, agentId: chief.id },
          ),
        );

        const path = "/api/live/agent-pages";

        for (const bearer of [outsider, eli]) {
          expect(yield* askTask({ bearer, taskId: chief.id, path })).toEqual({
            status: HOSTED_HTTP_STATUS.NOT_FOUND,
            body: { error: HOSTED_API_ERROR.NOT_FOUND },
          });
        }

        const polled = yield* askTask({ bearer: dana, taskId: chief.id, path });
        assert.equal(polled.status, HOSTED_HTTP_STATUS.OK, JSON.stringify(polled.body));
        const rows = Schema.decodeUnknownSync(AGENT_PAGES_READ.answer)(polled.body);
        assert.deepEqual(
          Schema.decodeUnknownSync(AGENT_PAGES_READ.rows)({
            pages: rows.queries.pages.rows,
          }).pages.map((page) => [page.id, page.title]),
          [[shown.id, "Week ahead"]],
        );
      }),
  );

  it.effect(
    "a task's pages are answered polled with their rows inline for an account that reaches the task, and not found for one that does not",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const started = yield* startTask(dana, { name: "Teammate invitations" });
        const agentId = yield* openTaskAgent(dana, started.workspaceId, started.id);

        const shown = Option.getOrThrow(
          yield* writePage(
            dana,
            taskPageOwner(started.id),
            { title: "Invite funnel", html: "<p>One</p>" },
            { kind: PAGE_SHOWER.AGENT, agentId },
          ),
        );

        const path = "/api/live/task-pages";

        assert.deepEqual(
          yield* askTask({
            bearer: eli,
            taskId: started.id,
            path,
          }),
          { status: HOSTED_HTTP_STATUS.NOT_FOUND, body: { error: HOSTED_API_ERROR.NOT_FOUND } },
        );
        assert.deepEqual(
          yield* askTask({
            bearer: dana,
            forUser: eli,
            taskId: started.id,
            path,
          }),
          {
            status: HOSTED_HTTP_STATUS.UNAUTHORIZED,
            body: { error: HOSTED_API_ERROR.INVALID_TOKEN },
          },
          "a read started for another account is signed out",
        );

        const polled = yield* askTask({ bearer: dana, taskId: started.id, path });
        assert.equal(polled.status, HOSTED_HTTP_STATUS.OK);
        const rows = Schema.decodeUnknownSync(TASK_PAGES_READ.answer)(polled.body);
        assert.equal(rows.url, LIVE_POLL_URL);
        assert.deepEqual(
          Schema.decodeUnknownSync(TASK_PAGES_READ.rows)({
            pages: rows.queries.pages.rows,
          }).pages.map((page) => [page.id, page.version]),
          [[shown.id, 1]],
        );
      }),
  );

  it.effect(
    "a task's Browser tabs are answered polled with each tab's pointer inline for an account that reaches the task, and not found for one that does not",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const started = yield* startTask(dana, { name: "Teammate invitations" });

        const coder = yield* createAgent(dana, {
          taskId: started.id,
          idempotencyKey: randomUUID(),
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          repository: "acme/relay",
          descriptionSnapshot: "# Teammate invitations\n",
          prompt: null,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        });

        const { agent } = Option.getOrThrow(coder);

        const tab = yield* upsertBrowserTab({
          conversationId: agent.conversationId,
          targetId: "target-1",
          address: "http://localhost:3000/",
          title: "Invites",
          openedBy: { kind: AGENT_BROWSER_TAB_OPENER.AGENT },
        });

        const at = yield* Clock.currentTimeMillis;
        yield* pointBrowserTab(agent.conversationId, {
          tab: "target-1",
          x: 12,
          y: 34,
          kind: BROWSER_CURSOR_KIND.TYPE,
          viewport: { width: 1280, height: 800 },
          at,
        });
        const path = "/api/live/task-browser-tabs";

        assert.deepEqual(
          yield* askTask({
            bearer: eli,
            taskId: started.id,
            path,
          }),
          { status: HOSTED_HTTP_STATUS.NOT_FOUND, body: { error: HOSTED_API_ERROR.NOT_FOUND } },
        );

        const polled = yield* askTask({ bearer: dana, taskId: started.id, path });
        assert.equal(polled.status, HOSTED_HTTP_STATUS.OK);
        const rows = Schema.decodeUnknownSync(TASK_BROWSER_TABS_READ.answer)(polled.body);
        assert.equal(rows.url, LIVE_POLL_URL);

        const [line] = Schema.decodeUnknownSync(TASK_BROWSER_TABS_READ.rows)({
          tabs: rows.queries.tabs.rows,
        }).tabs;

        assert.deepEqual(
          line && [
            line.id,
            line.agentId,
            line.cursorX,
            line.cursorY,
            line.cursorKind,
            line.cursorAt,
          ],
          [tab.id, agent.id, 12, 34, BROWSER_CURSOR_KIND.TYPE, at],
        );
      }),
  );

  it.effect(
    "a task's newest page of history is answered polled for an account that reaches the task, and not found for one that does not",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const started = yield* startTask(dana, { name: "Teammate invitations" });
        const path = "/api/live/task-history";

        const own = yield* askTask({ bearer: dana, taskId: started.id, path });
        assert.equal(own.status, HOSTED_HTTP_STATUS.OK);
        const answer = Schema.decodeUnknownSync(TASK_HISTORY_READ.answer)(own.body);
        assert.equal(answer.url, LIVE_POLL_URL);
        assert.deepEqual(answer.queries.revisions.rows, [], "the description is not saved yet");
        assert.deepEqual(
          yield* askTask({
            bearer: eli,
            taskId: started.id,
            path,
          }),
          { status: HOSTED_HTTP_STATUS.NOT_FOUND, body: { error: HOSTED_API_ERROR.NOT_FOUND } },
        );
      }),
  );

  it.effect(
    "an automation's agent's origin is answered polled to a member, with who asked for the run, not found for a stranger, and no row of the statement reaches one",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const teammate = yield* openUser;
        const stranger = yield* openUser;
        const workspaceId = yield* openWorkspace(dana);
        yield* joinWorkspace(workspaceId, teammate);

        const { id: taskId } = yield* createTask(dana, {
          organizationId: workspaceId,
          name: "Triage",
        });

        const started = yield* createAgent(dana, {
          taskId,
          descriptionSnapshot: null,
          prompt: "Triage the inbox.",
          idempotencyKey: randomUUID(),
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          repository: "acme/relay",
          automationOrigin: {
            name: "Daily triage",
            firing: { kind: AUTOMATION_FIRING.MANUAL, userId: dana },
            prompt: "Triage the inbox.",
          },
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        });

        const agentId = Option.getOrThrow(started).agent.id;
        const path = "/api/live/agent-origin";

        const polled = yield* askTask({ bearer: teammate, taskId: agentId, path });
        assert.equal(polled.status, HOSTED_HTTP_STATUS.OK);
        const answer = Schema.decodeUnknownSync(AGENT_ORIGIN_READ.answer)(polled.body);
        assert.equal(answer.url, LIVE_POLL_URL);
        assert.deepEqual(agentOriginOfLive(answer.queries.origin.rows ?? []), {
          prompt: "Triage the inbox.",
          runBy: { userId: dana, name: "Test User" },
        });
        assert.deepEqual(yield* askTask({ bearer: stranger, taskId: agentId, path }), {
          status: HOSTED_HTTP_STATUS.NOT_FOUND,
          body: { error: HOSTED_API_ERROR.NOT_FOUND },
        });

        const statement = Option.getOrThrow(
          agentOriginRead.statements({ userId: stranger, id: agentId }),
        ).origin;

        const sql = yield* SqlClient.SqlClient;
        assert.deepEqual(yield* sql.unsafe(statement.sql, [...statement.params]), []);
      }),
  );

  it.effect(
    "opening a Manager's thread with the experiment on suggests the next reply to its newest message once, whoever wrote it, which members read until a newer message lands or that one is edited",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const teammate = yield* openUser;
        const stranger = yield* openUser;
        const workspaceId = yield* openWorkspace(dana);
        yield* joinWorkspace(workspaceId, teammate);
        yield* openWorkspace(stranger);

        const { agent: manager } = Option.getOrThrow(
          yield* createAgent(dana, {
            taskId: null,
            workspaceId,
            idempotencyKey: randomUUID(),
            model: "anthropic/claude-opus-5.5",
            effort: "high",
            repository: null,
            descriptionSnapshot: null,
            prompt: null,
            runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
            kind: AGENT_KIND.MANAGER,
          }),
        );

        const task = yield* startTask(dana, { name: "Relay invitations" });

        const { agent: coder } = Option.getOrThrow(
          yield* createAgent(dana, {
            taskId: task.id,
            descriptionSnapshot: null,
            prompt: "Fix the invitations.",
            idempotencyKey: randomUUID(),
            model: "anthropic/claude-opus-5.5",
            effort: "high",
            repository: "acme/relay",
            runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
          }),
        );

        const now = yield* Clock.currentTimeMillis;

        const say = (
          id: string,
          text: string,
          inReplyTo: string | null,
          person: boolean,
          at: number,
        ) =>
          Effect.flatMap(memberDb(dana), (db) =>
            writeManagerChatMessage(db, {
              agentId: manager.id,
              id,
              clientKey: randomUUID(),
              authorKind: person ? MANAGER_CHAT_AUTHOR.PERSON : MANAGER_CHAT_AUTHOR.AGENT,
              authorUserId: person ? dana : null,
              authorName: person ? "Dana" : "Product",
              text,
              attachments: [],
              inReplyTo,
              broadcast: false,
              turnId: null,
              lineId: null,
              now: new Date(now + at),
            }),
          );

        yield* say("root0001", "Ship the invitations fix tonight.", null, true, 0);
        yield* say("reply001", "The fix is pushed. Open the pull request?", "root0001", false, 1);
        yield* say("top00001", "I also started a coding agent on the docs.", null, false, 2);

        const prompts: { readonly role: string; readonly text: string }[][] = [];
        let answer = '"Yes, open it as ready for review."';

        const model = new MockLanguageModelV4({
          doGenerate: async (options) => {
            prompts.push(
              options.prompt.map((message) =>
                message.role === "system"
                  ? { role: message.role, text: message.content }
                  : {
                      role: message.role,
                      text: message.content
                        .flatMap((part) => (part.type === "text" ? [part.text] : []))
                        .join(""),
                    },
              ),
            );

            return {
              content: [{ type: "text" as const, text: answer }],
              finishReason: { unified: "stop" as const, raw: "end_turn" },
              usage: {
                inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
                outputTokens: { total: 1, text: 1, reasoning: 0 },
              },
              warnings: [],
            };
          },
        });

        const claim = (userId: string, agent: typeof manager, root: string) =>
          startThreadSuggestion(userId, agent, root, () => model).pipe(
            Effect.provideService(HostedEnvironment, {
              ...CHAPTERS_ENVIRONMENT,
              suggestionsOpenAiApiKey: Redacted.make("suggestions-test-key"),
            }),
          );

        const open = (userId: string, root: string) =>
          Effect.flatMap(claim(userId, manager, root), (started) =>
            Option.isSome(started) ? Effect.as(started.value, true) : Effect.succeed(false),
          );

        expect(Option.isNone(yield* claim(dana, coder, "root0001"))).toBe(true);
        expect(yield* open(dana, "root0001")).toBe(false);
        expect(prompts).toHaveLength(0);

        yield* writeAccountPreferences(yield* memberDb(dana), {
          experiments: { [EXPERIMENT.SUGGESTED_REPLIES]: true },
        });

        expect(yield* open(dana, "reply001")).toBe(false);
        expect(prompts).toHaveLength(0);

        const first = yield* claim(dana, manager, "root0001");
        const second = yield* claim(dana, manager, "root0001");
        expect(Option.isSome(first) && Option.isNone(second)).toBe(true);
        yield* Option.getOrThrow(first);

        const system = {
          role: "system",
          text: "You are ghostwriting as the User, never the Manager. Predict the next short one-sentence message the User would send to the Manager (if the User spoke last, predict a brief follow-up detail they might add — never answer the User's question as the Manager). Plain text only, no quotes.",
        };

        expect(prompts).toEqual([
          [
            system,
            {
              role: "user",
              text: "User: Ship the invitations fix tonight.\n\nManager: The fix is pushed. Open the pull request?\n\nUser:",
            },
          ],
        ]);

        expect(yield* open(dana, "root0001")).toBe(false);
        expect(prompts).toHaveLength(1);

        const path = "/api/live/agent-suggestion";

        const suggestionFor = (bearer: string, root: string) =>
          Effect.map(askTask({ bearer, taskId: manager.id, path }), ({ body }) =>
            agentSuggestionOfLive(
              Schema.decodeUnknownSync(AGENT_SUGGESTION_READ.answer)(body).queries.suggestion
                .rows ?? [],
              root,
            ),
          );

        expect(yield* suggestionFor(teammate, "root0001")).toEqual({
          threadRoot: "root0001",
          text: "Yes, open it as ready for review.",
        });

        expect(yield* suggestionFor(teammate, "top00001")).toBeNull();

        for (const refused of [
          { bearer: stranger, taskId: manager.id, path },
          { bearer: dana, taskId: coder.id, path },
        ]) {
          expect(yield* askTask(refused)).toEqual({
            status: HOSTED_HTTP_STATUS.NOT_FOUND,
            body: { error: HOSTED_API_ERROR.NOT_FOUND },
          });
        }

        const edit = (text: string, at: number) =>
          editManagerSaid({
            userId: dana,
            managerId: manager.id,
            messageId: "reply001",
            text,
            now: new Date(now + at),
          });

        yield* edit("The fix is pushed and the pull request is open.", 4);
        expect(yield* suggestionFor(dana, "root0001")).toBeNull();

        const late = yield* claim(dana, manager, "root0001");
        yield* edit("The fix is pushed and the pull request is merged.", 5);
        yield* Option.getOrThrow(late);
        expect(yield* suggestionFor(dana, "root0001")).toBeNull();

        yield* TestClock.adjust(Duration.seconds(1));
        expect(yield* open(dana, "root0001")).toBe(true);
        expect(yield* suggestionFor(dana, "root0001")).toEqual({
          threadRoot: "root0001",
          text: "Yes, open it as ready for review.",
        });

        expect(yield* open(dana, "top00001")).toBe(true);
        expect(yield* suggestionFor(teammate, "top00001")).toEqual({
          threadRoot: "top00001",
          text: "Yes, open it as ready for review.",
        });

        yield* say("reply002", "Ok nice thank you", "root0001", true, 6);
        expect(yield* suggestionFor(dana, "root0001")).toBeNull();

        expect(yield* open(dana, "root0001")).toBe(true);
        expect(prompts.at(-1)).toEqual([
          system,
          {
            role: "user",
            text: "User: Ship the invitations fix tonight.\n\nManager: The fix is pushed and the pull request is merged.\n\nUser: Ok nice thank you\n\nUser:",
          },
        ]);
        expect(yield* suggestionFor(dana, "root0001")).toEqual({
          threadRoot: "root0001",
          text: "Yes, open it as ready for review.",
        });
        expect(yield* open(dana, "root0001")).toBe(false);

        yield* say("reply003", "I'll add a cache layer and a retry queue.", "root0001", false, 7);
        yield* say("reply004", "Don't overengineer it", "root0001", true, 8);
        expect(yield* open(dana, "root0001")).toBe(true);
        expect(prompts.at(-1)?.at(-1)?.text).toMatch(
          /\n\nManager: I'll add a cache layer and a retry queue\.\n\nUser: Don't overengineer it\n\nUser:$/u,
        );

        answer = "User: Keep it to the one fix.";
        yield* say("reply005", "Understood, dropping the retry queue.", "root0001", false, 9);
        expect(yield* open(dana, "root0001")).toBe(true);
        expect(yield* suggestionFor(dana, "root0001")).toEqual({
          threadRoot: "root0001",
          text: "Keep it to the one fix.",
        });
      }),
  );

  it.effect(
    "a task's comments, its description's own or one page's, are answered polled for an account that reaches the task, and not found for one that does not",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const started = yield* startTask(dana, { name: "Teammate invitations" });
        const agentId = yield* openTaskAgent(dana, started.workspaceId, started.id);

        const shown = Option.getOrThrow(
          yield* writePage(
            dana,
            taskPageOwner(started.id),
            { title: "Invite funnel", html: "<p>12 sent</p>" },
            { kind: PAGE_SHOWER.AGENT, agentId },
          ),
        );

        yield* startDescriptionCommentThread(
          { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, userId: dana },
          started.id,
          {
            clientKey: randomUUID(),
            page: { id: shown.id, version: 1 },
            words: "Add a chart.",
          },
        );
        const path = "/api/live/task-comments";

        const threadsOf = <Body>(body: Body) => {
          const answer = Schema.decodeUnknownSync(TASK_COMMENTS_READ.answer)(body);
          assert.equal(answer.url, LIVE_POLL_URL);

          return answer.queries.threads.rows;
        };

        const onPage = yield* askTask({ bearer: dana, taskId: started.id, path, page: shown.id });
        assert.equal(onPage.status, HOSTED_HTTP_STATUS.OK);
        assert.equal(threadsOf(onPage.body)?.length, 1);
        const onDescription = yield* askTask({ bearer: dana, taskId: started.id, path });
        assert.deepEqual(
          threadsOf(onDescription.body),
          [],
          "the page's thread is not the description's",
        );
        assert.deepEqual(
          yield* askTask({ bearer: eli, taskId: started.id, path, page: shown.id }),
          { status: HOSTED_HTTP_STATUS.NOT_FOUND, body: { error: HOSTED_API_ERROR.NOT_FOUND } },
        );
      }),
  );

  it.effect(
    "a Manager's chat is answered polled for a member of its workspace, and not found for one of another workspace or for an agent that is no Manager",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const workspaceId = yield* openWorkspace(dana);
        yield* openWorkspace(eli);

        const manager = Option.getOrThrow(
          yield* createAgent(dana, {
            taskId: null,
            workspaceId,
            idempotencyKey: randomUUID(),
            model: "anthropic/claude-opus-5.5",
            effort: "high",
            repository: null,
            descriptionSnapshot: null,
            prompt: null,
            runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
            kind: AGENT_KIND.MANAGER,
          }),
        ).agent.id;

        yield* writeManagerChatMessage(yield* memberDb(dana), {
          agentId: manager,
          id: "a1b2c3d4",
          clientKey: randomUUID(),
          authorKind: MANAGER_CHAT_AUTHOR.PERSON,
          authorUserId: dana,
          authorName: "Test User",
          text: "Ship the table?",
          attachments: [],
          inReplyTo: null,
          broadcast: false,
          turnId: null,
          lineId: null,
          now: new Date("2026-11-24T12:00:00Z"),
        });
        const started = yield* startTask(dana, { name: "Teammate invitations" });
        const coder = yield* openTaskAgent(dana, started.workspaceId, started.id);
        const path = "/api/live/manager-chat";
        const answered = yield* askTask({ bearer: dana, taskId: manager, path });
        assert.equal(answered.status, HOSTED_HTTP_STATUS.OK);

        const { rows } = Schema.decodeUnknownSync(MANAGER_CHAT_READ.answer)(answered.body).queries
          .messages;

        assert.deepEqual(
          Schema.decodeUnknownSync(MANAGER_CHAT_READ.rows)({ messages: rows }).messages.map(
            (message) => message.text,
          ),
          ["Ship the table?"],
        );

        const down: SqlClient.SqlClient = Object.assign(Object.create(yield* SqlClient.SqlClient), {
          unsafe: () =>
            Effect.fail(
              new SqlError({
                reason: new UnknownError({ cause: new Error("down"), message: "down" }),
              }),
            ),
        });

        for (const refused of [
          { bearer: eli, taskId: manager, path },
          { bearer: eli, taskId: manager, path, sql: down },
          { bearer: dana, taskId: coder, path },
        ]) {
          assert.deepEqual(yield* askTask(refused), {
            status: HOSTED_HTTP_STATUS.NOT_FOUND,
            body: { error: HOSTED_API_ERROR.NOT_FOUND },
          });
        }
      }),
  );

  it.effect(
    "a Manager's followers are answered polled to a member of its workspace, its owner and each other follower with their switch, and not found for one of another workspace or for an agent on a task",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const ben = yield* openUser;
        const eli = yield* openUser;
        const workspaceId = yield* openWorkspace(dana);
        yield* joinWorkspace(workspaceId, ben);
        yield* openWorkspace(eli);

        const manager = Option.getOrThrow(
          yield* createAgent(dana, {
            taskId: null,
            workspaceId,
            idempotencyKey: randomUUID(),
            model: "anthropic/claude-opus-5.5",
            effort: "high",
            repository: null,
            descriptionSnapshot: null,
            prompt: null,
            runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
            kind: AGENT_KIND.MANAGER,
          }),
        ).agent.id;

        yield* followAgent(yield* memberDb(dana), {
          agentId: manager,
          followerId: ben,
          machines: true,
        });
        const started = yield* startTask(dana, { name: "Teammate invitations" });
        const coder = yield* openTaskAgent(dana, started.workspaceId, started.id);
        const path = "/api/live/agent-followers";
        const answered = yield* askTask({ bearer: ben, taskId: manager, path });
        assert.equal(answered.status, HOSTED_HTTP_STATUS.OK);

        const { queries } = Schema.decodeUnknownSync(AGENT_FOLLOWERS_READ.answer)(answered.body);

        const rows = Schema.decodeUnknownSync(AGENT_FOLLOWERS_READ.rows)({
          owner: queries.owner.rows,
          followers: queries.followers.rows,
        });

        assert.deepEqual(
          {
            owner: rows.owner.map((row) => row.userId),
            followers: rows.followers.map(({ userId, machines }) => ({ userId, machines })),
          },
          { owner: [dana], followers: [{ userId: ben, machines: true }] },
        );
        assert.deepEqual(yield* listAgentFollowersAsked(yield* memberDb(ben), manager), {
          agentId: manager,
          followers: [
            { userId: dana, owner: true, machines: true },
            { userId: ben, owner: false, machines: true },
          ],
        });

        for (const refused of [
          { bearer: eli, taskId: manager, path },
          { bearer: dana, taskId: coder, path },
        ]) {
          assert.deepEqual(yield* askTask(refused), {
            status: HOSTED_HTTP_STATUS.NOT_FOUND,
            body: { error: HOSTED_API_ERROR.NOT_FOUND },
          });
          assert.deepEqual(
            yield* Effect.flip(
              listAgentFollowersAsked(yield* memberDb(refused.bearer), refused.taskId),
            ),
            HOSTED_REFUSAL.NOT_FOUND,
          );
        }

        yield* leaveWorkspace(workspaceId, ben);
        assert.deepEqual(
          (yield* listAgentFollowersAsked(yield* memberDb(dana), manager)).followers,
          [{ userId: dana, owner: true, machines: true }],
        );
      }),
  );
});

const askTranscript = (options: {
  readonly bearer: string;
  readonly agentId: string;
  readonly call?: string;
  readonly head?: string;
  readonly path?: string;
  readonly forUser?: string;
  readonly poll?: boolean;
  readonly after?: string;
  readonly sync?: string;
  readonly cursor?: string;
}) =>
  Effect.gen(function* () {
    const services = Layer.mergeAll(
      Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
      Layer.succeed(Database, yield* Database),
      Layer.succeed(Clock.Clock, yield* Clock.Clock),
      modelCatalogOf([]),
    );

    const procedures = liveProcedures({
      resolveUserId: () => Effect.succeed(Option.some(options.bearer)),
      workspaces: yield* fakeWorkspaceSeams,
    });

    const url = readOf(
      options.path ?? "/api/live/agent-transcript",
      options.forUser ?? options.bearer,
    );

    url.searchParams.set("id", options.agentId);

    if (options.call !== undefined) url.searchParams.set("call", options.call);

    if (options.head !== undefined) url.searchParams.set(TRANSCRIPT_HEAD.QUERY, options.head);

    if (options.poll === true) url.searchParams.set(LIVE_POLL.QUERY, LIVE_POLL.ON);

    if (options.after !== undefined) url.searchParams.set(LIVE_POLL.AFTER, options.after);

    if (options.cursor !== undefined) url.searchParams.set(LIVE_POLL.CURSOR, options.cursor);

    const response = yield* hostedAnswer(
      { live: procedures },
      services,
      new Request(url, { headers: { authorization: `Bearer ${options.bearer}` } }),
    );

    const text = yield* Effect.promise(() => response.text());
    // SAFETY: the route answers JSON; the test compares it as the wire value it is.
    const body = JSON.parse(text) as WireBoundaryInput;

    return { status: response.status, body };
  });

it.layer(getTestDB())("an agent transcript's live read", (it) => {
  it.effect(
    "an agent's transcript, or a worker's by its call, is answered polled as what its pages are read from, for an account that reaches the agent and under the conversation the call opens, and not found otherwise",
    () =>
      Effect.gen(function* () {
        const owner = yield* openUser;
        const stranger = yield* openUser;
        const task = yield* startTask(owner, { name: "Teammate invitations" });

        const start = () =>
          createAgent(owner, {
            taskId: task.id,
            idempotencyKey: randomUUID(),
            model: "anthropic/claude-opus-5.5",
            effort: "high",
            repository: "acme/relay",
            descriptionSnapshot: "# Teammate invitations\n",
            prompt: null,
            runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
          });

        const started = yield* start();
        const peerStarted = yield* start();

        assert.ok(Option.isSome(started));
        assert.ok(Option.isSome(peerStarted));
        const { agent } = started.value;
        const { agent: peer } = peerStarted.value;

        const react = (lineId: string, reacted: boolean) =>
          reactAgentMessage({
            senderAgentId: peer.id,
            lineId,
            reactorAgentId: agent.id,
            kind: "thumbsup",
            emoji: "👍",
            reacted,
            now: new Date("2026-12-09T12:00:00Z"),
          });

        const reactionsOf = (agentId: string) =>
          Effect.map(
            askTranscript({ bearer: owner, agentId }),
            ({ body }) =>
              Schema.decodeUnknownSync(AGENT_TRANSCRIPT_READ.answer)(body).queries.reactions?.rows,
          );

        assert.deepEqual(yield* reactionsOf(agent.id), []);
        yield* react("line-1", true);

        const own = yield* askTranscript({ bearer: owner, agentId: agent.id });
        assert.equal(own.status, HOSTED_HTTP_STATUS.OK);
        const answer = Schema.decodeUnknownSync(AGENT_TRANSCRIPT_READ.answer)(own.body);
        assert.equal(answer.url, LIVE_POLL_URL);
        assert.deepEqual(Object.keys(answer.queries).toSorted(), [
          "agent",
          "boot",
          "calls",
          "conversation",
          "launch",
          "messages",
          "queueRevision",
          "reactions",
          "turns",
          "window",
          "windowParts",
          "workers",
        ]);

        const one = answer.queries.reactions?.rows;
        assert.equal(one?.length, 1);
        assert.deepEqual(yield* reactionsOf(peer.id), one);

        yield* react("line-2", true);
        const two = yield* reactionsOf(agent.id);
        assert.equal(two?.length, 1);
        assert.notDeepEqual(two, one);

        yield* react("line-1", false);
        const removed = yield* reactionsOf(agent.id);
        assert.equal(removed?.length, 1);
        assert.notDeepEqual(removed, two);
        assert.notDeepEqual(removed, one);

        const idsOf = (rows: readonly unknown[] | undefined) =>
          Schema.decodeUnknownSync(Schema.Array(Schema.Struct({ id: Schema.String })))(rows).map(
            ({ id }) => id,
          );

        assert.deepEqual(idsOf(answer.queries.conversation.rows), [agent.conversationId]);
        assert.deepEqual(idsOf(answer.queries.agent.rows), [agent.id]);

        const worker = Schema.decodeUnknownSync(AGENT_TRANSCRIPT_READ.answer)(
          (yield* askTranscript({ bearer: owner, agentId: agent.id, call: "call-7" })).body,
        );

        assert.equal(worker.url, LIVE_POLL_URL);
        assert.deepEqual(idsOf(worker.queries.conversation.rows), []);
        assert.deepEqual(idsOf(worker.queries.agent.rows), [agent.id]);

        for (const call of [undefined, "call-7"]) {
          const named = call === undefined ? {} : { call };
          assert.deepEqual(
            yield* askTranscript({ bearer: stranger, agentId: agent.id, ...named }),
            { status: HOSTED_HTTP_STATUS.NOT_FOUND, body: { error: HOSTED_API_ERROR.NOT_FOUND } },
          );
        }

        assert.deepEqual(
          yield* askTranscript({
            bearer: owner,
            agentId: "not-an-agent",
          }),
          { status: HOSTED_HTTP_STATUS.NOT_FOUND, body: { error: HOSTED_API_ERROR.NOT_FOUND } },
        );
      }),
  );

  it.effect(
    "an agent's own transcript and a worker's are each answered with their own head beside their rows where the reader asks for it, a worker not yet delegated as starting",
    () =>
      Effect.gen(function* () {
        const owner = yield* openUser;
        const task = yield* startTask(owner, { name: "Teammate invitations" });

        const started = yield* createAgent(owner, {
          taskId: task.id,
          idempotencyKey: randomUUID(),
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          repository: "acme/relay",
          descriptionSnapshot: "# Teammate invitations\n",
          prompt: null,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
          payer: AGENT_PAYER.API_KEY,
        });

        const { agent } = Option.getOrThrow(started);
        yield* renameAgentCommitted(yield* memberDb(owner), agent.id, "Invite flow");

        const headOf = (asked: ReturnType<typeof askTranscript>) =>
          Effect.map(
            asked,
            ({ body }) => Schema.decodeUnknownSync(AGENT_TRANSCRIPT_READ.answer)(body).head,
          );

        const asked = { bearer: owner, agentId: agent.id, head: TRANSCRIPT_HEAD.ASKED };
        const own = yield* headOf(askTranscript(asked));
        const unasked = askTranscript({ bearer: owner, agentId: agent.id });
        const delegated = childConversationId(agent.conversationId, "call-8");
        const db = yield* Database;

        yield* db.insert(conversations).values({
          id: delegated,
          userId: owner,
          kind: CONVERSATION_KIND.CHILD,
          parentConversationId: agent.conversationId,
          title: "Run the tests",
        });
        yield* db
          .insert(agentDelegationTable)
          .values({ childConversationId: delegated, callId: "call-8", model: "m", effort: "high" });

        const undelegated = yield* headOf(askTranscript({ ...asked, call: "call-7" }));
        const worker = yield* headOf(askTranscript({ ...asked, call: "call-8" }));

        assert.equal(own?.title, "Invite flow");
        assert.equal(own?.payer, AGENT_PAYER.API_KEY);
        assert.equal(own?.status, AGENT_STATUS.STARTING);
        assert.ok((own?.wakeIn ?? 0) > 0);
        assert.equal(undelegated?.status, AGENT_STATUS.STARTING);
        assert.equal(undelegated?.title, null);
        assert.ok((undelegated?.wakeIn ?? 0) > 0);
        assert.equal(worker?.title, "Run the tests");
        assert.equal(worker?.payer, undefined);
        assert.equal(yield* headOf(unasked), undefined);

        const blank = yield* createAgent(owner, {
          taskId: task.id,
          idempotencyKey: randomUUID(),
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          repository: "acme/relay",
          descriptionSnapshot: null,
          prompt: null,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        });

        const idle = Option.getOrThrow(blank).agent;
        const idleWorker = askTranscript({ ...asked, agentId: idle.id, call: "call-7" });
        assert.deepEqual(yield* headOf(idleWorker), { status: AGENT_STATUS.CANCELED, title: null });
      }),
  );

  it.effect(
    "a host VM agent whose Mac went to sleep heads its transcript with the Mac's name for its owner, and with no name for a teammate",
    () =>
      Effect.gen(function* () {
        const owner = yield* openUser;
        const teammate = yield* openUser;
        const task = yield* startTask(owner, { name: "Teammate invitations" });
        yield* joinWorkspace(task.workspaceId, teammate);

        const started = yield* createAgent(owner, {
          taskId: task.id,
          idempotencyKey: randomUUID(),
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          repository: "acme/relay",
          descriptionSnapshot: null,
          prompt: "Fix the invitations.",
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        });

        const { agent } = Option.getOrThrow(started);

        yield* movedOntoHostVm(owner, agent.id, "Studio Mac");

        const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
        const turnId = randomUUID();
        const target = { userId: owner, conversationId: agent.conversationId };
        yield* writer.enqueueTurn(target, {
          turnId,
          origin: TURN_ORIGIN.TYPED,
          runtimeTurnId: "turn_0",
        });

        yield* settleRunnerLostTurns(
          writer,
          agent.conversationId,
          yield* Clock.currentTimeMillis,
          HOST_VM_AWAY_DETAIL,
        );

        const asleepFor = (bearer: string) =>
          Effect.map(
            askTranscript({ bearer, agentId: agent.id, head: TRANSCRIPT_HEAD.ASKED }),
            ({ body }) =>
              Schema.decodeUnknownSync(AGENT_TRANSCRIPT_READ.answer)(body).head?.hostAsleep,
          );

        assert.deepEqual(
          [yield* asleepFor(owner), yield* asleepFor(teammate)],
          [{ host: "Studio Mac" }, {}],
        );
      }),
  );

  it.effect("a host VM agent's failed turn heads its transcript with no Mac launch line", () =>
    Effect.gen(function* () {
      const owner = yield* openUser;
      const task = yield* startTask(owner, { name: "Teammate invitations" });

      const started = yield* createAgent(owner, {
        taskId: task.id,
        idempotencyKey: randomUUID(),
        model: "anthropic/claude-opus-5.5",
        effort: "high",
        repository: "acme/relay",
        descriptionSnapshot: null,
        prompt: "Fix the invitations.",
        runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
      });

      const { agent } = Option.getOrThrow(started);
      yield* movedOntoHostVm(owner, agent.id, "Studio Mac");
      const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
      const target = { userId: owner, conversationId: agent.conversationId };
      yield* writer.enqueueTurn(target, { origin: TURN_ORIGIN.TYPED, runtimeTurnId: "turn_0" });

      yield* settleRunnerLostTurns(
        writer,
        agent.conversationId,
        yield* Clock.currentTimeMillis,
        launchStoppedDetail(DEVICE_LAUNCH_STEP.FETCHING, DEVICE_LAUNCH_UNSTARTED.GITHUB_SIGN_IN),
      );

      const { body } = yield* askTranscript({
        bearer: owner,
        agentId: agent.id,
        head: TRANSCRIPT_HEAD.ASKED,
      });

      const head = Schema.decodeUnknownSync(AGENT_TRANSCRIPT_READ.answer)(body).head;

      assert.deepEqual([head?.launch, head?.launchUnstarted], [undefined, undefined]);
    }),
  );

  const delegatedAt = (agent: { readonly conversationId: string; readonly userId: string }) =>
    Effect.gen(function* () {
      const db = yield* Database;
      const now = yield* Clock.currentTimeMillis;
      const id = childConversationId(agent.conversationId, "call-8");

      return yield* Effect.andThen(
        db.insert(conversations).values({
          id,
          userId: agent.userId,
          kind: CONVERSATION_KIND.CHILD,
          parentConversationId: agent.conversationId,
          createdAt: new Date(now),
        }),
        db
          .insert(agentDelegationTable)
          .values({ childConversationId: id, callId: "call-8", model: "m", effort: "high" }),
      );
    });

  const HEAD_MOVES = [
    {
      moves: "its payer changes",
      before: () => Effect.void,
      after: (agentId: string) =>
        Effect.flatMap(Database, (db) =>
          db.update(agentTable).set({ payer: AGENT_PAYER.APP }).where(eq(agentTable.id, agentId)),
        ),
      seen: (head?: TranscriptHead) => head?.payer,
      expected: AGENT_PAYER.APP,
    },
    {
      moves: "its starting grace runs out with no turn begun",
      before: () => TestClock.adjust(Duration.millis(STARTING_GRACE_MILLIS - 10_000)),
      after: () => Effect.void,
      seen: (head?: TranscriptHead) => head?.status,
      expected: AGENT_STATUS.FAILED,
    },
    {
      moves: "a delegated worker's starting grace runs out with no turn begun",
      call: "call-8",
      before: (agent: { readonly conversationId: string; readonly userId: string }) =>
        Effect.andThen(
          delegatedAt(agent),
          TestClock.adjust(Duration.millis(STARTING_GRACE_MILLIS - 10_000)),
        ),
      after: () => Effect.void,
      seen: (head?: TranscriptHead) => head?.status,
      expected: AGENT_STATUS.FAILED,
    },
  ] as const;

  it.effect.each(HEAD_MOVES)(
    "a held poll of an agent's transcript answers once $moves, though none of its rows moved",
    (row) =>
      Effect.gen(function* () {
        const owner = yield* openUser;
        const task = yield* startTask(owner, { name: "Teammate invitations" });

        const started = yield* createAgent(owner, {
          taskId: task.id,
          idempotencyKey: randomUUID(),
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          repository: "acme/relay",
          descriptionSnapshot: "# Teammate invitations\n",
          prompt: null,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
          payer: AGENT_PAYER.API_KEY,
        });

        const { agent } = Option.getOrThrow(started);
        const { after: moved, seen, expected } = row;
        yield* row.before(agent);

        const asked = {
          bearer: owner,
          agentId: agent.id,
          head: TRANSCRIPT_HEAD.ASKED,
          poll: true,
          ...("call" in row ? { call: row.call } : undefined),
        };

        const read = (polled: ReturnType<typeof askTranscript>) =>
          Effect.map(polled, ({ body }) =>
            Schema.decodeUnknownSync(AGENT_TRANSCRIPT_READ.answer)(body),
          );

        const first = yield* read(askTranscript({ ...asked, cursor: AGENT_CURSOR_START }));
        const after = liveDigestOf(first.queries);
        const cursor = first.queries.window.cursor?.next;
        assert.ok(after !== undefined && cursor !== undefined);

        const held = yield* Effect.forkChild(read(askTranscript({ ...asked, after, cursor })));
        yield* moved(agent.id);
        yield* TestClock.adjust(Duration.seconds(25));
        const answered = yield* Fiber.join(held);

        assert.notEqual(liveDigestOf(answered.queries), after, "answered as moved");
        assert.equal(seen(answered.head), expected);
      }),
  );

  it.effect("a line from a Slack teammate with no account reads as Slack's", () =>
    Effect.gen(function* () {
      const owner = yield* openUser;
      const task = yield* startTask(owner, { name: "Team dinner" });

      const { agent } = Option.getOrThrow(
        yield* createAgent(owner, {
          taskId: task.id,
          idempotencyKey: randomUUID(),
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          repository: "acme/relay",
          descriptionSnapshot: "# Team dinner\n",
          prompt: null,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        }),
      );

      yield* (yield* Database).insert(messages).values({
        userId: owner,
        conversationId: agent.conversationId,
        seq: 1,
        clientId: randomUUID(),
        role: MESSAGE_ROLE.USER,
        parts: [],
        metadata: { channel: MESSAGE_CHANNEL.SLACK, words: "8 of us, Friday 7pm", by: "Hunter" },
        placedAt: new Date(0),
        sender: MESSAGE_SENDER.SLACK,
        senderName: "Hunter",
      });

      const sql = yield* SqlClient.SqlClient;

      const senders = () => {
        const statement = Option.getOrThrow(
          agentTranscriptRead.statements({
            userId: owner,
            id: agent.id,
            call: "",
            head: "",
            ownerId: owner,
            conversationId: agent.conversationId,
            parentConversationId: agent.conversationId,
            agentId: agent.id,
          }),
        ).window;

        return Effect.map(sql.unsafe(statement.sql, [...statement.params]), (rows) =>
          Schema.decodeUnknownSync(
            Schema.Array(
              Schema.Struct({
                sender: Schema.NullOr(Schema.String),
                senderName: Schema.NullOr(Schema.String),
              }),
            ),
          )(rows),
        );
      };

      assert.deepEqual(yield* senders(), [{ sender: MESSAGE_SENDER.SLACK, senderName: "Hunter" }]);
    }),
  );

  it.effect(
    "an agent's first launch is delivered on its transcript to a member of its workspace, and to no account outside it",
    () =>
      Effect.gen(function* () {
        const owner = yield* openUser;
        const teammate = yield* openUser;
        const stranger = yield* openUser;
        const task = yield* startTask(owner, { name: "Teammate invitations" });
        yield* joinWorkspace(task.workspaceId, teammate);

        const started = yield* createAgent(owner, {
          taskId: task.id,
          idempotencyKey: randomUUID(),
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          repository: "acme/relay",
          descriptionSnapshot: "# Teammate invitations\n",
          prompt: null,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        });

        const { agent } = Option.getOrThrow(started);
        yield* beginAgentBoot(agent.id, new Date(0), undefined);
        const sql = yield* SqlClient.SqlClient;

        const bootRowsFor = (reader: string) => {
          const statement = Option.getOrThrow(
            agentTranscriptRead.statements({
              userId: reader,
              id: agent.id,
              call: "",
              head: "",
              ownerId: owner,
              conversationId: agent.conversationId,
              parentConversationId: agent.conversationId,
              agentId: agent.id,
            }),
          ).boot;

          return sql.unsafe(statement.sql, [...statement.params]);
        };

        assert.equal((yield* bootRowsFor(teammate)).length, 1);
        assert.deepEqual(yield* bootRowsFor(stranger), []);
      }),
  );

  it.effect(
    "a read naming another account than the caller's, or none, is answered as signed out, as no session is",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const started = yield* startTask(dana, { name: "Teammate invitations" });

        const signedOut = {
          status: HOSTED_HTTP_STATUS.UNAUTHORIZED,
          body: { error: HOSTED_API_ERROR.INVALID_TOKEN },
        };

        for (const forUser of ["user-eli", ""]) {
          assert.deepEqual(
            yield* askTask({ bearer: dana, forUser, taskId: started.id }),
            signedOut,
          );
          assert.deepEqual(yield* askTask({ bearer: dana, forUser }), signedOut);
        }
      }),
  );
});

const askScope = (options: {
  readonly bearer: string;
  readonly path: string;
  readonly id: string;
  readonly userId?: string;
}) =>
  Effect.gen(function* () {
    const services = Layer.mergeAll(
      Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
      Layer.succeed(Database, yield* Database),
    );

    const procedures = liveProcedures({
      resolveUserId: () => Effect.succeed(Option.some(options.bearer)),
      workspaces: yield* fakeWorkspaceSeams,
    });

    const url = new URL(options.path, ORIGIN);
    url.searchParams.set("id", options.id);
    url.searchParams.set(LIVE_USER_QUERY, options.userId ?? options.bearer);

    const response = yield* hostedAnswer(
      { live: procedures },
      services,
      new Request(url, { headers: { authorization: `Bearer ${options.bearer}` } }),
    );

    const text = yield* Effect.promise(() => response.text());
    // SAFETY: the route answers JSON; the test compares it as the wire value it is.
    const body = JSON.parse(text) as WireBoundaryInput;

    return { status: response.status, body };
  });

it.layer(getTestDB())("a task's inbox live read", (it) => {
  it.effect(
    "a task's inbox is answered polled as its items, threads, and files for an account that reaches it, and not found for one that does not",
    () =>
      Effect.gen(function* () {
        const owner = yield* openUser;
        const stranger = yield* openUser;
        const task = yield* startTask(owner, { name: "Teammate invitations" });
        const scope = { path: "/api/live/task-inbox", id: task.id };

        const polled = yield* askScope({ bearer: owner, ...scope });
        assert.equal(polled.status, HOSTED_HTTP_STATUS.OK);
        const answer = Schema.decodeUnknownSync(TASK_INBOX_READ.answer)(polled.body);
        assert.equal(answer.url, LIVE_POLL_URL);
        assert.deepEqual(Object.keys(answer.queries).toSorted(), ["files", "items", "messages"]);

        for (const [part, query] of Object.entries(answer.queries)) {
          assert.deepEqual(query.rows, [], `${part} holds nothing yet`);
        }

        assert.deepEqual(yield* askScope({ bearer: stranger, ...scope }), {
          status: HOSTED_HTTP_STATUS.NOT_FOUND,
          body: { error: HOSTED_API_ERROR.NOT_FOUND },
        });
        assert.deepEqual(
          yield* askScope({ bearer: owner, userId: stranger, ...scope }),
          {
            status: HOSTED_HTTP_STATUS.UNAUTHORIZED,
            body: { error: HOSTED_API_ERROR.INVALID_TOKEN },
          },
          "a read naming another account is signed out",
        );
        assert.deepEqual(
          yield* askScope({
            bearer: owner,
            path: "/api/live/task-inbox",
            id: "not-a-plan",
          }),
          { status: HOSTED_HTTP_STATUS.NOT_FOUND, body: { error: HOSTED_API_ERROR.NOT_FOUND } },
        );
      }),
  );
});

it.layer(getTestDB())("the account's workspaces' live read", (it) => {
  it.effect(
    "the account's workspaces are answered polled as its workspaces and their installations, the bearer's own among them",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const personal = yield* ensurePersonalWorkspace(dana, yield* fakeWorkspaceSeams);
        assert.ok(Option.isSome(personal));
        const workspaceId = personal.value;
        const path = "/api/live/workspaces";
        const polled = yield* ask({ bearer: dana, path });
        assert.equal(polled.status, HOSTED_HTTP_STATUS.OK);
        const answer = Schema.decodeUnknownSync(WORKSPACES_READ.answer)(polled.body);
        assert.equal(answer.url, LIVE_POLL_URL);
        assert.deepEqual(Object.keys(answer.queries).toSorted(), [
          "experiments",
          "installations",
          "workspaces",
        ]);
        assert.deepEqual(
          Schema.decodeUnknownSync(WORKSPACES_READ.rows)({
            workspaces: answer.queries.workspaces.rows,
            installations: answer.queries.installations.rows,
            experiments: answer.queries.experiments.rows,
          }).workspaces.map(({ id }) => id),
          [workspaceId],
        );
        assert.deepEqual(yield* ask({ path }), {
          status: HOSTED_HTTP_STATUS.UNAUTHORIZED,
          body: { error: HOSTED_API_ERROR.INVALID_TOKEN },
        });
        assert.deepEqual(yield* ask({ bearer: dana, forUser: "user-erin", path }), {
          status: HOSTED_HTTP_STATUS.UNAUTHORIZED,
          body: { error: HOSTED_API_ERROR.INVALID_TOKEN },
        });
      }),
  );
  it.effect(
    "a workspace names who invited the reader to them alone, and no one once the inviter has left",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const [ada, grace, alan] = [yield* openUser, yield* openUser, yield* openUser];
        yield* db.update(user).set({ name: "Ada" }).where(eq(user.id, ada));
        const acme = yield* openWorkspace(ada);
        yield* acceptInvitation(acme, { inviterId: ada, inviteeId: grace });
        yield* joinWorkspace(acme, alan);
        const left = yield* openWorkspace(ada);
        yield* acceptInvitation(left, { inviterId: ada, inviteeId: grace });
        yield* leaveWorkspace(left, ada);

        const invited = (bearer: string) =>
          Effect.gen(function* () {
            const polled = yield* ask({ bearer, path: "/api/live/workspaces" });
            const { queries } = Schema.decodeUnknownSync(WORKSPACES_READ.answer)(polled.body);

            const rows = Schema.decodeUnknownSync(WORKSPACES_READ.rows)({
              workspaces: queries.workspaces.rows,
              installations: queries.installations.rows,
              experiments: queries.experiments.rows,
            });

            return workspacesOf(orderedLiveParts(WORKSPACES_READ, rows)).flatMap(
              ({ id, invitedBy }) => (invitedBy === undefined ? [] : [{ id, invitedBy }]),
            );
          });

        assert.deepEqual(yield* invited(grace), [{ id: acme, invitedBy: { name: "Ada" } }]);
        assert.deepEqual(yield* invited(alan), []);
        assert.deepEqual(yield* invited(ada), []);
      }),
  );
});

it.layer(getTestDB())("a workspace's people's live read", (it) => {
  it.effect(
    "a workspace's people are answered polled as its members and former members for a member, and not found for an outsider",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const [owner, outsider] = [`user-${randomUUID()}`, `user-${randomUUID()}`];

        for (const id of [owner, outsider]) {
          yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });
        }

        const workspaceId = yield* openWorkspace(owner);
        const path = `/api/live/workspace-members?workspaceId=${workspaceId}`;

        const polled = yield* ask({ bearer: owner, path });
        assert.equal(polled.status, HOSTED_HTTP_STATUS.OK);
        const answer = Schema.decodeUnknownSync(WORKSPACE_MEMBERS_READ.answer)(polled.body);
        assert.equal(answer.url, LIVE_POLL_URL);
        assert.deepEqual(Object.keys(answer.queries).toSorted(), ["former", "members"]);
        assert.deepEqual(
          Schema.decodeUnknownSync(Schema.Array(Schema.Struct({ userId: Schema.String })))(
            answer.queries.members.rows,
          ).map(({ userId }) => userId),
          [owner],
        );
        assert.equal(answer.queries.members.sync, undefined);
        assert.equal(answer.queries.former.sync, undefined);
        assert.deepEqual(yield* ask({ bearer: outsider, path }), {
          status: HOSTED_HTTP_STATUS.NOT_FOUND,
          body: { error: HOSTED_API_ERROR.NOT_FOUND },
        });
        assert.equal(
          (yield* ask({ bearer: owner, forUser: outsider, path })).status,
          HOSTED_HTTP_STATUS.UNAUTHORIZED,
        );
      }),
  );

  it.effect(
    "a reader past its sync id is answered the member whose role changed, the one who left gone, and nothing of another workspace's",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const ownerId = yield* openUser;
        const teammateId = yield* openUser;
        const leaverId = yield* openUser;
        const otherId = yield* openUser;
        const workspaceId = yield* openWorkspace(ownerId);
        const elsewhere = yield* openWorkspace(otherId);
        yield* joinWorkspace(workspaceId, teammateId);
        yield* joinWorkspace(workspaceId, leaverId);
        yield* joinWorkspace(elsewhere, teammateId);
        const path = `/api/live/workspace-members?workspaceId=${workspaceId}`;

        const membershipOf = (organizationId: string, userId: string) =>
          Effect.map(
            db
              .select({ id: member.id })
              .from(member)
              .where(and(eq(member.organizationId, organizationId), eq(member.userId, userId))),
            ([row]) => row?.id ?? "",
          );

        const teammateHere = yield* membershipOf(workspaceId, teammateId);
        const leaverHere = yield* membershipOf(workspaceId, leaverId);

        const askPeople = (sync: string) =>
          Effect.map(
            askHeld(ownerId, path, sync),
            (body) => Schema.decodeUnknownSync(WORKSPACE_MEMBERS_READ.answer)(body).queries,
          );

        const whole = yield* askPeople("");
        const past = whole.members.sync?.next;
        assert.ok(past !== undefined && whole.members.sync?.past === undefined);
        assert.equal(idsOf(whole.members).length, 3);

        yield* db
          .update(member)
          .set({ role: WORKSPACE_ROLE.ADMIN })
          .where(eq(member.id, teammateHere));
        yield* leaveWorkspace(workspaceId, leaverId);
        yield* db
          .update(member)
          .set({ role: WORKSPACE_ROLE.ADMIN })
          .where(eq(member.id, yield* membershipOf(elsewhere, teammateId)));
        const moved = yield* askPeople(past);

        assert.deepEqual(
          [idsOf(moved.members), moved.members.gone, idsOf(moved.former), moved.former.gone],
          [[teammateHere], [leaverHere], [], [teammateId, leaverId].toSorted()],
        );
        assert.equal(moved.members.sync?.past, past);

        const newcomerId = yield* openUser;
        yield* joinWorkspace(workspaceId, newcomerId);
        const newcomerHere = yield* membershipOf(workspaceId, newcomerId);

        const withheldFrom = (readerId: string) =>
          Effect.gen(function* () {
            const sqlClient = yield* SqlClient.SqlClient;

            const statements =
              workspaceMembersRead.delta?.withheld?.(
                { userId: readerId, workspaceId },
                {
                  keys: (_table, column) => (column === member.id ? [newcomerHere] : []),
                  topics: () => [newcomerId],
                  named: () => [],
                },
              ) ?? {};

            const ids = (statement: Option.Option<LiveStatement> | undefined) => {
              const { sql: text, params } = Option.getOrThrow(statement ?? Option.none());

              return Effect.map(
                sqlClient.unsafe<{ readonly id: string }>(text, [...params]),
                (rows) => rows.map(({ id }) => id),
              );
            };

            return [yield* ids(statements.members), yield* ids(statements.former)];
          });

        assert.deepEqual(yield* withheldFrom(ownerId), [[], []]);
        yield* leaveWorkspace(workspaceId, ownerId);
        assert.deepEqual(yield* withheldFrom(ownerId), [[newcomerHere], [newcomerId]]);
      }),
  );

  it.effect(
    "a workspace's invitations are answered polled with the service's origin for its owner, refused to a member, and not found for an outsider",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const owner = `user-${randomUUID()}`;
        const teammate = `user-${randomUUID()}`;
        const outsider = `user-${randomUUID()}`;

        for (const id of [owner, teammate, outsider]) {
          yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });
        }

        const workspaceId = yield* openWorkspace(owner);
        yield* joinWorkspace(workspaceId, teammate);
        const path = `/api/live/workspace-invitations?workspaceId=${workspaceId}`;

        const polled = yield* ask({ bearer: owner, path });
        assert.equal(polled.status, HOSTED_HTTP_STATUS.OK);
        const answer = Schema.decodeUnknownSync(WORKSPACE_INVITATIONS_READ.answer)(polled.body);
        assert.equal(answer.origin, ORIGIN);
        assert.equal(answer.url, LIVE_POLL_URL);
        assert.deepEqual(answer.queries.invitations.rows, [], "nobody is invited yet");
        assert.deepEqual(yield* ask({ bearer: teammate, path }), {
          status: HOSTED_HTTP_STATUS.FORBIDDEN,
          body: { error: HOSTED_API_ERROR.NOT_PERMITTED },
        });
        assert.deepEqual(yield* ask({ bearer: outsider, path }), {
          status: HOSTED_HTTP_STATUS.NOT_FOUND,
          body: { error: HOSTED_API_ERROR.NOT_FOUND },
        });
        assert.equal(
          (yield* ask({ bearer: owner, forUser: outsider, path })).status,
          HOSTED_HTTP_STATUS.UNAUTHORIZED,
        );
      }),
  );
});

it.layer(getTestDB())("a workspace's integrations live read", (it) => {
  it.effect(
    "a member is answered their workspace's active Sentry installations and Linear organizations, its Slack bot's team, default repository, and channels' repositories, and whether the deployment holds each integration; another workspace's never appear, an outsider is not found, and a read named for another account is signed out",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;

        const [owner, teammate, outsider] = [
          `user-${randomUUID()}`,
          `user-${randomUUID()}`,
          `user-${randomUUID()}`,
        ];

        for (const id of [owner, teammate, outsider]) {
          yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });
        }

        const workspaceId = yield* openWorkspace(owner);
        yield* joinWorkspace(workspaceId, teammate);
        const elsewhere = yield* openWorkspace(outsider);

        const sentry = (externalId: string, organizationId: string, userId: string) =>
          linkIntegrationInstallation({
            provider: TRIGGER_PROVIDER.SENTRY,
            externalId,
            organizationId,
            userId,
            accountLabel: "acme",
          });

        const [active, uninstalled, theirs] = [randomUUID(), randomUUID(), randomUUID()];
        yield* sentry(active, workspaceId, owner);
        yield* sentry(uninstalled, workspaceId, owner);
        yield* markIntegrationInstallationDeleted(TRIGGER_PROVIDER.SENTRY, uninstalled);
        yield* sentry(theirs, elsewhere, outsider);
        const [linearOrganization, theirLinear] = [randomUUID(), randomUUID()];

        for (const [externalId, organizationId, userId] of [
          [linearOrganization, workspaceId, owner],
          [theirLinear, elsewhere, outsider],
        ] as const) {
          yield* linkIntegrationInstallation({
            provider: TRIGGER_PROVIDER.LINEAR,
            externalId,
            organizationId,
            userId,
            accountLabel: "Acme",
          });
        }

        yield* linkSlackInstallation({
          organizationId: workspaceId,
          teamId: "T0001",
          teamName: "Acme",
          userId: owner,
        });
        yield* linkSlackInstallation({
          organizationId: elsewhere,
          teamId: "T0001",
          teamName: "Acme",
          userId: outsider,
        });
        const path = `/api/live/workspace-integrations?workspaceId=${workspaceId}`;

        const read = (bearer: string) =>
          Effect.gen(function* () {
            const polled = yield* ask({ bearer, path });
            assert.equal(polled.status, HOSTED_HTTP_STATUS.OK);

            const answer = Schema.decodeUnknownSync(WORKSPACE_INTEGRATIONS_READ.answer)(
              polled.body,
            );

            assert.equal(answer.url, LIVE_POLL_URL);
            assert.deepEqual(
              answer.queries.slackChannelRepositories?.rows,
              [],
              "a released client still reads the channel repositories part, now empty",
            );

            const rows = Schema.decodeUnknownSync(WORKSPACE_INTEGRATIONS_READ.rows)({
              linearOrganizations: answer.queries.linearOrganizations.rows,
              sentryInstallations: answer.queries.sentryInstallations.rows,
              slackInstallation: answer.queries.slackInstallation.rows,
            });

            assert.deepEqual(
              rows.slackInstallation.map((row) => row.defaultRepository),
              [null],
              "a released client still reads a default repository, now always none",
            );

            return workspaceIntegrationsOfLive(answer, rows);
          });

        const expected = {
          linear: {
            configured: false,
            organizations: [{ organizationId: linearOrganization, name: "Acme" }],
          },
          sentry: {
            configured: true,
            installations: [{ installationId: active, account: "acme" }],
          },
          slack: {
            configured: false,
            team: { id: "T0001", name: "Acme" },
          },
        };

        assert.deepEqual(yield* read(owner), expected);
        assert.deepEqual(
          yield* read(teammate),
          expected,
          "any member reads them, not only a manager",
        );
        assert.deepEqual(yield* ask({ bearer: outsider, path }), {
          status: HOSTED_HTTP_STATUS.NOT_FOUND,
          body: { error: HOSTED_API_ERROR.NOT_FOUND },
        });
        assert.equal(
          (yield* ask({ bearer: owner, forUser: outsider, path })).status,
          HOSTED_HTTP_STATUS.UNAUTHORIZED,
        );
      }),
  );
});

it.layer(getTestDB())("a workspace's sandbox moved read", (it) => {
  it.effect(
    "a member is answered the size chosen and when each script and run action was last saved, never a script or a command; an outsider is not found, and a read named for another account is signed out",
    () =>
      Effect.gen(function* () {
        const [owner, teammate, outsider] = [yield* openUser, yield* openUser, yield* openUser];
        const workspaceId = yield* openWorkspace(owner);
        yield* joinWorkspace(workspaceId, teammate);
        const elsewhere = yield* openWorkspace(outsider);
        const owned = yield* workspaceDb(owner, workspaceId, WORKSPACE_ROLE.OWNER);
        const outsiders = yield* workspaceDb(outsider, elsewhere, WORKSPACE_ROLE.OWNER);
        const savedAt = new Date("2026-12-01T12:00:00.000Z");
        const secretWords = "only-the-setup-get-answers-this";

        yield* setWorkspaceSandboxVcpus(owned, 8, savedAt);
        yield* setInstallScript(owned, `echo ${secretWords}`, savedAt);
        yield* setRepositorySetup(
          owned,
          "acme/relay",
          REPOSITORY_SCRIPT_KIND.SETUP,
          `echo ${secretWords}`,
          savedAt,
        );
        yield* setRunActions(
          owned,
          "acme/relay",
          [{ label: "Dev", command: `echo ${secretWords}` }],
          savedAt,
        );
        yield* setInstallScript(outsiders, "echo theirs", savedAt);
        const path = `/api/live/workspace-sandbox-moved?workspaceId=${workspaceId}`;

        const read = (bearer: string) =>
          Effect.gen(function* () {
            const polled = yield* ask({ bearer, path });
            assert.equal(polled.status, HOSTED_HTTP_STATUS.OK);
            assert.ok(!JSON.stringify(polled.body).includes(secretWords));

            const answer = Schema.decodeUnknownSync(WORKSPACE_SANDBOX_MOVED_READ.answer)(
              polled.body,
            );

            return Schema.decodeUnknownSync(WORKSPACE_SANDBOX_MOVED_READ.rows)({
              size: answer.queries.size.rows,
              install: answer.queries.install.rows,
              setups: answer.queries.setups.rows,
              runActions: answer.queries.runActions.rows,
            });
          });

        const rows = yield* read(owner);
        assert.deepEqual(rows.size, [{ workspaceId, vcpus: 8 }]);
        assert.deepEqual(rows.install, [{ id: workspaceId, updatedAt: savedAt.getTime() }]);
        assert.deepEqual(
          [rows.setups.length, rows.runActions.length],
          [1, 1],
          "one setup script and one run action",
        );
        assert.deepEqual(yield* read(teammate), rows, "any member reads them, not only a manager");
        assert.deepEqual(yield* ask({ bearer: outsider, path }), {
          status: HOSTED_HTTP_STATUS.NOT_FOUND,
          body: { error: HOSTED_API_ERROR.NOT_FOUND },
        });
        assert.equal(
          (yield* ask({ bearer: owner, forUser: outsider, path })).status,
          HOSTED_HTTP_STATUS.UNAUTHORIZED,
        );
      }),
  );
});

it.layer(getTestDB())("a workspace's memories' live read", (it) => {
  it.effect(
    "a member is answered every memory of their workspace polled, named by its keeper and forgettable by its keeper and an owner but no other member; a member of another workspace reads only their own, and is not found asking for this one",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;

        const [owner, keeper, teammate, outsider] = [
          `user-${randomUUID()}`,
          `user-${randomUUID()}`,
          `user-${randomUUID()}`,
          `user-${randomUUID()}`,
        ];

        for (const [id, name] of [
          [owner, "Olive Owner"],
          [keeper, "Kai Keeper"],
          [teammate, "Tess Teammate"],
          [outsider, "Otto Outsider"],
        ] as const) {
          yield* db.insert(user).values({ id, name, email: `${id}@app.test` });
        }

        const workspaceId = yield* openWorkspace(owner);
        yield* joinWorkspace(workspaceId, keeper);
        yield* joinWorkspace(workspaceId, teammate);
        const elsewhere = yield* openWorkspace(outsider);
        yield* rememberMemory(
          yield* memberDb(keeper),
          workspaceId,
          "Deployments go out from main.",
          undefined,
        );
        yield* rememberMemory(
          yield* memberDb(outsider),
          elsewhere,
          "Pricing lives in billing.",
          undefined,
        );

        const read = (bearer: string, workspace: string) =>
          Effect.gen(function* () {
            const polled = yield* ask({
              bearer,
              path: `/api/live/workspace-memories?workspaceId=${workspace}`,
            });

            assert.equal(polled.status, HOSTED_HTTP_STATUS.OK);
            const answer = Schema.decodeUnknownSync(WORKSPACE_MEMORIES_READ.answer)(polled.body);
            assert.equal(answer.url, LIVE_POLL_URL);

            const { memories } = Schema.decodeUnknownSync(WORKSPACE_MEMORIES_READ.rows)({
              memories: answer.queries.memories.rows,
            });

            return orderedLiveRows(WORKSPACE_MEMORIES_READ.parts.memories, memories)
              .map(memorySummaryOf)
              .map((memory) => [memory.text, memory.keptBy?.name, memory.forgettable]);
          });

        assert.deepEqual(yield* read(keeper, workspaceId), [
          ["Deployments go out from main.", "Kai Keeper", true],
        ]);
        assert.deepEqual(yield* read(owner, workspaceId), [
          ["Deployments go out from main.", "Kai Keeper", true],
        ]);
        assert.deepEqual(yield* read(teammate, workspaceId), [
          ["Deployments go out from main.", "Kai Keeper", false],
        ]);
        assert.deepEqual(yield* read(outsider, elsewhere), [
          ["Pricing lives in billing.", "Otto Outsider", true],
        ]);
        assert.deepEqual(
          yield* ask({
            bearer: outsider,
            path: `/api/live/workspace-memories?workspaceId=${workspaceId}`,
          }),
          { status: HOSTED_HTTP_STATUS.NOT_FOUND, body: { error: HOSTED_API_ERROR.NOT_FOUND } },
        );
      }),
  );
});

it.layer(getTestDB())("the account's hosts' live read", (it) => {
  it.effect(
    "the account is answered its own hosts polled, with the install script's address, never a teammate's, a host it removed no more, and one whose box never collected its secret until its pairing lapses; past a sync id, held while only a teammate's host moves, and whole once a box collects its secret",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const [owner, teammate] = [`user-${randomUUID()}`, `user-${randomUUID()}`];

        for (const id of [owner, teammate]) {
          yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });
        }

        const workspaceId = yield* openWorkspace(owner);
        yield* joinWorkspace(workspaceId, teammate);

        const enrolled = (userId: string, name: string) =>
          Effect.gen(function* () {
            const id = randomUUID();
            yield* enrollOwnDevice(yield* memberDb(userId), {
              id,
              version: "0.5.0",
              secretHash: `secret-${randomUUID()}`,
              machine: { name, platform: DEVICE_PLATFORM.LINUX, arch: DEVICE_ARCH.X64 },
            });

            return id;
          });

        yield* enrolled(owner, "fra-03");
        const removed = yield* enrolled(owner, "ams-01");
        const teammateBox = yield* enrolled(teammate, "teammate-box");
        yield* removeHost(yield* memberDb(owner), removed);
        const userCode = randomUUID();
        const pollSecretHash = `poll-${randomUUID()}`;
        yield* openHostPairing({
          pollSecretHash,
          userCode,
          name: "lis-02",
          platform: DEVICE_PLATFORM.LINUX,
          arch: DEVICE_ARCH.X64,
          version: "0.5.0",
          ip: null,
        });
        yield* approveHostPairing(yield* memberDb(owner), userCode, randomUUID());

        const polled = yield* ask({ bearer: owner, path: "/api/live/hosts" });
        assert.equal(polled.status, HOSTED_HTTP_STATUS.OK);
        const answer = Schema.decodeUnknownSync(HOSTS_READ.answer)(polled.body);

        const { hosts } = Schema.decodeUnknownSync(HOSTS_READ.rows)({
          hosts: answer.queries.hosts.rows,
        });

        assert.equal(answer.url, LIVE_POLL_URL);
        assert.equal(answer.installScriptUrl, "https://app.test/install.sh");
        const lapse = 10 * 60_000;
        assert.deepEqual(
          hostsOfLiveRows(hosts, lapse - 1).map((host) => [host.name, host.platform]),
          [
            ["fra-03", DEVICE_PLATFORM.LINUX],
            ["lis-02", DEVICE_PLATFORM.LINUX],
          ],
        );
        assert.deepEqual(
          hostsOfLiveRows(hosts, lapse).map((host) => host.name),
          ["fra-03"],
        );

        const askHosts = (sync: string) =>
          Effect.map(
            askHeld(owner, "/api/live/hosts", sync),
            (body) => Schema.decodeUnknownSync(HOSTS_READ.answer)(body).queries.hosts,
          );

        const whole = yield* askHosts("");
        const past = whole.sync?.next;
        assert.ok(past !== undefined && whole.sync?.past === undefined);
        yield* db.update(device).set({ name: "renamed" }).where(eq(device.id, teammateBox));
        const quiet = yield* Effect.forkChild(askHosts(past));
        yield* TestClock.adjust(Duration.seconds(54));
        assert.equal(quiet.pollUnsafe(), undefined, "the read is still held");
        yield* TestClock.adjust(Duration.seconds(1));
        const held = yield* Fiber.join(quiet);
        assert.deepEqual(
          [held.rows, held.sync?.past],
          [[], past],
          "a hold nothing of the account's moved ends with nothing",
        );
        const next = held.sync?.next;
        assert.ok(next !== undefined);

        const collected = yield* pollHostPairing(pollSecretHash, `secret-${randomUUID()}`);
        assert.equal(collected.status, HOST_PAIRING_POLL_STATUS.APPROVED);
        const moved = yield* askHosts(next);
        assert.equal(moved.sync?.past, undefined, "a move answers every host whole");
        assert.deepEqual(
          hostsOfLiveRows(
            Schema.decodeUnknownSync(HOSTS_READ.rows)({ hosts: moved.rows }).hosts,
            lapse,
          ).map((host) => host.name),
          ["fra-03", "lis-02"],
        );
      }),
  );
});

it.layer(getTestDB())("the installed skills' live read", (it) => {
  it.effect(
    "a member is answered their workspace's skills and their own polled, never a teammate's own, each manageable by its installer and an admin but no other member, and an outsider is not found",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;

        const [owner, installer, admin, teammate, outsider] = [
          `user-${randomUUID()}`,
          `user-${randomUUID()}`,
          `user-${randomUUID()}`,
          `user-${randomUUID()}`,
          `user-${randomUUID()}`,
        ];

        for (const id of [owner, installer, admin, teammate, outsider]) {
          yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });
        }

        const workspaceId = yield* openWorkspace(owner);
        yield* joinWorkspace(workspaceId, installer);
        yield* joinWorkspace(workspaceId, admin, WORKSPACE_ROLE.ADMIN);
        yield* joinWorkspace(workspaceId, teammate);
        yield* openWorkspace(outsider);

        const install = (userId: string, name: string, owned: InstalledSkillOwner) =>
          asMember(userId, (db) =>
            installSkill(db, {
              owner: owned,
              name,
              description: `Does ${name}.`,
              userInvocable: true,
              source: { type: INSTALLED_SKILL_SOURCE.TEXT },
              files: [
                {
                  path: "SKILL.md",
                  bytes: new TextEncoder().encode(`---\nname: ${name}\n---\n# ${name}\n`),
                },
              ],
            }),
          );

        yield* install(installer, "release-notes", {
          scope: INSTALLED_SKILL_SCOPE.WORKSPACE,
          organizationId: workspaceId,
        });
        yield* install(teammate, "pr-style", { scope: INSTALLED_SKILL_SCOPE.PERSONAL });
        const path = `/api/live/installed-skills?workspaceId=${workspaceId}`;

        const read = (bearer: string) =>
          Effect.gen(function* () {
            const polled = yield* ask({ bearer, path });
            assert.equal(polled.status, HOSTED_HTTP_STATUS.OK);
            const answer = Schema.decodeUnknownSync(INSTALLED_SKILLS_READ.answer)(polled.body);
            assert.equal(answer.url, LIVE_POLL_URL);

            const { skills } = Schema.decodeUnknownSync(INSTALLED_SKILLS_READ.rows)({
              skills: answer.queries.skills.rows,
            });

            return orderedLiveRows(INSTALLED_SKILLS_READ.parts.skills, skills)
              .map(installedSkillSummaryOf)
              .map((skill) => [skill.name, skill.scope, skill.manageable]);
          });

        const shared = ["release-notes", INSTALLED_SKILL_SCOPE.WORKSPACE] as const;

        assert.deepEqual(yield* read(installer), [[...shared, true]]);
        assert.deepEqual(yield* read(admin), [[...shared, true]]);
        assert.deepEqual(yield* read(teammate), [
          [...shared, false],
          ["pr-style", INSTALLED_SKILL_SCOPE.PERSONAL, true],
        ]);
        assert.deepEqual(yield* ask({ bearer: outsider, path }), {
          status: HOSTED_HTTP_STATUS.NOT_FOUND,
          body: { error: HOSTED_API_ERROR.NOT_FOUND },
        });
      }),
  );
});

const RELAY = { owner: "Acme", name: "Relay" } as const;
const RELAY_FULL_NAME = `${RELAY.owner}/${RELAY.name}`;

const RELAY_INSTALLATION: InstallationFixture = {
  id: 9_300,
  login: RELAY.owner,
  repositories: [RELAY],
};

const CHAPTERS_ENVIRONMENT: HostedEnvironmentValues = {
  ...noHostedEnvironment,
  providerKeyEncryptionKeys: AGENT_KEY_RING,
};

const askChapters = (options: {
  readonly bearer: string;
  readonly path: string;
  readonly query: Readonly<Record<string, string>>;
  readonly github: FakeGitHub;
}) =>
  Effect.gen(function* () {
    const services = Layer.mergeAll(
      Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
      Layer.succeed(Database, yield* Database),
      Layer.succeed(HostedEnvironment, CHAPTERS_ENVIRONMENT),
      options.github.layer,
    );

    const procedures = liveProcedures({
      resolveUserId: () => Effect.succeed(Option.some(options.bearer)),
      workspaces: yield* fakeWorkspaceSeams,
    });

    const url = new URL(options.path, ORIGIN);

    for (const [name, value] of Object.entries(options.query)) url.searchParams.set(name, value);
    url.searchParams.set(LIVE_USER_QUERY, options.bearer);

    const response = yield* hostedAnswer(
      { live: procedures },
      services,
      new Request(url, { headers: { authorization: `Bearer ${options.bearer}` } }),
    );

    const text = yield* Effect.promise(() => response.text());
    // SAFETY: the route answers JSON; the test compares it as the wire value it is.
    const body = JSON.parse(text) as WireBoundaryInput;

    return { status: response.status, body };
  });

it.layer(getTestDB())("a workspace's environment variables' live read", (it) => {
  it.effect(
    "a member is answered every variable of their workspace, a config's value beside them and never a secret's; an outsider is not found",
    () =>
      Effect.gen(function* () {
        const [owner, teammate, outsider] = [yield* openUser, yield* openUser, yield* openUser];
        const workspaceId = yield* openWorkspace(owner);
        yield* joinWorkspace(workspaceId, teammate);
        yield* openWorkspace(outsider);
        const ring = Result.getOrThrow(parseKeyRing(AGENT_KEY_RING));
        const secretValue = `secret-${randomUUID()}`;

        yield* saveWorkspaceVariables(ring, yield* memberDb(owner), {
          workspaceId,
          secret: true,
          variables: [{ name: "API_TOKEN", value: secretValue }],
        });

        yield* saveWorkspaceVariables(ring, yield* memberDb(owner), {
          workspaceId,
          secret: false,
          variables: [
            { name: "REGION", value: "us-east-1" },
            { name: "__proto__", value: "proto-value" },
          ],
        });

        const read = (bearer: string) =>
          askChapters({
            bearer,
            path: "/api/live/workspace-environment",
            query: { workspaceId },
            github: githubReaching([]),
          });

        const polled = yield* read(teammate);
        assert.equal(polled.status, HOSTED_HTTP_STATUS.OK);
        assert.ok(
          !JSON.stringify(polled.body).includes(secretValue),
          "no secret's value is answered",
        );
        const answer = Schema.decodeUnknownSync(WORKSPACE_ENVIRONMENT_READ.answer)(polled.body);

        const rows = Schema.decodeUnknownSync(WORKSPACE_ENVIRONMENT_READ.rows)({
          variables: answer.queries.variables.rows,
        });

        assert.deepEqual(
          workspaceVariablesOf(
            orderedLiveRows(WORKSPACE_ENVIRONMENT_READ.parts.variables, rows.variables),
            answer.configs,
          ).map(({ name, secret, value, createdBy }) => ({
            name,
            secret,
            value,
            by: createdBy?.userId,
          })),
          [
            { name: "API_TOKEN", secret: true, value: undefined, by: owner },
            { name: "REGION", secret: false, value: "us-east-1", by: owner },
            { name: "__proto__", secret: false, value: "proto-value", by: owner },
          ],
        );

        assert.deepEqual(yield* read(outsider), {
          status: HOSTED_HTTP_STATUS.NOT_FOUND,
          body: { error: HOSTED_API_ERROR.NOT_FOUND },
        });
      }),
  );
});

it.layer(getTestDB())("the account's integrations' live read", (it) => {
  it.effect(
    "an account is answered its own rows polled, each where it stands as stored and a sign-in past its window not pending, with the providers it is offered; another account's never, and a read naming another account is signed out",
    () =>
      Effect.gen(function* () {
        const { LINEAR, NOTION, POSTHOG } = INTEGRATION_PROVIDER;
        const dana = yield* openUser;
        const eli = yield* openUser;
        const danaHome = yield* openIntegrationOwner(dana);
        yield* TestClock.adjust(Duration.seconds(1));
        const danaOther = yield* openIntegrationOwner(dana);
        const eliHome = yield* openIntegrationOwner(eli);
        yield* beginIntegrationSignIn(
          danaHome,
          firstIntegrationAccount(dana, POSTHOG),
          "state-lapsed",
        );
        yield* TestClock.adjust(Duration.minutes(11));
        yield* beginIntegrationSignIn(
          danaHome,
          firstIntegrationAccount(dana, LINEAR),
          "state-linear",
        );
        yield* completeIntegrationSignIn(danaHome, LINEAR, "state-linear", "Acme");
        yield* beginIntegrationSignIn(
          danaHome,
          firstIntegrationAccount(dana, NOTION),
          "state-notion",
        );
        yield* beginIntegrationSignIn(
          danaOther,
          { provider: LINEAR, connectionName: LINEAR, connectSubject: "subject-other" },
          "state-other",
        );
        yield* beginIntegrationSignIn(eliHome, firstIntegrationAccount(eli, LINEAR), "state-eli");
        yield* TestClock.adjust(Duration.minutes(5));

        const connectionsIn = (workspaceId: string) =>
          Effect.map(
            ask({
              bearer: dana,
              path: `/api/live/integration-statuses?workspaceId=${workspaceId}`,
            }),
            (read) =>
              integrationLiveRowsOf(
                Schema.decodeUnknownSync(INTEGRATION_STATUSES_READ.answer)(read.body).queries
                  .connections.rows ?? [],
              )
                .map((row) => [row.connection, row.status])
                .toSorted((a, b) => a.join().localeCompare(b.join())),
          );

        assert.deepEqual(yield* connectionsIn(danaHome.organizationId), [
          [LINEAR, INTEGRATION_STATUS.CONNECTED],
          [NOTION, INTEGRATION_STATUS.PENDING],
          [POSTHOG, INTEGRATION_STATUS.DISCONNECTED],
        ]);
        assert.deepEqual(yield* connectionsIn(danaOther.organizationId), [
          [LINEAR, INTEGRATION_STATUS.PENDING],
        ]);
        assert.deepEqual(yield* connectionsIn(eliHome.organizationId), []);

        const answered = yield* ask({ bearer: dana, path: "/api/live/integration-statuses" });
        assert.equal(answered.status, HOSTED_HTTP_STATUS.OK);
        const answer = Schema.decodeUnknownSync(INTEGRATION_STATUSES_READ.answer)(answered.body);
        assert.equal(answer.url, LIVE_POLL_URL);
        assert.deepEqual(
          integrationLiveRowsOf(answer.queries.connections.rows ?? [])
            .map((row) => [row.connection, row.label, row.status])
            .toSorted((a, b) => a.join().localeCompare(b.join())),
          [
            [LINEAR, "Acme", INTEGRATION_STATUS.CONNECTED],
            [NOTION, null, INTEGRATION_STATUS.PENDING],
            [POSTHOG, null, INTEGRATION_STATUS.DISCONNECTED],
          ],
        );
        assert.ok(!answer.offered.includes(INTEGRATION_PROVIDER.GRANOLA));
        assert.ok(answer.offered.includes(LINEAR));
        assert.deepEqual(answer.multiple, [NOTION]);
        assert.deepEqual(
          yield* ask({ bearer: dana, forUser: eli, path: "/api/live/integration-statuses" }),
          {
            status: HOSTED_HTTP_STATUS.UNAUTHORIZED,
            body: { error: HOSTED_API_ERROR.INVALID_TOKEN },
          },
          "a read naming another account is signed out",
        );
      }),
  );
});

it.layer(getTestDB())("a pull request's chapters' live read", (it) => {
  it.effect(
    "a member is answered the workspace's newest chapters polled, through the agent and by the repository and number alike, with whether they can generate them, and an account outside it is not found either way though its own workspace keeps chapters of the same pull request",
    () =>
      Effect.gen(function* () {
        const owner = yield* openUser;
        const teammate = yield* openUser;
        const stranger = yield* openUser;
        const task = yield* startTask(owner, { name: "Invitations", repository: RELAY_FULL_NAME });
        yield* joinWorkspace(task.workspaceId, teammate);
        yield* connectAgentApiKeys(teammate);
        yield* connectWorkspaceGitHub(task.workspaceId, RELAY_INSTALLATION);

        const started = yield* createAgent(owner, {
          taskId: task.id,
          idempotencyKey: randomUUID(),
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          repository: RELAY_FULL_NAME,
          descriptionSnapshot: "# Invitations\n",
          prompt: null,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        });

        assert.ok(Option.isSome(started));
        const agentId = started.value.agent.id;

        const claimed = (
          organizationId: string,
          requestedBy: string,
          headSha: string,
          at: number,
        ) =>
          Effect.flatMap(memberDb(requestedBy), (db) =>
            claimChapterGeneration(db, {
              organizationId,
              repository: RELAY_FULL_NAME,
              pullRequestNumber: 7,
              baseSha: "ba5e000",
              headSha,
              now: new Date(at),
            }),
          );

        yield* claimed(task.workspaceId, owner, "c0ffee1", 1_000);
        yield* claimed(yield* openWorkspace(stranger), stranger, "dec0de2", 2_000);
        const github = githubReaching([RELAY_INSTALLATION]);

        const throughAgent = {
          path: "/api/live/pull-request-chapters",
          query: { id: agentId, number: "7" },
          github,
        };

        const byRepository = {
          path: "/api/live/repository-pull-request-chapters",
          query: { workspaceId: task.workspaceId, repository: RELAY_FULL_NAME, number: "7" },
          github,
        };

        const polled = yield* askChapters({ bearer: teammate, ...throughAgent });
        assert.equal(polled.status, HOSTED_HTTP_STATUS.OK);
        const answer = Schema.decodeUnknownSync(PULL_REQUEST_CHAPTERS_READ.answer)(polled.body);
        assert.equal(answer.url, LIVE_POLL_URL);
        const read = pullRequestChaptersOfLive(answer.queries.chapters.rows ?? [], 7, answer);
        const repositoryPolled = yield* askChapters({ bearer: teammate, ...byRepository });
        assert.equal(repositoryPolled.status, HOSTED_HTTP_STATUS.OK);

        const repositoryAnswer = Schema.decodeUnknownSync(
          REPOSITORY_PULL_REQUEST_CHAPTERS_READ.answer,
        )(repositoryPolled.body);

        assert.deepEqual(
          pullRequestChaptersOfLive(
            repositoryAnswer.queries.chapters.rows ?? [],
            7,
            repositoryAnswer,
          ),
          read,
        );
        assert.deepEqual(read, {
          pullRequest: {
            number: 7,
            generatable: true,
            runsOn: { provider: MODEL_PROVIDER.ANTHROPIC, model: "claude-haiku-5-5" },
            runsOnChoices: [
              { provider: MODEL_PROVIDER.ANTHROPIC, model: "claude-haiku-5-5" },
              { provider: MODEL_PROVIDER.OPENAI, model: "gpt-6-luna" },
            ],
            chapters: {
              status: "generating",
              headSha: "c0ffee1",
              baseSha: "ba5e000",
              startedAt: 1_000,
            },
          },
        });

        const notFound = {
          status: HOSTED_HTTP_STATUS.NOT_FOUND,
          body: { error: HOSTED_API_ERROR.NOT_FOUND },
        };

        assert.deepEqual(yield* askChapters({ bearer: stranger, ...throughAgent }), notFound);
        assert.deepEqual(yield* askChapters({ bearer: stranger, ...byRepository }), notFound);
      }),
  );
});

it.layer(getTestDB())("a pull request's move's live read", (it) => {
  it.effect(
    "a member is answered when the pull request last moved polled, an account outside the workspace is not found, and no row of the statement reaches one",
    () =>
      Effect.gen(function* () {
        const owner = yield* openUser;
        const teammate = yield* openUser;
        const stranger = yield* openUser;
        const workspaceId = yield* openWorkspace(owner);
        yield* joinWorkspace(workspaceId, teammate);
        yield* openWorkspace(stranger);
        yield* connectWorkspaceGitHub(workspaceId, RELAY_INSTALLATION);
        const repositoryId = repositoryIdOf(RELAY);
        yield* noteGitHubRepository({
          id: repositoryId,
          fullName: RELAY_FULL_NAME,
          updatedAt: new Date(0),
          formerly: undefined,
        });

        yield* notePullRequestsMoved(
          repositoryId,
          [{ number: 7, head: { ref: "invitations", sha: "c0ffee1" } }],
          new Date(1_000),
          PULL_REQUEST_MOVE.OVERVIEW,
        );
        yield* notePullRequestsMoved(
          repositoryId,
          [{ number: 7 }],
          new Date(2_000),
          PULL_REQUEST_MOVE.CHECKS,
        );

        const moved = {
          path: "/api/live/repository-pull-request-moved",
          query: { workspaceId, repository: RELAY_FULL_NAME, number: "7" },
          github: githubReaching([RELAY_INSTALLATION]),
        };

        const polled = yield* askChapters({ bearer: teammate, ...moved });
        assert.equal(polled.status, HOSTED_HTTP_STATUS.OK);

        const answer = Schema.decodeUnknownSync(REPOSITORY_PULL_REQUEST_MOVED_READ.answer)(
          polled.body,
        );

        assert.equal(answer.url, LIVE_POLL_URL);
        assert.deepEqual(
          pullRequestMovedOfLive(answer.queries.moved.rows ?? []),
          Option.some({ movedAt: 2_000, overviewMovedAt: 1_000, headSha: "c0ffee1" }),
        );

        const releasedRow = Schema.Struct({
          number: Schema.Number,
          headSha: Schema.NullOr(Schema.String),
          movedAt: Schema.Number,
        });

        assert.deepEqual(
          Schema.decodeUnknownSync(Schema.Array(releasedRow))(answer.queries.moved.rows ?? []),
          [{ number: 7, headSha: "c0ffee1", movedAt: 2_000 }],
        );
        assert.deepEqual(yield* askChapters({ bearer: stranger, ...moved }), {
          status: HOSTED_HTTP_STATUS.NOT_FOUND,
          body: { error: HOSTED_API_ERROR.NOT_FOUND },
        });

        const statement = Option.getOrThrow(
          repositoryPullRequestMovedRead.statements({
            userId: stranger,
            workspaceId,
            repository: RELAY_FULL_NAME,
            number: "7",
            repositoryId: String(repositoryId),
          }),
        ).moved;

        const sql = yield* SqlClient.SqlClient;
        assert.deepEqual(yield* sql.unsafe(statement.sql, [...statement.params]), []);
      }),
  );
});

const askHeld = (
  bearer: string,
  path: string,
  sync?: string,
  hub?: SyncService,
  paging?: {
    readonly page?: string;
    readonly build?: Readonly<Record<string, string>>;
  },
  withheldHealedAt = 0,
) =>
  Effect.gen(function* () {
    const services = Layer.mergeAll(
      Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
      Layer.succeed(Database, yield* Database),
      Layer.succeed(Clock.Clock, yield* Clock.Clock),
      hub === undefined ? Layer.empty : Layer.succeed(Sync, hub),
      Layer.succeed(WithheldHealedAt, withheldHealedAt),
    );

    const procedures = liveProcedures({
      resolveUserId: () => Effect.succeed(Option.some(bearer)),
      workspaces: yield* fakeWorkspaceSeams,
    });

    const url = readOf(path, bearer);
    url.searchParams.set(LIVE_POLL.QUERY, LIVE_POLL.ON);

    if (sync !== undefined) url.searchParams.set(LIVE_POLL.SYNC, sync);

    if (paging?.page !== undefined) url.searchParams.set(LIVE_POLL.PAGE, paging.page);

    const response = yield* hostedAnswer(
      { live: procedures },
      services,
      new Request(url, {
        headers: {
          authorization: `Bearer ${bearer}`,
          ...(paging === undefined ? UNPAGED_BUILD : (paging.build ?? PAGED_BUILD)),
        },
      }),
    );

    const text = yield* Effect.promise(() => response.text());
    assert.equal(response.status, HOSTED_HTTP_STATUS.OK, text);
    const body: unknown = JSON.parse(text);

    return body;
  });

const UNPAGED_BUILD = {
  [CLIENT_HEADER.CLIENT]: "desktop/0.60.1",
  [CLIENT_HEADER.API_VERSION]: String(HOSTED_API_VERSION),
};

const PAGED_BUILD = {
  [CLIENT_HEADER.CLIENT]: "ios/1.0",
  [CLIENT_HEADER.API_VERSION]: String(HOSTED_API_VERSION),
};

const askTaskPage = (bearer: string, sync: string, page: string = LIVE_FIRST_PAGE) =>
  Effect.map(
    askHeld(bearer, "/api/live/tasks", sync, undefined, { page }),
    (body) => Schema.decodeUnknownSync(TASK_LIST_READ.answer)(body).queries,
  );

const writeTasks = (userId: string, made: readonly (readonly [string, Date])[]) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const first = yield* startTask(userId, { name: "Seed" });

    const written = yield* db
      .insert(task)
      .values(
        made.map(([name, createdAt], at) => ({
          userId,
          organizationId: first.workspaceId,
          name,
          number: 1_000 + at,
          description: "",
          createdAt,
        })),
      )
      .returning({ id: task.id });

    return { seed: first.id, workspaceId: first.workspaceId, ids: written.map(({ id }) => id) };
  });

const askTasks = (bearer: string, sync?: string, hub?: SyncService) =>
  Effect.map(
    askHeld(bearer, "/api/live/tasks", sync, hub),
    (body) => Schema.decodeUnknownSync(TASK_LIST_READ.answer)(body).queries,
  );

// SAFETY: a part's rows are the read's own rows, each keyed by its `id`.
const idsOf = (part: { readonly rows?: readonly unknown[] }) =>
  (part.rows ?? []).map((row) => (row as { readonly id: string }).id).toSorted();

const conversationOf = (agentId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const [agent] = yield* db
      .select({ conversationId: agentTable.conversationId })
      .from(agentTable)
      .where(eq(agentTable.id, agentId));

    return agent?.conversationId ?? assert.fail("no such agent");
  });

const startTurn = (userId: string, agentId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;
    yield* db.insert(turns).values({
      userId,
      conversationId: yield* conversationOf(agentId),
      origin: TURN_ORIGIN.TYPED,
      status: TURN_STATUS.RUNNING,
      startedAt: new Date(yield* Clock.currentTimeMillis),
    });
  });

it.layer(getTestDB())("the task list's live read in delta mode", (it) => {
  it.effect(
    "a page named by another reader's answer reads the asker's own tasks past it and none of the other's",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const erin = yield* openUser;
        const base = (yield* Clock.currentTimeMillis) + 86_400_000;

        const { ids } = yield* writeTasks(
          dana,
          Array.from(
            { length: 80 },
            (_, at) => [`Task ${at}`, new Date(base + at * 1_000)] as const,
          ),
        );

        const erins = yield* writeTasks(erin, [["Billing", new Date(base - 60_000)]]);
        const page = (yield* askTaskPage(dana, "")).tasks.sync?.page;
        assert.ok(page !== undefined);

        const asked = yield* askTaskPage(erin, "", page);
        assert.deepEqual(idsOf(asked.tasks), [erins.seed, ...erins.ids].toSorted());
        assert.ok(!idsOf(asked.tasks).some((id) => ids.includes(id)));
      }),
  );

  it.effect(
    "a member's Chief of Staff is listed for that member alone, whole and past a sync id",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const { workspaceId } = yield* startTask(dana, { name: "Teammate invitations" });
        yield* joinWorkspace(workspaceId, eli);
        const danas = yield* openChiefOfStaff(dana, workspaceId);
        const whole = yield* askTasks(dana, "");
        const past = whole.tasks.sync?.next;
        assert.ok(past !== undefined);

        const elis = yield* openChiefOfStaff(eli, workspaceId);
        yield* renameAgentCommitted(yield* memberDb(eli), elis.id, "Eli's own");
        yield* startTurn(dana, danas.id);
        yield* startTurn(eli, elis.id);
        const moved = yield* askTasks(dana, past);

        assert.deepEqual(
          [idsOf(whole.agents), idsOf(moved.agents), moved.agents.gone],
          [[danas.id], [danas.id], undefined],
        );
      }),
  );

  it.effect(
    "a private Manager's task and agents reach a teammate in no row and no gone id, a member once invited, and no longer once taken off",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const dana = yield* openUser;
        const eli = yield* openUser;
        const shared = yield* startTask(dana, { name: "Teammate invitations" });
        yield* joinWorkspace(shared.workspaceId, eli);
        const past = (yield* askTasks(eli, "")).tasks.sync?.next;
        assert.ok(past !== undefined);

        const manager = yield* openPrivateManager(dana, shared.workspaceId);
        const raise = yield* openPrivateTask(dana, shared.workspaceId, manager.id, "Raise");
        const coder = yield* openTaskAgent(dana, shared.workspaceId, raise.id);
        yield* db.update(task).set({ name: "Invitations" }).where(eq(task.id, shared.id));
        const apart = yield* askTasks(eli, past);

        expect([
          idsOf(apart.tasks),
          idsOf(apart.agents),
          apart.tasks.gone,
          apart.agents.gone,
        ]).toEqual([[shared.id], [], undefined, undefined]);

        yield* joinManager(manager.id, eli);
        const joined = yield* askTasks(eli, apart.tasks.sync?.next);

        expect([idsOf(joined.tasks), idsOf(joined.agents)]).toEqual([
          [shared.id, raise.id].toSorted(),
          [manager.id, coder].toSorted(),
        ]);

        yield* db.delete(managerMember).where(eq(managerMember.userId, eli));
        const left = yield* askTasks(eli, joined.tasks.sync?.next);

        expect([left.tasks.sync?.past, idsOf(left.tasks), idsOf(left.agents)]).toEqual([
          undefined,
          [shared.id],
          [],
        ]);
      }),
  );

  it.effect(
    "a shared Manager a teammate held, made another member's Chief of Staff in place, is let go from the teammate's list once healed",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const { workspaceId } = yield* startTask(dana, { name: "Teammate invitations" });
        yield* joinWorkspace(workspaceId, eli);
        const elis = yield* openManagerAgent(eli, workspaceId);
        const whole = yield* askTasks(dana, "");
        const past = whole.agents.sync?.next;
        assert.ok(past !== undefined && idsOf(whole.agents).includes(elis.id));

        yield* madeChiefOfStaffInPlace(elis.id);

        const asked = yield* Effect.forkChild(
          askHeld(dana, "/api/live/tasks", past, undefined, undefined, Number(past) + 1),
        );

        yield* TestClock.adjust(Duration.seconds(25));
        const answered = yield* Fiber.join(asked);
        const moved = Schema.decodeUnknownSync(TASK_LIST_READ.answer)(answered).queries;

        assert.deepEqual(
          [moved.agents.sync?.past, idsOf(moved.agents)],
          [undefined, []],
          "answered whole, which lets go every agent it leaves out",
        );
      }),
  );

  it.effect(
    "a reader past its sync id is answered what moved alone: a task added, one deleted gone, an agent whose turn started, and nothing of another workspace's",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const erin = yield* openUser;
        const deleted = yield* startTask(dana, { name: "Old invitations" });
        const kept = yield* startTask(dana, { name: "Teammate invitations" });
        const agentId = yield* openTaskAgent(dana, kept.workspaceId, kept.id);
        const erinsGone = yield* startTask(erin, { name: "Billing" });
        const whole = yield* askTasks(dana, "");
        const past = whole.tasks.sync?.next;
        assert.ok(past !== undefined && whole.tasks.sync?.past === undefined);

        const added = yield* startTask(dana, { name: "Onboarding" });
        yield* deleteTask(dana, deleted.id);
        yield* startTurn(dana, agentId);
        const erinsAdded = yield* startTask(erin, { name: "Payroll" });
        yield* deleteTask(erin, erinsGone.id);
        const moved = yield* askTasks(dana, past);

        assert.deepEqual(idsOf(moved.tasks), [added.id]);
        assert.deepEqual(moved.tasks.gone, [deleted.id]);
        assert.deepEqual(idsOf(moved.agents), [agentId]);
        assert.equal(moved.tasks.sync?.past, past);
        const erins = new Set([erinsGone.id, erinsAdded.id]);

        for (const part of Object.values(moved)) {
          assert.ok(![...idsOf(part), ...(part.gone ?? [])].some((id) => erins.has(id)));
        }

        const next = moved.tasks.sync?.next;
        assert.ok(next !== undefined);
        const quiet = yield* Effect.forkChild(askTasks(dana, next));
        yield* TestClock.adjust(Duration.seconds(55));
        const held = yield* Fiber.join(quiet);
        assert.deepEqual(
          Object.values(held).flatMap((part) => idsOf(part)),
          [],
          "a hold nothing moved ends with nothing",
        );
        assert.equal(held.tasks.sync?.past, next);
      }),
  );
});

const ITEMS_PATH = `/api/live/inbox-items?${INBOX_RECENT.SETTLED_FROM}=0`;

const askItems = (bearer: string, sync: string) =>
  Effect.map(
    askHeld(bearer, ITEMS_PATH, sync),
    (body) => Schema.decodeUnknownSync(INBOX_ITEMS_READ.answer)(body).queries,
  );

const openItem = (userId: string) =>
  Effect.gen(function* () {
    const task = yield* startTask(userId, { name: "Teammate invitations" });
    const agentId = yield* openTaskAgent(userId, task.workspaceId, task.id);

    const posted = yield* postInboxThread(
      { userId, taskId: task.id, agentId },
      {
        key: "review",
        title: "Review the invite flow",
        body: "It is up.",
        ask: { type: INBOX_ASK.DO, steps: [] },
      },
    );

    return Result.getOrThrow(posted).id;
  });

// SAFETY: a messages part's rows are the read's own rows, each carrying its client key.
const clientKeysOf = (part: { readonly rows?: readonly unknown[] }) =>
  (part.rows ?? []).map((row) => (row as { readonly clientKey: string | null }).clientKey);

const askPagedItems = (bearer: string, sync: string, paged: boolean) =>
  Effect.map(
    askHeld(
      bearer,
      paged ? `${ITEMS_PATH}&${INBOX_THREADS.QUERY}=${INBOX_THREADS.PAGED}` : ITEMS_PATH,
      sync,
    ),
    (body) => Schema.decodeUnknownSync(INBOX_ITEMS_READ.answer)(body).queries,
  );

// SAFETY: a messages part's rows are the read's own rows, each carrying its words.
const textsOf = (part: { readonly rows?: readonly unknown[] }) =>
  (part.rows ?? []).map((row) => (row as { readonly text: string }).text);

it.layer(getTestDB())("the account's inbox items' live read in delta mode", (it) => {
  it.effect(
    "a reply past the sync id carries the new message alone to a reader paging threads, and the thread whole to one that does not page them",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const task = yield* startTask(dana, { name: "Teammate invitations" });
        const agentId = yield* openTaskAgent(dana, task.workspaceId, task.id);

        const posted = yield* postInboxThread(
          { userId: dana, taskId: task.id, agentId },
          { key: "review", title: "Review the invite flow", body: "It is up." },
        );

        const itemId = Result.getOrThrow(posted).id;

        for (const text of ["Looking", "Two nits", "Fixed"]) {
          yield* postInboxMessage(yield* memberDb(dana), itemId, { text, clientKey: randomUUID() });
        }

        const pagedPast = (yield* askPagedItems(dana, "", true)).stamps.sync?.next;
        const wholePast = (yield* askPagedItems(dana, "", false)).stamps.sync?.next;
        assert.ok(pagedPast !== undefined && wholePast !== undefined);

        yield* postInboxMessage(yield* memberDb(dana), itemId, {
          text: "Shipped",
          clientKey: randomUUID(),
        });
        const paged = yield* askPagedItems(dana, pagedPast, true);
        const whole = yield* askPagedItems(dana, wholePast, false);

        assert.deepEqual(idsOf(paged.items), [itemId]);
        assert.deepEqual(textsOf(paged.messages), ["Shipped"]);
        assert.deepEqual(idsOf(whole.items), [itemId]);
        assert.deepEqual(textsOf(whole.messages).toSorted(), [
          "Fixed",
          "It is up.",
          "Looking",
          "Shipped",
          "Two nits",
        ]);
      }),
  );

  it.effect("a thread's messages are read by none who may not read its item", () =>
    Effect.gen(function* () {
      const dana = yield* openUser;
      const erin = yield* openUser;
      const itemId = yield* openItem(dana);
      yield* TestClock.adjust(Duration.seconds(1));
      yield* postInboxMessage(yield* memberDb(dana), itemId, {
        text: "On it",
        clientKey: randomUUID(),
      });
      const path = "/api/live/inbox-thread";
      const decoded = Schema.decodeUnknownSync(INBOX_THREAD_READ.answer);
      const own = yield* askTask({ bearer: dana, taskId: itemId, path });
      assert.equal(own.status, HOSTED_HTTP_STATUS.OK);

      // SAFETY: a messages part's rows are the read's own rows, each naming its id and when it was said.
      const said = (decoded(own.body).queries.messages.rows ?? []) as readonly {
        readonly id: string;
        readonly createdAt: number;
      }[];

      const [first, reply] = said.toSorted((one, other) => one.createdAt - other.createdAt);

      assert.ok(first !== undefined && reply !== undefined);
      const below = `${path}?before=${reply.id}`;
      const older = yield* askTask({ bearer: dana, taskId: itemId, path: below });
      assert.equal(older.status, HOSTED_HTTP_STATUS.OK);
      assert.deepEqual(idsOf(decoded(older.body).queries.messages), [first.id]);
      assert.equal(decoded(older.body).older, false);

      const refused = {
        status: HOSTED_HTTP_STATUS.NOT_FOUND,
        body: { error: HOSTED_API_ERROR.NOT_FOUND },
      };

      assert.deepEqual(yield* askTask({ bearer: erin, taskId: itemId, path }), refused);
      assert.deepEqual(yield* askTask({ bearer: erin, taskId: itemId, path: below }), refused);
    }),
  );

  it.effect(
    "a thread another member's Chief of Staff posts past the reader's sync id is answered neither moved nor gone",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const { workspaceId } = yield* startTask(dana, { name: "Teammate invitations" });
        yield* joinWorkspace(workspaceId, eli);
        const danas = yield* openChiefOfStaff(dana, workspaceId);
        const own = { key: "review", title: "Review the invite flow", body: "It is up." };

        const posted = yield* postInboxThread(
          { userId: dana, taskId: null, agentId: danas.id },
          own,
        );

        const itemId = Result.getOrThrow(posted).id;
        const elis = yield* openChiefOfStaff(eli, workspaceId);
        const whole = yield* askItems(dana, "");
        const past = whole.stamps.sync?.next;
        assert.ok(past !== undefined);

        yield* postInboxThread(
          { userId: eli, taskId: null, agentId: elis.id },
          { key: "standup", title: "Standup notes?", body: "Want them?" },
        );
        yield* markInboxItemRead(yield* memberDb(dana), itemId);
        const moved = yield* askItems(dana, past);

        assert.deepEqual(
          [idsOf(moved.stamps), moved.stamps.gone, idsOf(moved.items), moved.items.gone],
          [[itemId], undefined, [itemId], undefined],
        );
      }),
  );

  it.effect(
    "an unread item past the window a recent build holds is carried to it until it is read, then answered gone, and one handed to a teammate is answered with its new owner",
    () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(Date.parse("2026-10-15T09:00:00Z"));
        const dana = yield* openUser;
        const eli = yield* openUser;
        const read = yield* openItem(dana);
        const handed = yield* openItem(dana);
        const now = yield* Clock.currentTimeMillis;
        const settledAt = new Date(now - 2 * 86_400_000);
        const settledFrom = String(now - 86_400_000);
        const db = yield* Database;

        const [handedRow] = yield* db
          .update(inboxItem)
          .set({ status: INBOX_STATUS.CLOSED, updatedAt: settledAt, settledAt })
          .where(inArray(inboxItem.id, [read, handed]))
          .returning({
            id: inboxItem.id,
            taskId: inboxItem.taskId,
            workspaceId: inboxItem.organizationId,
          })
          .pipe(Effect.map((rows) => rows.filter((row) => row.id === handed)));

        assert.ok(handedRow?.taskId != null);
        yield* joinWorkspace(handedRow.workspaceId, eli);

        const build = {
          [CLIENT_HEADER.CLIENT]: "desktop/1.0.0",
          [CLIENT_HEADER.API_VERSION]: String(HOSTED_API_VERSION),
        };

        const ask = (sync: string) =>
          Effect.map(
            askHeld(
              dana,
              `/api/live/inbox-items?${INBOX_RECENT.SETTLED_FROM}=${settledFrom}`,
              sync,
              undefined,
              { build },
            ),
            (body) => Schema.decodeUnknownSync(INBOX_ITEMS_READ.answer)(body).queries,
          );

        const whole = yield* ask("");
        assert.deepEqual(idsOf(whole.stamps), [read, handed].toSorted());
        const past = whole.stamps.sync?.next;
        assert.ok(past !== undefined);

        yield* markInboxItemRead(yield* memberDb(dana), read);
        yield* db.update(task).set({ assigneeId: eli }).where(eq(task.id, handedRow.taskId));
        const moved = yield* ask(past);

        // SAFETY: an items part's rows are the read's own rows, each naming whom it waits on.
        const waitsOn = (moved.items.rows ?? []).map(
          (row) => (row as { readonly waitsOn: string }).waitsOn,
        );

        assert.deepEqual(
          [idsOf(moved.stamps), moved.stamps.gone, idsOf(moved.items), moved.items.gone, waitsOn],
          [[handed], [read], [handed], [read], [eli]],
        );
      }),
  );

  it.effect(
    "a message withdrawn moves its item, answered whole without it in every part, and nothing of another workspace's",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const erin = yield* openUser;
        const itemId = yield* openItem(dana);
        const erinsItem = yield* openItem(erin);
        const clientKey = randomUUID();
        assert.ok(
          Option.isSome(
            yield* postInboxMessage(yield* memberDb(dana), itemId, { text: "On it", clientKey }),
          ),
        );
        const whole = yield* askItems(dana, "");
        const past = whole.stamps.sync?.next;
        assert.ok(past !== undefined);
        assert.ok(clientKeysOf(whole.messages).includes(clientKey), "the message stands");

        yield* withdrawInboxMessage(yield* memberDb(dana), itemId, clientKey);
        yield* markInboxItemRead(yield* memberDb(erin), erinsItem);
        const asked = yield* Effect.forkChild(askItems(dana, past));
        yield* TestClock.adjust(Duration.seconds(55));
        const moved = yield* Fiber.join(asked);

        assert.deepEqual(idsOf(moved.stamps), [itemId]);
        assert.deepEqual(idsOf(moved.items), [itemId]);
        assert.ok(!clientKeysOf(moved.messages).includes(clientKey), "the message is withdrawn");
        assert.ok(clientKeysOf(moved.messages).length > 0, "the item's thread comes whole");
        assert.equal(moved.items.sync?.past, past);
      }),
  );
});

const askComments = (
  bearer: string,
  taskId: string,
  pageId: string,
  sync?: string,
  hub?: SyncService,
) =>
  Effect.map(
    askHeld(bearer, `/api/live/task-comments?id=${taskId}&page=${pageId}`, sync, hub),
    (body) => Schema.decodeUnknownSync(TASK_COMMENTS_READ.answer)(body).queries,
  );

function commentThreadOf(outcome: DescriptionCommentOutcome) {
  assert.ok(
    outcome.status === DESCRIPTION_COMMENT_OUTCOME.DONE && "thread" in outcome.answer,
    JSON.stringify(outcome),
  );

  return outcome.answer.thread;
}

const taskWithPages = (userId: string, titles: readonly string[]) =>
  Effect.gen(function* () {
    const started = yield* startTask(userId, { name: "Teammate invitations" });
    const agentId = yield* openTaskAgent(userId, started.workspaceId, started.id);

    const pages = yield* Effect.forEach(titles, (title) =>
      Effect.map(
        writePage(
          userId,
          taskPageOwner(started.id),
          { title, html: "<p>12 sent</p>" },
          { kind: PAGE_SHOWER.AGENT, agentId },
        ),
        (shown) => Option.getOrThrow(shown).id,
      ),
    );

    return { taskId: started.id, workspaceId: started.workspaceId, pages };
  });

const startOnPage = (userId: string, taskId: string, pageId: string, words: string) =>
  Effect.map(
    startDescriptionCommentThread({ actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, userId }, taskId, {
      clientKey: randomUUID(),
      page: { id: pageId, version: 1 },
      words,
    }),
    (outcome) => commentThreadOf(outcome).id,
  );

it.layer(getTestDB())("a task's comments' live read in delta mode", (it) => {
  it.effect(
    "a reader past its sync id is answered the thread a reply moved and a deleted thread gone, nothing of another page's, while one naming no sync id is answered every thread whole as before",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;

        const {
          taskId,
          pages: [shown, other],
        } = yield* taskWithPages(dana, ["Invite funnel", "Expiry"]);

        assert.ok(shown !== undefined && other !== undefined);
        const answered = yield* startOnPage(dana, taskId, shown, "Add a chart.");
        const deleted = yield* startOnPage(dana, taskId, shown, "Drop the footer.");

        const path = "/api/live/task-comments";

        const askReleased = (after?: string) =>
          Effect.gen(function* () {
            const asked = yield* askTask({
              bearer: dana,
              taskId,
              path,
              page: shown,
              poll: true,
              ...(after === undefined ? undefined : { after }),
            });

            assert.equal(asked.status, HOSTED_HTTP_STATUS.OK, JSON.stringify(asked.body));
            const { queries } = Schema.decodeUnknownSync(TASK_COMMENTS_READ.answer)(asked.body);

            for (const part of Object.values(queries)) {
              assert.equal(part.sync, undefined, "a released build is answered no sync id");
              assert.equal(part.gone, undefined, "nor any row gone");
            }

            return queries;
          });

        const released = yield* askReleased();
        assert.deepEqual(idsOf(released.threads), [answered, deleted].toSorted());

        const db = yield* Database;

        const [picture] = yield* db
          .insert(attachment)
          .values({
            taskId,
            contentType: "image/png",
            blobKey: "attachments/live-procedures-test",
            byteCount: 3,
            createdAt: new Date(),
          })
          .returning({ id: attachment.id });

        assert.ok(picture !== undefined);
        const whole = yield* askComments(dana, taskId, shown, "");
        assert.deepEqual(idsOf(whole.threads), [answered, deleted].toSorted());
        const past = whole.threads.sync?.next;
        assert.ok(past !== undefined && whole.threads.sync?.past === undefined);

        const reply = commentThreadOf(
          yield* actOnDescriptionCommentThread(
            { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, userId: dana },
            taskId,
            answered,
            {
              action: DESCRIPTION_COMMENT_ACTION.REPLY,
              clientKey: randomUUID(),
              words: "Weekly, please.",
            },
          ),
        ).entries.at(-1);

        yield* actOnDescriptionCommentThread(
          { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, userId: dana },
          taskId,
          deleted,
          { action: DESCRIPTION_COMMENT_ACTION.DELETE_THREAD },
        );
        const elsewhere = yield* startOnPage(dana, taskId, other, "Seven days?");
        yield* db.delete(attachment).where(eq(attachment.id, picture.id));
        const moved = yield* askComments(dana, taskId, shown, past);
        assert.equal(moved.files.gone, undefined, "no file is answered gone, whosever it was");
        const releasedAgain = yield* askReleased(liveDigestOf(released));
        assert.deepEqual(idsOf(releasedAgain.threads), [answered], "answered every thread whole");
        assert.equal(releasedAgain.entries.rows?.length, 2, "the first comment and the reply");

        assert.equal(moved.threads.sync?.past, past);
        assert.deepEqual(idsOf(moved.threads), [answered]);
        assert.deepEqual(idsOf(moved.entries), [reply?.id]);
        assert.deepEqual(moved.threads.gone, [deleted]);
        assert.equal(moved.entries.gone?.length, 1, "the deleted thread's one comment is gone");
        assert.ok(
          !Object.values(moved).some((part) =>
            [...idsOf(part), ...(part.gone ?? [])].includes(elsewhere),
          ),
        );
      }),
  );

  it.effect(
    "a reader past its sync id who left the workspace, or whom the task's GitHub access shuts out, is refused rather than answered the comments, while the task's owner is answered past its id",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const fay = yield* openUser;

        const {
          taskId,
          workspaceId,
          pages: [shown],
        } = yield* taskWithPages(dana, ["Invite funnel"]);

        assert.ok(shown !== undefined);
        yield* joinWorkspace(workspaceId, eli);
        yield* joinWorkspace(workspaceId, fay);
        const thread = yield* startOnPage(dana, taskId, shown, "Add a chart.");

        const pastOf = (bearer: string) =>
          Effect.gen(function* () {
            const whole = yield* askComments(bearer, taskId, shown, "");
            assert.deepEqual(idsOf(whole.threads), [thread]);

            return whole.threads.sync?.next ?? assert.fail("no sync id");
          });

        const danaPast = yield* pastOf(dana);
        const eliPast = yield* pastOf(eli);
        const fayPast = yield* pastOf(fay);
        yield* leaveWorkspace(workspaceId, fay);
        const db = yield* Database;
        yield* db
          .update(task)
          .set({ githubAccess: GITHUB_ACCESS.TOKEN })
          .where(eq(task.id, taskId));
        const path = "/api/live/task-comments";

        for (const [bearer, sync] of [
          [fay, fayPast],
          [eli, eliPast],
        ] as const) {
          assert.deepEqual(
            yield* askTask({ bearer, taskId, path, page: shown, poll: true, sync }),
            { status: HOSTED_HTTP_STATUS.NOT_FOUND, body: { error: HOSTED_API_ERROR.NOT_FOUND } },
          );
        }

        const owner = yield* Effect.forkChild(askComments(dana, taskId, shown, danaPast));
        yield* TestClock.adjust(Duration.seconds(55));
        const kept = yield* Fiber.join(owner);
        assert.equal(kept.threads.sync?.past, danaPast, "answered past its id, not whole");
        assert.deepEqual(idsOf(kept.threads), []);
      }),
  );

  it.effect(
    "a held reader whom the task's GitHub access shuts out in the window its threads move is answered whole, with no thread, comment, or id gone",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;

        const {
          taskId,
          workspaceId,
          pages: [shown],
        } = yield* taskWithPages(dana, ["Invite funnel"]);

        assert.ok(shown !== undefined);
        yield* joinWorkspace(workspaceId, eli);
        const deleted = yield* startOnPage(dana, taskId, shown, "Drop the footer.");
        const whole = yield* askComments(eli, taskId, shown, "");
        const past = whole.threads.sync?.next ?? assert.fail("no sync id");
        const waiting = yield* Queue.unbounded<void>();
        const wake = yield* Deferred.make<void>();

        const hub: SyncService = {
          watch: () =>
            Effect.succeed({
              next: Effect.andThen(
                Queue.offer(waiting, undefined),
                Effect.as(Deferred.await(wake), []),
              ),
              heardAt: Effect.succeed(Option.none()),
            }),
        };

        const held = yield* Effect.forkChild(askComments(eli, taskId, shown, past, hub));
        yield* Queue.take(waiting);
        const db = yield* Database;
        yield* db
          .update(task)
          .set({ githubAccess: GITHUB_ACCESS.TOKEN })
          .where(eq(task.id, taskId));
        const added = yield* startOnPage(dana, taskId, shown, "Add a chart.");

        yield* actOnDescriptionCommentThread(
          { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, userId: dana },
          taskId,
          deleted,
          { action: DESCRIPTION_COMMENT_ACTION.DELETE_THREAD },
        );
        yield* Deferred.succeed(wake, undefined);
        const answered = yield* Fiber.join(held);

        assert.equal(answered.threads.sync?.past, undefined, "answered whole");

        for (const part of Object.values(answered)) {
          assert.deepEqual([...idsOf(part), ...(part.gone ?? [])], [], JSON.stringify(part));
        }

        assert.ok(!JSON.stringify(answered).includes(added));
      }),
  );
});

it.layer(getTestDB())("a picture's comments' live read in delta mode", (it) => {
  it.effect(
    "a held reader whose Inbox picture's item moves out of reach is answered whole, with no thread or comment",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const erin = yield* openUser;
        const started = yield* startTask(dana, { name: "Teammate invitations" });
        const elsewhere = yield* startTask(erin, { name: "Billing" });
        const agentId = yield* openTaskAgent(dana, started.workspaceId, started.id);

        const posted = yield* postInboxThread(
          { userId: dana, taskId: started.id, agentId },
          { key: "review", title: "Review the invite flow", body: "It is up." },
        );

        const itemId = Result.getOrThrow(posted).id;
        const db = yield* Database;

        const [picture] = yield* db
          .insert(attachment)
          .values({
            organizationId: started.workspaceId,
            inboxItemId: itemId,
            contentType: "image/png",
            blobKey: "attachments/live-procedures-test",
            byteCount: 3,
            createdAt: new Date(),
          })
          .returning({ id: attachment.id });

        assert.ok(picture !== undefined);

        const threadId = commentThreadOf(
          yield* startMediaCommentThread(
            { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, userId: dana },
            { clientKey: randomUUID(), media: { id: picture.id }, words: "Crop the header." },
          ),
        ).id;

        const askPicture = (sync: string, hub?: SyncService) =>
          Effect.map(
            askHeld(dana, `/api/live/media-comments?id=${picture.id}`, sync, hub),
            (body) => Schema.decodeUnknownSync(MEDIA_COMMENTS_READ.answer)(body).queries,
          );

        const whole = yield* askPicture("");
        assert.deepEqual(idsOf(whole.threads), [threadId]);
        const past = whole.threads.sync?.next ?? assert.fail("no sync id");
        const waiting = yield* Queue.unbounded<void>();
        const wakes = yield* Queue.unbounded<void>();

        const hub: SyncService = {
          watch: () =>
            Effect.succeed({
              next: Effect.andThen(
                Queue.offer(waiting, undefined),
                Effect.as(Queue.take(wakes), []),
              ),
              heardAt: Effect.succeed(Option.none()),
            }),
        };

        const held = yield* Effect.forkChild(askPicture(past, hub));
        yield* Queue.take(waiting);
        yield* db.update(inboxItem).set({ taskId: elsewhere.id }).where(eq(inboxItem.id, itemId));
        yield* Queue.offer(wakes, undefined);
        yield* TestClock.adjust(LIVE_READ_HOLD);
        const answered = yield* Fiber.join(held);

        assert.equal(answered.threads.sync?.past, undefined, "answered whole");

        for (const part of Object.values(answered)) {
          assert.deepEqual([...idsOf(part), ...(part.gone ?? [])], [], JSON.stringify(part));
        }
      }),
  );
});

const askTaskInbox = (bearer: string, taskId: string, sync: string) =>
  Effect.map(
    askHeld(bearer, `/api/live/task-inbox?id=${taskId}`, sync),
    (body) => Schema.decodeUnknownSync(TASK_INBOX_READ.answer)(body).queries,
  );

const openThreads = (
  userId: string,
  on: { readonly taskId: string; readonly agentId: string },
  keys: readonly string[],
) =>
  Effect.forEach(keys, (key) =>
    Effect.map(
      postInboxThread({ userId, ...on }, { key, title: `Thread ${key}`, body: "It is up." }),
      (posted) => Result.getOrThrow(posted).id,
    ),
  );

const waitsOf = (part: { readonly rows?: readonly unknown[] }) =>
  (part.rows ?? []).map((row) => {
    // SAFETY: an items part's rows are the read's own rows, each carrying its id and who it waits on.
    const { id, waitsOn } = row as { readonly id: string; readonly waitsOn?: string };

    return [id, waitsOn];
  });

const selectedIds = (statement: Option.Option<LiveStatement> | undefined) =>
  Effect.gen(function* () {
    assert.ok(statement !== undefined && Option.isSome(statement));
    const sql = yield* SqlClient.SqlClient;

    const rows = yield* sql.unsafe<{ readonly id: string }>(statement.value.sql, [
      ...statement.value.params,
    ]);

    return rows.map((row) => row.id).toSorted();
  });

const itemsMoved = (ids: readonly string[]): SyncMoved => ({
  keys: (table) => (table === inboxItemSync ? ids : []),
  topics: () => [],
  named: () => [],
});

it.layer(getTestDB())("a task's inbox live read in delta mode", (it) => {
  it.effect(
    "a build that names no sync id is answered the inbox whole, as before; one past its sync id the item that moved alone, one moved off the task gone, nothing of another task's, and whole once an item is deleted",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const task = yield* startTask(dana, { name: "Teammate invitations" });
        const other = yield* startTask(dana, { name: "Billing" });
        const agentId = yield* openTaskAgent(dana, task.workspaceId, task.id);

        const [moving, offTask, standing] = yield* openThreads(dana, { taskId: task.id, agentId }, [
          "review",
          "deploy",
          "standup",
        ]);

        const elsewhere = yield* openItem(dana);
        assert.ok(moving !== undefined && offTask !== undefined && standing !== undefined);
        const withdrawn = randomUUID();
        yield* postInboxMessage(yield* memberDb(dana), standing, {
          text: "Wrong thread",
          clientKey: withdrawn,
        });
        yield* postInboxMessage(yield* memberDb(dana), standing, {
          text: "On it",
          clientKey: randomUUID(),
        });

        const released = yield* askScope({
          bearer: dana,
          path: "/api/live/task-inbox",
          id: task.id,
        });

        assert.equal(released.status, HOSTED_HTTP_STATUS.OK);
        const whole = Schema.decodeUnknownSync(TASK_INBOX_READ.answer)(released.body).queries;
        assert.deepEqual(idsOf(whole.items), [moving, offTask, standing].toSorted());
        assert.equal(whole.items.sync, undefined, "a build from before sync ids is told none");

        const first = yield* askTaskInbox(dana, task.id, "");
        assert.deepEqual(idsOf(first.items), idsOf(whole.items));
        const past = first.items.sync?.next;
        assert.ok(past !== undefined);

        yield* postInboxMessage(yield* memberDb(dana), moving, {
          text: "On it",
          clientKey: randomUUID(),
        });
        const db = yield* Database;
        yield* db.update(inboxItem).set({ taskId: other.id }).where(eq(inboxItem.id, offTask));
        yield* markInboxItemRead(yield* memberDb(dana), elsewhere);
        const moved = yield* askTaskInbox(dana, task.id, past);

        assert.deepEqual([idsOf(moved.items), moved.items.gone], [[moving], [offTask]]);
        assert.equal(moved.items.sync?.past, past);
        const next = moved.items.sync?.next;
        assert.ok(next !== undefined);

        yield* withdrawInboxMessage(yield* memberDb(dana), standing, withdrawn);
        const asked = yield* Effect.forkChild(askTaskInbox(dana, task.id, next));
        yield* TestClock.adjust(Duration.seconds(25));
        const unsaid = yield* Fiber.join(asked);
        assert.ok(idsOf(unsaid.items).includes(standing), "its item comes again");
        assert.ok(!clientKeysOf(unsaid.messages).includes(withdrawn), "without the message");
        const after = unsaid.items.sync?.next;
        assert.ok(after !== undefined);

        yield* db.delete(inboxItem).where(eq(inboxItem.id, moving));
        const deleted = yield* askTaskInbox(dana, task.id, after);

        assert.deepEqual(
          [deleted.items.sync?.past, idsOf(deleted.items), deleted.items.gone],
          [undefined, [standing], undefined],
          "a deleted item answers the inbox whole, its key named gone to no one",
        );
      }),
  );

  it.effect(
    "a private Manager's thread on a shared task reaches an open inbox once its reader is invited, and leaves it once they are taken off",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const invites = yield* startTask(dana, { name: "Teammate invitations" });
        yield* joinWorkspace(invites.workspaceId, eli);
        const manager = yield* openPrivateManager(dana, invites.workspaceId);

        const [thread] = yield* openThreads(dana, { taskId: invites.id, agentId: manager.id }, [
          "review",
        ]);

        assert.ok(thread !== undefined);
        const apart = yield* askTaskInbox(eli, invites.id, "");
        expect(idsOf(apart.items)).toEqual([]);

        yield* joinManager(manager.id, eli);
        const joined = yield* askTaskInbox(eli, invites.id, apart.items.sync?.next ?? "");
        expect(idsOf(joined.items)).toEqual([thread]);

        const db = yield* Database;
        yield* db.delete(managerMember).where(eq(managerMember.userId, eli));
        const left = yield* askTaskInbox(eli, invites.id, joined.items.sync?.next ?? "");
        expect([left.items.sync?.past, idsOf(left.items)]).toEqual([undefined, []]);
      }),
  );

  it.effect(
    "an ask whose addressee leaves the workspace comes again to wait on another; and a member is told no key of an item it does not see or that no longer stands, which answers the read whole",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const invites = yield* startTask(dana, { name: "Teammate invitations" });
        yield* joinWorkspace(invites.workspaceId, eli);
        const agentId = yield* openTaskAgent(dana, invites.workspaceId, invites.id);
        const [addressed] = yield* openThreads(dana, { taskId: invites.id, agentId }, ["review"]);
        assert.ok(addressed !== undefined);
        const db = yield* Database;
        yield* db.update(inboxItem).set({ addresseeId: eli }).where(eq(inboxItem.id, addressed));
        const whole = yield* askTaskInbox(dana, invites.id, "");
        assert.deepEqual(waitsOf(whole.items), [[addressed, eli]]);
        const past = whole.items.sync?.next;
        assert.ok(past !== undefined);

        yield* leaveWorkspace(invites.workspaceId, eli);
        const moved = yield* askTaskInbox(dana, invites.id, past);
        assert.deepEqual(waitsOf(moved.items), [[addressed, dana]]);
        const deleted = randomUUID();

        const withheld = (reader: string) =>
          taskInboxRead.delta?.withheld?.(
            { userId: reader, id: invites.id },
            itemsMoved([addressed, deleted]),
          ).items;

        assert.deepEqual(yield* selectedIds(withheld(eli)), [addressed, deleted].toSorted());
        assert.deepEqual(yield* selectedIds(withheld(dana)), [deleted]);

        assert.deepEqual(
          yield* selectedIds(
            taskInboxRead.delta?.lost?.(
              { userId: dana, id: invites.id },
              itemsMoved([addressed, deleted]),
            ),
          ),
          [deleted],
        );
      }),
  );
});

const keysOf = <Key extends string>(
  part: { readonly rows?: readonly unknown[] } | undefined,
  key: Key,
) =>
  // SAFETY: a part's rows are the read's own rows, each keyed by the part's key.
  (part?.rows ?? [])
    .map((row) => String((row as Readonly<Record<Key, string | number>>)[key]))
    .toSorted();

const askParts = (
  read: AnyLiveRead,
  bearer: string,
  path: string,
  sync: string,
  hub?: SyncService,
) =>
  Effect.map(askHeld(bearer, path, sync, hub), (body) => {
    // SAFETY: a live read's answer schema decodes its parts under `queries`, each a sealed part.
    const answer = Schema.decodeUnknownSync(read.answer)(body) as {
      readonly queries: Readonly<Record<string, SealedLiveQueryWire>>;
    };

    return answer.queries;
  });

it.layer(getTestDB())("the task family's reads in delta mode", (it) => {
  it.effect(
    "a member past its sync id is answered its own sections, pins and view choices that moved, a deleted pin gone, and none of a teammate's, rows or gone",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const { workspaceId } = yield* startTask(dana, { name: "Teammate invitations" });
        yield* joinWorkspace(workspaceId, eli);
        const db = yield* Database;
        const now = new Date(yield* Clock.currentTimeMillis);

        const section = (userId: string, title: string) =>
          Effect.map(
            db
              .insert(taskSection)
              .values({
                id: randomUUID(),
                userId,
                organizationId: workspaceId,
                title,
                createdAt: now,
              })
              .returning({ id: taskSection.id }),
            ([row]) => row?.id ?? assert.fail("no section"),
          );

        const pin = (userId: string, repository: string) =>
          db.insert(repositoryPin).values({ userId, repository, pinnedAt: now });

        const choice = (userId: string, key: ViewChoiceKey) =>
          Effect.map(
            db
              .insert(accountViewChoice)
              .values({ userId, key, organizationId: workspaceId, value: true, updatedAt: now })
              .returning({ id: accountViewChoice.id }),
            ([row]) => row?.id ?? assert.fail("no choice"),
          );

        const danasSection = yield* section(dana, "Launch");
        yield* section(eli, "Billing");
        yield* pin(dana, "acme/relay");
        yield* pin(eli, "acme/ledger");
        yield* choice(eli, VIEW_CHOICE_KEY.SIDEBAR_PINNED_FOLDED);

        const sidebar = yield* askParts(SIDEBAR_READ, dana, "/api/live/sidebar", "");
        const choices = yield* askParts(VIEW_CHOICES_READ, dana, "/api/live/view-choices", "");
        assert.deepEqual(keysOf(sidebar.sections, "id"), [danasSection]);
        assert.deepEqual(keysOf(sidebar.pins, "repository"), ["acme/relay"]);
        assert.deepEqual(keysOf(choices.choices, "id"), []);

        const danasNext = yield* section(dana, "Docs");
        yield* section(eli, "Hiring");
        yield* pin(eli, "acme/web");
        yield* db
          .delete(repositoryPin)
          .where(and(eq(repositoryPin.userId, dana), eq(repositoryPin.repository, "acme/relay")));
        const danasChoice = yield* choice(dana, VIEW_CHOICE_KEY.SIDEBAR_PINNED_FOLDED);
        yield* choice(eli, VIEW_CHOICE_KEY.SIDEBAR_FOLLOWING_FOLDED);

        const movedSidebar = yield* askParts(
          SIDEBAR_READ,
          dana,
          "/api/live/sidebar",
          sidebar.sections?.sync?.next ?? assert.fail("no sync id"),
        );

        const movedChoices = yield* askParts(
          VIEW_CHOICES_READ,
          dana,
          "/api/live/view-choices",
          choices.choices?.sync?.next ?? assert.fail("no sync id"),
        );

        assert.deepEqual(
          [
            keysOf(movedSidebar.sections, "id"),
            movedSidebar.sections?.gone,
            keysOf(movedSidebar.pins, "repository"),
            movedSidebar.pins?.gone,
            keysOf(movedChoices.choices, "id"),
            movedChoices.choices?.gone,
          ],
          [[danasNext], undefined, [], ["acme/relay"], [danasChoice], undefined],
        );
      }),
  );

  it.effect(
    "a reader past its sync id is answered its task's record, revisions and pages that moved, and nothing of a task in another workspace",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const started = yield* startTask(dana, { name: "Teammate invitations" });
        const elis = yield* startTask(eli, { name: "Billing" });
        const agentId = yield* openTaskAgent(dana, started.workspaceId, started.id);
        const db = yield* Database;
        const now = new Date(yield* Clock.currentTimeMillis);

        const revise = (taskId: string, seq: number) =>
          db.insert(descriptionRevision).values({
            taskId,
            seq,
            actor: DESCRIPTION_ACTOR.DEVELOPER,
            userId: dana,
            description: `# Save ${seq}`,
            changes: 1,
            startedAt: now,
            at: now,
          });

        const show = (title: string) =>
          Effect.map(
            writePage(
              dana,
              taskPageOwner(started.id),
              { title, html: "<p>12 sent</p>" },
              { kind: PAGE_SHOWER.AGENT, agentId },
            ),
            (shown) => Option.getOrThrow(shown).id,
          );

        yield* revise(started.id, 1);
        const firstPage = yield* show("Invite funnel");
        const of = (read: string) => `/api/live/${read}?id=${started.id}`;
        const record = yield* askParts(TASK_RECORD_READ, dana, of("task-record"), "");
        const history = yield* askParts(TASK_HISTORY_READ, dana, of("task-history"), "");
        const pages = yield* askParts(TASK_PAGES_READ, dana, of("task-pages"), "");
        assert.deepEqual(keysOf(record.pages, "pageId"), [firstPage]);
        assert.deepEqual(keysOf(history.revisions, "seq"), ["1"]);

        const nextOf = (part: SealedLiveQueryWire | undefined) =>
          part?.sync?.next ?? assert.fail("no sync id");

        yield* revise(started.id, 2);
        yield* revise(elis.id, 1);
        const secondPage = yield* show("Expiry");
        yield* db.update(task).set({ name: "Invites" }).where(eq(task.id, started.id));
        yield* db.update(task).set({ name: "Invoices" }).where(eq(task.id, elis.id));

        const movedRecord = yield* askParts(
          TASK_RECORD_READ,
          dana,
          of("task-record"),
          nextOf(record.description),
        );

        const movedHistory = yield* askParts(
          TASK_HISTORY_READ,
          dana,
          of("task-history"),
          nextOf(history.revisions),
        );

        const movedPages = yield* askParts(
          TASK_PAGES_READ,
          dana,
          of("task-pages"),
          nextOf(pages.pages),
        );

        assert.deepEqual(
          [
            keysOf(movedRecord.description, "taskId"),
            keysOf(movedRecord.pages, "pageId"),
            keysOf(movedHistory.revisions, "seq"),
            movedHistory.revisions?.gone,
            keysOf(movedPages.pages, "id"),
          ],
          [[started.id], [secondPage], ["2"], undefined, [secondPage]],
        );
      }),
  );

  it.effect(
    "a held reader whom the task's GitHub access shuts out in the window its pages move is answered whole, with no page",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const { taskId, workspaceId } = yield* taskWithPages(dana, ["Invite funnel"]);
        yield* joinWorkspace(workspaceId, eli);
        const path = `/api/live/task-pages?id=${taskId}`;
        const whole = yield* askParts(TASK_PAGES_READ, eli, path, "");
        const past = whole.pages?.sync?.next ?? assert.fail("no sync id");
        const waiting = yield* Queue.unbounded<void>();
        const wake = yield* Deferred.make<void>();

        const hub: SyncService = {
          watch: () =>
            Effect.succeed({
              next: Effect.andThen(
                Queue.offer(waiting, undefined),
                Effect.as(Deferred.await(wake), []),
              ),
              heardAt: Effect.succeed(Option.none()),
            }),
        };

        const held = yield* Effect.forkChild(askParts(TASK_PAGES_READ, eli, path, past, hub));
        yield* Queue.take(waiting);
        const db = yield* Database;
        yield* db
          .update(task)
          .set({ githubAccess: GITHUB_ACCESS.TOKEN })
          .where(eq(task.id, taskId));
        yield* Deferred.succeed(wake, undefined);
        const answered = yield* Fiber.join(held);

        assert.deepEqual(
          [answered.pages?.sync?.past, keysOf(answered.pages, "id")],
          [undefined, []],
        );
      }),
  );

  const pastOf = (part: SealedLiveQueryWire | undefined) =>
    part?.sync?.next ?? assert.fail("no sync id");

  const movedOf = (part: SealedLiveQueryWire | undefined) => ({
    rows: keysOf(part, "id"),
    gone: [...(part?.gone ?? [])].toSorted(),
  });

  it.effect(
    "an agent's set read past its sync id answers the task the agent moved to and the task it left as gone",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const left = yield* startTask(dana, { name: "Teammate invitations" });
        const joined = yield* startTask(dana, { name: "Billing" });
        const agentId = yield* openTaskAgent(dana, left.workspaceId, left.id);
        const path = `/api/live/task-rows?id=${agentId}`;
        const before = yield* askParts(TASK_ROWS_READ, dana, path, "");
        assert.deepEqual(keysOf(before.tasks, "id"), [left.id]);

        const db = yield* Database;
        yield* db.update(agentTable).set({ taskId: joined.id }).where(eq(agentTable.id, agentId));
        const moved = yield* askParts(TASK_ROWS_READ, dana, path, pastOf(before.tasks));

        assert.deepEqual(
          [movedOf(moved.tasks).rows, movedOf(moved.tasks).gone.includes(left.id)],
          [[joined.id], true],
        );
        assert.deepEqual(keysOf(moved.agents, "id"), [agentId]);
      }),
  );

  it.effect(
    "a task's relations past its sync id answer a blocker and a child that joined without their rows naming the task, and a blocker unlinked as gone",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const subject = yield* startTask(dana, { name: "Teammate invitations" });
        const blocker = yield* startTask(dana, { name: "Billing" });
        const child = yield* startTask(dana, { name: "Invite email" });
        const path = `/api/live/task-relations?id=${subject.id}`;
        const before = yield* askParts(TASK_RELATIONS_READ, dana, path, "");
        assert.deepEqual(keysOf(before.tasks, "id"), []);

        const db = yield* Database;
        yield* db
          .insert(taskBlock)
          .values({ blockerTaskId: blocker.id, blockedTaskId: subject.id });
        yield* db.update(task).set({ parentTaskId: subject.id }).where(eq(task.id, child.id));
        const joined = yield* askParts(TASK_RELATIONS_READ, dana, path, pastOf(before.tasks));
        assert.deepEqual(movedOf(joined.tasks).rows, [blocker.id, child.id].toSorted());

        yield* db.delete(taskBlock).where(eq(taskBlock.blockerTaskId, blocker.id));
        const unlinked = yield* askParts(TASK_RELATIONS_READ, dana, path, pastOf(joined.tasks));

        assert.deepEqual(
          [movedOf(unlinked.tasks).rows, movedOf(unlinked.tasks).gone.includes(blocker.id)],
          [[], true],
        );
      }),
  );

  it.effect(
    "a workspace's settled page past its sync id answers a task that settled, and the task as gone once it opens again",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const started = yield* startTask(dana, { name: "Teammate invitations" });
        const path = `/api/live/task-page?workspaceId=${started.workspaceId}`;
        const before = yield* askParts(TASK_PAGE_READ, dana, path, "");
        assert.deepEqual(keysOf(before.tasks, "id"), []);

        const db = yield* Database;
        const now = new Date(yield* Clock.currentTimeMillis);

        yield* db
          .update(task)
          .set({ status: TASK_STATUS.DONE, completedAt: now })
          .where(eq(task.id, started.id));

        const settled = yield* askParts(TASK_PAGE_READ, dana, path, pastOf(before.tasks));
        assert.deepEqual(movedOf(settled.tasks).rows, [started.id]);

        yield* db
          .update(task)
          .set({ status: TASK_STATUS.IN_PROGRESS, completedAt: null })
          .where(eq(task.id, started.id));

        const opened = yield* askParts(TASK_PAGE_READ, dana, path, pastOf(settled.tasks));

        assert.deepEqual(
          [movedOf(opened.tasks).rows, movedOf(opened.tasks).gone.includes(started.id)],
          [[], true],
        );
      }),
  );

  it.effect(
    "a person's page past its sync id answers a task of theirs that moved past its window, a task assigned to them, and the task as gone once assigned away",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const db = yield* Database;
        const now = yield* Clock.currentTimeMillis;
        const oldest = yield* startTask(dana, { name: "Oldest" });
        yield* joinWorkspace(oldest.workspaceId, eli);

        yield* db
          .update(task)
          .set({ updatedAt: new Date(now - 60_000) })
          .where(eq(task.id, oldest.id));

        for (const name of ["One", "Two", "Three", "Four", "Five"])
          yield* startTask(dana, { name });

        const page = (personId: string) =>
          `/api/live/person-page?workspaceId=${oldest.workspaceId}&personId=${personId}`;

        const danas = yield* askParts(PERSON_PAGE_READ, dana, page(dana), "");
        const elis = yield* askParts(PERSON_PAGE_READ, dana, page(eli), "");
        assert.equal(keysOf(danas.tasks, "id").includes(oldest.id), false, "past the window");

        yield* db
          .update(task)
          .set({ name: "Oldest, renamed", assigneeId: eli, updatedAt: new Date(now - 60_000) })
          .where(eq(task.id, oldest.id));

        const movedDanas = yield* askParts(PERSON_PAGE_READ, dana, page(dana), pastOf(danas.tasks));
        const movedElis = yield* askParts(PERSON_PAGE_READ, dana, page(eli), pastOf(elis.tasks));

        assert.deepEqual(
          [movedOf(movedDanas.tasks).rows, movedOf(movedElis.tasks).rows],
          [[oldest.id], [oldest.id]],
        );

        yield* db.update(task).set({ assigneeId: dana }).where(eq(task.id, oldest.id));
        const away = yield* askParts(PERSON_PAGE_READ, dana, page(eli), pastOf(movedElis.tasks));
        assert.equal(movedOf(away.tasks).gone.includes(oldest.id), true);
      }),
  );

  it.effect(
    "a person's page past its sync id names no task or agent of a teammate's the reader cannot see as gone when it moves",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const shared = yield* startTask(dana, { name: "Teammate invitations" });
        yield* joinWorkspace(shared.workspaceId, eli);

        const hidden = yield* createTask(eli, {
          name: "Payroll",
          organizationId: shared.workspaceId,
        });

        const agentId = yield* openTaskAgent(eli, shared.workspaceId, hidden.id);
        const db = yield* Database;

        yield* db
          .update(task)
          .set({ githubAccess: GITHUB_ACCESS.TOKEN })
          .where(eq(task.id, hidden.id));

        const path = `/api/live/person-page?workspaceId=${shared.workspaceId}&personId=${eli}`;
        const before = yield* askParts(PERSON_PAGE_READ, dana, path, "");
        yield* db.update(task).set({ name: "Payroll run" }).where(eq(task.id, hidden.id));
        yield* db.update(agentTable).set({ title: "Payroll" }).where(eq(agentTable.id, agentId));
        const moved = yield* askParts(PERSON_PAGE_READ, dana, path, pastOf(before.tasks));

        assert.deepEqual(
          [movedOf(moved.tasks), movedOf(moved.agents)],
          [
            { rows: [], gone: [] },
            { rows: [], gone: [] },
          ],
        );
      }),
  );

  it.effect(
    "a workspace's settled page past its sync id names no ownerless task the reader cannot see as gone when it moves",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const shared = yield* startTask(dana, { name: "Teammate invitations" });
        yield* joinWorkspace(shared.workspaceId, eli);

        const ownerless = yield* createTask(eli, {
          name: "Payroll",
          organizationId: shared.workspaceId,
        });

        const db = yield* Database;

        yield* db
          .update(task)
          .set({ githubAccess: GITHUB_ACCESS.TOKEN, userId: null })
          .where(eq(task.id, ownerless.id));

        const path = `/api/live/task-page?workspaceId=${shared.workspaceId}`;
        const before = yield* askParts(TASK_PAGE_READ, dana, path, "");
        yield* db.update(task).set({ name: "Payroll run" }).where(eq(task.id, ownerless.id));

        const asked = yield* Effect.forkChild(
          askParts(TASK_PAGE_READ, dana, path, pastOf(before.tasks)),
        );

        yield* TestClock.adjust(Duration.seconds(55));
        const moved = yield* Fiber.join(asked);
        assert.deepEqual(movedOf(moved.tasks), { rows: [], gone: [] });
      }),
  );

  it.effect(
    "a reader past its sync id is answered whole, without a teammate's task or its agent, once the teammate restricts the task",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const shared = yield* startTask(dana, { name: "Teammate invitations" });
        yield* joinWorkspace(shared.workspaceId, eli);

        const restricted = yield* createTask(eli, {
          name: "Payroll",
          organizationId: shared.workspaceId,
        });

        const agentId = yield* openTaskAgent(eli, shared.workspaceId, restricted.id);
        const path = `/api/live/person-page?workspaceId=${shared.workspaceId}&personId=${eli}`;
        const list = yield* askTasks(dana, "");
        const page = yield* askParts(PERSON_PAGE_READ, dana, path, "");

        const seen = (
          tasks: SealedLiveQueryWire | undefined,
          agents: SealedLiveQueryWire | undefined,
        ) => [
          tasks?.sync?.past,
          keysOf(tasks, "id").includes(restricted.id),
          keysOf(agents, "id").includes(agentId),
        ];

        assert.deepEqual(
          [seen(list.tasks, list.agents), seen(page.tasks, page.agents)],
          [
            [undefined, true, true],
            [undefined, true, true],
          ],
        );

        const db = yield* Database;

        yield* db
          .update(task)
          .set({ githubAccess: GITHUB_ACCESS.TOKEN })
          .where(eq(task.id, restricted.id));

        const movedList = yield* askTasks(dana, pastOf(list.tasks));
        const movedPage = yield* askParts(PERSON_PAGE_READ, dana, path, pastOf(page.tasks));

        assert.deepEqual(
          [seen(movedList.tasks, movedList.agents), seen(movedPage.tasks, movedPage.agents)],
          [
            [undefined, false, false],
            [undefined, false, false],
          ],
        );
      }),
  );

  it.effect(
    "a person's page past its sync id answers their counts lowered once a task of theirs is deleted",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const kept = yield* startTask(dana, { name: "Teammate invitations" });
        const deleted = yield* startTask(dana, { name: "Billing" });
        const path = `/api/live/person-page?workspaceId=${kept.workspaceId}&personId=${dana}`;

        const createdOf = (part: SealedLiveQueryWire | undefined) =>
          Schema.decodeUnknownSync(PERSON_PAGE_READ.rows.fields.counts)(part?.rows ?? []).map(
            (row) => row.created,
          );

        const before = yield* askParts(PERSON_PAGE_READ, dana, path, "");
        const db = yield* Database;
        yield* db.delete(task).where(eq(task.id, deleted.id));
        const moved = yield* askParts(PERSON_PAGE_READ, dana, path, pastOf(before.counts));
        assert.deepEqual([createdOf(before.counts), createdOf(moved.counts)], [[2], [1]]);
      }),
  );
});

const askMessages = (bearer: string, query: string, sync?: string, page?: string) =>
  Effect.map(
    askHeld(
      bearer,
      `/api/live/messages?${query}`,
      sync,
      undefined,
      page === undefined ? undefined : { page },
    ),
    (body) => Schema.decodeUnknownSync(MESSAGES_READ.answer)(body).queries,
  );

const askMovedMessages = (bearer: string, query: string, sync: string) =>
  Effect.gen(function* () {
    const asked = yield* Effect.forkChild(askMessages(bearer, query, sync));
    yield* TestClock.adjust(Duration.seconds(55));

    return yield* Fiber.join(asked);
  });

const askThreadRows = (bearer: string, sync?: string) =>
  Effect.map(
    askHeld(bearer, "/api/live/manager-thread-rows?", sync),
    (body) => Schema.decodeUnknownSync(MANAGER_THREAD_ROWS_READ.answer)(body).queries,
  );

const askMovedThreadRows = (bearer: string, sync: string) =>
  Effect.gen(function* () {
    const asked = yield* Effect.forkChild(askThreadRows(bearer, sync));
    yield* TestClock.adjust(Duration.seconds(55));

    return yield* Fiber.join(asked);
  });

const askPinRows = (bearer: string, agentId: string, sync?: string) =>
  Effect.map(
    askHeld(bearer, `/api/live/manager-chat-pin-rows?id=${agentId}`, sync),
    (body) => Schema.decodeUnknownSync(MANAGER_CHAT_PIN_ROWS_READ.answer)(body).queries,
  );

const askMovedPinRows = (bearer: string, agentId: string, sync: string) =>
  Effect.gen(function* () {
    const asked = yield* Effect.forkChild(askPinRows(bearer, agentId, sync));
    yield* TestClock.adjust(Duration.seconds(55));

    return yield* Fiber.join(asked);
  });

const pinRowsOf = (part: { readonly rows?: readonly unknown[] }) =>
  Schema.decodeUnknownSync(MANAGER_CHAT_PIN_ROWS_READ.rows.fields.threads)(part.rows ?? []);

const pinInChat = (
  userId: string,
  agentId: string,
  messageId: string,
  pinned: boolean,
  now = new Date("2026-11-24T12:30:00Z"),
) => pinManagerChat(userId, { agentId, messageId, by: MANAGER_CHAT_AUTHOR.PERSON, pinned, now });

const threadRowsOf = (part: { readonly rows?: readonly unknown[] }) =>
  Schema.decodeUnknownSync(MANAGER_THREAD_ROWS_READ.rows.fields.threads)(part.rows ?? []);

const messageRowsOf = (part: { readonly rows?: readonly unknown[] }): readonly MessageRow[] =>
  Schema.decodeUnknownSync(MESSAGES_READ.rows.fields.messages)(part.rows ?? []);

const shownChatIds = (
  rows: readonly { readonly rootId: string; readonly shownIds?: readonly string[] }[],
  messages: { readonly rows?: readonly unknown[] },
) => {
  const chatIds = new Map(messageRowsOf(messages).map((row) => [row.id, row.chatId]));

  return rows.map((row) => {
    assert.ok(row.shownIds !== undefined, "a thread row names its shown replies");

    return [row.rootId, row.shownIds.map((id) => chatIds.get(id))];
  });
};

const chatIdsOf = (part: { readonly rows?: readonly unknown[] }) =>
  messageRowsOf(part)
    .map((row) => row.chatId)
    .toSorted();

const chatRowOf = (part: { readonly rows?: readonly unknown[] }, chatId: string) =>
  messageRowsOf(part).find((row) => row.chatId === chatId) ?? assert.fail(`no row ${chatId}`);

const openChat = (userId: string) =>
  Effect.gen(function* () {
    const workspaceId = yield* openWorkspace(userId);

    const started = yield* createAgent(userId, {
      taskId: null,
      workspaceId,
      idempotencyKey: randomUUID(),
      model: "anthropic/claude-opus-5.5",
      effort: "high",
      repository: null,
      descriptionSnapshot: null,
      prompt: null,
      runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
      kind: AGENT_KIND.MANAGER,
    });

    return { workspaceId, agentId: Option.getOrThrow(started).agent.id };
  });

const sayInChat = (
  userId: string,
  agentId: string,
  text: string,
  inReplyTo: string | null,
  clientKey: string = randomUUID(),
) =>
  Effect.gen(function* () {
    const id = randomUUID().slice(0, 8);

    yield* writeManagerChatMessage(yield* memberDb(userId), {
      agentId,
      id,
      clientKey,
      authorKind: MANAGER_CHAT_AUTHOR.PERSON,
      authorUserId: userId,
      authorName: "Test User",
      text,
      attachments: [],
      inReplyTo,
      broadcast: false,
      turnId: null,
      lineId: null,
      now: new Date("2026-11-24T12:00:00Z"),
    });

    return id;
  });

const askInChat = (userId: string, agentId: string) =>
  Effect.gen(function* () {
    const chatId = randomUUID().slice(0, 8);

    yield* writeManagerChatMessage(yield* memberDb(userId), {
      agentId,
      id: chatId,
      clientKey: randomUUID(),
      authorKind: MANAGER_CHAT_AUTHOR.AGENT,
      authorUserId: null,
      authorName: "Chief of Staff",
      text: "Here's the icon for sign-off.",
      attachments: [],
      inReplyTo: null,
      broadcast: false,
      turnId: null,
      lineId: null,
      now: new Date("2026-11-24T12:00:00Z"),
    });

    const posted = yield* postInboxThread(
      { userId, taskId: null, agentId },
      {
        key: chatId,
        title: "App icon: sign off?",
        body: "Here's the icon for sign-off.",
        ask: {
          type: INBOX_ASK.DECIDE,
          options: [{ label: "Approve the icon" }, { label: "Request changes" }],
        },
        onChatRow: true,
      },
    );

    return { chatId, item: Result.getOrThrow(posted) };
  });

const askRowsOf = (part: { readonly rows?: readonly unknown[] } | undefined) =>
  messageRowsOf(part ?? {}).filter((row) => row.ask !== null);

it.layer(getTestDB())("the messages read", (it) => {
  it.effect(
    "a member's typed answer on a chat ask says it settles the ask, so a thread preview can leave it out, while a plain reply does not",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const { agentId } = yield* openChat(dana);
        const { chatId, item } = yield* askInChat(dana, agentId);
        const plain = yield* sayInChat(dana, agentId, "Looks good", chatId);
        const typed = yield* sayInChat(dana, agentId, "Approve it.", chatId);
        const db = yield* Database;

        const [answer] = yield* db
          .select({ clientKey: inboxMessage.clientKey })
          .from(inboxMessage)
          .where(and(eq(inboxMessage.agentId, agentId), eq(inboxMessage.chatId, typed)));

        yield* db
          .update(inboxItem)
          .set({ answerKey: answer?.clientKey ?? "" })
          .where(eq(inboxItem.id, item.id));
        yield* db
          .update(inboxMessage)
          .set({ itemId: item.id })
          .where(and(eq(inboxMessage.agentId, agentId), eq(inboxMessage.chatId, typed)));

        const thread = yield* askMessages(
          dana,
          `kind=${THREAD_KEY.CHAT}&id=${agentId}&root=${chatId}`,
          "",
        );

        assert.deepEqual(
          [
            chatRowOf(thread.messages, plain).settlesAsk,
            chatRowOf(thread.messages, typed).settlesAsk,
          ],
          [false, true],
        );
      }),
  );

  it.effect(
    "a Manager's chat carries the asks it raised, each with its item's standing on the ask's row, and a resolve moves that row to its reader live",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const { agentId } = yield* openChat(dana);
        const { chatId, item } = yield* askInChat(dana, agentId);
        const query = `kind=${THREAD_KEY.CHAT}&id=${agentId}&root=${chatId}`;

        const whole = yield* askMessages(dana, query, "");
        const [asked] = askRowsOf(whole.asks);
        assert.deepEqual(
          [
            asked?.itemId,
            asked?.item?.agentId,
            asked?.item?.waitsOn?.userId,
            asked?.item?.title,
            asked?.item?.status,
            asked?.item?.closedBy,
          ],
          [item.id, agentId, dana, "App icon: sign off?", INBOX_STATUS.OPEN, null],
        );
        const past = whole.asks?.sync?.next;
        assert.ok(past !== undefined);

        const closed = yield* closeInboxItemAsMember(
          yield* memberDb(dana),
          item.id,
          item.revision,
          randomUUID(),
        );

        assert.ok(Option.isSome(closed));

        const moved = yield* askMovedMessages(dana, query, past);
        const [resolved] = askRowsOf(moved.asks);
        assert.deepEqual(
          [resolved?.id, resolved?.item?.status, resolved?.item?.closedBy?.userId],
          [asked?.id, INBOX_STATUS.CLOSED, dana],
        );
      }),
  );

  it.effect(
    "a Manager's chat reader is answered an ask it raised again when a member reacts to the ask by its own id",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const { agentId } = yield* openChat(dana);
        const { chatId } = yield* askInChat(dana, agentId);
        const query = `kind=${THREAD_KEY.CHAT}&id=${agentId}&root=${chatId}`;

        const whole = yield* askMessages(dana, query, "");
        const [asked] = askRowsOf(whole.asks);
        assert.ok(asked !== undefined);
        const past = whole.asks?.sync?.next;
        assert.ok(past !== undefined);

        yield* reactMessage(dana, {
          agentId,
          messageId: asked.id,
          by: MANAGER_CHAT_AUTHOR.PERSON,
          kind: MANAGER_CHAT_REACTION.THUMBS_UP,
          emoji: "👍",
          reacted: true,
          now: new Date("2026-11-24T12:01:00Z"),
        });

        const moved = yield* askMovedMessages(dana, query, past);
        assert.deepEqual(
          askRowsOf(moved.asks).map((row) => [row.id, row.reactionKinds]),
          [[asked.id, [MANAGER_CHAT_REACTION.THUMBS_UP]]],
        );
      }),
  );

  it.effect(
    "a replaced ask hands its item's standing to the ask that replaced it, the asks bring their files, and the item's own thread carries no standing",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const { agentId } = yield* openChat(dana);
        const { chatId, item } = yield* askInChat(dana, agentId);

        const [first] = askRowsOf(
          (yield* askMessages(dana, `kind=${THREAD_KEY.ITEM}&id=${item.id}`, "")).messages,
        );

        assert.ok(first !== undefined);

        const replaced = yield* postInboxThread(
          { userId: dana, taskId: null, agentId },
          {
            key: chatId,
            title: "App icon: the round one?",
            body: "Here's a rounder icon.",
            ask: {
              type: INBOX_ASK.DECIDE,
              options: [{ label: "Approve the icon" }, { label: "Request changes" }],
            },
          },
        );

        assert.equal(Result.getOrThrow(replaced).id, item.id);

        const db = yield* Database;

        const [file] = yield* db
          .insert(attachment)
          .values({
            inboxItemId: item.id,
            inboxMessageId: first.id,
            kind: INBOX_ATTACHMENT_KIND.MESSAGE,
            name: "icon.png",
            position: 0,
            contentType: "image/png",
            blobKey: "attachments/live-procedures-test",
            byteCount: 3,
            createdAt: new Date(),
          })
          .returning({ id: attachment.id });

        const chat = yield* askMessages(
          dana,
          `kind=${THREAD_KEY.CHAT}&id=${agentId}&root=${chatId}`,
          "",
        );

        const standings = askRowsOf(chat.asks).map((row) => [row.id === first.id, row.item?.title]);
        assert.deepEqual(standings.toSorted(), [
          [false, "App icon: the round one?"],
          [true, undefined],
        ]);
        assert.deepEqual(
          Schema.decodeUnknownSync(MESSAGES_READ.rows.fields.files)(chat.files.rows ?? []).map(
            (row) => row.attachmentId,
          ),
          [file?.id],
        );

        const thread = yield* askMessages(dana, `kind=${THREAD_KEY.ITEM}&id=${item.id}`, "");
        assert.deepEqual(
          messageRowsOf(thread.messages).filter((row) => row.item != null),
          [],
        );
      }),
  );

  it.effect(
    "a member's Manager threads land as rows carrying the reader's own marks, with their messages as message rows, and none to an outsider",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const outsider = yield* openUser;
        const { workspaceId, agentId } = yield* openChat(dana);
        yield* joinWorkspace(workspaceId, eli);
        const root = yield* sayInChat(dana, agentId, "Cut the release?", null);
        const reply = yield* sayInChat(eli, agentId, "Tonight", root);

        yield* markThreadUnread(
          eli,
          { agentId, kind: THREAD_KIND.MANAGER_CHAT, threadId: root },
          new Date("2026-11-24T11:00:00Z"),
        );

        const marked = (reader: string) =>
          Effect.map(askThreadRows(reader), (answer) =>
            threadRowsOf(answer.threads).map((row) => [row.rootId, row.markedUnread]),
          );

        assert.deepEqual(yield* marked(dana), [[root, false]]);
        assert.deepEqual(yield* marked(eli), [[root, true]]);
        assert.deepEqual(
          chatIdsOf((yield* askThreadRows(dana)).messages),
          [root, reply].toSorted(),
        );
        assert.deepEqual(yield* marked(outsider), []);
      }),
  );

  it.effect("a reply or a mark moves only its own thread's row", () =>
    Effect.gen(function* () {
      const dana = yield* openUser;
      const { agentId } = yield* openChat(dana);
      const first = yield* sayInChat(dana, agentId, "Cut the release?", null);
      const tonight = yield* sayInChat(dana, agentId, "Tonight", first);
      const second = yield* sayInChat(dana, agentId, "Rename the app?", null);
      yield* sayInChat(dana, agentId, "Later", second);

      const past = (yield* askThreadRows(dana, "")).threads.sync?.next;
      assert.ok(past !== undefined);

      const reply = yield* sayInChat(dana, agentId, "After the last fix", first);
      const replied = yield* askMovedThreadRows(dana, past);

      assert.deepEqual(
        [
          threadRowsOf(replied.threads).map((row) => [row.rootId, row.replyCount]),
          chatIdsOf(replied.messages),
        ],
        [[[first, 2]], [first, tonight, reply].toSorted()],
      );
      assert.deepEqual(shownChatIds(threadRowsOf(replied.threads), replied.messages), [
        [first, [tonight, reply]],
      ]);

      const next = replied.threads.sync?.next;
      assert.ok(next !== undefined);

      yield* markThreadUnread(
        dana,
        { agentId, kind: THREAD_KIND.MANAGER_CHAT, threadId: second },
        new Date("2026-11-24T11:00:00Z"),
      );

      const marked = yield* askMovedThreadRows(dana, next);

      assert.deepEqual(
        [
          threadRowsOf(marked.threads).map((row) => [row.rootId, row.markedUnread]),
          chatIdsOf(marked.messages),
        ],
        [[[second, true]], []],
      );
    }),
  );

  it.effect(
    "a thread in another member's Chief of Staff reaches a teammate in no row, no gone, and no wake",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const { workspaceId, agentId } = yield* openChat(dana);
        yield* joinWorkspace(workspaceId, eli);
        const elis = yield* openChiefOfStaff(eli, workspaceId);
        const root = yield* sayInChat(dana, agentId, "Cut the release?", null);
        yield* sayInChat(dana, agentId, "Tonight", root);

        const past = (yield* askThreadRows(dana, "")).threads.sync?.next;
        assert.ok(past !== undefined);

        const privateRoot = yield* sayInChat(eli, elis.id, "My review notes", null);
        const privateReply = yield* sayInChat(eli, elis.id, "Draft one", privateRoot);
        const db = yield* Database;

        const privateIds = yield* db
          .select({ id: inboxMessage.id })
          .from(inboxMessage)
          .where(eq(inboxMessage.agentId, elis.id));

        const moved = yield* askMovedThreadRows(dana, past);
        const named = JSON.stringify(moved);

        assert.deepEqual(
          [
            [privateRoot, privateReply, ...privateIds.map((row) => row.id)].filter((id) =>
              named.includes(id),
            ),
            Object.values(moved).map((part) => [part.rows?.length ?? 0, part.gone, part.txids]),
          ],
          [[], Object.values(moved).map(() => [0, undefined, undefined])],
        );
      }),
  );

  it.effect(
    "a Manager's pinned threads land as rows with the reader's marks and their pinned replies, and a reply moves only its thread",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const { agentId } = yield* openChat(dana);
        const first = yield* sayInChat(dana, agentId, "Cut the release?", null);
        const pinnedReply = yield* sayInChat(dana, agentId, "Tonight", first);

        const latest: string[] = [];

        for (const text of ["One", "Two", "Three"])
          latest.push(yield* sayInChat(dana, agentId, text, first));
        const second = yield* sayInChat(dana, agentId, "Rename the app?", null);
        yield* sayInChat(dana, agentId, "Unpinned thread", null);
        yield* pinInChat(dana, agentId, pinnedReply, true);
        yield* pinInChat(dana, agentId, second, true);

        yield* markThreadUnread(
          dana,
          { agentId, kind: THREAD_KIND.MANAGER_CHAT, threadId: first },
          new Date("2026-11-24T11:00:00Z"),
        );

        const whole = yield* askPinRows(dana, agentId, "");

        assert.deepEqual(
          pinRowsOf(whole.threads)
            .map((row) => [row.rootId, row.markedUnread])
            .toSorted(),
          [
            [first, true],
            [second, false],
          ].toSorted(),
        );
        assert.ok(chatIdsOf(whole.messages).includes(pinnedReply));
        assert.deepEqual(
          shownChatIds(pinRowsOf(whole.threads), whole.messages).toSorted(),
          [
            [first, [pinnedReply, ...latest]],
            [second, []],
          ].toSorted(),
        );

        const past = whole.threads.sync?.next;
        assert.ok(past !== undefined);
        const reply = yield* sayInChat(dana, agentId, "After the last fix", second);
        const replied = yield* askMovedPinRows(dana, agentId, past);

        assert.deepEqual(
          [
            pinRowsOf(replied.threads).map((row) => [row.rootId, row.replyCount]),
            chatIdsOf(replied.messages),
          ],
          [[[second, 1]], [second, reply].toSorted()],
        );
      }),
  );

  it.effect(
    "a teammate following a Manager's pinned threads keeps a thread without the old reply whose pin is removed, and loses it live when its last pin is",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const { workspaceId, agentId } = yield* openChat(dana);
        yield* joinWorkspace(workspaceId, eli);
        const first = yield* sayInChat(dana, agentId, "Cut the release?", null);
        const tonight = yield* sayInChat(dana, agentId, "Tonight", first);

        const latest: string[] = [];

        for (const text of ["One", "Two", "Three"])
          latest.push(yield* sayInChat(dana, agentId, text, first));
        const second = yield* sayInChat(dana, agentId, "Rename the app?", null);

        for (const pinned of [first, tonight, second])
          yield* pinInChat(dana, agentId, pinned, true);
        const past = (yield* askPinRows(eli, agentId, "")).threads.sync?.next;
        assert.ok(past !== undefined);

        yield* pinInChat(dana, agentId, tonight, false);
        const onePinLeft = yield* askMovedPinRows(eli, agentId, past);

        assert.deepEqual(
          [
            pinRowsOf(onePinLeft.threads)
              .map((row) => row.rootId)
              .toSorted(),
            chatIdsOf(onePinLeft.messages).includes(tonight),
          ],
          [[first, second].toSorted(), false],
        );

        const next = onePinLeft.threads.sync?.next;
        assert.ok(next !== undefined);
        yield* pinInChat(dana, agentId, second, false);
        const lastPinGone = yield* askMovedPinRows(eli, agentId, next);

        assert.deepEqual(
          [lastPinGone.threads.sync?.past, pinRowsOf(lastPinGone.threads).map((row) => row.rootId)],
          [undefined, [first]],
        );
      }),
  );

  it.effect(
    "a thread whose only pinned reply is rewound leaves a teammate's pinned threads live",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const { workspaceId, agentId } = yield* openChat(dana);
        yield* joinWorkspace(workspaceId, eli);
        const first = yield* sayInChat(dana, agentId, "Cut the release?", null);
        const second = yield* sayInChat(dana, agentId, "Rename the app?", null);
        const rewoundKey = randomUUID();
        const pinned = yield* sayInChat(dana, agentId, "Tonight", first, rewoundKey);
        yield* pinInChat(dana, agentId, pinned, true);
        yield* pinInChat(dana, agentId, second, true);

        const past = (yield* askPinRows(eli, agentId, "")).threads.sync?.next;
        assert.ok(past !== undefined);

        yield* deleteDroppedManagerChat(yield* memberDb(dana), agentId, {
          turnIds: [],
          lineIds: [],
          lineKeys: [rewoundKey],
        });

        const rewound = yield* askMovedPinRows(eli, agentId, past);

        assert.deepEqual(
          [rewound.threads.sync?.past, pinRowsOf(rewound.threads).map((row) => row.rootId)],
          [undefined, [second]],
        );
      }),
  );

  it.effect(
    "at the 200 shown, a new pin reaches a teammate as its thread alone, while a removed pin answers the page whole",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const { workspaceId, agentId } = yield* openChat(dana);
        yield* joinWorkspace(workspaceId, eli);
        const pinnedAt = (minute: number) => new Date(Date.UTC(2026, 10, 24, 0, minute));
        const oldest = yield* sayInChat(dana, agentId, "Thread 0", null);
        const db = yield* Database;

        const [written] = yield* db
          .select()
          .from(inboxMessage)
          .where(and(eq(inboxMessage.agentId, agentId), eq(inboxMessage.chatId, oldest)));

        assert.ok(written !== undefined);
        const { seq: _seq, ...template } = written;

        const roots = [
          oldest,
          ...Array.from({ length: MANAGER_CHAT_PINS_SHOWN - 1 }, () => randomUUID().slice(0, 8)),
        ];

        const twicePinned = "twice-pinned";

        yield* db.insert(inboxMessage).values([
          ...roots.slice(1).map((chatId) => ({
            ...template,
            id: randomUUID(),
            chatId,
            clientKey: randomUUID(),
          })),
          {
            ...template,
            id: randomUUID(),
            chatId: twicePinned,
            threadRoot: roots.at(-1) ?? null,
            clientKey: randomUUID(),
          },
        ]);

        yield* db.insert(managerChatPin).values(
          [...roots, twicePinned].map((messageId, at) => ({
            agentId,
            messageId,
            pinnedByKind: MANAGER_CHAT_AUTHOR.PERSON,
            pinnedByUserId: dana,
            pinnedAt: pinnedAt(at),
          })),
        );

        yield* (yield* SqlClient.SqlClient).unsafe("analyze");
        const past = (yield* askPinRows(eli, agentId, "")).threads.sync?.next;
        assert.ok(past !== undefined);
        const newest = yield* sayInChat(dana, agentId, "One more", null);
        yield* pinInChat(dana, agentId, newest, true, pinnedAt(MANAGER_CHAT_PINS_SHOWN + 1));
        const pinned = yield* askMovedPinRows(eli, agentId, past);

        assert.deepEqual(
          [pinned.threads.sync?.past, pinRowsOf(pinned.threads).map((row) => row.rootId)],
          [past, [newest]],
        );

        const next = pinned.threads.sync?.next;
        assert.ok(next !== undefined);
        yield* pinInChat(dana, agentId, twicePinned, false);
        const removed = yield* askMovedPinRows(eli, agentId, next);
        const held = new Set(pinRowsOf(removed.threads).map((row) => row.rootId));

        assert.deepEqual(
          [removed.threads.sync?.past, held.size, held.has(newest), held.has(oldest)],
          [undefined, MANAGER_CHAT_PINS_SHOWN, true, false],
        );
      }),
  );

  it.effect("a pinner's rename reaches a teammate following the Manager's pinned threads", () =>
    Effect.gen(function* () {
      const dana = yield* openUser;
      const eli = yield* openUser;
      const { workspaceId, agentId } = yield* openChat(dana);
      yield* joinWorkspace(workspaceId, eli);
      const root = yield* sayInChat(dana, agentId, "Cut the release?", null);
      yield* pinInChat(eli, agentId, root, true);
      const past = (yield* askPinRows(dana, agentId, "")).threads.sync?.next;
      assert.ok(past !== undefined);

      const db = yield* Database;
      yield* db.update(user).set({ name: "Eli Renamed" }).where(eq(user.id, eli));
      const renamed = yield* askMovedPinRows(dana, agentId, past);

      assert.equal(chatRowOf(renamed.messages, root).pinnedByName, "Eli Renamed");
    }),
  );

  it.effect(
    "a teammate's private Chief of Staff's pinned threads are not found for another member",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const { workspaceId } = yield* openChat(dana);
        yield* joinWorkspace(workspaceId, eli);
        const elis = yield* openChiefOfStaff(eli, workspaceId);
        const root = yield* sayInChat(eli, elis.id, "My review notes", null);
        yield* pinInChat(eli, elis.id, root, true);

        const ask = (bearer: string) =>
          askTask({ bearer, taskId: elis.id, path: "/api/live/manager-chat-pin-rows" });

        assert.equal((yield* ask(eli)).status, HOSTED_HTTP_STATUS.OK);
        assert.deepEqual(yield* ask(dana), {
          status: HOSTED_HTTP_STATUS.NOT_FOUND,
          body: { error: HOSTED_API_ERROR.NOT_FOUND },
        });
      }),
  );

  it.effect(
    "a resolve of a replacement ask that has aged out of its item's window still moves its standing in the chat that raised it",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const { agentId } = yield* openChat(dana);
        const { chatId, item } = yield* askInChat(dana, agentId);

        yield* postInboxThread(
          { userId: dana, taskId: null, agentId },
          {
            key: chatId,
            title: "App icon: the round one?",
            body: "Here's a rounder icon.",
            ask: {
              type: INBOX_ASK.DECIDE,
              options: [{ label: "Approve the icon" }, { label: "Request changes" }],
            },
          },
        );

        for (let at = 0; at < INBOX_BOUNDS.MAX_MESSAGES_READ; at += 1) {
          yield* postInboxMessage(yield* memberDb(dana), item.id, {
            text: `Note ${at}`,
            clientKey: randomUUID(),
          });
        }

        const db = yield* Database;

        yield* db
          .update(inboxMessage)
          .set({ createdAt: sql`${inboxMessage.createdAt} + interval '1 hour'` })
          .where(and(eq(inboxMessage.itemId, item.id), sql`${inboxMessage.ask} is null`));

        const [held] = yield* db
          .select({ revision: inboxItem.revision })
          .from(inboxItem)
          .where(eq(inboxItem.id, item.id));

        assert.ok(held !== undefined);
        assert.ok(
          Option.isSome(
            yield* closeInboxItemAsMember(
              yield* memberDb(dana),
              item.id,
              held.revision,
              randomUUID(),
            ),
          ),
        );

        const chat = yield* askMessages(
          dana,
          `kind=${THREAD_KEY.CHAT}&id=${agentId}&root=${chatId}`,
          "",
        );

        assert.deepEqual(
          askRowsOf(chat.asks).flatMap((row) =>
            row.item == null ? [] : [[row.item.title, row.item.status]],
          ),
          [["App icon: the round one?", INBOX_STATUS.CLOSED]],
        );
      }),
  );

  it.effect("a thread whose last reply is deleted is answered gone, its reply's row with it", () =>
    Effect.gen(function* () {
      const dana = yield* openUser;
      const { agentId } = yield* openChat(dana);
      const root = yield* sayInChat(dana, agentId, "Cut the release?", null);
      const reply = yield* sayInChat(dana, agentId, "Tonight", root);

      const whole = yield* askThreadRows(dana, "");
      const past = whole.threads.sync?.next;
      assert.ok(past !== undefined);
      const rootMessageIds = threadRowsOf(whole.threads).map((row) => row.rootMessageId);
      const replyMessageId = messageRowsOf(whole.messages).find((row) => row.chatId === reply)?.id;
      assert.ok(replyMessageId !== undefined);

      const db = yield* Database;
      yield* db
        .delete(inboxMessage)
        .where(and(eq(inboxMessage.agentId, agentId), eq(inboxMessage.chatId, reply)));

      const moved = yield* askMovedThreadRows(dana, past);

      assert.deepEqual(
        [threadRowsOf(moved.threads), moved.threads.gone?.toSorted(), moved.messages.gone],
        [[], [...rootMessageIds, replyMessageId].toSorted(), [replyMessageId]],
      );
    }),
  );

  it.effect(
    "a Manager's chat carries none of another Manager's asks under the same message id",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const danas = yield* openChat(dana);
        const elis = yield* openChat(eli);
        const { chatId } = yield* askInChat(eli, elis.agentId);

        yield* writeManagerChatMessage(yield* memberDb(dana), {
          agentId: danas.agentId,
          id: chatId,
          clientKey: randomUUID(),
          authorKind: MANAGER_CHAT_AUTHOR.AGENT,
          authorUserId: null,
          authorName: "Chief of Staff",
          text: "Morning.",
          attachments: [],
          inReplyTo: null,
          broadcast: false,
          turnId: null,
          lineId: null,
          now: new Date("2026-11-24T12:00:00Z"),
        });

        const chat = yield* askMessages(dana, `kind=${THREAD_KEY.CHAT}&id=${danas.agentId}`, "");
        assert.deepEqual(chatIdsOf(chat.messages), [chatId]);
        assert.deepEqual(chat.asks?.rows ?? [], []);
      }),
  );

  it.effect(
    "a member of another workspace is refused a Manager's chat, its pins, and an Inbox item, and is answered none of their words",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        yield* openWorkspace(eli);
        const { agentId } = yield* openChat(dana);
        yield* sayInChat(dana, agentId, "Ship the invite table?", null);
        const itemId = yield* openItem(dana);

        const asked = [
          `kind=${THREAD_KEY.CHAT}&id=${agentId}`,
          `kind=${THREAD_KEY.PINNED}&id=${agentId}`,
          `kind=${THREAD_KEY.ITEM}&id=${itemId}`,
        ];

        for (const query of asked) {
          const own = yield* ask({ bearer: dana, path: `/api/live/messages?${query}` });
          assert.equal(own.status, HOSTED_HTTP_STATUS.OK, query);

          const outsider = yield* ask({ bearer: eli, path: `/api/live/messages?${query}` });
          assert.deepEqual(outsider, {
            status: HOSTED_HTTP_STATUS.NOT_FOUND,
            body: { error: HOSTED_API_ERROR.NOT_FOUND },
          });
        }

        const chat = yield* askMessages(dana, `kind=${THREAD_KEY.CHAT}&id=${agentId}`, "");
        assert.equal(chat.messages.rows?.length, 1);
        const item = yield* askMessages(dana, `kind=${THREAD_KEY.ITEM}&id=${itemId}`, "");
        assert.ok((item.messages.rows ?? []).length > 0);
      }),
  );

  it.effect(
    "a Manager's pinned read answers each pinned thread's root, pinned replies and latest replies, then past its sync id a newly pinned reply's whole thread, a new reply, and an unpin",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const { agentId } = yield* openChat(dana);
        const query = `kind=${THREAD_KEY.PINNED}&id=${agentId}`;
        const root = yield* sayInChat(dana, agentId, "Ship the invite table?", null);
        const replies: string[] = [];

        for (const text of ["One", "Two", "Three", "Four", "Five"])
          replies.push(yield* sayInChat(dana, agentId, text, root));

        const [early = "", passed = "", ...latest] = replies;
        const other = yield* sayInChat(dana, agentId, "And the billing page?", null);
        const answer = yield* sayInChat(dana, agentId, "Next week.", other);
        yield* pinInChat(dana, agentId, early, true);

        const whole = yield* askMessages(dana, query, "");
        assert.deepEqual(chatIdsOf(whole.messages), [root, early, ...latest].toSorted());
        assert.ok(!chatIdsOf(whole.messages).includes(passed));

        yield* pinInChat(dana, agentId, answer, true);

        const pinned = yield* askMovedMessages(
          dana,
          query,
          whole.messages.sync?.next ?? assert.fail("no sync id"),
        );

        assert.deepEqual(chatIdsOf(pinned.messages), [other, answer].toSorted());
        assert.notEqual(chatRowOf(pinned.messages, answer).pinnedAt, null);

        const later = yield* sayInChat(dana, agentId, "Moved to Monday.", other);
        yield* pinInChat(dana, agentId, early, false);

        const moved = yield* askMovedMessages(
          dana,
          query,
          pinned.messages.sync?.next ?? assert.fail("no sync id"),
        );

        assert.equal(chatRowOf(moved.messages, later).threadRoot, other);
        assert.equal(chatRowOf(moved.messages, early).pinnedAt, null);
      }),
  );

  it.effect(
    "a thread's reader past its sync id is answered a new reply and its root with the reply counted and a reaction on it, and a deleted reply gone",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const { agentId } = yield* openChat(dana);
        const root = yield* sayInChat(dana, agentId, "Ship the invite table?", null);
        const query = `kind=${THREAD_KEY.CHAT}&id=${agentId}&root=${root}`;

        const whole = yield* askMessages(dana, query, "");
        assert.deepEqual(chatIdsOf(whole.messages), [root]);
        assert.equal(chatRowOf(whole.messages, root).thread, null);
        const past = whole.messages.sync?.next;
        assert.ok(past !== undefined);

        const reply = yield* sayInChat(dana, agentId, "Yes, behind the flag.", root);

        yield* reactManagerChat(dana, {
          agentId,
          messageId: root,
          by: MANAGER_CHAT_AUTHOR.PERSON,
          kind: MANAGER_CHAT_REACTION.THUMBS_UP,
          emoji: "👍",
          reacted: true,
          now: new Date("2026-11-24T12:01:00Z"),
        });

        const moved = yield* askMovedMessages(dana, query, past);
        assert.equal(moved.messages.sync?.past, past);
        assert.deepEqual(chatIdsOf(moved.messages), [root, reply].toSorted());
        const answeredRoot = chatRowOf(moved.messages, root);
        assert.equal(answeredRoot.thread?.count, 1);
        assert.deepEqual(answeredRoot.reactionKinds, [MANAGER_CHAT_REACTION.THUMBS_UP]);
        assert.equal(chatRowOf(moved.messages, reply).threadRoot, root);

        const replyId = chatRowOf(moved.messages, reply).id;
        const next = moved.messages.sync?.next;
        assert.ok(next !== undefined);
        const db = yield* Database;
        yield* db.delete(inboxMessage).where(eq(inboxMessage.id, replyId));

        const deleted = yield* askMovedMessages(dana, query, next);
        assert.deepEqual(deleted.messages.gone, [replyId]);
        assert.equal(chatRowOf(deleted.messages, root).thread, null);
      }),
  );

  it.effect(
    "an Inbox item's reader is answered a reply on it, and nothing and none gone for a reply on another item of the same agent",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const started = yield* startTask(dana, { name: "Teammate invitations" });
        const agentId = yield* openTaskAgent(dana, started.workspaceId, started.id);

        const [shown, other] = yield* Effect.forEach(["review", "expiry"], (key) =>
          Effect.map(
            postInboxThread(
              { userId: dana, taskId: started.id, agentId },
              { key, title: `Thread ${key}`, body: "It is up." },
            ),
            (posted) => Result.getOrThrow(posted).id,
          ),
        );

        assert.ok(shown !== undefined && other !== undefined);
        const query = `kind=${THREAD_KEY.ITEM}&id=${shown}`;
        const whole = yield* askMessages(dana, query, "");
        const past = whole.messages.sync?.next;
        assert.ok(past !== undefined);

        yield* postInboxMessage(yield* memberDb(dana), other, {
          text: "Elsewhere",
          clientKey: randomUUID(),
        });
        const quiet = yield* askMovedMessages(dana, query, past);
        assert.deepEqual(idsOf(quiet.messages), []);
        assert.equal(quiet.messages.gone, undefined);

        yield* postInboxMessage(yield* memberDb(dana), shown, {
          text: "Looks right",
          clientKey: randomUUID(),
        });
        const moved = yield* askMovedMessages(dana, query, past);
        assert.deepEqual(textsOf(moved.messages), ["Looks right"]);
        assert.equal(moved.messages.gone, undefined);
      }),
  );

  it.effect(
    "a coding agent's Inbox thread carries a reaction and a pin given by its message's own id, and its reader is answered them live",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const started = yield* startTask(dana, { name: "Queue split" });
        const coder = yield* openTaskAgent(dana, started.workspaceId, started.id);

        const item = Result.getOrThrow(
          yield* postInboxThread(
            { userId: dana, taskId: started.id, agentId: coder },
            { key: "queue", title: "Which queue?", body: "Fast or slow?" },
          ),
        );

        const query = `kind=${THREAD_KEY.ITEM}&id=${item.id}`;
        const whole = yield* askMessages(dana, query, "");
        const [asked] = messageRowsOf(whole.messages);
        assert.ok(asked !== undefined);
        assert.deepEqual([asked.chatId, asked.reactionKinds], [null, []]);
        const past = whole.messages.sync?.next;
        assert.ok(past !== undefined);

        yield* reactMessage(dana, {
          agentId: coder,
          messageId: asked.id,
          by: MANAGER_CHAT_AUTHOR.PERSON,
          kind: MANAGER_CHAT_REACTION.THUMBS_UP,
          emoji: "👍",
          reacted: true,
          now: new Date("2026-11-24T12:01:00Z"),
        });
        yield* pinMessage(dana, {
          agentId: coder,
          messageId: asked.id,
          by: MANAGER_CHAT_AUTHOR.PERSON,
          pinned: true,
          now: new Date("2026-11-24T12:02:00Z"),
        });

        const moved = yield* askMovedMessages(dana, query, past);
        const [marked] = messageRowsOf(moved.messages);
        assert.deepEqual(
          [marked?.id, marked?.reactionKinds, marked?.reactionsReacted, marked?.pinnedById],
          [asked.id, [MANAGER_CHAT_REACTION.THUMBS_UP], [true], dana],
        );
      }),
  );

  it.effect(
    "a pin given to an Inbox reply by its own id stands among its Manager's pins once the reply joins the chat",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const { agentId } = yield* openChat(dana);

        const item = Result.getOrThrow(
          yield* postInboxThread(
            { userId: dana, taskId: null, agentId },
            { key: "rollout", title: "Roll it out?", body: "It is behind the flag." },
          ),
        );

        const replyId = randomUUID();
        yield* postInboxMessage(yield* memberDb(dana), item.id, {
          text: "Ship it",
          clientKey: randomUUID(),
          id: replyId,
        });
        yield* pinMessage(dana, {
          agentId,
          messageId: replyId,
          by: MANAGER_CHAT_AUTHOR.PERSON,
          pinned: true,
          now: new Date("2026-11-24T12:01:00Z"),
        });

        const chatId = randomUUID().slice(0, 8);
        yield* writeManagerChatMessage(yield* memberDb(dana), {
          agentId,
          id: chatId,
          clientKey: randomUUID(),
          authorKind: MANAGER_CHAT_AUTHOR.PERSON,
          authorUserId: dana,
          authorName: "Test User",
          text: "Ship it",
          attachments: [],
          inReplyTo: null,
          inboxMessageId: replyId,
          broadcast: false,
          turnId: null,
          lineId: null,
          now: new Date("2026-11-24T12:02:00Z"),
        });

        const pinned = yield* askPinRows(dana, agentId, "");
        assert.deepEqual(
          pinRowsOf(pinned.threads).map((row) => row.rootId),
          [chatId],
        );
      }),
  );

  it.effect(
    "an Inbox item's reader is answered a reaction on its reply that stands in its Manager's chat",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const { agentId } = yield* openChat(dana);

        const item = Result.getOrThrow(
          yield* postInboxThread(
            { userId: dana, taskId: null, agentId },
            { key: "rollout", title: "Roll it out?", body: "It is behind the flag." },
          ),
        );

        const replyId = randomUUID();
        yield* postInboxMessage(yield* memberDb(dana), item.id, {
          text: "Ship it",
          clientKey: randomUUID(),
          id: replyId,
        });

        const chatId = randomUUID().slice(0, 8);
        yield* writeManagerChatMessage(yield* memberDb(dana), {
          agentId,
          id: chatId,
          clientKey: randomUUID(),
          authorKind: MANAGER_CHAT_AUTHOR.PERSON,
          authorUserId: dana,
          authorName: "Test User",
          text: "Ship it",
          attachments: [],
          inReplyTo: null,
          inboxMessageId: replyId,
          broadcast: false,
          turnId: null,
          lineId: null,
          now: new Date("2026-11-24T12:00:00Z"),
        });

        const query = `kind=${THREAD_KEY.ITEM}&id=${item.id}`;
        const whole = yield* askMessages(dana, query, "");
        assert.deepEqual(chatRowOf(whole.messages, chatId).reactionKinds, []);
        const past = whole.messages.sync?.next;
        assert.ok(past !== undefined);

        yield* reactManagerChat(dana, {
          agentId,
          messageId: chatId,
          by: MANAGER_CHAT_AUTHOR.PERSON,
          kind: MANAGER_CHAT_REACTION.THUMBS_UP,
          emoji: "👍",
          reacted: true,
          now: new Date("2026-11-24T12:01:00Z"),
        });

        const moved = yield* askMovedMessages(dana, query, past);
        assert.deepEqual(chatRowOf(moved.messages, chatId).reactionKinds, [
          MANAGER_CHAT_REACTION.THUMBS_UP,
        ]);
      }),
  );

  it.effect(
    "a chat's reader is answered a root again when a Slack thread claims it, and when the Manager that reacted to it is renamed",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const { workspaceId, agentId } = yield* openChat(dana);
        const root = yield* sayInChat(dana, agentId, "Cut the release?", null);

        yield* reactManagerChat(dana, {
          agentId,
          messageId: root,
          by: MANAGER_CHAT_AUTHOR.AGENT,
          kind: MANAGER_CHAT_REACTION.THUMBS_UP,
          emoji: "👍",
          reacted: true,
          now: new Date("2026-11-24T12:01:00Z"),
        });

        const slackThread = { organizationId: workspaceId, channelId: "C0001", threadTs: "1.1" };
        yield* linkSlackInstallation({
          organizationId: workspaceId,
          teamId: "T0001",
          teamName: "Team",
          userId: dana,
        });
        yield* recordSlackAgentThread({
          ...slackThread,
          agentId,
          userId: dana,
          origin: SLACK_THREAD_ORIGIN.START,
        });

        const query = `kind=${THREAD_KEY.CHAT}&id=${agentId}`;
        const whole = yield* askMessages(dana, query, "");
        assert.equal(chatRowOf(whole.messages, root).slackMirrored, false);
        const past = whole.messages.sync?.next;
        assert.ok(past !== undefined);

        yield* claimSlackThreadChatRoot({ ...slackThread, agentId, root });
        const claimed = yield* askMovedMessages(dana, query, past);
        assert.equal(chatRowOf(claimed.messages, root).slackMirrored, true);
        const claimedPast = claimed.messages.sync?.next;
        assert.ok(claimedPast !== undefined);

        yield* renameAgentCommitted(yield* memberDb(dana), agentId, "Release Manager");
        const renamed = yield* askMovedMessages(dana, query, claimedPast);
        assert.deepEqual(chatRowOf(renamed.messages, root).reactorNames, ["Release Manager"]);
      }),
  );

  it.effect(
    "a chat's reader is answered the roots a teammate reacted to or replied under again when the teammate renames themselves",
    () =>
      Effect.gen(function* () {
        const [dana, eli] = [yield* openUser, yield* openUser];
        const { workspaceId, agentId } = yield* openChat(dana);
        yield* joinWorkspace(workspaceId, eli);
        const root = yield* sayInChat(dana, agentId, "Cut the release?", null);
        const asked = yield* sayInChat(dana, agentId, "Who takes the notes?", null);
        yield* sayInChat(eli, agentId, "I will", asked);

        yield* reactManagerChat(eli, {
          agentId,
          messageId: root,
          by: MANAGER_CHAT_AUTHOR.PERSON,
          kind: MANAGER_CHAT_REACTION.THUMBS_UP,
          emoji: "👍",
          reacted: true,
          now: new Date("2026-11-24T12:01:00Z"),
        });

        const query = `kind=${THREAD_KEY.CHAT}&id=${agentId}`;
        const whole = yield* askMessages(dana, query, "");
        assert.equal(chatRowOf(whole.messages, root).reactorUserIds[0], eli);
        const past = whole.messages.sync?.next;
        assert.ok(past !== undefined);

        const db = yield* Database;
        yield* db.update(user).set({ name: "Eli Renamed" }).where(eq(user.id, eli));
        const renamed = yield* askMovedMessages(dana, query, past);
        assert.deepEqual(chatRowOf(renamed.messages, root).reactorNames, ["Eli Renamed"]);
        assert.deepEqual(
          chatRowOf(renamed.messages, asked).thread?.repliers.map((replier) => replier.name),
          ["Eli Renamed"],
        );
      }),
  );

  it.effect(
    "a chat pages newest first with a token to the older rest, a before page answers only older rows, and a held reader who leaves the workspace is answered whole and empty",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const { workspaceId, agentId } = yield* openChat(dana);

        const said = yield* Effect.forEach(
          Array.from({ length: MESSAGES_PAGE + 2 }, (_, at) => `Step ${at}`),
          (text) => sayInChat(dana, agentId, text, null),
        );

        const query = `kind=${THREAD_KEY.CHAT}&id=${agentId}`;
        const first = yield* askMessages(dana, query, "", LIVE_FIRST_PAGE);
        assert.deepEqual(chatIdsOf(first.messages), said.slice(2).toSorted());
        const token = first.messages.sync?.page;
        assert.ok(token !== undefined);

        const rest = yield* askMessages(dana, query, "", token);
        assert.deepEqual(chatIdsOf(rest.messages), said.slice(0, 2).toSorted());
        assert.equal(rest.messages.sync?.page, undefined);

        const third = chatRowOf(first.messages, said[2] ?? "");
        const older = yield* askMessages(dana, `${query}&before=${third.seq}`, "");
        assert.deepEqual(chatIdsOf(older.messages), said.slice(0, 2).toSorted());

        const past = first.messages.sync?.next;
        assert.ok(past !== undefined);
        const held = yield* Effect.forkChild(askMessages(dana, query, past));
        yield* TestClock.adjust(Duration.seconds(1));
        yield* leaveWorkspace(workspaceId, dana);
        yield* TestClock.adjust(Duration.seconds(25));
        const left = yield* Fiber.join(held);
        assert.equal(left.messages.sync?.past, undefined);
        assert.deepEqual(idsOf(left.messages), []);
      }),
  );
});

const sinceOf = (part: SealedLiveQueryWire | undefined) =>
  part?.sync?.next ?? assert.fail("no sync id");

const deltaOf = (part: SealedLiveQueryWire | undefined, key = "id") => ({
  whole: part?.sync?.past === undefined,
  rows: keysOf(part, key),
  gone: [...(part?.gone ?? [])].toSorted(),
});

const openDevice = (userId: string) =>
  Effect.gen(function* () {
    const deviceId = randomUUID();
    yield* registerDevice(userId, { id: deviceId, name: "Laptop", ...DEVICE_LAYOUT });

    return deviceId;
  });

it.layer(getTestDB())("the agent views' reads in delta mode", (it) => {
  it.effect(
    "an account's Mac commands and asks past their sync id answer what moved, a claimed command as gone, and nothing of another device's or another account's",
    () =>
      Effect.gen(function* () {
        const [dana, eli] = [yield* openUser, yield* openUser];

        const [danaMac, danaPhone, eliMac] = [
          yield* openDevice(dana),
          yield* openDevice(dana),
          yield* openDevice(eli),
        ];

        const shell = (command: string) => ({
          id: randomUUID(),
          kind: MACHINE_COMMAND_KIND.SHELL,
          command,
          timeoutSeconds: 60,
        });

        const first = shell("git status");
        yield* queueMachineCommand(dana, first, danaMac);
        const commands = `/api/live/mac-commands?kinds=shell&device=${danaMac}`;
        const asks = "/api/live/machine-asks";
        const commandsBefore = yield* askParts(MACHINE_COMMANDS_READ, dana, commands, "");
        const asksBefore = yield* askParts(MACHINE_ASKS_READ, dana, asks, "");
        assert.deepEqual(keysOf(commandsBefore.commands, "id"), [first.id]);

        const second = shell("git push");
        yield* queueMachineCommand(dana, second, danaMac);
        const theirs = shell("git log");
        yield* queueMachineCommand(eli, theirs, eliMac);
        yield* queueMachineCommand(dana, shell("ls"), danaPhone);
        const since = new Date(0);
        yield* claimMachineCommand(
          yield* memberDb(dana),
          first.id,
          since,
          [MACHINE_COMMAND_KIND.SHELL],
          danaMac,
        );
        yield* claimMachineCommand(
          yield* memberDb(eli),
          theirs.id,
          since,
          [MACHINE_COMMAND_KIND.SHELL],
          eliMac,
        );

        const ask = (userId: string, id: string, deviceId: string) =>
          Effect.flatMap(memberDb(userId), (db) =>
            postMachineAsk(db, {
              id,
              deviceId,
              subject: { command: "git push" },
              windowSeconds: 300,
            }),
          );

        yield* ask(dana, first.id, danaMac);
        yield* ask(eli, theirs.id, eliMac);

        const commandsMoved = yield* askParts(
          MACHINE_COMMANDS_READ,
          dana,
          commands,
          sinceOf(commandsBefore.commands),
        );

        const asksMoved = yield* askParts(MACHINE_ASKS_READ, dana, asks, sinceOf(asksBefore.asks));

        assert.deepEqual(
          [deltaOf(commandsMoved.commands), deltaOf(asksMoved.asks)],
          [
            { whole: false, rows: [second.id], gone: [first.id] },
            { whole: false, rows: [first.id], gone: [] },
          ],
        );
      }),
  );

  it.effect(
    "a task's browser tabs past their sync id answer a tab opened and a tab closed as gone, and answer whole without an agent's tabs once it moves to another task",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const started = yield* startTask(dana, { name: "Teammate invitations" });
        const other = yield* startTask(dana, { name: "Billing" });
        const agentId = yield* openTaskAgent(dana, started.workspaceId, started.id);
        const conversationId = yield* conversationOf(agentId);

        const open = (address: string) =>
          upsertBrowserTab({
            conversationId,
            targetId: randomUUID(),
            address,
            title: address,
            openedBy: { kind: AGENT_BROWSER_TAB_OPENER.AGENT },
          });

        const closed = yield* open("http://localhost:3000/");
        const path = `/api/live/task-browser-tabs?id=${started.id}`;
        const before = yield* askParts(TASK_BROWSER_TABS_READ, dana, path, "");
        assert.deepEqual(keysOf(before.tabs, "id"), [closed.id]);

        const opened = yield* open("http://localhost:3000/invites");
        yield* closeBrowserTab(conversationId, closed.id);
        const moved = yield* askParts(TASK_BROWSER_TABS_READ, dana, path, sinceOf(before.tabs));
        assert.deepEqual(deltaOf(moved.tabs), {
          whole: false,
          rows: [opened.id],
          gone: [closed.id],
        });

        const db = yield* Database;
        yield* db.update(agentTable).set({ taskId: other.id }).where(eq(agentTable.id, agentId));
        const left = yield* askParts(TASK_BROWSER_TABS_READ, dana, path, sinceOf(moved.tabs));
        assert.deepEqual(deltaOf(left.tabs), { whole: true, rows: [], gone: [] });
      }),
  );

  it.effect(
    "a task's browser tabs past their sync id name nothing of a teammate's restricted agent, neither its tab closing as gone nor its edit as a whole answer",
    () =>
      Effect.gen(function* () {
        const [dana, eli] = [yield* openUser, yield* openUser];
        const started = yield* startTask(dana, { name: "Teammate invitations" });
        yield* joinWorkspace(started.workspaceId, eli);
        const seen = yield* openTaskAgent(dana, started.workspaceId, started.id);
        const hidden = yield* openTaskAgent(eli, started.workspaceId, started.id);
        const db = yield* Database;

        yield* db
          .update(agentTable)
          .set({ githubAccess: GITHUB_ACCESS.TOKEN, repository: "octo-member/side" })
          .where(eq(agentTable.id, hidden));

        const open = (agentId: string, address: string) =>
          Effect.flatMap(conversationOf(agentId), (conversationId) =>
            upsertBrowserTab({
              conversationId,
              targetId: randomUUID(),
              address,
              title: address,
              openedBy: { kind: AGENT_BROWSER_TAB_OPENER.AGENT },
            }),
          );

        const shown = yield* open(seen, "http://localhost:3000/");
        const closing = yield* open(hidden, "https://side.test/");
        yield* open(hidden, "https://side.test/payroll");
        const path = `/api/live/task-browser-tabs?id=${started.id}`;
        const before = yield* askParts(TASK_BROWSER_TABS_READ, dana, path, "");
        assert.deepEqual(keysOf(before.tabs, "id"), [shown.id]);

        const opened = yield* open(seen, "http://localhost:3000/invites");
        yield* closeBrowserTab(yield* conversationOf(hidden), closing.id);
        const closed = yield* askParts(TASK_BROWSER_TABS_READ, dana, path, sinceOf(before.tabs));

        yield* db.update(agentTable).set({ title: "Payroll" }).where(eq(agentTable.id, hidden));
        const later = yield* open(seen, "http://localhost:3000/billing");
        const edited = yield* askParts(TASK_BROWSER_TABS_READ, dana, path, sinceOf(closed.tabs));

        assert.deepEqual(
          [deltaOf(closed.tabs), deltaOf(edited.tabs)],
          [
            { whole: false, rows: [opened.id], gone: [] },
            { whole: false, rows: [later.id], gone: [] },
          ],
        );
      }),
  );

  it.effect(
    "an agent's browser tabs past their sync id answer whole and empty once its task is restricted and a tab moves",
    () =>
      Effect.gen(function* () {
        const [dana, eli] = [yield* openUser, yield* openUser];
        const started = yield* startTask(dana, { name: "Payroll" });
        yield* joinWorkspace(started.workspaceId, eli);
        const agentId = yield* openTaskAgent(dana, started.workspaceId, started.id);
        const conversationId = yield* conversationOf(agentId);

        const tab = yield* upsertBrowserTab({
          conversationId,
          targetId: randomUUID(),
          address: "https://payroll.test/",
          title: "Payroll",
          openedBy: { kind: AGENT_BROWSER_TAB_OPENER.AGENT },
        });

        const path = `/api/live/agent-browser-tabs?id=${agentId}`;
        const before = yield* askParts(AGENT_BROWSER_TABS_READ, eli, path, "");
        assert.deepEqual(keysOf(before.tabs, "id"), [tab.id]);

        const held = yield* Effect.forkChild(
          askParts(AGENT_BROWSER_TABS_READ, eli, path, sinceOf(before.tabs)),
        );

        yield* TestClock.adjust(Duration.seconds(1));
        const db = yield* Database;

        yield* db
          .update(task)
          .set({ githubAccess: GITHUB_ACCESS.TOKEN })
          .where(eq(task.id, started.id));

        yield* db
          .update(agentBrowserTab)
          .set({ title: "Payroll run" })
          .where(eq(agentBrowserTab.id, tab.id));

        yield* TestClock.adjust(Duration.seconds(25));
        const moved = yield* Fiber.join(held);
        assert.deepEqual(deltaOf(moved.tabs), { whole: true, rows: [], gone: [] });
      }),
  );

  it.effect(
    "a Manager's followers past their sync id answer a follower who joined and one who left as gone, and answer whole once a follower leaves the workspace",
    () =>
      Effect.gen(function* () {
        const [dana, ben, eli] = [yield* openUser, yield* openUser, yield* openUser];
        const workspaceId = yield* openWorkspace(dana);
        yield* joinWorkspace(workspaceId, ben);
        yield* joinWorkspace(workspaceId, eli);
        const manager = yield* openManagerAgent(dana, workspaceId);
        yield* followAgent(yield* memberDb(dana), {
          agentId: manager.id,
          followerId: ben,
          machines: false,
        });
        const path = `/api/live/agent-followers?id=${manager.id}`;
        const before = yield* askParts(AGENT_FOLLOWERS_READ, dana, path, "");
        assert.deepEqual(keysOf(before.followers, "userId"), [ben]);

        yield* followAgent(yield* memberDb(dana), {
          agentId: manager.id,
          followerId: eli,
          machines: true,
        });
        yield* unfollowAgent(yield* memberDb(dana), manager.id, ben);
        const moved = yield* askParts(AGENT_FOLLOWERS_READ, dana, path, sinceOf(before.followers));

        assert.deepEqual(deltaOf(moved.followers, "userId"), {
          whole: false,
          rows: [eli],
          gone: [ben],
        });

        const held = yield* Effect.forkChild(
          askParts(AGENT_FOLLOWERS_READ, dana, path, sinceOf(moved.followers)),
        );

        yield* TestClock.adjust(Duration.seconds(1));
        yield* leaveWorkspace(workspaceId, eli);
        yield* TestClock.adjust(Duration.seconds(25));
        const left = yield* Fiber.join(held);
        assert.deepEqual(deltaOf(left.followers, "userId"), { whole: true, rows: [], gone: [] });
      }),
  );

  it.effect(
    "an agent's origin and pages past their sync id answer the origin whole once a teammate who ran it renames themselves, only the page shown since, and the pages whole once the agent is deleted",
    () =>
      Effect.gen(function* () {
        const [dana, ben] = [yield* openUser, yield* openUser];
        const workspaceId = yield* openWorkspace(dana);
        yield* joinWorkspace(workspaceId, ben);
        const chief = yield* openChiefOfStaff(dana, workspaceId);

        const { id: taskId } = yield* createTask(dana, {
          organizationId: workspaceId,
          name: "Triage",
        });

        const started = yield* createAgent(dana, {
          taskId,
          descriptionSnapshot: null,
          prompt: "Triage the inbox.",
          idempotencyKey: randomUUID(),
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          repository: null,
          automationOrigin: {
            name: "Daily triage",
            firing: { kind: AUTOMATION_FIRING.MANUAL, userId: ben },
            prompt: "Triage the inbox.",
          },
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        });

        const agentId = Option.getOrThrow(started).agent.id;

        const show = (title: string) =>
          Effect.map(
            writePage(
              dana,
              agentPageOwner(chief.id),
              { title, html: `<p>${title}</p>` },
              { kind: PAGE_SHOWER.AGENT, agentId: chief.id },
            ),
            (page) => Option.getOrThrow(page).id,
          );

        yield* show("Week ahead");
        const originPath = `/api/live/agent-origin?id=${agentId}`;
        const pagesPath = `/api/live/agent-pages?id=${chief.id}`;
        const originBefore = yield* askParts(AGENT_ORIGIN_READ, dana, originPath, "");
        const pagesBefore = yield* askParts(AGENT_PAGES_READ, dana, pagesPath, "");
        assert.deepEqual(keysOf(originBefore.origin, "runnerName"), ["Test User"]);

        const db = yield* Database;
        yield* db.update(user).set({ name: "Ben Renamed" }).where(eq(user.id, ben));
        const shown = yield* show("Hiring plan");

        const heldOrigin = yield* Effect.forkChild(
          askParts(AGENT_ORIGIN_READ, dana, originPath, sinceOf(originBefore.origin)),
        );

        yield* TestClock.adjust(Duration.seconds(25));
        const origin = yield* Fiber.join(heldOrigin);

        const pages = yield* askParts(
          AGENT_PAGES_READ,
          dana,
          pagesPath,
          sinceOf(pagesBefore.pages),
        );

        assert.deepEqual(
          [deltaOf(origin.origin, "runnerName"), deltaOf(pages.pages)],
          [
            { whole: true, rows: ["Ben Renamed"], gone: [] },
            { whole: false, rows: [shown], gone: [] },
          ],
        );

        const heldPages = yield* Effect.forkChild(
          askParts(AGENT_PAGES_READ, dana, pagesPath, sinceOf(pages.pages)),
        );

        yield* TestClock.adjust(Duration.seconds(1));
        yield* db.delete(agentTable).where(eq(agentTable.id, chief.id));
        yield* TestClock.adjust(Duration.seconds(25));
        const deleted = yield* Fiber.join(heldPages);
        assert.deepEqual(deltaOf(deleted.pages), { whole: true, rows: [], gone: [] });
      }),
  );
});
