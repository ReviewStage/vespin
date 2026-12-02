import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { addSound } from "@repo/database/models/account-sounds";
import { writeAccountPreferences } from "@repo/database/models/account-store";
import { beginAgentBoot } from "@repo/database/models/agent-boot-store";
import { pointBrowserTab, upsertBrowserTab } from "@repo/database/models/agent-browser-tabs";
import { followAgent } from "@repo/database/models/agent-follower-store";
import { recordAgentSandboxBooting } from "@repo/database/models/agent-sandboxes";
import { createAgent, pinAgent, renameAgent } from "@repo/database/models/agent-store";
import { startDescriptionCommentThread } from "@repo/database/models/description-comments";
import { notePullRequestsMoved } from "@repo/database/models/github-pull-request-moves";
import { approveHostPairing, openHostPairing } from "@repo/database/models/host-pairing-store";
import { enrollOwnDevice, removeHost } from "@repo/database/models/host-store";
import {
  type InstalledSkillOwner,
  installSkill,
} from "@repo/database/models/installed-skill-store";
import {
  linkIntegrationInstallation,
  markIntegrationInstallationDeleted,
} from "@repo/database/models/integration-installation-store";
import { queueMachineCommand } from "@repo/database/models/machine-command-store";
import { writeManagerChatMessage } from "@repo/database/models/manager-chat-messages";
import { MEMORY_SCOPE, rememberMemory } from "@repo/database/models/memory-store";
import { claimChapterGeneration } from "@repo/database/models/pull-request-chapters-store";
import { claimRuntimeSession } from "@repo/database/models/recorded-session";
import { keepRunsOnPick } from "@repo/database/models/runs-on-pick";
import {
  linkSlackInstallation,
  writeSlackChannelRepository,
  writeSlackDefaultRepository,
} from "@repo/database/models/slack-installation-store";
import { writePage } from "@repo/database/models/task-pages";
import {
  createTask,
  createTaskCommitted,
  deleteTask,
  updateTask,
} from "@repo/database/models/task-store";
import { ensurePersonalWorkspace } from "@repo/database/models/workspace-store";
import { agentTable } from "@repo/database/schemas/agent";
import { member, user } from "@repo/database/schemas/auth";
import { memoryRecall } from "@repo/database/schemas/memory";
import { messages, turns } from "@repo/database/schemas/storage";
import { task } from "@repo/database/schemas/task";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import {
  fakeWorkspaceSeams,
  getTestDB,
  joinWorkspace,
  openChiefOfStaff,
  openTaskAgent,
  openWorkspace,
  startTask,
} from "@repo/database/testing";
import {
  ACCOUNT_PREFERENCES_READ,
  accountPreferencesOfLiveRows,
  accountSoundsOfLiveRows,
} from "@repo/features/account-preferences-live";
import { AGENT_BROWSER_TAB_OPENER } from "@repo/features/agent-browser-tab-wire";
import { AGENT_FOLLOWERS_READ } from "@repo/features/agent-followers-live";
import { AGENT_ORIGIN_READ, agentOriginOfLive } from "@repo/features/agent-origin-live";
import { SANDBOX_STATE } from "@repo/features/agent-sandbox-wire";
import { AGENT_TRANSCRIPT_READ } from "@repo/features/agent-transcript-live";
import { AGENT_CURSOR_START, AGENT_KIND, AGENT_MACHINE } from "@repo/features/agent-wire";
import { AUTOMATION_FIRING } from "@repo/features/automation-wire";
import { BROWSER_CURSOR_KIND } from "@repo/features/browser-agent-actions";
import { TASK_BROWSER_TABS_READ } from "@repo/features/browser-tabs-live";
import { CHAPTERS_MODEL } from "@repo/features/chapters-model-choice";
import { CLIENT_HEADER } from "@repo/features/client-identity";
import { TASK_COMMENTS_READ } from "@repo/features/description-comment-live";
import { DESCRIPTION_COMMENT_ACTOR } from "@repo/features/description-comment-wire";
import { DEVICE_ARCH, DEVICE_PLATFORM } from "@repo/features/device-agent-wire";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { HOSTS_READ, hostsOfLiveRows } from "@repo/features/host-live";
import { ACCOUNT_INBOX_READ, INBOX_ITEMS_READ, TASK_INBOX_READ } from "@repo/features/inbox-live";
import { INBOX_ASK } from "@repo/features/inbox-wire";
import {
  INSTALLED_SKILLS_READ,
  installedSkillsOfLiveRows,
} from "@repo/features/installed-skill-live";
import { INSTALLED_SKILL_SCOPE, INSTALLED_SKILL_SOURCE } from "@repo/features/installed-skill-wire";
import { INTEGRATION_STATUSES_READ, integrationLiveRowsOf } from "@repo/features/integration-live";
import { INTEGRATION_PROVIDER, INTEGRATION_STATUS } from "@repo/features/integration-wire";
import {
  ACCOUNT_INBOX_ITEMS,
  LIVE_FIRST_PAGE,
  LIVE_POLL,
  LIVE_POLL_URL,
  LIVE_USER_QUERY,
  liveDigestOf,
  liveDigestOn,
} from "@repo/features/live-wire";
import {
  MACHINE_COMMANDS_READ,
  machineCommandsOfLiveRows,
} from "@repo/features/machine-command-live";
import { MACHINE_COMMAND_KIND } from "@repo/features/machine-command-wire";
import { MANAGER_CHAT_AUTHOR, MANAGER_CHAT_READ } from "@repo/features/manager-chat-live";
import { memoriesOfLiveRows, WORKSPACE_MEMORIES_READ } from "@repo/features/memory-live";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { PAGE_SHOWER, taskPageOwner } from "@repo/features/page-wire";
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
import { TASK_LIST_READ } from "@repo/features/task-list-live";
import { TASK_PAGES_READ } from "@repo/features/task-pages-live";
import { TASK_RECORD_READ } from "@repo/features/task-record-live";
import { TASK_STATUS } from "@repo/features/task-wire";
import { TRIGGER_PROVIDER } from "@repo/features/trigger-catalog";
import {
  WORKSPACE_INTEGRATIONS_READ,
  workspaceIntegrationsOfLive,
} from "@repo/features/workspace-integrations-live";
import {
  WORKSPACE_INVITATIONS_READ,
  WORKSPACE_MEMBERS_READ,
  WORKSPACES_READ,
} from "@repo/features/workspace-live";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import {
  MESSAGE_ROLE,
  TURN_ORIGIN,
  TURN_STATUS,
  type WireBoundaryInput,
  type WireRecord,
} from "@repo/wire";
import { eq, sql } from "drizzle-orm";
import {
  Clock,
  Duration,
  Effect,
  Fiber,
  Layer,
  Option,
  Queue,
  Redacted,
  Result,
  Schema,
} from "effect";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { agentSandboxName } from "../agents/agent-sandbox-open.js";
import { HostedEnvironment, type HostedEnvironmentValues } from "../environment.js";
import { HOSTED_API_ERROR, HOSTED_HTTP_STATUS } from "../http/http.js";
import {
  markInboxItemRead,
  postInboxMessage,
  postInboxThread,
  withdrawInboxMessage,
} from "../inbox/inbox-store.js";
import {
  beginIntegrationSignIn,
  completeIntegrationSignIn,
} from "../integrations/integration-store.js";
import { SlackBot, slackBotOver } from "../slack/slack-bot.js";
import { clockWatch, Sync, type SyncService } from "../sync/watch.js";
import { AGENT_KEY_RING, connectAgentApiKeys } from "../testing/agent-credentials.js";
import {
  connectWorkspaceGitHub,
  type FakeGitHub,
  githubReaching,
  type InstallationFixture,
  repositoryIdOf,
} from "../testing/github-app-fake.js";
import { hostedAnswer } from "../testing/hosted-route.js";
import {
  CONNECTOR_ASKED_NOTHING,
  firstIntegrationAccount,
  integrationConnectOf,
} from "../testing/integration-connect.js";
import { SentryApp, sentryAppService } from "../triggers/sentry/sentry-app-config.js";
import { FirstPagesHealedAt } from "./live-pages.js";
import { liveProcedures } from "./live-procedures.js";
import { pollSealer } from "./poll-sealer.js";
import { agentOriginRead } from "./reads/agent-origin.js";
import { agentTranscriptRead } from "./reads/agent-transcript.js";
import { repositoryPullRequestMovedRead } from "./reads/pull-request-moved.js";

/**
 * The reads the desktop follows, answered by the procedure the way the
 * hosted oRPC route answers it: refused without a bearer, and otherwise
 * every part answered polled for the bearer's own account, its rows inline
 * at the poll address; a task's record, pages, Browser tabs, and history
 * for an account that reaches the task and not found for one that does not; a poll past
 * the digest the reader saw held until the rows move; and a plan's inbox,
 * or an agent's, for an account that reaches it and not found for one that
 * does not. Whose rows each statement reads is held by its builder's own
 * tests (`reads/tasks.test.ts`, `reads/task-record.test.ts`, and the rest).
 *
 * Synthetic accounts and bearers throughout, over the test's own database.
 */

const ORIGIN = "https://app.test";
const LIVE_INBOX = "/api/live/inbox";

/** A sound clip whose bytes open as a WAV's, its last byte a mark that tells two apart. */
const clipOf = (mark: number) => ({
  contentType: SOUND_CLIP_TYPE.WAV,
  bytes: new Uint8Array([0x52, 0x49, 0x46, 0x46, 4, 0, 0, 0, 0x57, 0x41, 0x56, 0x45, mark]),
});

/** A live read's address, naming the account it is for where one is named (`LIVE_USER_QUERY`). */
function readOf(path: string, forUser: string | undefined): URL {
  const url = new URL(path, ORIGIN);

  if (forUser !== undefined) url.searchParams.set(LIVE_USER_QUERY, forUser);

  return url;
}

/** A deployment that offers every provider but Granola, Notion alone taking several accounts, and asks Connect nothing. */
const INTEGRATION_CONNECT = integrationConnectOf((provider) => ({
  ...CONNECTOR_ASKED_NOTHING,
  configured: provider !== INTEGRATION_PROVIDER.GRANOLA,
  multipleAccounts: provider === INTEGRATION_PROVIDER.NOTION,
}));

/** A deployment that holds our Sentry integration, under synthetic settings, and no Slack bot. */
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
);

/** The procedures answering one request as `bearer`, over the test's database, `INTEGRATION_CONNECT`, and `SENTRY_HELD_SLACK_NOT`. */
const ask = (options: {
  readonly bearer?: string;
  readonly method?: string;
  /** The live read asked; the account inbox where left out. */
  readonly path?: string;
  /** The account the read names; the bearer's own where left out. */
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

/** Whether the transaction `txid` is visible in `snapshot`, as Postgres reads the two. */
const visibleIn = (txid: string, snapshot: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;

    const [read] = yield* sql.unsafe<{ readonly visible: boolean }>(
      "select pg_visible_in_snapshot($1::xid8, $2::pg_snapshot) as visible",
      [txid, snapshot],
    );

    return read?.visible === true;
  });

/** A new account, as the store holds one. */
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
        // A row of a kind this service no longer queues, as an older build left one waiting.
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
        yield* writeAccountPreferences(dana, {
          agent: { model: "openai/gpt-6.1-sol", effort: "medium" },
          chaptersModel: CHAPTERS_MODEL.SONNET,
        });
        yield* writeAccountPreferences(eli, {
          agent: { model: "anthropic/claude-opus-5.5", effort: "high" },
          chaptersModel: CHAPTERS_MODEL.OPUS,
        });

        const danaSound = yield* addSound(dana, "Glass", clipOf(1), SOUND_CLIP_SLOT.ASK);
        yield* addSound(eli, "Knock", clipOf(2), SOUND_CLIP_SLOT.FINISH);
        yield* keepRunsOnPick(dana, { machine: AGENT_MACHINE.VERCEL });
        yield* keepRunsOnPick(eli, { machine: AGENT_MACHINE.DEVICE, deviceId: randomUUID() });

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
            slackNotifications: true,
            sounds: {
              list: [danaSound],
              choices: { [SOUND_CLIP_SLOT.FINISH]: undefined, [SOUND_CLIP_SLOT.ASK]: danaSound.id },
            },
            runsOn: { machine: AGENT_MACHINE.VERCEL },
          },
          "dana's own row, clip, and last Runs on pick alone",
        );
      }),
  );

  it.effect("every part of the account inbox is answered polled, each with its rows inline", () =>
    Effect.gen(function* () {
      const dana = yield* openUser;
      // A task started in a workspace Dana is not in, so every part of hers stays empty.
      const eli = yield* openUser;

      const { txid } = yield* createTaskCommitted(eli, {
        organizationId: yield* openWorkspace(eli),
        name: "Teammate invitations",
      });

      assert.ok(txid !== undefined, "a task started answers the transaction it was written in");
      const polled = yield* ask({ bearer: dana });
      assert.equal(polled.status, HOSTED_HTTP_STATUS.OK);
      const answer = Schema.decodeUnknownSync(ACCOUNT_INBOX_READ.answer)(polled.body);
      assert.equal(answer.url, LIVE_POLL_URL);
      assert.deepEqual(Object.keys(answer.queries).toSorted(), [
        "agents",
        "automations",
        "failedRuns",
        "items",
        "outsideAgents",
        "outsideTasks",
        "taskless",
        "tasks",
      ]);

      for (const [part, sealed] of Object.entries(answer.queries)) {
        assert.deepEqual(sealed.rows, [], `${part} holds nothing yet`);
        assert.ok(
          sealed.snapshot !== undefined && (yield* visibleIn(txid, sealed.snapshot)),
          `${part} was read at a snapshot that shows the task's transaction`,
        );
      }
    }),
  );

  it.effect(
    "the task list is answered polled as its tasks, its agents, and its tasks' issues, the bearer's tasks among them",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const started = yield* startTask(dana, { name: "Teammate invitations" });

        const answered = yield* ask({ bearer: dana, path: "/api/live/tasks" });
        assert.equal(answered.status, HOSTED_HTTP_STATUS.OK);
        const answer = Schema.decodeUnknownSync(TASK_LIST_READ.answer)(answered.body);
        assert.equal(answer.url, LIVE_POLL_URL);
        assert.deepEqual(Object.keys(answer.queries).toSorted(), ["agents", "issues", "tasks"]);

        const rows = Schema.decodeUnknownSync(TASK_LIST_READ.rows)({
          tasks: answer.queries.tasks.rows,
          agents: answer.queries.agents.rows,
          issues: answer.queries.issues?.rows,
        });

        assert.deepEqual(
          rows.tasks.map((task) => task.id),
          [started.id],
        );
      }),
  );

  it.effect(
    "a read whose query names an id that spells none answers not found, as its contract declares",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;

        for (const path of [
          "/api/live/task-rows?id=not-a-task",
          "/api/live/task-relations?id=not-a-task",
          "/api/live/task-page?workspaceId=acme&beforeId=not-a-task",
          "/api/live/mac-commands?device=not-a-device",
        ]) {
          assert.deepEqual(
            yield* ask({ bearer: dana, path }),
            { status: HOSTED_HTTP_STATUS.NOT_FOUND, body: { error: HOSTED_API_ERROR.NOT_FOUND } },
            path,
          );
        }
      }),
  );
});

/** The procedures answering a task's live read as `bearer`, its record's unless `path` names another, over the store. */
const askTask = (options: {
  readonly bearer: string;
  /** The account the read names; the bearer's own where left out. */
  readonly forUser?: string;
  readonly taskId?: string;
  readonly path?: string;
  /** The page of the task a comments read names; the description's own threads where left out. */
  readonly page?: string;
  readonly poll?: boolean;
  /** The digest the reader last saw, which holds the poll until the rows move past it. */
  readonly after?: string;
  /** The client the live statements run on; the test's database's own where left out. */
  readonly sql?: SqlClient.SqlClient;
}) =>
  Effect.gen(function* () {
    const services = Layer.mergeAll(
      Layer.succeed(SqlClient.SqlClient, options.sql ?? (yield* SqlClient.SqlClient)),
      Layer.succeed(Database, yield* Database),
      // The test's own clock, so a held poll is moved by `TestClock` rather than waited out.
      Layer.succeed(Clock.Clock, yield* Clock.Clock),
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

        yield* writeManagerChatMessage(dana, {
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

        for (const refused of [
          { bearer: eli, taskId: manager, path },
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

        yield* followAgent(dana, { agentId: manager, followerId: ben, machines: true });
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

        for (const refused of [
          { bearer: eli, taskId: manager, path },
          { bearer: dana, taskId: coder, path },
        ]) {
          assert.deepEqual(yield* askTask(refused), {
            status: HOSTED_HTTP_STATUS.NOT_FOUND,
            body: { error: HOSTED_API_ERROR.NOT_FOUND },
          });
        }
      }),
  );
});

/** A row a statement answered, column by column. */
type KeptRow = WireRecord;

/** A member of `members` by a key known only at run time, as the keeping client forwards each one it leaves alone. */
function memberAt<Member>(
  members: { readonly [key: PropertyKey]: Member },
  key: PropertyKey,
): Member | undefined {
  return members[key];
}

/** The database client's members as their own types, which `memberAt` reads with each one unknown. */
type TypedMembers = { readonly [Key in keyof SqlClient.SqlClient]: SqlClient.SqlClient[Key] };

/**
 * The test's database client, keeping every row a statement run on it as
 * text (`unsafe`, which a poll's sealer reads through) answers, so a test
 * sees what left the database rather than how often it was asked.
 */
function keepingRows(sql: SqlClient.SqlClient, kept: KeptRow[]): SqlClient.SqlClient {
  const typed: TypedMembers = sql;

  return new Proxy(sql, {
    get: (target, key) =>
      key === "unsafe"
        ? (text: string, params?: ReadonlyArray<unknown>) =>
            Effect.tap(target.unsafe<KeptRow>(text, params), (rows) =>
              Effect.sync(() => kept.push(...rows)),
            )
        : memberAt<unknown>(typed, key),
  });
}

/** The columns a look at a read's digest answers, none of them the read's own. */
const LOOK_COLUMNS: ReadonlySet<string> = new Set(["digest", "snapshot"]);

/** The rows kept that carry a column of the read's own, rather than a look's digest and snapshot alone. */
const rowsOfTheRead = (kept: readonly KeptRow[]) =>
  kept.filter((row) => Object.keys(row).some((column) => !LOOK_COLUMNS.has(column)));

it.layer(getTestDB())("a held live read's looks", (it) => {
  const path = "/api/live/task-pages";

  /** One page shown on the task by an agent of its own, so its pages read has a row to carry. */
  const showPage = (userId: string, task: { readonly id: string; readonly workspaceId: string }) =>
    Effect.gen(function* () {
      const agentId = yield* openTaskAgent(userId, task.workspaceId, task.id);

      return Option.getOrThrow(
        yield* writePage(
          userId,
          taskPageOwner(task.id),
          { title: "Invite funnel", html: "<p>One</p>" },
          { kind: PAGE_SHOWER.AGENT, agentId },
        ),
      );
    });

  it.effect(
    "a poll held over rows that never move carries none of them off the database: it looks at their digests alone to the hold's end, and answers unchanged",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const started = yield* startTask(dana, { name: "Teammate invitations" });
        yield* showPage(dana, started);
        const kept: KeptRow[] = [];
        const sql = keepingRows(yield* SqlClient.SqlClient, kept);

        const first = yield* askTask({ bearer: dana, taskId: started.id, path, sql });
        const seen = Schema.decodeUnknownSync(TASK_PAGES_READ.answer)(first.body);
        assert.equal(rowsOfTheRead(kept).length, 1, "a first read carries the page's row");
        const digest = liveDigestOf(seen.queries);
        assert.ok(digest !== undefined);

        const looked = kept.length;

        const unchanged = yield* Effect.forkChild(
          askTask({ bearer: dana, taskId: started.id, path, sql, poll: true, after: digest }),
        );

        yield* TestClock.adjust(Duration.seconds(25));

        const held = Schema.decodeUnknownSync(TASK_PAGES_READ.answer)(
          (yield* Fiber.join(unchanged)).body,
        );

        assert.equal(held.queries.pages.rows, undefined, "unchanged carries no rows");
        assert.equal(liveDigestOf(held.queries), digest);
        assert.ok(
          held.queries.pages.snapshot !== undefined,
          "unchanged carries its look's snapshot",
        );
        const hold = kept.slice(looked);
        assert.ok(hold.length > 0, "the hold looked at the rows' digests");
        assert.deepEqual(rowsOfTheRead(hold), [], "no row of the read left the database");
      }),
  );

  it.effect(
    "a poll whose rows moved is answered them with the digest they stand at, so a reader that holds it is held again rather than answered at once",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const started = yield* startTask(dana, { name: "Teammate invitations" });

        const poll = (after: string) =>
          askTask({ bearer: dana, taskId: started.id, path, poll: true, after });

        const first = yield* askTask({ bearer: dana, taskId: started.id, path });

        const digest = liveDigestOf(
          Schema.decodeUnknownSync(TASK_PAGES_READ.answer)(first.body).queries,
        );

        assert.ok(digest !== undefined);

        const moved = yield* Effect.forkChild(poll(digest));
        yield* TestClock.adjust(Duration.seconds(3));
        const shown = yield* showPage(dana, started);
        yield* TestClock.adjust(Duration.seconds(3));

        const answer = Schema.decodeUnknownSync(TASK_PAGES_READ.answer)(
          (yield* Fiber.join(moved)).body,
        );

        assert.deepEqual(
          Schema.decodeUnknownSync(TASK_PAGES_READ.rows)({
            pages: answer.queries.pages.rows,
          }).pages.map((page) => [page.id, page.version]),
          [[shown.id, 1]],
        );
        const standing = liveDigestOf(answer.queries);
        assert.ok(standing !== undefined && standing !== digest);

        const again = yield* Effect.forkChild(poll(standing));
        yield* TestClock.adjust(Duration.seconds(25));

        const held = Schema.decodeUnknownSync(TASK_PAGES_READ.answer)(
          (yield* Fiber.join(again)).body,
        );

        assert.equal(held.queries.pages.rows, undefined, "the rows answered stand at their digest");
        assert.equal(liveDigestOf(held.queries), standing);
      }),
  );

  // As each released build sends it: its schema keeps the parts it knew and strips those it never did.
  it.effect.each([
    { build: "v0.22.0", stripped: ["agents", "outsideTasks", "outsideAgents"] },
    {
      build: "a build before the tasks outside the list",
      stripped: ["outsideTasks", "outsideAgents"],
    },
  ])(
    "a part added to the read answers released builds at once: the account inbox is held for $build, which sends where the parts it keeps stand",
    ({ stripped }) =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const first = yield* askTask({ bearer: dana });

        const kept = Object.fromEntries(
          Object.entries(
            Schema.decodeUnknownSync(ACCOUNT_INBOX_READ.answer)(first.body).queries,
          ).filter(([part]) => !stripped.includes(part)),
        );

        const after = liveDigestOf(kept);
        assert.ok(after !== undefined);

        const unchanged = yield* Effect.forkChild(askTask({ bearer: dana, poll: true, after }));
        yield* TestClock.adjust(Duration.seconds(25));

        const held = Schema.decodeUnknownSync(ACCOUNT_INBOX_READ.answer)(
          (yield* Fiber.join(unchanged)).body,
        );

        assert.deepEqual(
          Object.values(held.queries).filter((query) => query.rows !== undefined),
          [],
          "unchanged carries no rows",
        );
      }),
  );
});

it.layer(getTestDB())("the account's inbox items' live read", (it) => {
  it.effect(
    "a poll held on where the items stand stays held when only the reader's `since` moved past the items it was answered, and is answered once an item's read mark moves",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const task = yield* startTask(dana, { name: "Teammate invitations" });

        const started = yield* createAgent(dana, {
          taskId: task.id,
          idempotencyKey: randomUUID(),
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          repository: "acme/relay",
          descriptionSnapshot: "# Teammate invitations\n",
          prompt: null,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        });

        assert.ok(Option.isSome(started));

        const posted = yield* postInboxThread(
          { userId: dana, taskId: task.id, agentId: started.value.agent.id },
          {
            key: "review",
            title: "Review the invite flow",
            body: "It is up.",
            ask: { type: INBOX_ASK.DO, steps: [] },
          },
        );

        const itemsPath = (query: Readonly<Record<string, string>>) =>
          `/api/live/inbox-items?${new URLSearchParams(query)}`;

        const first = yield* ask({ bearer: dana, path: itemsPath({}) });
        assert.equal(first.status, HOSTED_HTTP_STATUS.OK);
        const seen = Schema.decodeUnknownSync(INBOX_ITEMS_READ.answer)(first.body);
        assert.equal(seen.queries.items.rows?.length, 1, "the item is carried whole");
        const after = liveDigestOn(seen.queries, ACCOUNT_INBOX_ITEMS.HELD_ON);
        assert.ok(after !== undefined);

        // The reader holds every item now, so it asks only for those changed from here on.
        yield* TestClock.adjust(Duration.seconds(1));
        const since = String(yield* Clock.currentTimeMillis);

        const poll = yield* Effect.forkChild(
          ask({
            bearer: dana,
            path: itemsPath({ since, [LIVE_POLL.QUERY]: LIVE_POLL.ON, [LIVE_POLL.AFTER]: after }),
          }),
        );

        yield* TestClock.adjust(Duration.seconds(25));

        const held = Schema.decodeUnknownSync(INBOX_ITEMS_READ.answer)(
          (yield* Fiber.join(poll)).body,
        );

        assert.equal(held.queries.stamps.rows, undefined, "the poll was held to its end");
        assert.equal(liveDigestOn(held.queries, ACCOUNT_INBOX_ITEMS.HELD_ON), after);

        // A read mark changes nothing of the item but whether it is unread, which its stamp carries.
        const itemId = Result.getOrThrow(posted).id;
        assert.ok((yield* markInboxItemRead(dana, itemId)) !== false);

        const again = yield* Effect.forkChild(
          ask({
            bearer: dana,
            path: itemsPath({ since, [LIVE_POLL.QUERY]: LIVE_POLL.ON, [LIVE_POLL.AFTER]: after }),
          }),
        );

        yield* TestClock.adjust(Duration.seconds(25));

        const moved = Schema.decodeUnknownSync(INBOX_ITEMS_READ.answer)(
          (yield* Fiber.join(again)).body,
        );

        assert.deepEqual(
          moved.queries.stamps.rows === undefined
            ? undefined
            : Schema.decodeUnknownSync(INBOX_ITEMS_READ.rows.fields.stamps)(
                moved.queries.stamps.rows,
              ).map((stamp) => stamp.unread),
          [false],
          "the marked item's stamp is answered",
        );
      }),
  );
});

/** The procedures answering an agent's transcript's live read as `bearer`, the worker's where `call` names one. */
const askTranscript = (options: {
  readonly bearer: string;
  readonly agentId: string;
  readonly call?: string;
  /** The read asked, an agent's transcript where none is named. */
  readonly path?: string;
  /** The account the read names, the bearer's own where none is named. */
  readonly forUser?: string;
  readonly poll?: boolean;
  /** The digest the reader last saw, which holds the poll until the rows move past it. */
  readonly after?: string;
  /** Where the reader holds the newest messages, past which its cursor parts are answered. */
  readonly cursor?: string;
}) =>
  Effect.gen(function* () {
    const services = Layer.mergeAll(
      Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
      Layer.succeed(Database, yield* Database),
      // The test's own clock, so a held poll is moved by `TestClock` rather than waited out.
      Layer.succeed(Clock.Clock, yield* Clock.Clock),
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

        assert.ok(Option.isSome(started));
        const { agent } = started.value;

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
          "turns",
          "window",
          "windowParts",
          "workers",
        ]);

        const idsOf = (rows: readonly unknown[] | undefined) =>
          Schema.decodeUnknownSync(Schema.Array(Schema.Struct({ id: Schema.String })))(rows).map(
            ({ id }) => id,
          );

        assert.deepEqual(idsOf(answer.queries.conversation.rows), [agent.conversationId]);
        assert.deepEqual(idsOf(answer.queries.agent.rows), [agent.id]);

        // Note that the call's conversation is not opened yet, so the worker's reads under it find none, beside its agent.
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

        // The boot's statement run as raw SQL for `reader`, the agent's own transcript followed.
        const bootRowsFor = (reader: string) => {
          const statement = Option.getOrThrow(
            agentTranscriptRead.statements({
              userId: reader,
              id: agent.id,
              call: "",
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
    "a poll from a host that follows the window's rows, which drops the count of its messages, is held over an idle transcript rather than answered at once",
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
        });

        assert.ok(Option.isSome(started));
        const agentId = started.value.agent.id;

        const first = Schema.decodeUnknownSync(AGENT_TRANSCRIPT_READ.answer)(
          (yield* askTranscript({ bearer: owner, agentId, cursor: AGENT_CURSOR_START })).body,
        );

        const cursor = first.queries.window.cursor?.next;
        assert.ok(cursor !== undefined);
        // As the host sends it (`transcript-follow.ts`'s `followedRead`): its read without the count of its messages.
        const { messages: _, ...followed } = first.queries;
        const after = liveDigestOf(followed);
        assert.ok(after !== undefined);

        const unchanged = yield* Effect.forkChild(
          askTranscript({ bearer: owner, agentId, poll: true, after, cursor }),
        );

        yield* TestClock.adjust(Duration.seconds(25));

        const held = Schema.decodeUnknownSync(AGENT_TRANSCRIPT_READ.answer)(
          (yield* Fiber.join(unchanged)).body,
        );

        assert.deepEqual(
          Object.entries(held.queries)
            .filter(([, query]) => query?.rows !== undefined)
            .map(([part]) => part),
          [],
          "unchanged carries no rows",
        );
      }),
  );

  it.effect(
    "a poll past the digest the reader saw is held: answered within a beat of a change, and unchanged, with no rows, at the hold's end",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const started = yield* startTask(dana, { name: "Teammate invitations" });
        const agentId = yield* openTaskAgent(dana, started.workspaceId, started.id);
        const path = "/api/live/task-pages";

        const poll = (after: string) =>
          askTask({ bearer: dana, taskId: started.id, path, poll: true, after });

        const first = yield* askTask({ bearer: dana, taskId: started.id, path });
        const seen = Schema.decodeUnknownSync(TASK_PAGES_READ.answer)(first.body);
        const digest = liveDigestOf(seen.queries);
        assert.ok(digest !== undefined);

        const unchanged = yield* Effect.forkChild(poll(digest));
        yield* TestClock.adjust(Duration.seconds(25));

        const held = Schema.decodeUnknownSync(TASK_PAGES_READ.answer)(
          (yield* Fiber.join(unchanged)).body,
        );

        assert.equal(held.queries.pages.rows, undefined, "unchanged carries no rows");
        assert.equal(liveDigestOf(held.queries), digest);

        const moved = yield* Effect.forkChild(poll(digest));
        yield* TestClock.adjust(Duration.seconds(3));

        const shown = Option.getOrThrow(
          yield* writePage(
            dana,
            taskPageOwner(started.id),
            { title: "Invite funnel", html: "<p>One</p>" },
            { kind: PAGE_SHOWER.AGENT, agentId },
          ),
        );

        yield* TestClock.adjust(Duration.seconds(3));

        const answer = Schema.decodeUnknownSync(TASK_PAGES_READ.answer)(
          (yield* Fiber.join(moved)).body,
        );

        assert.deepEqual(
          Schema.decodeUnknownSync(TASK_PAGES_READ.rows)({
            pages: answer.queries.pages.rows,
          }).pages.map((page) => [page.id, page.version]),
          [[shown.id, 1]],
        );
        assert.notEqual(liveDigestOf(answer.queries), digest);
      }),
  );

  it.effect(
    "a polled statement's rows in another order digest alike, and a look at its digest alone reads the digest its rows are answered with, none included",
    () =>
      Effect.gen(function* () {
        const sealer = pollSealer(yield* SqlClient.SqlClient);

        const ascending = {
          sql: "select * from (values (1), (2)) as rows(n) order by n",
          params: [],
        };

        const one = yield* sealer.seal(ascending);

        const other = yield* sealer.seal({
          sql: "select * from (values (1), (2)) as rows(n) order by n desc",
          params: [],
        });

        assert.notDeepEqual(one.rows, other.rows);
        assert.equal(one.digest, other.digest);
        assert.equal((yield* sealer.digest(ascending)).digest, one.digest);

        const none = { sql: "select * from (values (1)) as rows(n) where n > $1", params: [1] };
        const empty = yield* sealer.seal(none);
        assert.deepEqual(empty.rows, []);
        assert.equal((yield* sealer.digest(none)).digest, empty.digest);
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

/** The procedures answering a plan's or an agent's inbox read as `bearer`, over the store. */
const askScope = (options: {
  readonly bearer: string;
  readonly path: string;
  readonly id: string;
  /** The account the read names; the bearer's own unless a test names another. */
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

it.layer(getTestDB())("a plan's and an agent's inbox live reads", (it) => {
  it.effect(
    "a plan's inbox, or an agent's, is answered polled as its items, threads, and files for an account that reaches it, and not found for one that does not",
    () =>
      Effect.gen(function* () {
        const owner = yield* openUser;
        const stranger = yield* openUser;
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
        });

        assert.ok(Option.isSome(started));

        const scopes = [
          { path: "/api/live/task-inbox", id: task.id },
          { path: "/api/live/agent-inbox", id: started.value.agent.id },
        ];

        for (const scope of scopes) {
          const polled = yield* askScope({ bearer: owner, ...scope });
          assert.equal(polled.status, HOSTED_HTTP_STATUS.OK, scope.path);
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
            yield* askScope({
              bearer: owner,
              userId: stranger,
              ...scope,
            }),
            {
              status: HOSTED_HTTP_STATUS.UNAUTHORIZED,
              body: { error: HOSTED_API_ERROR.INVALID_TOKEN },
            },
            "a read naming another account is signed out",
          );
        }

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
        // A read started for another account, as a page left open under a changed session asks, is signed out.
        assert.deepEqual(yield* ask({ bearer: dana, forUser: "user-erin", path }), {
          status: HOSTED_HTTP_STATUS.UNAUTHORIZED,
          body: { error: HOSTED_API_ERROR.INVALID_TOKEN },
        });
      }),
  );
  it.effect("an account with no workspace is answered its first, made by the read", () =>
    Effect.gen(function* () {
      const fay = yield* openUser;
      const path = "/api/live/workspaces";

      const workspaceIds = Effect.map(ask({ bearer: fay, path }), (polled) => {
        const answer = Schema.decodeUnknownSync(WORKSPACES_READ.answer)(polled.body);

        return Schema.decodeUnknownSync(WORKSPACES_READ.rows)({
          workspaces: answer.queries.workspaces.rows,
          installations: answer.queries.installations.rows,
          experiments: answer.queries.experiments.rows,
        }).workspaces.map(({ id }) => id);
      });

      const first = yield* workspaceIds;
      assert.equal(first.length, 1);
      assert.deepEqual(yield* workspaceIds, first, "a second read makes no second workspace");
    }),
  );
  it.effect(
    "an account that stood before there were Chiefs of Staff finds one, its own, in each of its workspaces once it reads them, and only one",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const gus = yield* openUser;
        const owner = yield* openUser;
        const own = yield* openWorkspace(gus);
        const joined = yield* openWorkspace(owner);
        yield* joinWorkspace(joined, gus);
        const path = "/api/live/workspaces";

        const chiefs = db
          .select({
            organizationId: agentTable.organizationId,
            servesUserId: agentTable.servesUserId,
          })
          .from(agentTable)
          .where(eq(agentTable.userId, gus));

        assert.deepEqual(yield* chiefs, []);
        assert.equal((yield* ask({ bearer: gus, path })).status, HOSTED_HTTP_STATUS.OK);
        assert.equal((yield* ask({ bearer: gus, path })).status, HOSTED_HTTP_STATUS.OK);

        const made = yield* chiefs;

        // Note that the read makes the account its personal workspace too, so each of its workspaces is read back.
        const memberships = yield* db
          .select({ organizationId: member.organizationId })
          .from(member)
          .where(eq(member.userId, gus));

        const workspaceIds = memberships.map((each) => each.organizationId).toSorted();

        assert.ok(workspaceIds.includes(own) && workspaceIds.includes(joined));
        assert.deepEqual(made.map((chief) => chief.organizationId).toSorted(), workspaceIds);
        assert.ok(made.every((chief) => chief.servesUserId === gus));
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
        assert.deepEqual(yield* ask({ bearer: outsider, path }), {
          status: HOSTED_HTTP_STATUS.NOT_FOUND,
          body: { error: HOSTED_API_ERROR.NOT_FOUND },
        });
        // A read started for another account is signed out, before the workspace is looked at.
        assert.equal(
          (yield* ask({ bearer: owner, forUser: outsider, path })).status,
          HOSTED_HTTP_STATUS.UNAUTHORIZED,
        );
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
    "a member is answered their workspace's active Sentry installations, its Slack bot's team, default repository, and channels' repositories, and whether the deployment holds each integration; another workspace's never appear, an outsider is not found, and a read named for another account is signed out",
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
        yield* linkSlackInstallation({
          organizationId: workspaceId,
          teamId: "T0001",
          teamName: "Acme",
          userId: owner,
        });
        yield* writeSlackDefaultRepository(workspaceId, "acme/relay");
        yield* writeSlackChannelRepository(workspaceId, "C0001", "acme/api");
        yield* linkSlackInstallation({
          organizationId: elsewhere,
          teamId: "T0001",
          teamName: "Acme",
          userId: outsider,
        });
        yield* writeSlackChannelRepository(elsewhere, "C0001", "globex/web");
        const path = `/api/live/workspace-integrations?workspaceId=${workspaceId}`;

        const read = (bearer: string) =>
          Effect.gen(function* () {
            const polled = yield* ask({ bearer, path });
            assert.equal(polled.status, HOSTED_HTTP_STATUS.OK);

            const answer = Schema.decodeUnknownSync(WORKSPACE_INTEGRATIONS_READ.answer)(
              polled.body,
            );

            assert.equal(answer.url, LIVE_POLL_URL);

            const rows = Schema.decodeUnknownSync(WORKSPACE_INTEGRATIONS_READ.rows)({
              sentryInstallations: answer.queries.sentryInstallations.rows,
              slackInstallation: answer.queries.slackInstallation.rows,
              slackChannelRepositories: answer.queries.slackChannelRepositories.rows,
            });

            return workspaceIntegrationsOfLive(answer, rows);
          });

        const expected = {
          sentry: {
            configured: true,
            installations: [{ installationId: active, account: "acme" }],
          },
          slack: {
            configured: false,
            team: { id: "T0001", name: "Acme" },
            defaultRepository: "acme/relay",
            channelRepositories: { C0001: "acme/api" },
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
        yield* rememberMemory(workspaceId, keeper, "Deployments go out from main.", undefined);
        yield* rememberMemory(elsewhere, outsider, "Pricing lives in billing.", undefined);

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

            return memoriesOfLiveRows(memories).map((memory) => [
              memory.text,
              memory.keptBy?.name,
              memory.forgettable,
            ]);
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

  it.effect(
    "a read naming a Manager answers that Manager's own memories alone, and the workspace's read none of them",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const [owner, teammate] = [`user-${randomUUID()}`, `user-${randomUUID()}`];

        for (const id of [owner, teammate]) {
          yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });
        }

        const workspaceId = yield* openWorkspace(owner);
        yield* joinWorkspace(workspaceId, teammate);

        const managerId = Option.getOrThrow(
          yield* createAgent(owner, {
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

        yield* rememberMemory(workspaceId, owner, "Deployments go out from main.", undefined);
        yield* rememberMemory(
          workspaceId,
          owner,
          "Dana wants a digest each Friday.",
          undefined,
          undefined,
          { kind: MEMORY_SCOPE.MANAGER, managerId },
        );

        const read = (query: string) =>
          Effect.gen(function* () {
            const polled = yield* ask({
              bearer: teammate,
              path: `/api/live/workspace-memories?workspaceId=${workspaceId}${query}`,
            });

            assert.equal(polled.status, HOSTED_HTTP_STATUS.OK);
            const answer = Schema.decodeUnknownSync(WORKSPACE_MEMORIES_READ.answer)(polled.body);

            const { memories } = Schema.decodeUnknownSync(WORKSPACE_MEMORIES_READ.rows)({
              memories: answer.queries.memories.rows,
            });

            return memoriesOfLiveRows(memories).map((memory) => memory.text);
          });

        assert.deepEqual(yield* read(""), ["Deployments go out from main."]);
        assert.deepEqual(yield* read(`&managerId=${managerId}`), [
          "Dana wants a digest each Friday.",
        ]);
      }),
  );

  it.effect(
    "a memory names the agent, line, and task its words came from only to a member who may open that task, and counts its recalls over the last thirty days",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const [keeper, teammate] = [`user-${randomUUID()}`, `user-${randomUUID()}`];

        for (const id of [keeper, teammate]) {
          yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });
        }

        const workspaceId = yield* openWorkspace(keeper);
        yield* joinWorkspace(workspaceId, teammate);

        const { id: taskId } = yield* createTask(keeper, {
          organizationId: workspaceId,
          name: "Flaky tests",
        });

        const agentId = yield* openTaskAgent(keeper, workspaceId, taskId);
        const line = randomUUID();

        const kept = yield* rememberMemory(
          workspaceId,
          keeper,
          "Deployments go out from main.",
          undefined,
          { agentId, messageId: line },
        );

        assert.ok("memory" in kept);
        // Two recalls, one now and one past the window, on the clock the read serves its window from, moved on so neither falls before the epoch.
        yield* TestClock.adjust(Duration.days(60));
        const now = yield* Clock.currentTimeMillis;
        yield* db.insert(memoryRecall).values(
          [now, now - Duration.toMillis(Duration.days(31))].map((at) => ({
            organizationId: workspaceId,
            memoryId: kept.memory.id,
            recalledAt: new Date(at),
          })),
        );

        const read = (bearer: string) =>
          Effect.gen(function* () {
            const polled = yield* ask({
              bearer,
              path: `/api/live/workspace-memories?workspaceId=${workspaceId}`,
            });

            assert.equal(polled.status, HOSTED_HTTP_STATUS.OK);
            const answer = Schema.decodeUnknownSync(WORKSPACE_MEMORIES_READ.answer)(polled.body);

            const { memories } = Schema.decodeUnknownSync(WORKSPACE_MEMORIES_READ.rows)({
              memories: answer.queries.memories.rows,
            });

            return memoriesOfLiveRows(memories).map((memory) => [
              memory.source,
              memory.recalls30d,
              memory.lastRecalledAt,
            ]);
          });

        const shared = yield* read(teammate);
        // The task moves onto its starter's own GitHub token, which the teammate has none of.
        yield* db
          .update(task)
          .set({ githubAccess: GITHUB_ACCESS.TOKEN })
          .where(eq(task.id, taskId));

        const source = { agentId, messageId: line, taskId, taskName: "Flaky tests" };
        assert.deepEqual(shared, [[source, 1, now]]);
        assert.deepEqual(yield* read(keeper), [[source, 1, now]]);
        assert.deepEqual(yield* read(teammate), [[null, 1, now]]);
      }),
  );
});

it.layer(getTestDB())("the account's hosts' live read", (it) => {
  it.effect(
    "the account is answered its own hosts polled, with the install script's address, never a teammate's, a host it removed no more, and one whose box never collected its secret until its pairing lapses",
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
            yield* enrollOwnDevice(userId, {
              id,
              version: "0.5.0",
              secretHash: `secret-${randomUUID()}`,
              machine: { name, platform: DEVICE_PLATFORM.LINUX, arch: DEVICE_ARCH.X64 },
            });

            return id;
          });

        yield* enrolled(owner, "fra-03");
        const removed = yield* enrolled(owner, "ams-01");
        yield* enrolled(teammate, "teammate-box");
        yield* removeHost(owner, removed);
        const userCode = randomUUID();
        yield* openHostPairing({
          pollSecretHash: `poll-${randomUUID()}`,
          userCode,
          name: "lis-02",
          platform: DEVICE_PLATFORM.LINUX,
          arch: DEVICE_ARCH.X64,
          version: "0.5.0",
          ip: null,
        });
        yield* approveHostPairing(owner, userCode, randomUUID());

        const polled = yield* ask({ bearer: owner, path: "/api/live/hosts" });
        assert.equal(polled.status, HOSTED_HTTP_STATUS.OK);
        const answer = Schema.decodeUnknownSync(HOSTS_READ.answer)(polled.body);

        const { hosts } = Schema.decodeUnknownSync(HOSTS_READ.rows)({
          hosts: answer.queries.hosts.rows,
        });

        assert.equal(answer.url, LIVE_POLL_URL);
        assert.equal(answer.installScriptUrl, "https://app.test/install.sh");
        // Note that a pairing started at the test clock's zero lapses ten minutes on.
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
          installSkill(userId, {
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
          });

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

            return installedSkillsOfLiveRows(skills).map((skill) => [
              skill.name,
              skill.scope,
              skill.manageable,
            ]);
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

it.layer(getTestDB())("the account's sidebar's live read", (it) => {
  it.effect(
    "the account's sidebar is answered polled as its sections, the tasks in them, and its pins",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const path = "/api/live/sidebar";
        const polled = yield* ask({ bearer: dana, path });
        assert.equal(polled.status, HOSTED_HTTP_STATUS.OK);
        const answer = Schema.decodeUnknownSync(SIDEBAR_READ.answer)(polled.body);
        assert.equal(answer.url, LIVE_POLL_URL);
        assert.deepEqual(Object.keys(answer.queries).toSorted(), [
          "agentEntries",
          "entries",
          "pins",
          "sections",
        ]);

        for (const [part, query] of Object.entries(answer.queries)) {
          assert.deepEqual(query.rows, [], `${part} holds nothing yet`);
        }

        assert.equal(
          (yield* ask({ bearer: dana, forUser: "user-erin", path })).status,
          HOSTED_HTTP_STATUS.UNAUTHORIZED,
        );
      }),
  );
});

const RELAY = { owner: "Acme", name: "Relay" } as const;
const RELAY_FULL_NAME = `${RELAY.owner}/${RELAY.name}`;

/** The one installation the chapters' read reaches the repository through. */
const RELAY_INSTALLATION: InstallationFixture = {
  id: 9_300,
  login: RELAY.owner,
  repositories: [RELAY],
};

/** A deployment that seals members' API keys under the fixture ring and holds nothing else. */
const CHAPTERS_ENVIRONMENT: HostedEnvironmentValues = {
  posthogPersonalApiKey: undefined,
  posthogProjectId: undefined,
  posthogApiHost: undefined,
  posthogProjectApiKey: undefined,
  posthogIngestHost: undefined,
  cronSecret: undefined,
  githubWebhookSecret: undefined,
  providerKeyEncryptionKeys: AGENT_KEY_RING,
  titleAnthropicApiKey: undefined,
  previewApiKeys: {},
};

/** The procedures answering a pull request's chapters as `bearer`, over the store and GitHub: through an agent, or by the workspace, repository, and number. */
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

it.layer(getTestDB())("the account's integrations' live read", (it) => {
  it.effect(
    "an account is answered its own rows polled, each where it stands as stored and a sign-in past its window not pending, with the providers it is offered; another account's never, and a read naming another account is signed out",
    () =>
      Effect.gen(function* () {
        const { LINEAR, NOTION, POSTHOG } = INTEGRATION_PROVIDER;
        const dana = yield* openUser;
        const eli = yield* openUser;
        // A first sign-in begun sixteen minutes before the read, past its window, never completed; and one begun five minutes before it, within it.
        yield* beginIntegrationSignIn(dana, firstIntegrationAccount(dana, POSTHOG), "state-lapsed");
        yield* TestClock.adjust(Duration.minutes(11));
        yield* beginIntegrationSignIn(dana, firstIntegrationAccount(dana, LINEAR), "state-linear");
        yield* completeIntegrationSignIn(dana, LINEAR, "state-linear", "Acme");
        yield* beginIntegrationSignIn(dana, firstIntegrationAccount(dana, NOTION), "state-notion");
        yield* beginIntegrationSignIn(eli, firstIntegrationAccount(eli, LINEAR), "state-eli");
        yield* TestClock.adjust(Duration.minutes(5));

        const answered = yield* ask({ bearer: dana, path: "/api/live/integration-statuses" });
        assert.equal(answered.status, HOSTED_HTTP_STATUS.OK);
        const answer = Schema.decodeUnknownSync(INTEGRATION_STATUSES_READ.answer)(answered.body);
        assert.equal(answer.url, LIVE_POLL_URL);
        assert.deepEqual(
          integrationLiveRowsOf(answer.queries.connections.rows ?? [])
            .map((row) => [row.connection, row.label, row.status])
            .toSorted(([a], [b]) => String(a).localeCompare(String(b))),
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
          claimChapterGeneration({
            organizationId,
            repository: RELAY_FULL_NAME,
            pullRequestNumber: 7,
            baseSha: "ba5e000",
            headSha,
            requestedBy,
            now: new Date(at),
          });

        yield* claimed(task.workspaceId, owner, "c0ffee1", 1_000);
        // The stranger's own workspace claims the same pull request later, which no read through the agent may answer.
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
        // Read by the repository and number, the pull request answers the same chapters as through the agent.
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

        yield* notePullRequestsMoved(
          repositoryId,
          [{ number: 7, head: { ref: "invitations", sha: "c0ffee1" } }],
          new Date(1_000),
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
          Option.some({ movedAt: 1_000, headSha: "c0ffee1" }),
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

/** A live read at `path` asked as `bearer`, polled, in delta mode past `sync` where it names one ("" for none yet), on the test's clock and on `hub` where one is named; its answer's body. */
const askHeld = (
  bearer: string,
  path: string,
  sync?: string,
  hub?: SyncService,
  paging?: {
    readonly page?: string;
    readonly build?: Readonly<Record<string, string>>;
    /** The settled id a first page was healed at (`FirstPagesHealedAt`); none, below every id the test's database names. */
    readonly healedAt?: number;
  },
) =>
  Effect.gen(function* () {
    const services = Layer.mergeAll(
      Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
      Layer.succeed(Database, yield* Database),
      // The test's own clock, so a held poll is moved by `TestClock` rather than waited out.
      Layer.succeed(Clock.Clock, yield* Clock.Clock),
      hub === undefined ? Layer.empty : Layer.succeed(Sync, hub),
      Layer.succeed(FirstPagesHealedAt, paging?.healedAt ?? 0),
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

    assert.equal(response.status, HOSTED_HTTP_STATUS.OK);
    const body: unknown = JSON.parse(yield* Effect.promise(() => response.text()));

    return body;
  });

/** The headers of a build that follows no pages, which a read asks as where it names none. */
const UNPAGED_BUILD = {
  [CLIENT_HEADER.CLIENT]: "desktop/0.47.0",
  [CLIENT_HEADER.API_VERSION]: "11",
};

/** The headers of a build past every hosted API version, as one that reads pages sends. */
const PAGED_BUILD = { [CLIENT_HEADER.CLIENT]: "ios/1.0", [CLIENT_HEADER.API_VERSION]: "13" };

/** The task list asked as a reader that follows pages, as `bearer`, past `sync`, from the first page or the page `page` names, its parts decoded. */
const askTaskPage = (bearer: string, sync: string, page: string = LIVE_FIRST_PAGE) =>
  Effect.map(
    askHeld(bearer, "/api/live/tasks", sync, undefined, { page }),
    (body) => Schema.decodeUnknownSync(TASK_LIST_READ.answer)(body).queries,
  );

/** Tasks of the member's own test workspace, written in one statement, each made at the instant beside its name, so a test stands more than a page of them in a moment; their ids. */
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

/** The task list asked as `bearer`, in delta mode past `sync` where it names one, on `hub` where one is named, its parts decoded. */
const askTasks = (bearer: string, sync?: string, hub?: SyncService) =>
  Effect.map(
    askHeld(bearer, "/api/live/tasks", sync, hub),
    (body) => Schema.decodeUnknownSync(TASK_LIST_READ.answer)(body).queries,
  );

/**
 * Sync with no hub, each held read's watch waiting on the clock alone, and
 * each wait announced on `looking` once the clock holds it, so a test moves
 * the clock only once the look before it found nothing moved.
 */
const lookingOn = (looking: Queue.Queue<void>): SyncService => ({
  watch: (_topics, fallback) => {
    const watch = clockWatch(fallback);

    return Effect.succeed({
      ...watch,
      next: Effect.gen(function* () {
        const waiting = yield* Effect.forkChild(watch.next, { startImmediately: true });
        yield* Queue.offer(looking, undefined);

        return yield* Fiber.join(waiting);
      }),
    });
  },
});

/** Each part's row ids, as a delta answers its rows. */
// SAFETY: a part's rows are the read's own rows, each keyed by its `id`.
const idsOf = (part: { readonly rows?: readonly unknown[] }) =>
  (part.rows ?? []).map((row) => (row as { readonly id: string }).id).toSorted();

/** The agent's conversation. */
const conversationOf = (agentId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const [agent] = yield* db
      .select({ conversationId: agentTable.conversationId })
      .from(agentTable)
      .where(eq(agentTable.id, agentId));

    return agent?.conversationId ?? assert.fail("no such agent");
  });

/** A turn of the agent's starting, as the writer opens one. */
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

/** A message of the developer's to the agent, written as its row alone. */
const messageWritten = (userId: string, agentId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const now = new Date(yield* Clock.currentTimeMillis);
    yield* db.insert(messages).values({
      userId,
      conversationId: yield* conversationOf(agentId),
      seq: 1,
      clientId: randomUUID(),
      role: MESSAGE_ROLE.USER,
      parts: [{ type: "text", text: "Rebase on main" }],
      createdAt: now,
      placedAt: now,
    });
  });

/** The agent's row among a part's rows, as the task list reads it. */
// SAFETY: a part's rows are the read's own rows, each keyed by its `id`, an agent's carrying its sandbox's state.
const agentRowOf = (part: { readonly rows?: readonly unknown[] }, agentId: string) =>
  (part.rows ?? []).find((row) => (row as { readonly id: string }).id === agentId) as
    | { readonly sandboxOpen?: boolean; readonly sandboxState?: string | null }
    | undefined;

it.layer(getTestDB())("the task list's live read in delta mode", (it) => {
  it.effect(
    "a build that reads pages is answered whole a page at a time, the newest first, and a write between pages arrives past the first page's id",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        // Note that the tasks are made after the clock's now, where the store makes its own, and two share each instant, so a page that ends between them reads the second by its id.
        const base = (yield* Clock.currentTimeMillis) + 86_400_000;

        const made = Array.from(
          { length: 80 },
          (_, at) => [`Task ${at}`, new Date(base + Math.floor(at / 2) * 1_000)] as const,
        );

        const { seed, workspaceId, ids } = yield* writeTasks(dana, made);
        const agentId = yield* openTaskAgent(dana, workspaceId, seed);

        const first = yield* askTaskPage(dana, "");
        const at = first.tasks.sync?.next;
        const page = first.tasks.sync?.page;
        assert.ok(at !== undefined && page !== undefined);
        assert.equal(first.tasks.snapshot, undefined);
        assert.deepEqual(idsOf(first.tasks), ids.toSorted());
        assert.deepEqual(idsOf(first.agents), []);

        const renamed = ids[0] ?? "";
        yield* updateTask(dana, renamed, { name: "Renamed between pages" });
        const last = yield* askTaskPage(dana, "", page);
        assert.deepEqual(idsOf(last.tasks), [seed]);
        assert.deepEqual(idsOf(last.agents), [agentId]);
        assert.equal(last.tasks.sync?.next, at);
        assert.equal(last.tasks.sync?.page, undefined);
        assert.equal(last.tasks.snapshot, `${at}:${at}:`);

        const caught = yield* askTasks(dana, at);
        assert.deepEqual(idsOf(caught.tasks), [renamed]);
      }),
  );

  it.effect(
    "a read that names no page is answered the task list whole in one answer, past a page's length, whatever hosted API version its build sends",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const base = (yield* Clock.currentTimeMillis) + 86_400_000;

        const { seed, ids } = yield* writeTasks(
          dana,
          Array.from(
            { length: 80 },
            (_, at) => [`Task ${at}`, new Date(base + at * 1_000)] as const,
          ),
        );

        const answer = Schema.decodeUnknownSync(TASK_LIST_READ.answer)(
          yield* askHeld(dana, "/api/live/tasks", "", undefined, { build: PAGED_BUILD }),
        ).queries;

        assert.equal(answer.tasks.sync?.page, undefined);
        assert.deepEqual(idsOf(answer.tasks), [seed, ...ids].toSorted());
      }),
  );

  it.effect(
    "a build updated from one answered first pages it never followed, past a sync id it kept from before they stopped, is answered the task list whole",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const kept = yield* startTask(dana, { name: "Teammate invitations" });
        const past = (yield* askTasks(dana, "")).tasks.sync?.next;
        assert.ok(past !== undefined);

        const answer = Schema.decodeUnknownSync(TASK_LIST_READ.answer)(
          yield* askHeld(dana, "/api/live/tasks", past, undefined, {
            build: PAGED_BUILD,
            healedAt: Number(past) + 1,
          }),
        ).queries;

        assert.equal(answer.tasks.sync?.past, undefined);
        assert.deepEqual(idsOf(answer.tasks), [kept.id]);
      }),
  );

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

        // Note that Eli's is made, renamed, and moves past Dana's sync id, so each write to its row names it to her topics.
        const elis = yield* openChiefOfStaff(eli, workspaceId);
        yield* renameAgent(eli, elis.id, "Eli's own");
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
        yield* TestClock.adjust(Duration.seconds(25));
        const held = yield* Fiber.join(quiet);
        assert.deepEqual(
          Object.values(held).flatMap((part) => idsOf(part)),
          [],
          "a hold nothing moved ends with nothing",
        );
        assert.equal(held.tasks.sync?.past, next);
      }),
  );

  it.effect(
    "a Done task past the live window leaves with its unpin, and its agent with the agent's, each answered gone, and the pin back brings both",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const shipped = yield* startTask(dana, { name: "Old invitations" });
        const agentId = yield* openTaskAgent(dana, shipped.workspaceId, shipped.id);
        const db = yield* Database;
        yield* db
          .update(task)
          .set({ status: TASK_STATUS.DONE, updatedAt: new Date(0), completedAt: new Date(0) })
          .where(eq(task.id, shipped.id));
        yield* updateTask(dana, shipped.id, { pinned: true });
        yield* pinAgent(dana, agentId, true);
        // The list is read years after the rows were written, so the task stands only by its pins.
        yield* TestClock.setTime(Date.parse("2040-01-01T00:00:00Z"));
        const whole = yield* askTasks(dana, "");
        assert.deepEqual(idsOf(whole.tasks), [shipped.id]);
        assert.deepEqual(idsOf(whole.agents), [agentId]);

        yield* updateTask(dana, shipped.id, { pinned: false });
        yield* pinAgent(dana, agentId, false);
        const unpinned = yield* askTasks(dana, whole.tasks.sync?.next);
        assert.deepEqual(unpinned.tasks.gone, [shipped.id]);
        assert.deepEqual(unpinned.agents.gone, [agentId]);

        yield* updateTask(dana, shipped.id, { pinned: true });
        const repinned = yield* askTasks(dana, unpinned.tasks.sync?.next);
        assert.deepEqual(idsOf(repinned.tasks), [shipped.id]);
        assert.deepEqual(idsOf(repinned.agents), [agentId]);
      }),
  );

  it.effect(
    "a runtime session claimed moves its agent in the next delta, which reads its sandbox open",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const started = yield* startTask(dana, { name: "Teammate invitations" });
        const agentId = yield* openTaskAgent(dana, started.workspaceId, started.id);
        const whole = yield* askTasks(dana, "");
        const past = whole.agents.sync?.next;
        assert.ok(past !== undefined);
        assert.equal(agentRowOf(whole.agents, agentId)?.sandboxOpen, false);

        yield* claimRuntimeSession(
          { userId: dana, conversationId: yield* conversationOf(agentId) },
          "session-1",
          new Date(yield* Clock.currentTimeMillis),
        );
        // Note that the hold is let run to its end, so a claim no log row records answers nothing moved rather than holding the test.
        const asked = yield* Effect.forkChild(askTasks(dana, past));
        yield* TestClock.adjust(Duration.seconds(25));
        const moved = yield* Fiber.join(asked);

        assert.deepEqual(idsOf(moved.agents), [agentId]);
        assert.equal(agentRowOf(moved.agents, agentId)?.sandboxOpen, true);
      }),
  );

  it.effect(
    "a boot of the agent's current sandbox written alone moves its agent in the next delta, which reads it booting",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const started = yield* startTask(dana, { name: "Teammate invitations" });
        const agentId = yield* openTaskAgent(dana, started.workspaceId, started.id);
        const now = new Date(yield* Clock.currentTimeMillis);
        yield* claimRuntimeSession(
          { userId: dana, conversationId: yield* conversationOf(agentId) },
          "session-1",
          now,
        );
        const whole = yield* askTasks(dana, "");
        const past = whole.agents.sync?.next;
        assert.ok(past !== undefined);
        assert.equal(agentRowOf(whole.agents, agentId)?.sandboxState, null);

        yield* recordAgentSandboxBooting(agentId, agentSandboxName("session-1"), now);
        // Note that the hold is let run to its end, so a write no log row records answers nothing moved rather than holding the test.
        const asked = yield* Effect.forkChild(askTasks(dana, past));
        yield* TestClock.adjust(Duration.seconds(25));
        const moved = yield* Fiber.join(asked);

        assert.deepEqual(idsOf(moved.agents), [agentId]);
        assert.equal(agentRowOf(moved.agents, agentId)?.sandboxState, SANDBOX_STATE.BOOTING);
      }),
  );

  it.effect(
    "another account's message answers no held poll, which answers once a row of the reader's moves, past the reader's own id",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const erin = yield* openUser;
        // Note that dana's workspace stands first, since the membership that makes it answers her whole.
        yield* startTask(dana, { name: "Teammate invitations" });
        const erins = yield* startTask(erin, { name: "Billing" });
        const erinsAgent = yield* openTaskAgent(erin, erins.workspaceId, erins.id);
        const past = (yield* askTasks(dana, "")).tasks.sync?.next;
        assert.ok(past !== undefined);
        const looking = yield* Queue.unbounded<void>();

        const asked = yield* Effect.forkChild(askTasks(dana, past, lookingOn(looking)), {
          startImmediately: true,
        });

        yield* Queue.take(looking);

        yield* messageWritten(erin, erinsAgent);
        yield* TestClock.adjust(Duration.seconds(1));

        const answered = yield* Effect.raceFirst(
          Effect.as(Fiber.await(asked), true),
          Effect.as(Queue.take(looking), false),
        );

        assert.ok(!answered, "the poll holds past another account's message");

        const added = yield* startTask(dana, { name: "Onboarding" });
        yield* TestClock.adjust(Duration.seconds(1));
        const moved = yield* Fiber.join(asked);

        assert.deepEqual(idsOf(moved.tasks), [added.id]);
        assert.deepEqual(idsOf(moved.agents), []);
        assert.equal(moved.tasks.sync?.past, past);
      }),
  );

  it.effect.each([
    { case: "past an id below the oldest the log kept", joins: false },
    { case: "whose membership moved", joins: true },
  ])("a reader $case is answered whole, with the sync id to ask past next", ({ joins }) =>
    Effect.gen(function* () {
      const dana = yield* openUser;
      const started = yield* startTask(dana, { name: "Teammate invitations" });
      const past = (yield* askTasks(dana, "")).tasks.sync?.next;
      assert.ok(past !== undefined);

      if (joins) yield* joinWorkspace(yield* openWorkspace(yield* openUser), dana);

      const answered = yield* askTasks(dana, joins ? past : "1");

      assert.deepEqual(idsOf(answered.tasks), [started.id]);
      assert.equal(answered.tasks.sync?.past, undefined);
      assert.ok(answered.tasks.sync?.next !== undefined);
    }),
  );
});

/** The account's inbox items asked as `bearer` in delta mode past `sync` ("" for none yet), its parts decoded. */
const askItems = (bearer: string, sync: string) =>
  Effect.map(
    askHeld(bearer, "/api/live/inbox-items", sync),
    (body) => Schema.decodeUnknownSync(INBOX_ITEMS_READ.answer)(body).queries,
  );

/** An item of an agent of the member's on a task of theirs, the agent's message opening its thread; the item's id. */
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

/** The client keys of a messages part's rows, as the reader's own messages carry them. */
// SAFETY: a messages part's rows are the read's own rows, each carrying its client key.
const clientKeysOf = (part: { readonly rows?: readonly unknown[] }) =>
  (part.rows ?? []).map((row) => (row as { readonly clientKey: string | null }).clientKey);

it.layer(getTestDB())("the account's inbox items' live read in delta mode", (it) => {
  it.effect("a build that reads pages is answered each item with its stamp and thread", () =>
    Effect.gen(function* () {
      const dana = yield* openUser;
      const itemId = yield* openItem(dana);

      const answered = Schema.decodeUnknownSync(INBOX_ITEMS_READ.answer)(
        yield* askHeld(dana, "/api/live/inbox-items", "", undefined, { page: LIVE_FIRST_PAGE }),
      ).queries;

      assert.deepEqual(idsOf(answered.stamps), [itemId]);
      assert.deepEqual(idsOf(answered.items), [itemId]);
      assert.ok(clientKeysOf(answered.messages).length > 0, "the item's thread comes with it");
      assert.ok(answered.items.sync?.next !== undefined);
      assert.equal(answered.items.sync?.page, undefined);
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
        yield* markInboxItemRead(dana, itemId);
        const moved = yield* askItems(dana, past);

        assert.deepEqual(
          [idsOf(moved.stamps), moved.stamps.gone, idsOf(moved.items), moved.items.gone],
          [[itemId], undefined, [itemId], undefined],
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
          Option.isSome(yield* postInboxMessage(dana, itemId, { text: "On it", clientKey })),
        );
        const whole = yield* askItems(dana, "");
        const past = whole.stamps.sync?.next;
        assert.ok(past !== undefined);
        assert.ok(clientKeysOf(whole.messages).includes(clientKey), "the message stands");

        yield* withdrawInboxMessage(dana, itemId, clientKey);
        yield* markInboxItemRead(erin, erinsItem);
        // Note that the hold is let run to its end, so a withdrawal no row the read takes records answers nothing moved rather than holding the test.
        const asked = yield* Effect.forkChild(askItems(dana, past));
        yield* TestClock.adjust(Duration.seconds(25));
        const moved = yield* Fiber.join(asked);

        assert.deepEqual(idsOf(moved.stamps), [itemId]);
        assert.deepEqual(idsOf(moved.items), [itemId]);
        assert.ok(!clientKeysOf(moved.messages).includes(clientKey), "the message is withdrawn");
        assert.ok(clientKeysOf(moved.messages).length > 0, "the item's thread comes whole");
        assert.equal(moved.items.sync?.past, past);
      }),
  );
});
