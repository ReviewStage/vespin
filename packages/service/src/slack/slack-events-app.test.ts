import assert from "node:assert/strict";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { writeAccountPreferences } from "@repo/database/models/account-store";
import {
  createAgent,
  readAgentOfConversation,
  readChosenIdHolder,
} from "@repo/database/models/agent-store";
import { chiefOfStaffOf } from "@repo/database/models/chief-of-staff";
import { parseKeyRing } from "@repo/database/models/provider-key-seal";
import { claimRuntimeSession } from "@repo/database/models/recorded-session";
import {
  linkSlackInstallation,
  recordSlackAgentThread,
  recordSlackMemberLookup,
  saveSlackBotToken,
  touchSlackAgentThread,
  workspaceSlackInstallation,
} from "@repo/database/models/slack-installation-store";
import {
  createSlackManagerApp,
  installSlackManagerApp,
  slackManagerAppOfAgent,
} from "@repo/database/models/slack-manager-app-store";
import { type SettledAgentTurn, storeWriter } from "@repo/database/models/writer";
import { agentTable } from "@repo/database/schemas/agent";
import { organization, user } from "@repo/database/schemas/auth";
import { inboxItem } from "@repo/database/schemas/inbox";
import { chatColumns, inboxMessage } from "@repo/database/schemas/inbox-message";
import { slackAgentThread } from "@repo/database/schemas/slack-installation";
import { messages } from "@repo/database/schemas/storage";
import {
  CONVERSATION_RUNTIME,
  MESSAGE_SENDER,
  SLACK_MANAGER_APP_STATE,
  SLACK_THREAD_ORIGIN,
} from "@repo/database/storage-vocabulary";
import {
  getTestDB,
  joinWorkspace,
  openManagerAgent,
  openRunningTurn,
  startTask,
} from "@repo/database/testing";
import { AGENT_ATTACHMENT_TYPE, AGENT_PAYER, MANAGER_ROLE } from "@repo/features/agent-wire";
import { INBOX_ASK, INBOX_ASK_STATUS, INBOX_REPLY } from "@repo/features/inbox-wire";
import { encodeMention, MENTION_KIND } from "@repo/features/mention-link";
import { AGENT_DEFAULT_CHOICE, MODEL_PROVIDER } from "@repo/features/models-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { MESSAGE_CHANNEL, TURN_STATUS, type WireRecord } from "@repo/wire";
import { m4aBytes, mp4Bytes } from "@repo/wire/testing";
import { and, eq, isNotNull } from "drizzle-orm";
import {
  Clock,
  ConfigProvider,
  DateTime,
  Effect,
  Layer,
  Option,
  Redacted,
  Result,
  Schema,
} from "effect";
import { HttpRouter } from "effect/http";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { AGENT_CALLER } from "../agents/agent-tools.js";
import { runSendToUser } from "../agents/coder-host/send-to-user-tool.js";
import { CODER_TOOL_SET } from "../agents/coder-host/tool-set.js";
import { runOnMacTool } from "../agents/machine-command.js";
import { rememberProvenance } from "../agents/memory-provenance.js";
import { unparsedWire } from "../core.js";
import { HostedEnvironment, type HostedEnvironmentValues } from "../environment.js";
import { type AfterResponse, keptAfterResponse } from "../http/after-response.js";
import { HOSTED_API_ERROR, HOSTED_HTTP_STATUS } from "../http/http.js";
import { editInboxMessage, postInboxThread, readInboxItem } from "../inbox/inbox-store.js";
import { modelCatalogOf } from "../providers/model-catalog.js";
import { connectAgentApiKeys } from "../testing/agent-credentials.js";
import { fakeAgentSessions } from "../testing/agents-app-support.js";
import { memoryBlobStore } from "../testing/blob-store-fake.js";
import {
  githubReaching,
  type InstallationFixture,
  openGithubUser,
} from "../testing/github-app-fake.js";
import { CONNECTOR_ASKED_NOTHING, integrationConnectOf } from "../testing/integration-connect.js";
import { recordingHarness } from "../testing/native-harness-fake.js";
import { slackFileTransferFake } from "../testing/slack-file-transfer-fake.js";
import { SentryApp, sentryAppService } from "../triggers/sentry/sentry-app-config.js";
import { postTurnToSlack } from "./slack-agent-starts.js";
import { runReactSlack } from "./slack-agent-tools.js";
import { SlackBot, type SlackWebApi, slackBotOver } from "./slack-bot.js";
import { SlackChoiceSchema } from "./slack-chat-asks.js";
import { editChatAnswerInSlack, postChatReplyToSlack } from "./slack-chat-mirror.js";
import { slackEventsApp, slackManagerEventsApp } from "./slack-events-app.js";
import { runSendSlackMessage } from "./slack-message-tool.js";

const SUITE = Layer.merge(getTestDB(), memorySandbox().layer);

const postedOnSlack = (turn: SettledAgentTurn) =>
  Effect.flatMap(readAgentOfConversation(turn.userId, turn.conversationId), (agent) =>
    postTurnToSlack(turn, agent),
  );

const ORIGIN = "https://app.test";
const EVENTS = "/api/slack/events";
const SIGNING_SECRET = "slack-signing-secret-fixture";
const MANAGER_SIGNING_SECRET = "slack-manager-signing-secret-fixture";
const KEY_RING = Redacted.make(`1:${randomBytes(32).toString("base64")}`);
const RING = Result.getOrThrow(parseKeyRing(KEY_RING));

const SLACK_HEADER = {
  TIMESTAMP: "x-slack-request-timestamp",
  SIGNATURE: "x-slack-signature",
} as const;

const OUTSIDE_SLACK_USER = {
  ID: "U0OUTSIDE",
  NAME: "Hunter *ops*",
  AVATAR: "https://avatars.slack-edge.com/2026-01-01/hunter_192.png",
} as const;

interface SlackCall {
  readonly method: string;
  readonly args: Readonly<Record<string, string>>;
}

function fakeSlack(
  calls: SlackCall[],
  postedTs = "1700000000.000100",
  replyThreads: Readonly<Record<string, string>> = {},
): SlackWebApi {
  return (method, args) => {
    calls.push({ method, args });

    switch (method) {
      case "auth.test":
        return Effect.succeed({ ok: true, team_id: "T0001", team: "Team", user_id: "UBOT" });
      case "users.lookupByEmail":
        return Effect.succeed({ ok: true, user: { id: `U-${args.email}` } });
      case "users.info": {
        const email = args.user?.startsWith("U-") ? args.user.slice(2) : undefined;
        const outside = args.user === OUTSIDE_SLACK_USER.ID;

        return Effect.succeed({
          ok: true,
          user: {
            profile: outside
              ? { display_name: OUTSIDE_SLACK_USER.NAME, image_192: OUTSIDE_SLACK_USER.AVATAR }
              : email === undefined
                ? {}
                : { email },
          },
        });
      }

      case "conversations.info":
        return Effect.succeed({ ok: true, channel: { name: "feedback" } });
      case "chat.getPermalink": {
        const thread = args.message_ts === undefined ? undefined : replyThreads[args.message_ts];
        const query = thread === undefined ? "" : `?thread_ts=${thread}`;

        return Effect.succeed({
          ok: true,
          permalink: `https://team.slack.com/archives/${args.channel}/p${args.message_ts?.replace(".", "")}${query}`,
        });
      }

      case "conversations.open":
        return Effect.succeed({ ok: true, channel: { id: "D0001" } });
      case "conversations.list":
        return Effect.succeed({
          ok: true,
          channels: [{ id: "C0001", name: "feedback", is_member: true }],
        });
      case "chat.postMessage":
        return Effect.succeed({ ok: true, channel: args.channel ?? "D0001", ts: postedTs });
      case "files.getUploadURLExternal":
        return Effect.succeed({
          ok: true,
          upload_url: "https://files.slack.test/upload",
          file_id: `F-${args.filename}`,
        });
      case "files.info":
        return Effect.succeed({
          ok: true,
          file: { shares: { public: { C0001: [{ ts: postedTs }] } } },
        });
      default:
        return Effect.succeed({ ok: true });
    }
  };
}

const FILE_TRANSFER = slackFileTransferFake();

function slackRequest(
  contentType: string,
  body: string,
  secret = SIGNING_SECRET,
  path = EVENTS,
): Request {
  const timestamp = "0";
  const digest = createHmac("sha256", secret).update(`v0:${timestamp}:${body}`).digest("hex");

  return new Request(new URL(path, ORIGIN), {
    method: "POST",
    headers: {
      "content-type": contentType,
      [SLACK_HEADER.TIMESTAMP]: timestamp,
      [SLACK_HEADER.SIGNATURE]: `v0=${digest}`,
    },
    body,
  });
}

function slackEvent(payload: WireRecord): Request {
  return slackRequest("application/json", JSON.stringify(payload));
}

const ENVIRONMENT: HostedEnvironmentValues = {
  posthogPersonalApiKey: undefined,
  posthogProjectId: undefined,
  posthogApiHost: undefined,
  posthogProjectApiKey: undefined,
  posthogIngestHost: undefined,
  cronSecret: undefined,
  githubWebhookSecret: undefined,
  providerKeyEncryptionKeys: KEY_RING,
  titleAnthropicApiKey: undefined,
  previewApiKeys: {},
};

const HARNESS = recordingHarness();

const PICK_ONE = {
  type: INBOX_ASK.DECIDE,
  options: [{ label: "A week" }, { label: "A month" }],
} as const;

const PRESSED_TS = "1700000000.000100";

const ownerEmail = (owner: string) =>
  Effect.gen(function* () {
    const [row] = yield* (yield* Database)
      .select({ email: user.email })
      .from(user)
      .where(eq(user.id, owner));

    return row?.email ?? "";
  });

function askButton(
  item: string,
  ask: string,
  picked: {
    readonly choice?: string;
    readonly reply?: typeof INBOX_REPLY.DONE | typeof INBOX_REPLY.ANSWERED;
  },
) {
  return {
    action_id: randomUUID(),
    value: Schema.encodeSync(SlackChoiceSchema)({ item, ask, ...picked }),
  };
}

const openAskedMember = (
  _bot: Layer.Layer<SlackBot>,
  ask: Parameters<typeof postInboxThread>[1]["ask"] = PICK_ONE,
) =>
  Effect.gen(function* () {
    const owner = yield* openGithubUser();
    yield* connectAgentApiKeys(owner);
    const task = yield* startTask(owner, { name: "Teammate invitations" });

    const started = yield* createAgent(owner, {
      taskId: task.id,
      idempotencyKey: randomUUID(),
      model: "anthropic/claude-opus-5.5",
      effort: "high",
      descriptionSnapshot: "# Teammate invitations\n",
      prompt: null,
      repository: null,
      runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
      payer: AGENT_PAYER.API_KEY,
    });

    assert.ok(Option.isSome(started));
    const agent = started.value.agent;
    yield* claimRuntimeSession(
      { userId: owner, conversationId: agent.conversationId },
      `wrun_${randomUUID()}`,
      yield* DateTime.nowAsDate,
    );
    const organizationId = task.workspaceId;
    yield* linkSlackInstallation({
      organizationId,
      teamId: "T0001",
      teamName: "Team",
      userId: owner,
    });

    const poster = { userId: owner, taskId: task.id, agentId: agent.id };

    const item = Result.getOrThrow(
      yield* postInboxThread(poster, {
        key: "invite-expiry",
        title: "How long should an invitation last?",
        body: "Pick how long an invitation stays open.",
        ask,
        needsReply: true,
      }),
    );

    const askId = item.thread?.find((message) => message.ask)?.id ?? "";
    const slackUserId = `U-${yield* ownerEmail(owner)}`;
    yield* recordSlackMemberLookup(organizationId, owner, slackUserId);

    return { owner, organizationId, item, askId, slackUserId, poster };
  });

const RELAY_INSTALLATION: InstallationFixture = {
  id: 8_100,
  login: "Acme",
  repositories: [{ owner: "Acme", name: "Relay" }],
};

const BEACON_INSTALLATION: InstallationFixture = {
  id: 8_101,
  login: "Acme",
  repositories: [{ owner: "Acme", name: "Beacon" }],
};

const answerOn =
  (app: typeof slackEventsApp) =>
  (
    bot: Layer.Layer<SlackBot>,
    request: Request,
    after: Layer.Layer<AfterResponse> | Layer.Layer<never> = Layer.empty,
    blobs: Layer.Layer<never> = memoryBlobStore().layer,
  ) =>
    Effect.gen(function* () {
      const services = Layer.mergeAll(
        memorySandbox().layer,
        blobs,
        Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
        Layer.succeed(Database, yield* Database),
        Layer.succeed(Clock.Clock, yield* Clock.Clock),
        Layer.succeed(HostedEnvironment, ENVIRONMENT),
        githubReaching([RELAY_INSTALLATION, BEACON_INSTALLATION]).layer,
        modelCatalogOf([
          {
            id: AGENT_DEFAULT_CHOICE.model,
            name: "Claude Opus 5.5",
            provider: MODEL_PROVIDER.ANTHROPIC,
            efforts: ["low", "medium", "high", "max"],
          },
        ]),
        HARNESS.layer,
        integrationConnectOf(() => ({ ...CONNECTOR_ASKED_NOTHING, configured: false })),
        Layer.succeed(SentryApp, sentryAppService(undefined, [])),
        bot,
        after,
        ConfigProvider.layer(
          ConfigProvider.fromUnknown({ SLACK_APP_SIGNING_SECRET: SIGNING_SECRET }),
        ),
      );

      const { handler, dispose } = HttpRouter.toWebHandler(
        app.pipe(HttpRouter.provideRequest(services)),
        { disableLogger: true },
      );

      const response = yield* Effect.promise(() => handler(request));
      const body: unknown = yield* Effect.promise(() => response.json());
      yield* Effect.promise(() => dispose());

      return { status: response.status, body };
    });

const answer = answerOn(slackEventsApp);

const answerManager = answerOn(slackManagerEventsApp);

function press(
  button: { readonly action_id: string; readonly value: string },
  slackUserId: string,
  secret: string = SIGNING_SECRET,
  state: WireRecord = {},
): Request {
  const payload = {
    type: "block_actions",
    user: { id: slackUserId, team_id: "T0001" },
    team: { id: "T0001", domain: "team" },
    container: { type: "message", channel_id: "D0001", message_ts: PRESSED_TS },
    actions: [{ ...button, type: "button", block_id: "b", action_ts: "1700000001.000200" }],
    state: { values: state },
  };

  return slackRequest(
    "application/x-www-form-urlencoded",
    new URLSearchParams({ payload: JSON.stringify(payload) }).toString(),
    secret,
  );
}

function mention(slackUserId: string, eventId: string): Request {
  const payload = {
    type: "event_callback",
    team_id: "T0001",
    event_id: eventId,
    authorizations: [{ user_id: "UBOT" }],
    event: {
      type: "app_mention",
      user: slackUserId,
      text: "<@UBOT> find the flakiest test and fix it",
      ts: "1700000002.000300",
      channel: "C0001",
    },
  };

  return slackEvent(payload);
}

function uninstalled(appId: string): Request {
  return slackEvent({
    type: "event_callback",
    team_id: "T0001",
    api_app_id: appId,
    event_id: `Ev${randomUUID()}`,
    event_time: 0,
    event: { type: "app_uninstalled" },
  });
}

function threadReply(
  slackUserId: string,
  text: string,
  ts: string,
  threadTs: string,
  where: { readonly channel: string; readonly type: string } = {
    channel: "C0001",
    type: "channel",
  },
): Request {
  const payload = {
    type: "event_callback",
    team_id: "T0001",
    event_id: `Ev${randomUUID()}`,
    authorizations: [{ user_id: "UBOT" }],
    event: {
      type: "message",
      channel_type: where.type,
      user: slackUserId,
      text,
      ts,
      thread_ts: threadTs,
      channel: where.channel,
    },
  };

  return slackEvent(payload);
}

const openManagerApp = Effect.gen(function* () {
  const owner = yield* openGithubUser();
  const { workspaceId } = yield* startTask(owner, { name: "Manager app" });
  const manager = yield* openManagerAgent(owner, workspaceId);
  const app = { organizationId: workspaceId, agentId: manager.id, appId: `A0${randomUUID()}` };

  yield* linkSlackInstallation({
    organizationId: workspaceId,
    teamId: "T0001",
    teamName: "Team",
    userId: owner,
  });

  yield* saveSlackBotToken(RING, {
    organizationId: workspaceId,
    teamId: "T0001",
    token: Redacted.make("xoxb-shared"),
    botUserId: "U0BOT",
    botId: "B0BOT",
    appId: "A0SHARED",
    scopes: ["chat:write"],
    enterpriseId: null,
    isEnterpriseInstall: false,
  });

  yield* createSlackManagerApp(RING, {
    ...app,
    teamId: "T0001",
    clientId: "1.2",
    clientSecret: Redacted.make("manager-client-secret-fixture"),
    signingSecret: Redacted.make(MANAGER_SIGNING_SECRET),
    createdByUserId: owner,
  });

  yield* installSlackManagerApp(RING, {
    ...app,
    botToken: Redacted.make("xoxb-manager"),
    botUserId: "U0MANAGER",
    botId: "B0MANAGER",
    scopes: ["chat:write"],
  });

  return { ...app, owner, conversationId: manager.conversationId };
});

function managerRequest(
  agentId: string,
  leaf: "events" | "interactivity",
  payload: WireRecord,
  secret = MANAGER_SIGNING_SECRET,
): Request {
  return slackRequest(
    "application/json",
    JSON.stringify(payload),
    secret,
    `/api/slack/managers/${leaf}?id=${agentId}`,
  );
}

function slackEdit(
  slackUserId: string,
  edit: {
    readonly ts: string;
    readonly threadTs: string;
    readonly before: string;
    readonly after: string;
  },
): Request {
  const editedTs = "1700000099.000100";

  return slackEvent({
    type: "event_callback",
    team_id: "T0001",
    event_id: `Ev${randomUUID()}`,
    authorizations: [{ user_id: "UBOT" }],
    event: {
      type: "message",
      subtype: "message_changed",
      hidden: true,
      channel: "C0001",
      channel_type: "channel",
      ts: editedTs,
      message: {
        type: "message",
        user: slackUserId,
        text: edit.after,
        ts: edit.ts,
        thread_ts: edit.threadTs,
        edited: { user: slackUserId, ts: editedTs },
      },
      previous_message: {
        type: "message",
        user: slackUserId,
        text: edit.before,
        ts: edit.ts,
        thread_ts: edit.threadTs,
      },
    },
  });
}

const openThreadAgent = (threadTs: string) =>
  Effect.gen(function* () {
    const owner = yield* openGithubUser();
    yield* connectAgentApiKeys(owner);
    const task = yield* startTask(owner, { name: "Login flake" });

    const started = yield* createAgent(owner, {
      taskId: task.id,
      idempotencyKey: randomUUID(),
      model: "anthropic/claude-opus-5.5",
      effort: "high",
      descriptionSnapshot: "# Login flake\n",
      prompt: null,
      repository: null,
      runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
      payer: AGENT_PAYER.API_KEY,
    });

    assert.ok(Option.isSome(started));
    const agent = started.value.agent;
    yield* claimRuntimeSession(
      { userId: owner, conversationId: agent.conversationId },
      `wrun_${randomUUID()}`,
      yield* DateTime.nowAsDate,
    );
    yield* linkSlackInstallation({
      organizationId: task.workspaceId,
      teamId: "T0001",
      teamName: "Team",
      userId: owner,
    });
    yield* recordSlackAgentThread({
      organizationId: task.workspaceId,
      channelId: "C0001",
      threadTs,
      agentId: agent.id,
      userId: owner,
      origin: SLACK_THREAD_ORIGIN.START,
    });

    return { owner, agent, slackUserId: `U-${yield* ownerEmail(owner)}` };
  });

const conversationWords = (conversationId: string) =>
  Effect.map(
    Effect.flatMap(Database, (database) =>
      database
        .select({ parts: messages.parts })
        .from(messages)
        .where(eq(messages.conversationId, conversationId))
        .orderBy(messages.seq),
    ),
    (rows) =>
      rows.map(({ parts }) =>
        parts.flatMap((part) => (part.type === "text" ? [part.text] : [])).join(""),
      ),
  );

it.layer(SUITE)("our Slack route", (it) => {
  it.effect("a Manager's app takes events and presses only when signed with its own secret", () =>
    Effect.gen(function* () {
      const bot = Layer.succeed(SlackBot, slackBotOver(fakeSlack([])));
      const { agentId } = yield* openManagerApp;
      const check = { type: "url_verification", challenge: "challenge-fixture" };

      const own = yield* answerManager(bot, managerRequest(agentId, "events", check));

      const event = {
        type: "event_callback",
        team_id: "T0001",
        event_id: `Ev${randomUUID()}`,
        event: { type: "app_home_opened" },
      };

      const shared = yield* answerManager(
        bot,
        managerRequest(agentId, "events", event, SIGNING_SECRET),
      );

      const pressed = yield* answerManager(
        bot,
        managerRequest(agentId, "interactivity", { type: "block_actions" }),
      );

      assert.deepEqual(own, {
        status: HOSTED_HTTP_STATUS.OK,
        body: { challenge: "challenge-fixture" },
      });
      assert.deepEqual(shared, {
        status: HOSTED_HTTP_STATUS.UNAUTHORIZED,
        body: { error: HOSTED_API_ERROR.INVALID_TOKEN },
      });
      assert.deepEqual(pressed, { status: HOSTED_HTTP_STATUS.OK, body: {} });
    }),
  );

  it.effect("a Manager with no app yet answers Slack's URL check while its app is created", () =>
    Effect.gen(function* () {
      const bot = Layer.succeed(SlackBot, slackBotOver(fakeSlack([])));
      const check = { type: "url_verification", challenge: "challenge-fixture" };

      const answered = yield* answerManager(
        bot,
        managerRequest(randomUUID(), "events", check, "no-secret-yet"),
      );

      assert.deepEqual(answered, {
        status: HOSTED_HTTP_STATUS.OK,
        body: { challenge: "challenge-fixture" },
      });
    }),
  );

  it.effect("a Manager app's uninstall forgets its own bot and leaves the shared bot", () =>
    Effect.gen(function* () {
      const bot = Layer.succeed(SlackBot, slackBotOver(fakeSlack([])));
      const { organizationId, agentId, appId } = yield* openManagerApp;

      const uninstall = {
        type: "event_callback",
        team_id: "T0001",
        api_app_id: appId,
        event_id: `Ev${randomUUID()}`,
        event_time: 0,
        event: { type: "app_uninstalled" },
      };

      const answered = yield* answerManager(bot, managerRequest(agentId, "events", uninstall));
      const app = Option.getOrThrow(yield* slackManagerAppOfAgent(RING, organizationId, agentId));

      assert.deepEqual(answered, { status: HOSTED_HTTP_STATUS.OK, body: {} });
      assert.equal(app.state, SLACK_MANAGER_APP_STATE.CREATED);
      assert.ok(Option.isNone(app.bot));
      assert.ok(Option.isSome(yield* workspaceSlackInstallation(organizationId)));
    }),
  );

  it.effect("a DM to a Manager's own app reaches that Manager's conversation as the member's", () =>
    Effect.gen(function* () {
      const shared = slackBotOver(fakeSlack([]));

      const bot = Layer.succeed(SlackBot, {
        ...shared,
        forAgent: (agent) =>
          Effect.map(shared.forAgent(agent), (own) => ({ ...own, managerApp: true })),
      });

      const { agentId, owner, conversationId, organizationId } = yield* openManagerApp;
      yield* connectAgentApiKeys(owner);
      const database = yield* Database;
      const teammate = `user-${randomUUID()}`;
      yield* database.insert(user).values({ id: teammate, name: "Charles", email: "c@app.test" });
      yield* joinWorkspace(organizationId, teammate);
      yield* recordSlackMemberLookup(organizationId, teammate, "U0CHARLES");

      const [workspace] = yield* database
        .select({ slug: organization.slug })
        .from(organization)
        .where(eq(organization.id, organizationId));

      const dm = {
        type: "event_callback",
        team_id: "T0001",
        event_id: `Ev${randomUUID()}`,
        authorizations: [{ user_id: "U0MANAGER" }],
        event: {
          type: "message",
          channel_type: "im",
          user: `U-${yield* ownerEmail(owner)}`,
          text: `<@U0MANAGER> where do we stand on pricing, <@U0CHARLES> and <@${OUTSIDE_SLACK_USER.ID}>? See <#C0001|feedback>, <!here>`,
          ts: "1700000004.000100",
          channel: "D0MANAGER",
        },
      };

      const answered = yield* answerManager(bot, managerRequest(agentId, "events", dm));

      const asked = yield* database
        .select({ metadata: messages.metadata, sender: messages.senderUserId })
        .from(messages)
        .where(eq(messages.conversationId, conversationId));

      assert.deepEqual(answered, { status: HOSTED_HTTP_STATUS.OK, body: {} });
      assert.deepEqual(asked, [
        {
          metadata: {
            channel: "slack",
            words: `where do we stand on pricing, [@Charles](https://vespin.dev/${workspace?.slug}/person/${teammate}) and [@Hunter *ops*](mention://slack-user/U0OUTSIDE/https%3A%2F%2Favatars.slack-edge.com%2F2026-01-01%2Fhunter_192.png)? See #feedback, @here`,
            url: "https://team.slack.com/archives/D0MANAGER/p1700000004000100",
          },
          sender: owner,
        },
      ]);
    }),
  );

  it.effect(
    "a Manager's first tag in a thread hands it the thread's first message and the members' messages before the tag, leaving out bots', and a long first message never crowds out the replies nearest the tag",
    () =>
      Effect.gen(function* () {
        const root = "1700000005.000100";
        const fake = fakeSlack([]);

        const thread = [
          {
            ts: root,
            user: "U0ALICE",
            text: `checkout is failing for EU cards ${"stack frame ".repeat(2_000)}`,
          },
          { ts: "1700000005.000200", bot_id: "B0SENTRY", text: "Sentry: 41 new events" },
          { ts: "1700000005.000300", user: "U0BOB", text: "only since the Stripe upgrade" },
          { ts: "1700000005.000500", user: "U0BOB", text: "after the tag" },
        ];

        const shared = slackBotOver((method, args) =>
          method === "conversations.replies"
            ? Effect.succeed({ ok: true, messages: thread })
            : fake(method, args),
        );

        const bot = Layer.succeed(SlackBot, {
          ...shared,
          forAgent: (agent) =>
            Effect.map(shared.forAgent(agent), (own) => ({ ...own, managerApp: true })),
        });

        const { agentId, owner, conversationId } = yield* openManagerApp;
        yield* connectAgentApiKeys(owner);

        const tagged = {
          type: "event_callback",
          team_id: "T0001",
          event_id: `Ev${randomUUID()}`,
          authorizations: [{ user_id: "U0MANAGER" }],
          event: {
            type: "app_mention",
            user: `U-${yield* ownerEmail(owner)}`,
            text: "<@U0MANAGER> can you take this?",
            ts: "1700000005.000400",
            thread_ts: root,
            channel: "C0001",
          },
        };

        yield* answerManager(bot, managerRequest(agentId, "events", tagged));

        const [asked] = yield* (yield* Database)
          .select({ parts: messages.parts })
          .from(messages)
          .where(eq(messages.conversationId, conversationId));

        const said = JSON.stringify(asked?.parts);

        assert.ok(said.includes("checkout is failing for EU cards"));
        assert.ok(said.includes("only since the Stripe upgrade"));
        assert.ok(!said.includes("Sentry: 41 new events"));
        assert.ok(!said.includes("after the tag"));
      }),
  );

  it.effect(
    "a full member of the Manager app's Slack with no account reaches the Manager under their Slack name, run as its owner; a guest is refused",
    () =>
      Effect.gen(function* () {
        const calls: SlackCall[] = [];
        const fake = fakeSlack(calls);
        const avatar = "https://avatars.slack-edge.com/2026-01-01/1_hunter_192.jpg";

        const people = new Map<string, WireRecord>([
          ["UHUNTER", { team_id: "T0001", profile: { display_name: "Hunter", image_192: avatar } }],
          ["UGUEST", { team_id: "T0001", is_restricted: true, profile: { display_name: "Gus" } }],
        ]);

        const shared = slackBotOver((method, args) => {
          const person = args.user === undefined ? undefined : people.get(args.user);

          return method === "users.info" && person !== undefined
            ? Effect.succeed({ ok: true, user: person })
            : fake(method, args);
        });

        const bot = Layer.succeed(SlackBot, {
          ...shared,
          forAgent: (agent) =>
            Effect.map(shared.forAgent(agent), (own) => ({ ...own, managerApp: true })),
        });

        const { agentId, owner, conversationId } = yield* openManagerApp;
        yield* connectAgentApiKeys(owner);
        const database = yield* Database;

        const said = (user: string, ts: string) => ({
          type: "event_callback",
          team_id: "T0001",
          event_id: `Ev${randomUUID()}`,
          authorizations: [{ user_id: "U0MANAGER" }],
          event: {
            type: "app_mention",
            user,
            text: "<@U0MANAGER> book the dinner for Friday",
            ts,
            channel: "C0001",
          },
        });

        yield* answerManager(
          bot,
          managerRequest(agentId, "events", said("UGUEST", "1700000005.1")),
        );
        yield* answerManager(
          bot,
          managerRequest(agentId, "events", said("UHUNTER", "1700000006.1")),
        );

        const lines = yield* database
          .select({
            sender: messages.sender,
            senderUserId: messages.senderUserId,
            senderName: messages.senderName,
            metadata: messages.metadata,
          })
          .from(messages)
          .where(eq(messages.conversationId, conversationId));

        const chat = yield* database
          .select({ userId: inboxMessage.userId, authorName: inboxMessage.authorName })
          .from(inboxMessage)
          .where(eq(inboxMessage.agentId, agentId));

        const [thread] = yield* database
          .select({ userId: slackAgentThread.userId })
          .from(slackAgentThread)
          .where(eq(slackAgentThread.agentId, agentId));

        const refusals = calls.filter(
          (call) => call.method === "chat.postMessage" && call.args.thread_ts === "1700000005.1",
        );

        assert.deepEqual(lines, [
          {
            sender: MESSAGE_SENDER.SLACK,
            senderUserId: null,
            senderName: "Hunter",
            metadata: {
              channel: MESSAGE_CHANNEL.SLACK,
              words: "book the dinner for Friday",
              url: "https://team.slack.com/archives/C0001/p17000000061",
              outside_words: true,
              by: "Hunter",
              by_user: "UHUNTER",
              by_avatar: avatar,
              slack_channel: "C0001",
            },
          },
        ]);
        assert.deepEqual(chat, [{ userId: null, authorName: "Hunter" }]);
        assert.deepEqual(thread, { userId: owner });
        assert.match(refusals[0]?.args.text ?? "", /full members of this Slack workspace/u);

        const target = { userId: owner, conversationId };
        const manager = Option.getOrThrow(yield* readChosenIdHolder(agentId));
        const ran = yield* runOnMacTool(target, unparsedWire({ command: "ls" }));
        const kept = yield* rememberProvenance(manager);

        assert.match(JSON.stringify(ran), /wrote on this turn from Slack/u);
        assert.match(kept.refusal ?? "", /wrote on this turn from Slack/u);
      }),
  );

  it.effect("an uninstall forgets the workspace's bot only when it comes from that bot's app", () =>
    Effect.gen(function* () {
      const bot = Layer.succeed(SlackBot, slackBotOver(fakeSlack([])));
      const owner = yield* openGithubUser();
      const { workspaceId } = yield* startTask(owner, { name: "Uninstall" });

      const ring = Result.getOrThrow(
        parseKeyRing(Redacted.make(`1:${randomBytes(32).toString("base64")}`)),
      );

      yield* linkSlackInstallation({
        organizationId: workspaceId,
        teamId: "T0001",
        teamName: "Team",
        userId: owner,
      });

      yield* saveSlackBotToken(ring, {
        organizationId: workspaceId,
        teamId: "T0001",
        token: Redacted.make("xoxb-shared"),
        botUserId: "U0BOT",
        botId: "B0BOT",
        appId: "A0SHARED",
        scopes: ["chat:write"],
        enterpriseId: null,
        isEnterpriseInstall: false,
      });

      yield* answer(bot, uninstalled("A0MANAGER"));
      const afterOther = yield* workspaceSlackInstallation(workspaceId);
      yield* answer(bot, uninstalled("A0SHARED"));
      const afterOwn = yield* workspaceSlackInstallation(workspaceId);

      assert.ok(Option.isSome(afterOther), "another app's uninstall leaves the shared bot");
      assert.ok(Option.isNone(afterOwn), "the shared app's uninstall forgets it");
    }),
  );

  it.effect(
    "a press Slack signed is acknowledged first, then answers the ask as the member it was written to, and tells the agent; one forged or stale is refused",
    () => {
      const calls: SlackCall[] = [];
      const bot = Layer.succeed(SlackBot, slackBotOver(fakeSlack(calls)));

      return Effect.gen(function* () {
        const { owner, item, askId, slackUserId } = yield* openAskedMember(bot);
        const month = askButton(item.id, askId, { choice: "A month" });

        const askStatus = Effect.map(
          readInboxItem(owner, item.id),
          (stored) => Option.getOrThrow(stored).item.thread?.find((m) => m.ask)?.ask?.status,
        );

        const forged = yield* answer(bot, press(month, slackUserId, "another-secret"));
        yield* TestClock.adjust("6 minutes");
        const stale = yield* answer(bot, press(month, slackUserId));
        yield* TestClock.setTime(0);
        const stillOpen = yield* askStatus;
        const kept = keptAfterResponse();
        const signed = yield* answer(bot, press(month, slackUserId), kept.layer);
        const atAnswer = yield* askStatus;
        yield* kept.run;

        const refused = {
          status: HOSTED_HTTP_STATUS.UNAUTHORIZED,
          body: { error: HOSTED_API_ERROR.INVALID_TOKEN },
        };

        assert.deepEqual([forged, stale], [refused, refused]);
        assert.equal(stillOpen, INBOX_ASK_STATUS.OPEN);
        assert.deepEqual(signed, { status: HOSTED_HTTP_STATUS.OK, body: {} });
        assert.equal(atAnswer, INBOX_ASK_STATUS.OPEN);
        assert.equal(yield* askStatus, INBOX_ASK_STATUS.ANSWERED);
        assert.deepEqual(
          HARNESS.heard.filter((heard) => heard.account === owner),
          [{ call: "send", account: owner }],
        );
      });
    },
  );

  it.effect(
    "Send on a to-do answers with the steps ticked across its groups of ten in Slack; with none ticked, or once the ask is answered, it answers nothing and tells only the presser why",
    () => {
      const calls: SlackCall[] = [];
      const bot = Layer.succeed(SlackBot, slackBotOver(fakeSlack(calls)));

      return Effect.gen(function* () {
        const { owner, item, askId, slackUserId } = yield* openAskedMember(bot, {
          type: INBOX_ASK.DO,
          steps: Array.from({ length: 12 }, (_, at) => `Step ${at + 1}`),
        });

        const send = askButton(item.id, askId, { reply: INBOX_REPLY.ANSWERED });

        const group = (places: readonly number[]) => ({
          picks: {
            type: "checkboxes",
            selected_options: places.map((place) => ({ value: String(place) })),
          },
        });

        const ticking = (places: readonly number[]) => ({
          first: group(places.filter((place) => place < 10)),
          second: group(places.filter((place) => place >= 10)),
        });

        const pressed = (places: readonly number[]) => {
          const kept = keptAfterResponse();

          return answer(
            bot,
            press(send, slackUserId, SIGNING_SECRET, ticking(places)),
            kept.layer,
          ).pipe(Effect.andThen(kept.run), Effect.andThen(kept.run));
        };

        const answered = Effect.map(readInboxItem(owner, item.id), (stored) =>
          Option.getOrThrow(stored).item.thread?.flatMap((m) =>
            m.answers === undefined ? [] : [m.answers],
          ),
        );

        yield* pressed([]);
        const afterNone = yield* answered;
        yield* pressed([0, 11]);
        yield* pressed([1]);

        const notes = calls.flatMap((call) =>
          call.method === "chat.postEphemeral" && call.args.user === slackUserId
            ? [call.args.text]
            : [],
        );

        assert.deepEqual(afterNone, []);
        assert.deepEqual(notes, [
          "Tick the steps you did, then press Send.",
          "This ask is no longer open, so your tap didn't answer it.",
        ]);
        assert.deepEqual(
          (yield* answered)?.map(({ reply, steps }) => ({ reply, steps })),
          [{ reply: INBOX_REPLY.ANSWERED, steps: [0, 11] }],
        );
      });
    },
  );

  it.effect(
    "a new @Vespin mention or DM routes to the sender's Chief of Staff (ensuring it after setup), hands mid-thread mentions earlier messages, tells members who haven't finished setup to open Vespin first, and refuses non-members",
    () => {
      const calls: SlackCall[] = [];
      const base = fakeSlack(calls);

      const api: SlackWebApi = (method, args) => {
        if (method === "conversations.replies" && args.ts === "1700000002.000100") {
          calls.push({ method, args });

          return Effect.succeed({
            ok: true,
            messages: [
              {
                ts: "1700000002.000100",
                user: "U-root@app.test",
                text: "deploy failed on staging",
              },
              { ts: "1700000002.000200", bot_id: "B0OTHER", text: "alert bot noise" },
              {
                ts: "1700000002.000300",
                user: "U-sender",
                text: "<@UBOT> can you look into this?",
              },
            ],
          });
        }

        return base(method, args);
      };

      const bot = Layer.succeed(SlackBot, slackBotOver(api));

      return Effect.gen(function* () {
        const owner = yield* openGithubUser();
        yield* connectAgentApiKeys(owner);
        const task = yield* startTask(owner, { name: "Flaky tests" });
        yield* linkSlackInstallation({
          organizationId: task.workspaceId,
          teamId: "T0001",
          teamName: "Team",
          userId: owner,
        });

        const slackUserId = `U-${yield* ownerEmail(owner)}`;

        const replies = () =>
          calls.filter((call) => call.method === "chat.postMessage" && call.args.thread_ts);

        const stranger = yield* answer(bot, mention("U-nobody@app.test", `Ev${randomUUID()}`));
        assert.equal(stranger.status, HOSTED_HTTP_STATUS.OK);
        assert.match(replies().at(-1)?.args.text ?? "", /couldn't find you/u);

        const unfinished = yield* answer(bot, mention(slackUserId, `Ev${randomUUID()}`));
        assert.equal(unfinished.status, HOSTED_HTTP_STATUS.OK);
        assert.match(replies().at(-1)?.args.text ?? "", /finish setting up/u);
        assert.ok(
          Option.isNone(yield* chiefOfStaffOf({ userId: owner, workspaceId: task.workspaceId })),
        );

        yield* writeAccountPreferences(owner, { setupFinished: true });
        const repliesBefore = replies().length;

        const midThread = yield* answer(
          bot,
          slackEvent({
            type: "event_callback",
            team_id: "T0001",
            event_id: `Ev${randomUUID()}`,
            authorizations: [{ user_id: "UBOT" }],
            event: {
              type: "app_mention",
              user: slackUserId,
              text: "<@UBOT> can you look into this?",
              ts: "1700000002.000300",
              thread_ts: "1700000002.000100",
              channel: "C0001",
            },
          }),
        );

        assert.equal(midThread.status, HOSTED_HTTP_STATUS.OK);
        assert.deepEqual(replies().slice(repliesBefore), []);

        const chiefId = Option.getOrThrow(
          yield* chiefOfStaffOf({ userId: owner, workspaceId: task.workspaceId }),
        );

        const [threadRow] = yield* (yield* Database)
          .select({
            agentId: slackAgentThread.agentId,
            origin: slackAgentThread.origin,
            managerRole: agentTable.managerRole,
            conversationId: agentTable.conversationId,
          })
          .from(slackAgentThread)
          .innerJoin(agentTable, eq(agentTable.id, slackAgentThread.agentId))
          .where(
            and(
              eq(slackAgentThread.channelId, "C0001"),
              eq(slackAgentThread.threadTs, "1700000002.000100"),
            ),
          );

        assert.equal(threadRow?.agentId, chiefId);
        assert.equal(threadRow?.origin, SLACK_THREAD_ORIGIN.START);
        assert.equal(threadRow?.managerRole, MANAGER_ROLE.CHIEF_OF_STAFF);

        const words = yield* conversationWords(threadRow?.conversationId ?? "");
        const lastWords = words.at(-1) ?? "";
        assert.ok(lastWords.includes("can you look into this?"));
        assert.ok(lastWords.includes("deploy failed on staging"));
        assert.ok(!lastWords.includes("alert bot noise"));

        const dm = yield* answer(
          bot,
          slackEvent({
            type: "event_callback",
            team_id: "T0001",
            event_id: `Ev${randomUUID()}`,
            authorizations: [{ user_id: "UBOT" }],
            event: {
              type: "message",
              channel_type: "im",
              user: slackUserId,
              text: "what's on my plate today?",
              ts: "1700000003.000100",
              channel: "D0VESPIN",
            },
          }),
        );

        assert.equal(dm.status, HOSTED_HTTP_STATUS.OK);
        assert.ok(
          (yield* conversationWords(threadRow?.conversationId ?? ""))
            .at(-1)
            ?.includes("what's on my plate today?"),
        );
      });
    },
  );

  it.effect(
    "a reply in a thread a Manager posted reaches it as the member's, as a reply to its post in the one thread of its chat, whose replies are posted back in Slack, and its failed turn is said only in the thread whose message opened it",
    () => {
      const calls: SlackCall[] = [];

      const bot = Layer.succeed(
        SlackBot,
        slackBotOver(
          fakeSlack(calls, "1700000003.000100", { "1700000003.000200": "1700000003.000100" }),
        ),
      );

      return Effect.gen(function* () {
        const owner = yield* openGithubUser();
        yield* connectAgentApiKeys(owner);
        const task = yield* startTask(owner, { name: "Pricing page" });
        const workspaceId = task.workspaceId;
        yield* linkSlackInstallation({
          organizationId: workspaceId,
          teamId: "T0001",
          teamName: "Team",
          userId: owner,
        });
        const manager = yield* openManagerAgent(owner, workspaceId);
        const database = yield* Database;
        const slackUserId = `U-${yield* ownerEmail(owner)}`;

        const posted = yield* runSendSlackMessage(
          { caller: { kind: AGENT_CALLER.AGENT, agent: manager }, clientKey: "call-1" },
          { text: "Pricing ships Friday.", channel: "C0001" },
          () => Promise.reject(new Error("no sandbox")),
        ).pipe(Effect.provide(bot));

        assert.equal(posted.status, "accepted");
        const postedCalls = calls.length;

        yield* answer(
          bot,
          threadReply(
            slackUserId,
            "where do we stand on pricing?",
            "1700000003.000200",
            "1700000003.000100",
          ),
        );

        const [asked] = yield* database
          .select({ metadata: messages.metadata, sender: messages.senderUserId })
          .from(messages)
          .where(eq(messages.conversationId, manager.conversationId));

        assert.deepEqual(asked, {
          metadata: {
            channel: "slack",
            words: "where do we stand on pricing?",
            url: "https://team.slack.com/archives/C0001/p1700000003000200?thread_ts=1700000003.000100",
          },
          sender: owner,
        });
        assert.deepEqual(
          calls.slice(postedCalls).filter((call) => call.method === "chat.postMessage"),
          [],
        );

        const chat = yield* database
          .select({
            id: chatColumns.id,
            text: chatColumns.text,
            author: chatColumns.authorUserId,
            root: chatColumns.threadRoot,
          })
          .from(inboxMessage)
          .where(eq(inboxMessage.agentId, manager.id))
          .orderBy(inboxMessage.seq);

        assert.deepEqual(
          chat.map(({ text, author, root }) => ({ text, author, root })),
          [
            { text: "Pricing ships Friday.", author: null, root: null },
            { text: "where do we stand on pricing?", author: owner, root: chat[0]?.id },
          ],
        );

        const root = chat[0]?.id ?? "";
        const agentSessions = fakeAgentSessions().agentSessions("deployment");
        const named = { ...manager, title: "Pricing" };

        const chatAnswer = () =>
          runSendToUser(
            {
              caller: { kind: AGENT_CALLER.AGENT, agent: named },
              agentSessions,
              agentSessionsAs: () => agentSessions,
              writer: storeWriter({ tools: CODER_TOOL_SET }),
              clientKey: "call-2",
            },
            unparsedWire({
              text: "Friday, as planned, [@Hunter](mention://slack-user/U0OUTSIDE/https%3A%2F%2Favatars.slack-edge.com%2Fhunter_192.png).",
              thread_ts: root,
            }),
            () => Promise.reject(new Error("no sandbox")),
          ).pipe(Effect.provide(bot));

        assert.equal((yield* chatAnswer()).thread_ts, root);
        yield* chatAnswer();
        yield* postChatReplyToSlack(named, root, "Thanks <!channel>!", {
          member: "Ada Lovelace",
        }).pipe(Effect.provide(bot));

        const mirroredPosts = calls
          .slice(postedCalls)
          .filter(({ method }) => method === "chat.postMessage");

        assert.deepEqual(
          mirroredPosts.map(({ args }) => [args.channel, args.thread_ts, args.username, args.text]),
          [
            ["C0001", "1700000003.000100", "Pricing", "Friday, as planned, <@U0OUTSIDE>."],
            ["C0001", "1700000003.000100", "Ada Lovelace (Vespin)", "Thanks !channel!"],
          ],
        );
        assert.deepEqual(
          mirroredPosts.map(({ args }) => JSON.stringify(args.blocks).includes("Open in Vespin")),
          [true, false],
        );

        const answered = yield* database
          .select({ id: chatColumns.id, author: chatColumns.authorUserId })
          .from(inboxMessage)
          .where(and(eq(inboxMessage.agentId, manager.id), eq(inboxMessage.threadRoot, root)))
          .orderBy(inboxMessage.seq);

        const answerId = answered.find(({ author }) => author === null)?.id ?? "";

        assert.match(
          JSON.stringify(mirroredPosts[0]?.args.blocks),
          new RegExp(`/agent/${manager.id}/message/${answerId}\\|Open in Vespin`),
        );
        const beforePicture = calls.length;
        const picturesSlack = fakeSlack(calls, "1700000003.000100");

        const refusesPictureTwo: SlackWebApi = (method, args) =>
          method === "files.getUploadURLExternal" && args.filename === "Picture 2.png"
            ? Effect.succeed({ ok: false, error: "file_upload_failed" })
            : picturesSlack(method, args);

        const picture = (name: string) => ({
          name,
          mediaType: AGENT_ATTACHMENT_TYPE.PNG,
          data: "iVBORw0KGgo=",
        });

        const withFiles = Layer.succeed(SlackBot, slackBotOver(refusesPictureTwo, FILE_TRANSFER));

        yield* postChatReplyToSlack(named, root, "[Picture 1] [Picture 2] Like this?", {
          member: "Ada Lovelace",
          attachments: [picture("Picture 1"), picture("Picture 2")],
        }).pipe(Effect.provide(withFiles));
        yield* postChatReplyToSlack(named, root, "", {
          member: "Ada Lovelace",
          attachments: [picture("Picture 3")],
        }).pipe(Effect.provide(withFiles));

        assert.deepEqual(
          calls.slice(beforePicture).flatMap(({ method, args }) =>
            method === "chat.postMessage" || method === "files.completeUploadExternal"
              ? [
                  {
                    method,
                    username: args.username,
                    files: args.files,
                    said: args.blocks?.includes("[Picture 2] Like this?"),
                    shared: args.blocks?.includes("Picture 1]"),
                  },
                ]
              : [],
          ),
          [
            {
              method: "files.completeUploadExternal",
              username: "Ada Lovelace (Vespin)",
              files: JSON.stringify([{ id: "F-Picture 1.png", title: "Picture 1" }]),
              said: true,
              shared: false,
            },
            {
              method: "files.completeUploadExternal",
              username: "Ada Lovelace (Vespin)",
              files: JSON.stringify([{ id: "F-Picture 3.png", title: "Picture 3" }]),
              said: undefined,
              shared: undefined,
            },
          ],
          "a shared picture is in the one message under the member's name, its placeholder gone; one Slack refused keeps its own; a picture sent without words is shared alone",
        );
        const beforeFiles = calls.length;

        yield* postChatReplyToSlack(named, root, "[File: spec.pdf] [File: demo.mp4] Both here", {
          member: "Ada Lovelace",
          attachments: [
            { name: "spec.pdf", mediaType: AGENT_ATTACHMENT_TYPE.PDF, data: "JVBERi0=" },
            { name: "demo.mp4", mediaType: AGENT_ATTACHMENT_TYPE.OTHER, data: "AAAAGGZ0eXA=" },
          ],
        }).pipe(Effect.provide(withFiles));

        assert.deepEqual(
          calls
            .slice(beforeFiles)
            .flatMap(({ method, args }) =>
              method === "chat.postMessage" || method === "files.completeUploadExternal"
                ? [{ method, files: args.files, marked: args.blocks?.includes("File:") }]
                : [],
            ),
          [
            {
              method: "files.completeUploadExternal",
              files: JSON.stringify([
                { id: "F-spec.pdf", title: "spec.pdf" },
                { id: "F-demo.mp4", title: "demo.mp4" },
              ]),
              marked: false,
            },
          ],
          "a PDF and a video are shared as Slack files in the one message, their markers gone",
        );
        const mirrored = calls.length;

        const target = { userId: owner, conversationId: manager.conversationId };

        const failedTurnOfLine = Effect.gen(function* () {
          const turnId = yield* openRunningTurn(target, []);
          yield* database
            .update(messages)
            .set({ turnId })
            .where(eq(messages.conversationId, manager.conversationId));

          return {
            ...target,
            turnId,
            status: TURN_STATUS.FAILED,
            failure: null,
            failureDetail: null,
            ranMs: 0,
          };
        });

        const notices = () =>
          calls
            .slice(mirrored)
            .flatMap((call) =>
              call.method === "chat.postMessage" ? [[call.args.channel, call.args.thread_ts]] : [],
            );

        yield* TestClock.adjust("1 minute");
        yield* recordSlackAgentThread({
          organizationId: workspaceId,
          channelId: "C0002",
          threadTs: "1700000006.000100",
          agentId: manager.id,
          userId: owner,
          origin: SLACK_THREAD_ORIGIN.START,
        });
        yield* postedOnSlack(yield* failedTurnOfLine).pipe(Effect.provide(bot));
        const elsewhere = notices();
        yield* TestClock.adjust("1 minute");
        yield* touchSlackAgentThread({
          organizationId: workspaceId,
          channelId: "C0001",
          threadTs: "1700000003.000100",
        });
        yield* postedOnSlack(yield* failedTurnOfLine).pipe(Effect.provide(bot));

        assert.deepEqual(elsewhere, [], "no word of it in the other member's thread");
        assert.deepEqual(notices(), [["C0001", "1700000003.000100"]], "said in its own");
      });
    },
  );

  it.effect(
    "a Manager's ask mirrored to a Slack thread carries its options as buttons; a press from no member answers nothing and tells only them why, one from the member it waits on answers it and rewrites the post to the pick, and a plain reply in the thread answers the next ask in Vespin's chat",
    () => {
      const calls: SlackCall[] = [];
      const bot = Layer.succeed(SlackBot, slackBotOver(fakeSlack(calls, "1700000007.000100")));

      return Effect.gen(function* () {
        const owner = yield* openGithubUser();
        yield* connectAgentApiKeys(owner);
        const { workspaceId } = yield* startTask(owner, { name: "Pricing page" });
        yield* linkSlackInstallation({
          organizationId: workspaceId,
          teamId: "T0001",
          teamName: "Team",
          userId: owner,
        });
        const manager = { ...(yield* openManagerAgent(owner, workspaceId)), title: "Pricing" };
        const slackUserId = `U-${yield* ownerEmail(owner)}`;
        const database = yield* Database;
        const thread = "1700000007.000100";

        yield* runSendSlackMessage(
          { caller: { kind: AGENT_CALLER.AGENT, agent: manager }, clientKey: "call-1" },
          { text: "Pricing ships Friday.", channel: "C0001" },
          () => Promise.reject(new Error("no sandbox")),
        ).pipe(Effect.provide(bot));
        yield* answer(bot, threadReply(slackUserId, "which tier?", "1700000007.000200", thread));

        const chatLines = database
          .select({ id: chatColumns.id, text: chatColumns.text, author: chatColumns.authorUserId })
          .from(inboxMessage)
          .where(eq(inboxMessage.agentId, manager.id))
          .orderBy(inboxMessage.seq);

        const root = (yield* chatLines)[0]?.id ?? "";
        const agentSessions = fakeAgentSessions().agentSessions("deployment");

        const ask = (clientKey: string, text: string, asked: WireRecord) =>
          runSendToUser(
            {
              caller: { kind: AGENT_CALLER.AGENT, agent: manager },
              agentSessions,
              agentSessionsAs: () => agentSessions,
              writer: storeWriter({ tools: CODER_TOOL_SET }),
              clientKey,
            },
            unparsedWire({ text, thread_ts: root, ask: asked }),
            () => Promise.reject(new Error("no sandbox")),
          ).pipe(Effect.provide(bot));

        const posted = calls.length;
        yield* ask("call-ask", "Which tier ships first?", {
          type: INBOX_ASK.DECIDE,
          options: [{ label: "Team" }, { label: "Enterprise" }],
        });

        const [mirrored] = calls
          .slice(posted)
          .flatMap((call) => (call.method === "chat.postMessage" ? [call.args.blocks ?? ""] : []));

        const blocksOf = Schema.decodeUnknownSync(
          Schema.fromJsonString(
            Schema.Array(
              Schema.Struct({
                type: Schema.String,
                elements: Schema.optionalKey(
                  Schema.Array(
                    Schema.Struct({
                      action_id: Schema.optionalKey(Schema.String),
                      value: Schema.optionalKey(Schema.String),
                      text: Schema.optionalKey(Schema.Unknown),
                    }),
                  ),
                ),
              }),
            ),
          ),
        );

        const [team] = blocksOf(mirrored).flatMap((block) =>
          (block.elements ?? []).flatMap(({ action_id, value }) =>
            action_id === undefined || value === undefined ? [] : [{ action_id, value }],
          ),
        );

        assert.ok(
          team !== undefined &&
            !(mirrored ?? "").includes("asks for an answer") &&
            (mirrored ?? "").includes("Waiting on "),
        );

        const pressedIn = (slackUser: string) => {
          const kept = keptAfterResponse();

          return answer(bot, press(team, slackUser), kept.layer).pipe(
            Effect.andThen(kept.run),
            Effect.andThen(kept.run),
          );
        };

        const askStatuses = database
          .select({ ask: inboxMessage.ask })
          .from(inboxMessage)
          .innerJoin(inboxItem, eq(inboxItem.id, inboxMessage.itemId))
          .where(and(eq(inboxItem.agentId, manager.id), isNotNull(inboxMessage.ask)))
          .orderBy(inboxMessage.createdAt)
          .pipe(
            Effect.map((rows) => rows.flatMap((row) => (row.ask === null ? [] : [row.ask.status]))),
          );

        const updatedBefore = calls.length;
        yield* pressedIn("U-nobody@app.test");
        const afterStranger = yield* askStatuses;
        yield* pressedIn(slackUserId);

        const rewritten = calls
          .slice(updatedBefore)
          .flatMap((call) =>
            call.method === "chat.update"
              ? [[call.args.channel, call.args.ts, call.args.blocks ?? ""] as const]
              : [],
          );

        assert.deepEqual(afterStranger, [INBOX_ASK_STATUS.OPEN]);
        assert.ok(
          calls.some(
            (call) =>
              call.method === "chat.postEphemeral" &&
              call.args.user === "U-nobody@app.test" &&
              (call.args.text ?? "").startsWith("This ask waits on "),
          ),
        );
        assert.deepEqual(yield* askStatuses, [INBOX_ASK_STATUS.ANSWERED]);

        const drawings = rewritten.map(([channel, ts, blocks]) => {
          const drawn = blocksOf(blocks);

          return JSON.stringify([
            channel,
            ts,
            blocks.includes("Answered") && !blocks.includes("Team"),
            drawn.some((block) => block.type === "actions"),
            blocks.includes("(edited)"),
          ]);
        });

        assert.deepEqual(
          [...new Set(drawings)],
          [JSON.stringify(["C0001", thread, true, false, false])],
        );

        const answeredInThread = calls
          .slice(updatedBefore)
          .flatMap((call) =>
            call.method === "chat.postMessage" &&
            call.args.thread_ts === thread &&
            (call.args.username ?? "").endsWith("(Vespin)")
              ? [(call.args.blocks ?? "").includes("✓ *Team*\u2003~Enterprise~")]
              : [],
          );

        assert.deepEqual(answeredInThread, [true]);

        const [answerRow] = yield* database
          .select({ id: inboxMessage.id })
          .from(inboxMessage)
          .where(and(eq(inboxMessage.agentId, manager.id), isNotNull(inboxMessage.answers)));

        const editedBefore = calls.length;
        yield* editInboxMessage(owner, {
          agentId: manager.id,
          messageId: answerRow?.id ?? "",
          text: "Team, for now.",
          answers: undefined,
        });
        yield* editChatAnswerInSlack(answerRow?.id ?? "").pipe(Effect.provide(bot));

        assert.ok(
          calls
            .slice(editedBefore)
            .some(
              (call) =>
                call.method === "chat.update" &&
                ["✓ *Team*", "Team, for now.", "(edited)"].every((words) =>
                  (call.args.blocks ?? "").includes(words),
                ),
            ),
        );

        const longStep =
          "Check that the settled post keeps the to-do's layout, with nothing after Waiting on.";

        const overlongStep =
          "Open the task in Vespin and check that the to-do shows as done there too: both steps ticked, the Send reply recorded under your name, no second copy of the ask left open in the thread, and the Slack post and the Vespin thread showing the same answer after you reload both.";

        const postedDo = calls.length;
        yield* ask("call-do", "Turn on the Enterprise flag.", {
          type: INBOX_ASK.DO,
          steps: ["Flip the flag", longStep, overlongStep],
        });

        const [mirroredDo = ""] = calls
          .slice(postedDo)
          .flatMap((call) => (call.method === "chat.postMessage" ? [call.args.blocks ?? ""] : []));

        const ticksOf = Schema.decodeUnknownSync(
          Schema.fromJsonString(
            Schema.Array(
              Schema.Struct({
                elements: Schema.optionalKey(
                  Schema.Array(
                    Schema.Struct({
                      options: Schema.optionalKey(
                        Schema.Array(
                          Schema.Struct({ text: Schema.Struct({ text: Schema.String }) }),
                        ),
                      ),
                    }),
                  ),
                ),
              }),
            ),
          ),
        );

        const ticksIn = (blocks: string) =>
          ticksOf(blocks).flatMap((block) =>
            (block.elements ?? []).flatMap((element) =>
              (element.options ?? []).map(({ text }) => text.text),
            ),
          );

        assert.deepEqual(ticksIn(mirroredDo), ["Step 1", "Step 2", "Step 3"]);
        assert.deepEqual(
          ["Flip the flag", longStep, overlongStep].map(
            (step) => mirroredDo.split(step).length - 1,
          ),
          [1, 1, 1],
        );
        yield* answer(
          bot,
          threadReply(slackUserId, "Sent before the ask.", "1700000007.000050", thread),
        );
        const beforeAsk = yield* askStatuses;
        const kept = keptAfterResponse();
        const repliedBefore = calls.length;
        yield* answer(
          bot,
          threadReply(slackUserId, "Flipped it on staging only.", "1700000007.000300", thread),
          kept.layer,
        );
        yield* kept.run;
        yield* kept.run;

        assert.ok(
          !calls
            .slice(repliedBefore)
            .some((call) => (call.args.username ?? "").endsWith("(Vespin)")),
        );

        assert.deepEqual(beforeAsk, [INBOX_ASK_STATUS.ANSWERED, INBOX_ASK_STATUS.OPEN]);
        assert.deepEqual(yield* askStatuses, [
          INBOX_ASK_STATUS.ANSWERED,
          INBOX_ASK_STATUS.ANSWERED,
        ]);
        assert.deepEqual(
          (yield* chatLines).flatMap(({ text, author }) =>
            text === "Flipped it on staging only." ? [author] : [],
          ),
          [owner],
        );

        const shortSteps = ["Bump the version", "Tag the commit"];
        const postedShort = calls.length;
        yield* ask("call-short", "Cut the release.", { type: INBOX_ASK.DO, steps: shortSteps });

        const [mirroredShort = ""] = calls
          .slice(postedShort)
          .flatMap((call) => (call.method === "chat.postMessage" ? [call.args.blocks ?? ""] : []));

        assert.deepEqual(ticksIn(mirroredShort), shortSteps);
        assert.deepEqual(
          shortSteps.map((step) => mirroredShort.split(step).length - 1),
          [1, 1],
        );
      });
    },
  );

  it.effect(
    "a reply in a thread a Manager posted hands it every file the member shared there, as Vespin's chat would, and a video past the message's room once through storage, even when Slack's event is delivered again",
    () => {
      const calls: SlackCall[] = [];
      const blobs = memoryBlobStore();
      const recording = new Uint8Array(5_000_000);
      recording.set(mp4Bytes(4, 3));
      const indexLast = new Uint8Array(5_000_000);
      indexLast.set(mp4Bytes(4, 3, true));

      const shared = {
        "https://files.slack.test/brief.pdf": new TextEncoder().encode("%PDF-1.7\n%%EOF\n"),
        "https://files.slack.test/notes.txt": new TextEncoder().encode("ship it Friday\n"),
        "https://files.slack.test/demo.mp4": mp4Bytes(4, 3),
        "https://files.slack.test/voice.m4a": m4aBytes(),
        "https://files.slack.test/bundle.zip": Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 0xff]),
        "https://files.slack.test/recording.mp4": recording,
        "https://files.slack.test/index-last.mp4": indexLast,
      } as const satisfies Record<string, Uint8Array>;

      const transfer = slackFileTransferFake(shared);

      const bot = Layer.succeed(
        SlackBot,
        slackBotOver(fakeSlack(calls, "1700000010.000100"), transfer),
      );

      return Effect.gen(function* () {
        const owner = yield* openGithubUser();
        yield* connectAgentApiKeys(owner);
        const task = yield* startTask(owner, { name: "Pricing page" });
        yield* linkSlackInstallation({
          organizationId: task.workspaceId,
          teamId: "T0001",
          teamName: "Team",
          userId: owner,
        });
        const manager = yield* openManagerAgent(owner, task.workspaceId);

        yield* runSendSlackMessage(
          { caller: { kind: AGENT_CALLER.AGENT, agent: manager }, clientKey: "call-1" },
          { text: "Pricing ships Friday.", channel: "C0001" },
          () => Promise.reject(new Error("no sandbox")),
        ).pipe(Effect.provide(bot));

        const file = (name: string, mimetype: string, size = 64) => ({
          name,
          mimetype,
          size,
          url_private_download: `https://files.slack.test/${name}`,
        });

        const shared = {
          type: "event_callback",
          team_id: "T0001",
          event_id: `Ev${randomUUID()}`,
          authorizations: [{ user_id: "UBOT" }],
          event: {
            type: "message",
            subtype: "file_share",
            channel_type: "channel",
            user: `U-${yield* ownerEmail(owner)}`,
            text: "here's what I mean",
            ts: "1700000010.000200",
            thread_ts: "1700000010.000100",
            channel: "C0001",
            files: [
              file("brief.pdf", "application/pdf"),
              file("notes.txt", "text/plain"),
              file("demo.mp4", "video/mp4"),
              file("voice.m4a", "audio/mp4"),
              file("bundle.zip", "application/zip"),
              file("recording.mp4", "video/mp4", recording.byteLength),
              file("index-last.mp4", "video/mp4", indexLast.byteLength),
            ],
          },
        };

        const delivered = Effect.gen(function* () {
          const kept = keptAfterResponse();
          yield* answer(bot, slackEvent(shared), kept.layer, blobs.layer);
          yield* kept.run;
        });

        yield* delivered;
        yield* delivered;

        const lines = yield* (yield* Database)
          .select({ parts: messages.parts })
          .from(messages)
          .where(eq(messages.conversationId, manager.conversationId));

        const handed = lines.flatMap((line) =>
          line.parts.flatMap((part) =>
            part.type === "file" ? [[part.filename, part.mediaType]] : [],
          ),
        );

        assert.deepEqual(handed, [
          ["brief.pdf", AGENT_ATTACHMENT_TYPE.PDF],
          ["notes.txt", AGENT_ATTACHMENT_TYPE.TEXT],
          ["demo.mp4", AGENT_ATTACHMENT_TYPE.MP4],
          ["voice.m4a", AGENT_ATTACHMENT_TYPE.M4A],
          ["bundle.zip", AGENT_ATTACHMENT_TYPE.OTHER],
          ["recording.mp4", AGENT_ATTACHMENT_TYPE.MP4],
          ["index-last.mp4", AGENT_ATTACHMENT_TYPE.MP4],
        ]);

        const storedUrls = lines.flatMap((line) =>
          line.parts.flatMap((part) =>
            part.type === "file" &&
            ["recording.mp4", "index-last.mp4"].includes(part.filename ?? "")
              ? [part.url]
              : [],
          ),
        );

        assert.deepEqual(storedUrls, ["", ""]);

        const stored = [...blobs.objects.values()].filter(
          (object) => object.bytes.byteLength === recording.byteLength,
        );

        assert.equal(stored.length, 2);
      });
    },
  );

  it.effect(
    "a full member of a Manager app's Slack with no account answers its ask that waits on the owner, heard as a Slack teammate and named on the settled post, and leaves an ask addressed to a member open",
    () => {
      const calls: SlackCall[] = [];
      const posted = "1700000008.000200";
      const fake = fakeSlack(calls, posted);

      const hunter = {
        team_id: "T0001",
        profile: { display_name: "Hunter", image_192: OUTSIDE_SLACK_USER.AVATAR },
      };

      const shared = slackBotOver((method, args) =>
        method === "users.info" && args.user === "UHUNTER"
          ? Effect.succeed({ ok: true, user: hunter })
          : fake(method, args),
      );

      const bot = Layer.succeed(SlackBot, {
        ...shared,
        forAgent: (agent) =>
          Effect.map(shared.forAgent(agent), (own) => ({ ...own, managerApp: true })),
      });

      return Effect.gen(function* () {
        const { agentId, owner, conversationId, organizationId } = yield* openManagerApp;
        yield* connectAgentApiKeys(owner);
        const database = yield* Database;
        const thread = "1700000008.000100";
        const teammate = yield* openGithubUser();
        yield* joinWorkspace(organizationId, teammate);

        const hunterSaid = (event: WireRecord) => {
          const kept = keptAfterResponse();

          return answerManager(
            bot,
            managerRequest(agentId, "events", {
              type: "event_callback",
              team_id: "T0001",
              event_id: `Ev${randomUUID()}`,
              authorizations: [{ user_id: "U0MANAGER" }],
              event: { user: "UHUNTER", channel: "C0001", ...event },
            }),
            kept.layer,
          ).pipe(Effect.andThen(kept.run));
        };

        yield* hunterSaid({ type: "app_mention", text: "<@U0MANAGER> book dinner", ts: thread });

        const [root] = yield* database
          .select({ id: chatColumns.id })
          .from(inboxMessage)
          .where(eq(inboxMessage.agentId, agentId))
          .orderBy(inboxMessage.seq);

        const manager = Option.getOrThrow(yield* readChosenIdHolder(agentId));
        const agentSessions = fakeAgentSessions().agentSessions("deployment");

        const ask = (clientKey: string, asked: WireRecord) =>
          runSendToUser(
            {
              caller: { kind: AGENT_CALLER.AGENT, agent: manager },
              agentSessions,
              agentSessionsAs: () => agentSessions,
              writer: storeWriter({ tools: CODER_TOOL_SET }),
              clientKey,
            },
            unparsedWire({ thread_ts: root?.id, ...asked }),
            () => Promise.reject(new Error("no sandbox")),
          ).pipe(Effect.provide(bot));

        const before = calls.length;
        yield* ask("call-ask", {
          text: "Which place?",
          ask: { type: INBOX_ASK.DECIDE, options: [{ label: "Nopa" }, { label: "Zuni" }] },
        });

        const buttonsOf = Schema.decodeUnknownSync(
          Schema.fromJsonString(
            Schema.Array(
              Schema.Struct({
                elements: Schema.optionalKey(
                  Schema.Array(
                    Schema.Struct({
                      action_id: Schema.optionalKey(Schema.String),
                      value: Schema.optionalKey(Schema.String),
                    }),
                  ),
                ),
              }),
            ),
          ),
        );

        const [button] = calls
          .slice(before)
          .flatMap((call) => (call.method === "chat.postMessage" ? [call.args.blocks ?? ""] : []))
          .flatMap((blocks) => buttonsOf(blocks))
          .flatMap((block) => block.elements ?? [])
          .flatMap(({ action_id, value }) =>
            action_id === undefined || value === undefined ? [] : [{ action_id, value }],
          );

        assert.ok(button !== undefined);

        const pressed = new URLSearchParams({
          payload: JSON.stringify({
            type: "block_actions",
            user: { id: "UHUNTER", team_id: "T0001" },
            team: { id: "T0001", domain: "team" },
            container: { type: "message", channel_id: "C0001", message_ts: posted },
            actions: [{ ...button, type: "button", block_id: "b", action_ts: "1700000008.000300" }],
            state: { values: {} },
          }),
        }).toString();

        const updatedBefore = calls.length;
        const kept = keptAfterResponse();
        yield* answerManager(
          bot,
          slackRequest(
            "application/x-www-form-urlencoded",
            pressed,
            MANAGER_SIGNING_SECRET,
            `/api/slack/managers/interactivity?id=${agentId}`,
          ),
          kept.layer,
        ).pipe(Effect.andThen(kept.run), Effect.andThen(kept.run));

        const askStatuses = database
          .select({ ask: inboxMessage.ask })
          .from(inboxMessage)
          .innerJoin(inboxItem, eq(inboxItem.id, inboxMessage.itemId))
          .where(and(eq(inboxItem.agentId, agentId), isNotNull(inboxMessage.ask)))
          .orderBy(inboxMessage.createdAt)
          .pipe(
            Effect.map((rows) => rows.flatMap((row) => (row.ask === null ? [] : [row.ask.status]))),
          );

        const heard = yield* database
          .select({ sender: messages.sender, name: messages.senderName })
          .from(messages)
          .where(eq(messages.conversationId, conversationId))
          .orderBy(messages.createdAt);

        const rewritten = calls
          .slice(updatedBefore)
          .flatMap((call) => (call.method === "chat.update" ? [call.args.blocks ?? ""] : []));

        assert.deepEqual(yield* askStatuses, [INBOX_ASK_STATUS.ANSWERED]);
        assert.deepEqual(heard.at(-1), { sender: MESSAGE_SENDER.SLACK, name: "Hunter" });
        assert.ok(rewritten.some((blocks) => blocks.includes("Answered")));
        assert.ok(
          calls
            .slice(updatedBefore)
            .some(
              (call) =>
                call.method === "chat.postMessage" &&
                call.args.thread_ts === thread &&
                call.args.username === "Hunter (Vespin)",
            ),
        );

        const [asked] = yield* database
          .select({ id: inboxItem.id })
          .from(inboxItem)
          .where(eq(inboxItem.agentId, agentId));

        const answered = Option.getOrThrow(yield* readInboxItem(owner, asked?.id ?? ""));

        assert.deepEqual(
          answered.item.thread?.flatMap((message) =>
            message.answers === undefined ? [] : [message.slackAuthor],
          ),
          [{ name: "Hunter", picture: OUTSIDE_SLACK_USER.AVATAR }],
        );

        const hunterAnswer = answered.item.thread?.find((message) => message.answers !== undefined);

        const ownerEdit = yield* editInboxMessage(owner, {
          agentId,
          messageId: hunterAnswer?.id ?? "",
          text: "Owner's words",
        });

        assert.ok(Option.isNone(ownerEdit));

        yield* ask("call-do", {
          text: "Confirm the booking.",
          to: `[@Teammate](${encodeMention({ kind: MENTION_KIND.PERSON, userId: teammate }, { workspace: "acme", repository: null })})`,
          ask: { type: INBOX_ASK.DO, steps: ["Call Nopa"] },
        });
        yield* hunterSaid({
          type: "message",
          channel_type: "channel",
          text: "Booked it.",
          ts: "1700000008.000900",
          thread_ts: thread,
        });

        assert.deepEqual(yield* askStatuses, [INBOX_ASK_STATUS.ANSWERED, INBOX_ASK_STATUS.OPEN]);
      });
    },
  );

  it.effect("a Manager's failed turn is said in its thread through the Manager's own bot", () => {
    const sharedCalls: SlackCall[] = [];
    const ownCalls: SlackCall[] = [];
    const replies = { "1700000009.000200": "1700000009.000100" };
    const shared = slackBotOver(fakeSlack(sharedCalls, "1700000009.000100", replies));
    const own = slackBotOver(fakeSlack(ownCalls, "1700000009.000100", replies));

    const bot = Layer.succeed(SlackBot, {
      ...shared,
      forAgent: (agent) =>
        Effect.map(own.forWorkspace(agent.organizationId), (held) => ({
          ...held,
          managerApp: true,
        })),
    });

    return Effect.gen(function* () {
      const { agentId, organizationId, owner, conversationId } = yield* openManagerApp;
      yield* connectAgentApiKeys(owner);
      yield* recordSlackAgentThread({
        organizationId,
        channelId: "C0001",
        threadTs: "1700000009.000100",
        agentId,
        userId: owner,
        origin: SLACK_THREAD_ORIGIN.MANAGER_APP,
      });
      yield* answerManager(
        bot,
        managerRequest(agentId, "events", {
          type: "event_callback",
          team_id: "T0001",
          event_id: `Ev${randomUUID()}`,
          authorizations: [{ user_id: "U0MANAGER" }],
          event: {
            type: "message",
            channel_type: "channel",
            user: `U-${yield* ownerEmail(owner)}`,
            text: "where do we stand on pricing?",
            ts: "1700000009.000200",
            thread_ts: "1700000009.000100",
            channel: "C0001",
          },
        }),
      );

      const target = { userId: owner, conversationId };
      const turnId = yield* openRunningTurn(target, []);
      yield* (yield* Database)
        .update(messages)
        .set({ turnId })
        .where(eq(messages.conversationId, conversationId));
      const sharedPosts = sharedCalls.length;

      yield* postedOnSlack({
        ...target,
        turnId,
        status: TURN_STATUS.FAILED,
        failure: null,
        failureDetail: null,
        ranMs: 0,
      }).pipe(Effect.provide(bot));

      const posted = (calls: readonly SlackCall[]) =>
        calls.flatMap((call) =>
          call.method === "chat.postMessage" ? [[call.args.channel, call.args.thread_ts]] : [],
        );

      assert.deepEqual(posted(sharedCalls.slice(sharedPosts)), []);
      assert.deepEqual(posted(ownCalls), [["C0001", "1700000009.000100"]]);
    });
  });

  it.effect(
    "a @Vespin Chief of Staff thread mirrors replies, react_slack, and failed turns through the workspace bot even when a dedicated Manager app is installed, and neither bot duplicates the other's overheard thread replies",
    () => {
      const sharedCalls: SlackCall[] = [];
      const ownCalls: SlackCall[] = [];

      const replies = {
        "1700000010.000100": "1700000010.000100",
        "1700000010.000200": "1700000010.000100",
      };

      const shared = slackBotOver(fakeSlack(sharedCalls, "1700000010.000300", replies));
      const own = slackBotOver(fakeSlack(ownCalls, "1700000010.000300", replies));

      const bot = Layer.succeed(SlackBot, {
        ...shared,
        forAgent: (agent) =>
          Effect.map(own.forWorkspace(agent.organizationId), (held) => ({
            ...held,
            managerApp: true,
          })),
      });

      return Effect.gen(function* () {
        const owner = yield* openGithubUser();
        yield* connectAgentApiKeys(owner);
        yield* writeAccountPreferences(owner, { setupFinished: true });
        const { workspaceId } = yield* startTask(owner, { name: "Coexistence" });
        yield* linkSlackInstallation({
          organizationId: workspaceId,
          teamId: "T0001",
          teamName: "Team",
          userId: owner,
        });

        const slackUserId = `U-${yield* ownerEmail(owner)}`;

        const dmEventId = `Ev${randomUUID()}`;

        yield* answer(
          bot,
          slackEvent({
            type: "event_callback",
            team_id: "T0001",
            event_id: dmEventId,
            authorizations: [{ user_id: "UBOT" }],
            event: {
              type: "message",
              channel_type: "im",
              user: slackUserId,
              text: "check my inbox",
              ts: "1700000010.000100",
              channel: "D0VESPIN",
            },
          }),
        );

        const chiefId = Option.getOrThrow(yield* chiefOfStaffOf({ userId: owner, workspaceId }));
        const chief = Option.getOrThrow(yield* readChosenIdHolder(chiefId));

        yield* createSlackManagerApp(RING, {
          organizationId: workspaceId,
          agentId: chiefId,
          appId: `A0${randomUUID()}`,
          teamId: "T0001",
          clientId: "1.2",
          clientSecret: Redacted.make("manager-client-secret-fixture"),
          signingSecret: Redacted.make(MANAGER_SIGNING_SECRET),
          createdByUserId: owner,
        });
        yield* installSlackManagerApp(RING, {
          organizationId: workspaceId,
          agentId: chiefId,
          appId: Option.getOrThrow(yield* slackManagerAppOfAgent(RING, workspaceId, chiefId)).appId,
          botToken: Redacted.make("xoxb-manager"),
          botUserId: "U0MANAGER",
          botId: "B0MANAGER",
          scopes: ["chat:write"],
        });

        const [chatRow] = yield* (yield* Database)
          .select({ id: chatColumns.id })
          .from(inboxMessage)
          .where(eq(inboxMessage.agentId, chiefId))
          .orderBy(inboxMessage.seq);

        const root = chatRow?.id ?? "";
        const sharedBefore = sharedCalls.length;
        const ownBefore = ownCalls.length;

        const reacted = yield* runReactSlack(
          { caller: { kind: AGENT_CALLER.AGENT, agent: chief } },
          unparsedWire({ channel: "D0VESPIN", message: "1700000010.000100", emoji: "eyes" }),
        ).pipe(Effect.provide(bot));

        assert.equal(reacted.status, "accepted");

        const mirrored = yield* postChatReplyToSlack(chief, root, "On it.", {
          manager: true,
          messageId: `msg-${randomUUID()}`,
        }).pipe(Effect.provide(bot));

        assert.equal(mirrored, true);

        const target = { userId: owner, conversationId: chief.conversationId };
        const turnId = yield* openRunningTurn(target, []);

        const latestSeq = (yield* (yield* Database)
          .select({ seq: messages.seq })
          .from(messages)
          .where(eq(messages.conversationId, chief.conversationId))).reduce(
          (max, row) => Math.max(max, row.seq),
          0,
        );

        yield* (yield* Database)
          .update(messages)
          .set({ turnId })
          .where(
            and(eq(messages.conversationId, chief.conversationId), eq(messages.seq, latestSeq)),
          );

        yield* postedOnSlack({
          ...target,
          turnId,
          status: TURN_STATUS.FAILED,
          failure: null,
          failureDetail: null,
          ranMs: 0,
        }).pipe(Effect.provide(bot));

        assert.deepEqual(
          sharedCalls
            .slice(sharedBefore)
            .flatMap((call) =>
              call.method === "reactions.add" || call.method === "chat.postMessage"
                ? [[call.method, call.args.channel, call.args.username]]
                : [],
            ),
          [
            ["reactions.add", "D0VESPIN", undefined],
            ["chat.postMessage", "D0VESPIN", "Chief of Staff"],
            ["chat.postMessage", "D0VESPIN", "Chief of Staff"],
          ],
        );
        assert.deepEqual(
          ownCalls
            .slice(ownBefore)
            .filter(
              (call) => call.method === "reactions.add" || call.method === "chat.postMessage",
            ),
          [],
        );

        const wordsBefore = (yield* conversationWords(chief.conversationId)).length;

        yield* answerManager(
          bot,
          managerRequest(chiefId, "events", {
            type: "event_callback",
            team_id: "T0001",
            event_id: `Ev${randomUUID()}`,
            authorizations: [{ user_id: "U0MANAGER" }],
            event: {
              type: "message",
              channel_type: "channel",
              user: slackUserId,
              text: "overheard on vespin thread",
              ts: "1700000010.000200",
              thread_ts: "1700000010.000100",
              channel: "D0VESPIN",
            },
          }),
        );

        assert.equal((yield* conversationWords(chief.conversationId)).length, wordsBefore);

        yield* recordSlackAgentThread({
          organizationId: workspaceId,
          channelId: "C0001",
          threadTs: "1700000011.000100",
          agentId: chiefId,
          userId: owner,
          origin: SLACK_THREAD_ORIGIN.MANAGER_APP,
        });

        yield* answer(
          bot,
          threadReply(
            slackUserId,
            "overheard on manager app thread",
            "1700000011.000200",
            "1700000011.000100",
          ),
        );

        assert.equal((yield* conversationWords(chief.conversationId)).length, wordsBefore);
      });
    },
  );

  it.effect(
    "an ask button posted by @Vespin can be answered by a member matched by email without a prior Slack lookup",
    () => {
      const calls: SlackCall[] = [];
      const bot = Layer.succeed(SlackBot, slackBotOver(fakeSlack(calls)));

      return Effect.gen(function* () {
        const { owner, organizationId, item, askId, slackUserId } = yield* openAskedMember(bot);
        yield* recordSlackMemberLookup(organizationId, owner, null);

        const wrongTeam = yield* answer(
          bot,
          slackRequest(
            "application/x-www-form-urlencoded",
            new URLSearchParams({
              payload: JSON.stringify({
                type: "block_actions",
                user: { id: slackUserId, team_id: "T9999" },
                team: { id: "T9999", domain: "other" },
                container: { type: "message", channel_id: "D0001", message_ts: PRESSED_TS },
                actions: [
                  {
                    ...askButton(item.id, askId, { choice: "A week" }),
                    type: "button",
                    block_id: "b",
                    action_ts: "1700000001.000150",
                  },
                ],
                state: { values: {} },
              }),
            }).toString(),
          ),
        );

        assert.equal(wrongTeam.status, HOSTED_HTTP_STATUS.OK);
        const stillOpen = Option.getOrThrow(yield* readInboxItem(owner, item.id));
        assert.equal(
          stillOpen.item.thread?.find((message) => message.id === askId)?.ask?.status,
          INBOX_ASK_STATUS.OPEN,
        );

        const pressed = yield* answer(
          bot,
          press(askButton(item.id, askId, { choice: "A week" }), slackUserId),
        );

        assert.equal(pressed.status, HOSTED_HTTP_STATUS.OK);
        const stored = Option.getOrThrow(yield* readInboxItem(owner, item.id));
        const asked = stored.item.thread?.find((message) => message.id === askId);
        assert.equal(asked?.ask?.status, INBOX_ASK_STATUS.ANSWERED);
      });
    },
  );

  it.effect(
    "an overheard reply by another workspace member in a channel thread attached to someone else's Chief of Staff stays silent and does not leak",
    () => {
      const calls: SlackCall[] = [];
      const bot = Layer.succeed(SlackBot, slackBotOver(fakeSlack(calls)));

      return Effect.gen(function* () {
        const alice = yield* openGithubUser();
        const bob = yield* openGithubUser();
        yield* connectAgentApiKeys(alice);
        yield* writeAccountPreferences(alice, { setupFinished: true });
        const { workspaceId } = yield* startTask(alice, { name: "Shared channel" });
        yield* joinWorkspace(workspaceId, bob);
        yield* linkSlackInstallation({
          organizationId: workspaceId,
          teamId: "T0001",
          teamName: "Team",
          userId: alice,
        });

        const aliceSlackId = `U-${yield* ownerEmail(alice)}`;
        const bobSlackId = `U-${yield* ownerEmail(bob)}`;

        yield* answer(
          bot,
          slackEvent({
            type: "event_callback",
            team_id: "T0001",
            event_id: `Ev${randomUUID()}`,
            authorizations: [{ user_id: "UBOT" }],
            event: {
              type: "app_mention",
              user: aliceSlackId,
              text: "<@UBOT> track this",
              ts: "1700000012.000100",
              channel: "C0001",
            },
          }),
        );

        const aliceChiefId = Option.getOrThrow(
          yield* chiefOfStaffOf({ userId: alice, workspaceId }),
        );

        const aliceChief = Option.getOrThrow(yield* readChosenIdHolder(aliceChiefId));
        const wordsBefore = (yield* conversationWords(aliceChief.conversationId)).length;
        const postsBefore = calls.filter((call) => call.method === "chat.postMessage").length;

        yield* answer(
          bot,
          threadReply(
            bobSlackId,
            "hey Alice, checking in",
            "1700000012.000200",
            "1700000012.000100",
          ),
        );

        assert.equal((yield* conversationWords(aliceChief.conversationId)).length, wordsBefore);
        assert.equal(
          calls.filter((call) => call.method === "chat.postMessage").length,
          postsBefore,
        );

        yield* answer(
          bot,
          slackEvent({
            type: "event_callback",
            team_id: "T0001",
            event_id: `Ev${randomUUID()}`,
            authorizations: [{ user_id: "UBOT" }],
            event: {
              type: "app_mention",
              user: bobSlackId,
              text: "<@UBOT> help me too",
              ts: "1700000012.000300",
              thread_ts: "1700000012.000100",
              channel: "C0001",
            },
          }),
        );

        assert.equal((yield* conversationWords(aliceChief.conversationId)).length, wordsBefore);
        const reply = calls.filter((call) => call.method === "chat.postMessage").at(-1);
        assert.match(reply?.args.text ?? "", /another member's Chief of Staff/u);
      });
    },
  );

  it.effect(
    "an edit in Slack of a message a Manager heard rewrites its chat copy, marked edited",
    () => {
      const calls: SlackCall[] = [];

      const bot = Layer.succeed(
        SlackBot,
        slackBotOver(
          fakeSlack(calls, "1700000021.000100", { "1700000021.000200": "1700000021.000100" }),
        ),
      );

      return Effect.gen(function* () {
        const owner = yield* openGithubUser();
        yield* connectAgentApiKeys(owner);
        const task = yield* startTask(owner, { name: "Pricing page" });
        yield* linkSlackInstallation({
          organizationId: task.workspaceId,
          teamId: "T0001",
          teamName: "Team",
          userId: owner,
        });
        const manager = yield* openManagerAgent(owner, task.workspaceId);
        const slackUserId = `U-${yield* ownerEmail(owner)}`;

        yield* runSendSlackMessage(
          { caller: { kind: AGENT_CALLER.AGENT, agent: manager }, clientKey: "call-1" },
          { text: "Pricing ships Friday.", channel: "C0001" },
          () => Promise.reject(new Error("no sandbox")),
        ).pipe(Effect.provide(bot));

        const reply = { ts: "1700000021.000200", threadTs: "1700000021.000100" };
        yield* answer(
          bot,
          threadReply(slackUserId, "is pricing on track?", reply.ts, reply.threadTs),
        );
        yield* answer(
          bot,
          slackEdit(slackUserId, {
            ...reply,
            before: "is pricing on track?",
            after: "is pricing still on track for Friday?",
          }),
        );

        const chat = yield* (yield* Database)
          .select({ text: chatColumns.text, editedAt: chatColumns.editedAt })
          .from(inboxMessage)
          .where(eq(inboxMessage.agentId, manager.id))
          .orderBy(inboxMessage.seq);

        assert.deepEqual(
          chat.map(({ text, editedAt }) => ({ text, edited: editedAt !== null })),
          [
            { text: "Pricing ships Friday.", edited: false },
            { text: "is pricing still on track for Friday?", edited: true },
          ],
        );
      });
    },
  );

  it.effect(
    "an edit in Slack of a message a coding agent heard reaches it with the new words",
    () => {
      const calls: SlackCall[] = [];
      const bot = Layer.succeed(SlackBot, slackBotOver(fakeSlack(calls)));

      return Effect.gen(function* () {
        const heard = { ts: "1700000022.000200", threadTs: "1700000022.000100" };
        const { agent, slackUserId } = yield* openThreadAgent(heard.threadTs);

        yield* answer(
          bot,
          threadReply(slackUserId, "fix the login flake", heard.ts, heard.threadTs),
        );
        yield* answer(
          bot,
          slackEdit(slackUserId, {
            ...heard,
            before: "fix the login flake",
            after: "fix the signup flake",
          }),
        );

        const words = yield* conversationWords(agent.conversationId);

        assert.equal(words.length, 2);
        assert.equal(
          words[1],
          "A member edited their message in the Slack thread you were started from, channel `C0001`, message `1700000022.000200`. Treat the new wording as what they meant.\n\nBefore:\n\nfix the login flake\n\nAfter:\n\nfix the signup flake",
        );
      });
    },
  );

  it.effect("an edit in Slack of a message no agent heard reaches no agent", () => {
    const calls: SlackCall[] = [];
    const bot = Layer.succeed(SlackBot, slackBotOver(fakeSlack(calls)));

    return Effect.gen(function* () {
      const { agent, slackUserId } = yield* openThreadAgent("1700000023.000100");

      yield* answer(
        bot,
        slackEdit(slackUserId, {
          ts: "1700000023.000200",
          threadTs: "1700000023.000100",
          before: "fix the login flake",
          after: "fix the signup flake",
        }),
      );

      assert.deepEqual(yield* conversationWords(agent.conversationId), []);
    });
  });
});
