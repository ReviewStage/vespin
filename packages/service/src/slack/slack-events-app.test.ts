import assert from "node:assert/strict";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database, type DatabaseServices } from "@repo/database/core/query";
import { Redis } from "@repo/database/core/redis";
import { memberDb } from "@repo/database/core/scoped-db";
import { claimQueueHead, queueSentLine } from "@repo/database/models/agent-queue-store";
import {
  type Agent,
  createAgent,
  readAgent,
  readAgentOfConversation,
  readChosenIdHolder,
} from "@repo/database/models/agent-store";
import type { HandedFile } from "@repo/database/models/attached-file-parts";
import { chiefOfStaffOf, ensureChiefOfStaff } from "@repo/database/models/chief-of-staff";
import { writeManagerChatMessage } from "@repo/database/models/manager-chat-messages";
import { readManagerChatReactions } from "@repo/database/models/manager-chat-reactions";
import { makeManagerPrivate } from "@repo/database/models/manager-member-store";
import { PRESENCE_KEY } from "@repo/database/models/presence-store";
import { parseKeyRing } from "@repo/database/models/provider-key-seal";
import { claimRuntimeSession } from "@repo/database/models/recorded-session";
import {
  linkSlackInstallation,
  recordSlackAgentThread,
  recordSlackChatMessage,
  recordSlackMemberLookup,
  saveSlackBotToken,
  saveSlackMemberToken,
  sharedBotThreadOf,
  slackMemberTokenSaved,
  slackThreadOfLine,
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
import { managerChatReaction } from "@repo/database/schemas/manager-chat-reaction";
import { slackAgentThread, slackHeardMessage } from "@repo/database/schemas/slack-installation";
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
  openWorkspace,
  startTask,
} from "@repo/database/testing";
import { AGENT_PERMISSION_MODE } from "@repo/features/agent-approval-wire";
import { AGENT_ATTACHMENT_TYPE, AGENT_PAYER } from "@repo/features/agent-wire";
import { INBOX_ASK, INBOX_ASK_STATUS, INBOX_FIELD, INBOX_REPLY } from "@repo/features/inbox-wire";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { MANAGER_CHAT_AUTHOR, SLACK_UNSENT } from "@repo/features/manager-chat-live";
import { encodeMention, MENTION_KIND } from "@repo/features/mention-link";
import { AGENT_DEFAULT_CHOICE, MODEL_PROVIDER } from "@repo/features/models-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { MESSAGE_CHANNEL, TURN_STATUS, type WireRecord } from "@repo/wire";
import { m4aBytes, mp4Bytes } from "@repo/wire/testing";
import { and, eq, isNotNull } from "drizzle-orm";
import {
  Clock,
  ConfigProvider,
  Context,
  DateTime,
  Effect,
  Exit,
  Fiber,
  Layer,
  Option,
  Redacted,
  Result,
  Schema,
} from "effect";
import { HttpRouter } from "effect/http";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { expect } from "vitest";
import { AGENT_CALLER } from "../agents/agent-tools.js";
import { sendQueued } from "../agents/coder-host/agent-queue.js";
import { runReactChat } from "../agents/coder-host/manager-chat-tools.js";
import { routedSessions } from "../agents/coder-host/runtime-sessions.js";
import { runSendToUser } from "../agents/coder-host/send-to-user-tool.js";
import { CODER_TOOL_SET } from "../agents/coder-host/tool-set.js";
import { runOnMacTool } from "../agents/machine-command.js";
import {
  forgetProvenance,
  pinProvenance,
  rememberProvenance,
} from "../agents/memory-provenance.js";
import { ACTION_RESULT_STATUS, unparsedWire } from "../core.js";
import { HostedEnvironment, type HostedEnvironmentValues } from "../environment.js";
import { recordingProductAnalytics } from "../events/server-events.js";
import { type AfterResponse, keptAfterResponse } from "../http/after-response.js";
import { HOSTED_API_ERROR, HOSTED_HTTP_STATUS } from "../http/http.js";
import { editInboxMessage, postInboxThread, readInboxItem } from "../inbox/inbox-store.js";
import {
  beginIntegrationSignIn,
  completeIntegrationSignIn,
} from "../integrations/integration-store.js";
import { modelCatalogOf } from "../providers/model-catalog.js";
import { connectAgentApiKeys } from "../testing/agent-credentials.js";
import { fakeAgentSessions } from "../testing/agents-app-support.js";
import { memoryBlobStore } from "../testing/blob-store-fake.js";
import {
  githubReaching,
  type InstallationFixture,
  openGithubUser,
} from "../testing/github-app-fake.js";
import { noHostedEnvironment } from "../testing/hosted-environment.js";
import {
  CONNECTOR_ASKED_NOTHING,
  firstIntegrationAccount,
  integrationConnectOf,
} from "../testing/integration-connect.js";
import { recordingHarness } from "../testing/native-harness-fake.js";
import { countedWebhooks, timedWebhooks } from "../testing/sent-metrics.js";
import { recordingSentry } from "../testing/sentry-transport.js";
import { slackFileTransferFake } from "../testing/slack-file-transfer-fake.js";
import { LinearApp, linearAppService } from "../triggers/linear/linear-app-config.js";
import { SentryApp, sentryAppService } from "../triggers/sentry/sentry-app-config.js";
import { postTurnToSlack, slackEventInbound } from "./slack-agent-starts.js";
import { runReactSlack, runReadSlack } from "./slack-agent-tools.js";
import { SlackBot, SlackBotFailure, type SlackWebApi, slackBotOver } from "./slack-bot.js";
import { SlackChoiceSchema } from "./slack-chat-asks.js";
import { mirrorChatReactionToSlack, postChatReplyToSlack } from "./slack-chat-mirror.js";
import { slackEventsApp, slackManagerEventsApp } from "./slack-events-app.js";
import { runSendSlackMessage } from "./slack-message-tool.js";
import { SLACK_REACH_REFUSAL } from "./slack-reach.js";

const SUITE = Layer.merge(getTestDB(), memorySandbox().layer);

const messagedAt = (userId: string) =>
  Effect.flatMap(Redis, (redis) =>
    redis.use((client) => client.get<number>(`${PRESENCE_KEY.MESSAGED}${userId}`)),
  );

const postedOnSlack = (turn: SettledAgentTurn) =>
  Effect.flatMap(readAgentOfConversation(turn.userId, turn.conversationId), (agent) =>
    postTurnToSlack(turn, agent),
  ).pipe(Effect.provideService(HostedEnvironment, ENVIRONMENT));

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
              : args.user === "UBOT"
                ? { display_name: "Vespin" }
                : email === undefined
                  ? {}
                  : { email },
          },
        });
      }

      case "conversations.info":
        return Effect.succeed({ ok: true, channel: { name: "feedback" } });
      case "usergroups.list":
        return Effect.succeed({ ok: true, usergroups: [{ id: "S0123456790", handle: "design" }] });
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
          channels: [
            { id: "C0001", name: "feedback", is_member: true },
            { id: "C0002", name: "ops", is_member: true },
          ],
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
  ...noHostedEnvironment,
  providerKeyEncryptionKeys: KEY_RING,
};

const HARNESS = recordingHarness();

const PICK_ONE = {
  type: INBOX_ASK.DECIDE,
  options: [{ label: "A week" }, { label: "A month" }],
} as const;

const PRESSED_TS = "1700000000.000100";

const SLACK_TELLS_FIRST_TURNS = 200;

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
    readonly reply?:
      | typeof INBOX_REPLY.DONE
      | typeof INBOX_REPLY.ANSWERED
      | typeof INBOX_REPLY.SUBMITTED;
  },
) {
  return {
    action_id: randomUUID(),
    value: Schema.encodeSync(SlackChoiceSchema)({ item, ask, ...picked }),
  };
}

const openAskedMember = (ask: Parameters<typeof postInboxThread>[1]["ask"] = PICK_ONE) =>
  Effect.gen(function* () {
    const { owner, agentId, conversationId, organizationId } = yield* openManagerApp;
    yield* connectAgentApiKeys(owner);
    yield* claimRuntimeSession(
      { userId: owner, conversationId },
      `wrun_${randomUUID()}`,
      yield* DateTime.nowAsDate,
    );

    const item = Result.getOrThrow(
      yield* postInboxThread(
        { userId: owner, taskId: null, agentId },
        {
          key: "invite-expiry",
          title: "How long should an invitation last?",
          body: "Pick how long an invitation stays open.",
          ask,
          needsReply: true,
        },
      ),
    );

    const askId = item.thread?.find((message) => message.ask)?.id ?? "";
    const slackUserId = `U-${yield* ownerEmail(owner)}`;
    yield* recordSlackMemberLookup(organizationId, owner, slackUserId);

    return { owner, item, askId, slackUserId, agentId };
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

const routeServices = (
  bot: Layer.Layer<SlackBot>,
  after: Layer.Layer<AfterResponse> | Layer.Layer<never> = Layer.empty,
  blobs: Layer.Layer<never> = memoryBlobStore().layer,
) =>
  Effect.gen(function* () {
    return Layer.mergeAll(
      memorySandbox().layer,
      blobs,
      Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
      Layer.succeed(Redis, yield* Redis),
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
      recordingProductAnalytics().layer,
      integrationConnectOf(() => ({ ...CONNECTOR_ASKED_NOTHING, configured: false })),
      Layer.succeed(LinearApp, linearAppService(undefined, [])),
      Layer.succeed(SentryApp, sentryAppService(undefined, [])),
      bot,
      after,
      ConfigProvider.layer(
        ConfigProvider.fromUnknown({ SLACK_APP_SIGNING_SECRET: SIGNING_SECRET }),
      ),
    );
  });

const answerOn =
  (app: typeof slackEventsApp) =>
  (
    bot: Layer.Layer<SlackBot>,
    request: Request,
    after: Layer.Layer<AfterResponse> | Layer.Layer<never> = Layer.empty,
    blobs: Layer.Layer<never> = memoryBlobStore().layer,
  ) =>
    Effect.gen(function* () {
      const services = yield* routeServices(bot, after, blobs);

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

const answerOwnApp =
  (agentId: string): typeof answer =>
  (bot, request, after, blobs) =>
    Effect.flatMap(
      Effect.promise(() => request.text()),
      (body) =>
        answerManager(
          bot,
          slackRequest(
            "application/json",
            body,
            MANAGER_SIGNING_SECRET,
            `/api/slack/managers/events?id=${agentId}`,
          ),
          after,
          blobs,
        ),
    );

function press(
  agentId: string,
  button: { readonly action_id: string; readonly value: string },
  slackUserId: string,
  secret: string = MANAGER_SIGNING_SECRET,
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
    `/api/slack/managers/interactivity?id=${agentId}`,
  );
}

function toSharedBot(slackUserId: string, event: WireRecord): Request {
  return slackEvent({
    type: "event_callback",
    team_id: "T0001",
    event_id: `Ev${randomUUID()}`,
    authorizations: [{ user_id: "UBOT" }],
    event: { type: "app_mention", user: slackUserId, channel: "C0001", ...event },
  });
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

const connectOwnApp = Effect.fnUntraced(function* (manager: Agent) {
  const app = {
    organizationId: manager.organizationId,
    agentId: manager.id,
    appId: `A0${randomUUID()}`,
  };

  yield* createSlackManagerApp(RING, yield* memberDb(manager.userId), {
    ...app,
    teamId: "T0001",
    clientId: "1.2",
    clientSecret: Redacted.make("manager-client-secret-fixture"),
    signingSecret: Redacted.make(MANAGER_SIGNING_SECRET),
  });

  yield* installSlackManagerApp(RING, {
    ...app,
    botToken: Redacted.make("xoxb-manager"),
    botUserId: "U0MANAGER",
    botId: "B0MANAGER",
    scopes: ["chat:write"],
  });

  return app;
});

const openAppOf = Effect.fnUntraced(function* <E, R>(
  opens: (userId: string, workspaceId: string) => Effect.Effect<Agent, E, R>,
) {
  const owner = yield* openGithubUser();
  const { workspaceId } = yield* startTask(owner, { name: "Manager app" });
  const manager = yield* opens(owner, workspaceId);
  const app = { organizationId: workspaceId, agentId: manager.id };
  const database = yield* Database;

  yield* database
    .update(agentTable)
    .set({ title: "Chief of Staff" })
    .where(eq(agentTable.id, manager.id));

  const [workspace] = yield* database
    .select({ slug: organization.slug })
    .from(organization)
    .where(eq(organization.id, workspaceId));

  const chip = `[@Chief of Staff](https://vespin.dev/${workspace?.slug}/agent/${manager.id})`;

  yield* linkSlackInstallation({
    organizationId: workspaceId,
    teamId: "T0001",
    teamName: "Team",
    teamUrl: "https://team.slack.com/",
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

  const { appId } = yield* connectOwnApp(manager);

  return { ...app, appId, owner, conversationId: manager.conversationId, chip };
});

const openManagerApp = openAppOf(openManagerAgent);

const openPrivateManagerApp = Effect.gen(function* () {
  const opened = yield* openManagerApp;
  yield* makeManagerPrivate(yield* memberDb(opened.owner), opened.agentId);
  yield* connectAgentApiKeys(opened.owner);

  return { ...opened, slackUserId: `U-${yield* ownerEmail(opened.owner)}` };
});

const openChiefOfStaff = (userId: string, workspaceId: string) =>
  Effect.gen(function* () {
    yield* ensureChiefOfStaff(
      { userId, workspaceId },
      {
        model: "anthropic/claude-opus-5.5",
        effort: "high",
        runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        permissionMode: AGENT_PERMISSION_MODE.FULL_ACCESS,
      },
    );
    const id = Option.getOrThrow(yield* chiefOfStaffOf({ userId, workspaceId }));

    return Option.getOrThrow(yield* readAgent(userId, id));
  });

const openChiefOfStaffApp = Effect.gen(function* () {
  const opened = yield* openAppOf(openChiefOfStaff);

  yield* connectAgentApiKeys(opened.owner);

  return { ...opened, slackUserId: `U-${yield* ownerEmail(opened.owner)}` };
});

const openProductApp = Effect.fnUntraced(function* (owner: string, organizationId: string) {
  const { id } = yield* openManagerAgent(owner, organizationId);
  const app = { organizationId, agentId: id, appId: `A-${id}` };
  const database = yield* Database;
  yield* database.update(agentTable).set({ title: "Product" }).where(eq(agentTable.id, id));
  yield* createSlackManagerApp(RING, yield* memberDb(owner), {
    ...app,
    teamId: "T0001",
    clientId: "3.4",
    clientSecret: Redacted.make("product-client-secret-fixture"),
    signingSecret: Redacted.make("product-signing-secret-fixture"),
    handle: "Product Manager",
  });
  yield* installSlackManagerApp(RING, {
    ...app,
    botToken: Redacted.make("xoxb-product"),
    botUserId: "U0PRODUCT",
    botId: "B0PRODUCT",
    scopes: ["chat:write"],
  });

  return id;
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
    const task = yield* startTask(owner, { name: "Login flake" });
    yield* connectAgentApiKeys(owner);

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
      teamUrl: "https://team.slack.com/",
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

let sharedThreads = 0;

function sharedThreadAt() {
  sharedThreads += 1;
  const second = 1_700_001_000 + sharedThreads;

  return (part: number) => `${second}.000${part}`;
}

const AskButtonsSchema = Schema.fromJsonString(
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
);

const openSharedBotThread = Effect.gen(function* () {
  const at = sharedThreadAt();
  const root = at(100);
  const posted = at(900);
  const sharedCalls: SlackCall[] = [];
  const ownCalls: SlackCall[] = [];
  const own = slackBotOver(fakeSlack(ownCalls, posted));

  const bot = Layer.succeed(SlackBot, {
    ...slackBotOver(fakeSlack(sharedCalls, posted)),
    forAgent: (agent) => own.forWorkspace(agent.organizationId),
  });

  const opened = yield* openChiefOfStaffApp;
  const manager = Option.getOrThrow(yield* readChosenIdHolder(opened.agentId));
  yield* recordSlackAgentThread({
    organizationId: opened.organizationId,
    channelId: "C0001",
    threadTs: root,
    agentId: manager.id,
    userId: opened.owner,
    origin: SLACK_THREAD_ORIGIN.START,
  });

  const heard = (request: Request) => {
    const kept = keptAfterResponse();

    return answer(bot, request, kept.layer).pipe(
      Effect.andThen(kept.run),
      Effect.andThen(kept.run),
    );
  };

  const caller = { kind: AGENT_CALLER.AGENT, agent: manager } as const;

  const says = (clientKey: string, said: WireRecord) =>
    Effect.gen(function* () {
      const [chatRoot] = yield* (yield* Database)
        .select({ id: chatColumns.id })
        .from(inboxMessage)
        .where(eq(inboxMessage.agentId, manager.id))
        .orderBy(inboxMessage.seq);

      const agentSessions = fakeAgentSessions().agentSessions("deployment");
      const before = sharedCalls.length;

      yield* runSendToUser(
        {
          caller,
          agentSessions,
          agentSessionsAs: () => agentSessions,
          writer: storeWriter({ tools: CODER_TOOL_SET }),
          clientKey,
        },
        unparsedWire({
          thread: chatRoot?.id,
          to: `[@Owner](https://vespin.dev/acme/person/${opened.owner})`,
          ...said,
        }),
        () => Promise.reject(new Error("no sandbox")),
      ).pipe(Effect.provide(bot));

      return sharedCalls
        .slice(before)
        .flatMap(({ method, args }) => (method === "chat.postMessage" ? [args.blocks ?? "[]"] : []))
        .flatMap((blocks) => Schema.decodeUnknownSync(AskButtonsSchema)(blocks))
        .flatMap(({ elements = [] }) => elements)
        .flatMap(({ action_id, value }) =>
          action_id === undefined || value === undefined ? [] : [{ action_id, value }],
        );
    });

  const presses = (
    slackUserId: string,
    button: { readonly action_id: string; readonly value: string } | undefined,
  ) =>
    heard(
      slackRequest(
        "application/x-www-form-urlencoded",
        new URLSearchParams({
          payload: JSON.stringify({
            type: "block_actions",
            trigger_id: randomUUID(),
            user: { id: slackUserId, team_id: "T0001" },
            team: { id: "T0001", domain: "team" },
            container: {
              type: "message",
              channel_id: "C0001",
              message_ts: posted,
              thread_ts: root,
            },
            actions: [{ ...button, type: "button", block_id: "b", action_ts: "1700000071.1" }],
            state: { values: {} },
          }),
        }).toString(),
      ),
    );

  const askStatuses = Effect.flatMap(Database, (database) =>
    database
      .select({ ask: inboxMessage.ask })
      .from(inboxMessage)
      .innerJoin(inboxItem, eq(inboxItem.id, inboxMessage.itemId))
      .where(and(eq(inboxItem.agentId, manager.id), isNotNull(inboxMessage.ask))),
  ).pipe(Effect.map((rows) => rows.map(({ ask }) => ask?.status)));

  return {
    ...opened,
    at,
    root,
    posted,
    manager,
    caller,
    bot,
    sharedCalls,
    ownCalls,
    heard,
    says,
    presses,
    askStatuses,
  };
});

it.layer(SUITE)("our Slack route", (it) => {
  it.effect(
    "in a thread @Vespin began, everything a Manager with its own app sends goes through the shared bot, and replies, edits, reactions and presses there reach it",
    () =>
      Effect.gen(function* () {
        const opened = yield* openSharedBotThread;
        const { manager, owner, slackUserId, conversationId, caller, bot, sharedCalls } = opened;
        const { at, root, posted } = opened;
        const reply = { ts: at(200), threadTs: root };
        const database = yield* Database;

        yield* opened.heard(threadReply(slackUserId, "book dinner", reply.ts, root));
        yield* opened.heard(
          slackEdit(slackUserId, { ...reply, before: "book dinner", after: "book lunch" }),
        );
        yield* opened.heard(
          slackEvent({
            type: "event_callback",
            team_id: "T0001",
            event_id: `Ev${randomUUID()}`,
            authorizations: [{ user_id: "UBOT" }],
            event: {
              type: "reaction_added",
              user: slackUserId,
              reaction: "fire",
              item: { type: "message", channel: "C0001", ts: reply.ts },
            },
          }),
        );

        const [heard] = yield* database
          .select({ id: chatColumns.id, text: inboxMessage.text })
          .from(inboxMessage)
          .where(eq(inboxMessage.agentId, manager.id));

        const heardId = heard?.id ?? assert.fail("the reply has no chat row");
        assert.equal(heard?.text, "book lunch");
        const given = yield* readManagerChatReactions(owner, manager.id, [heardId]);
        assert.deepEqual(
          given.get(heardId)?.map(({ reactorUserId }) => reactorUserId),
          [owner],
        );

        const sent: Record<string, readonly string[]> = {};

        const sending = <A, E, R>(what: string, act: Effect.Effect<A, E, R>) =>
          Effect.gen(function* () {
            const before = sharedCalls.length;
            const done = yield* act;
            sent[what] = sharedCalls
              .slice(before)
              .flatMap(({ method, args }) =>
                [
                  "chat.postMessage",
                  "chat.update",
                  "reactions.add",
                  "conversations.replies",
                ].includes(method)
                  ? [`${method} ${args.thread_ts ?? args.timestamp ?? args.ts}`]
                  : [],
              );

            return done;
          });

        const [button] = yield* sending(
          "ask",
          opened.says("shared-ask", { text: "Which place?", ask: PICK_ONE }),
        );

        yield* sending("press", opened.presses(slackUserId, button));
        yield* sending(
          "react to a chat message",
          mirrorChatReactionToSlack(manager, heardId, "eyes", true).pipe(Effect.provide(bot)),
        );
        yield* sending(
          "react_slack",
          runReactSlack(
            { caller },
            unparsedWire({ channel: "C0001", message: reply.ts, emoji: "eyes" }),
          ).pipe(Effect.provide(bot)),
        );
        yield* sending(
          "read_slack",
          runReadSlack({ caller }, unparsedWire({ channel: "C0001", thread: root })).pipe(
            Effect.provide(bot),
          ),
        );
        const directRoot = at(150);
        yield* recordSlackAgentThread({
          organizationId: opened.organizationId,
          channelId: "D0001",
          threadTs: directRoot,
          agentId: manager.id,
          userId: owner,
          origin: SLACK_THREAD_ORIGIN.START,
        });

        const sendingSlack = (clientKey: string, place: WireRecord) =>
          sending(
            clientKey,
            runSendSlackMessage(
              { caller, clientKey },
              unparsedWire({ text: "Booked.", ...place }),
              () => Promise.reject(new Error("no sandbox")),
            ).pipe(Effect.provide(bot)),
          );

        yield* sendingSlack("send_slack_message to the owner's DM", {
          member: owner,
          thread: directRoot,
        });
        yield* sendingSlack("send_slack_message to the channel", {
          channel: "C0001",
          thread: reply.ts,
        });

        const target = { userId: owner, conversationId };
        const turnId = yield* openRunningTurn(target, []);
        yield* database
          .update(messages)
          .set({ turnId })
          .where(eq(messages.conversationId, conversationId));
        yield* sending(
          "failed turn",
          postedOnSlack({
            ...target,
            turnId,
            status: TURN_STATUS.FAILED,
            failure: null,
            failureDetail: null,
            ranMs: 0,
          }).pipe(Effect.provide(bot)),
        );

        const { press: redrawn = [], ...rest } = sent;
        assert.deepEqual(rest, {
          ask: [`chat.postMessage ${root}`],
          "react to a chat message": [`reactions.add ${reply.ts}`],
          react_slack: [`reactions.add ${reply.ts}`, `conversations.replies ${reply.ts}`],
          read_slack: [`conversations.replies ${root}`],
          "send_slack_message to the owner's DM": [`chat.postMessage ${directRoot}`],
          "send_slack_message to the channel": [],
          "failed turn": [`chat.postMessage ${root}`],
        });
        assert.ok(redrawn.includes(`chat.update ${posted}`));
        assert.deepEqual(yield* opened.askStatuses, [INBOX_ASK_STATUS.ANSWERED]);
        assert.deepEqual(opened.ownCalls, []);

        const sharedBefore = sharedCalls.length;
        yield* runReactSlack(
          { caller },
          unparsedWire({ channel: "C0002", message: root, emoji: "eyes" }),
        ).pipe(Effect.provide(bot));
        assert.equal(sharedCalls.length, sharedBefore);
        assert.ok(opened.ownCalls.length > 0);

        const ownBefore = opened.ownCalls.length;

        const reacting = (channel: string) =>
          runReactSlack({ caller }, unparsedWire({ channel, message: root, emoji: "eyes" })).pipe(
            Effect.provide(bot),
          );

        assert.deepEqual(yield* reacting("ops"), {
          status: ACTION_RESULT_STATUS.REJECTED,
          reason: SLACK_REACH_REFUSAL.NOT_IN_CHANNEL,
        });
        assert.equal((yield* reacting("feedback")).status, ACTION_RESULT_STATUS.ACCEPTED);
        assert.equal(opened.ownCalls.length, ownBefore);
        assert.deepEqual(
          sharedCalls
            .slice(sharedBefore)
            .flatMap(({ method, args }) => (method === "reactions.add" ? [args.channel] : [])),
          ["C0001"],
        );
      }),
  );

  it.effect(
    "in a thread @Vespin began with a Chief of Staff, a colleague is heard as a colleague and cannot answer the owner's ask, and someone matched to no member is not heard",
    () =>
      Effect.gen(function* () {
        const opened = yield* openSharedBotThread;
        const { manager, owner, slackUserId, conversationId, sharedCalls } = opened;
        const { at, root } = opened;
        const database = yield* Database;
        const colleague = yield* openGithubUser();
        yield* joinWorkspace(opened.organizationId, colleague);
        yield* database.update(user).set({ name: "Grace" }).where(eq(user.id, colleague));
        const colleagueSlackId = `U-${yield* ownerEmail(colleague)}`;
        const stranger = "U-nobody@app.test";

        yield* opened.heard(threadReply(slackUserId, "book dinner", at(200), root));

        const [button] = yield* opened.says("colleague-ask", {
          text: "Which place?",
          ask: PICK_ONE,
        });

        const whispersTo = (pressing: string) =>
          Effect.gen(function* () {
            const before = sharedCalls.length;
            yield* opened.presses(pressing, button);

            return sharedCalls
              .slice(before)
              .flatMap(({ method, args }) =>
                method === "chat.postEphemeral" ? [args.text ?? ""] : [],
              );
          });

        assert.match((yield* whispersTo(colleagueSlackId)).join(), /This ask waits on/u);
        assert.match((yield* whispersTo(stranger)).join(), /couldn't find you/u);
        yield* opened.heard(threadReply(colleagueSlackId, "A week", at(300), root));
        assert.deepEqual(yield* opened.askStatuses, [INBOX_ASK_STATUS.OPEN]);

        const beforeStranger = sharedCalls.length;
        yield* opened.heard(threadReply(stranger, "wire me money", at(400), root));
        assert.ok(
          !sharedCalls.slice(beforeStranger).some(({ method }) => method === "chat.postMessage"),
        );

        const lines = yield* database
          .select({
            userId: messages.userId,
            sender: messages.sender,
            senderUserId: messages.senderUserId,
            senderName: messages.senderName,
          })
          .from(messages)
          .where(eq(messages.conversationId, conversationId))
          .orderBy(messages.createdAt, messages.seq);

        assert.deepEqual(lines, [
          { userId: owner, sender: MESSAGE_SENDER.MEMBER, senderUserId: owner, senderName: null },
          { userId: owner, sender: MESSAGE_SENDER.SLACK, senderUserId: null, senderName: "Grace" },
        ]);

        const words = (yield* conversationWords(conversationId)).join("\n");
        assert.match(words, /a colleague of your owner in this Vespin workspace, not your owner/u);
        assert.ok(!words.includes("wire me money"));
        assert.ok(Option.isNone(yield* readAgent(colleague, manager.id)));

        const target = { userId: owner, conversationId };
        const ran = yield* runOnMacTool(target, unparsedWire({ command: "ls" }));

        const refusals = [
          JSON.stringify(ran),
          (yield* rememberProvenance(manager)).refusal ?? "",
          (yield* forgetProvenance(manager)).refusal ?? "",
          (yield* pinProvenance(manager)).refusal ?? "",
        ];

        for (const refusal of refusals) {
          assert.match(refusal, /a colleague of your owner wrote on this turn from Slack/u);
        }

        const others = yield* openManagerAgent(colleague, opened.organizationId);
        const place = { channelId: "C0001", ts: root };
        assert.ok(Option.isSome(yield* sharedBotThreadOf({ agentId: manager.id, ...place })));
        assert.ok(Option.isNone(yield* sharedBotThreadOf({ agentId: others.id, ...place })));
      }),
  );

  it.effect(
    "in a thread @Vespin began, a reply sent from Vespin is not heard back, and one the Manager's own app also hears is heard once",
    () =>
      Effect.gen(function* () {
        const opened = yield* openSharedBotThread;
        const { manager, owner, slackUserId, organizationId, conversationId, bot } = opened;
        const { at, root } = opened;
        const said = () => threadReply(slackUserId, "book dinner", at(200), root);

        yield* answerOwnApp(manager.id)(bot, said());
        assert.deepEqual(yield* conversationWords(conversationId), []);
        yield* opened.heard(said());
        assert.equal((yield* conversationWords(conversationId)).length, 1);

        const chatId = randomUUID();
        yield* writeManagerChatMessage(yield* memberDb(owner), {
          agentId: manager.id,
          id: chatId,
          clientKey: randomUUID(),
          authorKind: MANAGER_CHAT_AUTHOR.PERSON,
          authorUserId: owner,
          authorName: "Ada Lovelace",
          text: "make it eight",
          attachments: [],
          inReplyTo: null,
          broadcast: false,
          turnId: null,
          lineId: null,
          now: new Date(yield* Clock.currentTimeMillis),
        });
        yield* recordSlackChatMessage({
          agentId: manager.id,
          chatId,
          organizationId,
          channelId: "C0001",
          ts: at(500),
          direct: false,
          asMember: true,
        });
        yield* opened.heard(threadReply(slackUserId, "make it eight", at(500), root));
        assert.equal((yield* conversationWords(conversationId)).length, 1);
      }),
  );

  it.effect(
    "a mention Slack will not let the bot read or answer still settles, so the queue never acts on it twice",
    () =>
      Effect.gen(function* () {
        const calls: SlackCall[] = [];
        const fake = fakeSlack(calls);

        const refusing = slackBotOver((method, args) =>
          method === "users.info" || method === "chat.postMessage"
            ? Effect.andThen(
                Effect.sync(() => calls.push({ method, args })),
                Effect.fail(new SlackBotFailure({ method, code: "ratelimited" })),
              )
            : fake(method, args),
        );

        const owner = yield* openGithubUser();
        const organizationId = yield* openWorkspace(owner);
        yield* linkSlackInstallation({
          organizationId,
          teamId: "T0001",
          teamName: "Team",
          teamUrl: "https://team.slack.com/",
          userId: owner,
        });

        const { work } = slackEventInbound(
          {
            type: "event_callback",
            team_id: "T0001",
            event_id: `Ev${randomUUID()}`,
            authorizations: [{ user_id: "UBOT" }],
            event: {
              type: "app_mention",
              user: "U0STRANGER",
              text: "<@UBOT> find the flakiest test and fix it",
              ts: "1700000002.000300",
              channel: "C0001",
            },
          },
          false,
        );

        const services = yield* routeServices(Layer.succeed(SlackBot, refusing));
        const settled = yield* Effect.exit(Effect.provide(work ?? Effect.void, services));

        expect(work).toBeDefined();
        expect(Exit.isSuccess(settled)).toBe(true);
        expect(
          calls.flatMap(({ method }) =>
            method === "users.info" || method === "chat.postMessage" ? [method] : [],
          ),
        ).toEqual(["users.info", "chat.postMessage"]);
      }),
  );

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

      const unparsed = [
        yield* answerManager(
          bot,
          slackRequest(
            "application/json",
            "{",
            SIGNING_SECRET,
            `/api/slack/managers/events?id=${agentId}`,
          ),
        ),
        yield* answer(bot, slackRequest("application/json", "{", "another-secret")),
      ];

      assert.deepEqual(own, {
        status: HOSTED_HTTP_STATUS.OK,
        body: { challenge: "challenge-fixture" },
      });
      assert.deepEqual(
        unparsed.map(({ status }) => status),
        [HOSTED_HTTP_STATUS.UNAUTHORIZED, HOSTED_HTTP_STATUS.UNAUTHORIZED],
      );
      assert.deepEqual(shared, {
        status: HOSTED_HTTP_STATUS.UNAUTHORIZED,
        body: { error: HOSTED_API_ERROR.INVALID_TOKEN },
      });
      assert.deepEqual(pressed, { status: HOSTED_HTTP_STATUS.OK, body: {} });

      const sentry = recordingSentry();
      const resent = managerRequest(agentId, "events", event);
      resent.headers.set("x-slack-retry-num", "1");

      yield* Effect.all([
        answer(bot, slackEvent(event)),
        answerManager(bot, resent),
        answerManager(bot, managerRequest(agentId, "interactivity", { type: "block_actions" })),
        answerManager(bot, managerRequest(agentId, "events", event, SIGNING_SECRET)),
      ]).pipe(Effect.provide(sentry.layer));

      assert.deepEqual(countedWebhooks(sentry), [
        ["slack", "ok"],
        ["slack", "duplicate"],
        ["slack", "ok"],
        ["slack", "invalid_signature"],
      ]);
      assert.deepEqual(timedWebhooks(sentry), Array(4).fill("slack"));
      const sent = JSON.stringify(sentry.sent);

      for (const held of [SIGNING_SECRET, MANAGER_SIGNING_SECRET, event.event_id]) {
        assert.ok(!sent.includes(held), "nothing a delivery carries is sent");
      }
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
      const { owner, organizationId, agentId, appId } = yield* openManagerApp;

      const uninstall = {
        type: "event_callback",
        team_id: "T0001",
        api_app_id: appId,
        event_id: `Ev${randomUUID()}`,
        event_time: 0,
        event: { type: "app_uninstalled" },
      };

      const answered = yield* answerManager(bot, managerRequest(agentId, "events", uninstall));

      const app = Option.getOrThrow(
        yield* slackManagerAppOfAgent(RING, yield* memberDb(owner), { organizationId, agentId }),
      );

      assert.deepEqual(answered, { status: HOSTED_HTTP_STATUS.OK, body: {} });
      assert.equal(app.state, SLACK_MANAGER_APP_STATE.CREATED);
      assert.ok(Option.isNone(app.bot));
      assert.ok(Option.isSome(yield* workspaceSlackInstallation(organizationId)));
    }),
  );

  it.effect(
    "a DM to a Manager's own app reaches that Manager's conversation once, as the member's, when Slack sends it twice",
    () =>
      Effect.gen(function* () {
        const shared = slackBotOver(fakeSlack([]));

        const bot = Layer.succeed(SlackBot, shared);

        const { agentId, owner, conversationId, organizationId, chip } = yield* openManagerApp;
        yield* connectAgentApiKeys(owner);
        const database = yield* Database;
        const teammate = `user-${randomUUID()}`;
        yield* database.insert(user).values({ id: teammate, name: "Charles", email: "c@app.test" });
        yield* joinWorkspace(organizationId, teammate);
        yield* recordSlackMemberLookup(organizationId, teammate, "U0CHARLES");
        const product = yield* openProductApp(owner, organizationId);

        const [workspace] = yield* database
          .select({ slug: organization.slug })
          .from(organization)
          .where(eq(organization.id, organizationId));

        const writer = `U-${yield* ownerEmail(owner)}`;

        const dm = (text: string, ts: string) => ({
          type: "event_callback",
          team_id: "T0001",
          event_id: `Ev${randomUUID()}`,
          authorizations: [{ user_id: "U0MANAGER" }],
          event: {
            type: "message",
            channel_type: "im",
            user: writer,
            text,
            ts,
            channel: "D0MANAGER",
          },
        });

        yield* answerManager(bot, managerRequest(agentId, "events", dm("<@U0MANAGER>", "1.0")));

        const asking = dm(
          `<@U0MANAGER> where do we stand on pricing, <@U0CHARLES> <@U0PRODUCT> and <@${OUTSIDE_SLACK_USER.ID}>? See <#C0001|feedback>, <!here>, <!subteam^S0123456789|@team> and <!subteam^S0123456790>, not \`<!subteam^S0123456790>\``,
          "1700000004.000100",
        );

        const answered = yield* answerManager(bot, managerRequest(agentId, "events", asking));
        yield* answerManager(bot, managerRequest(agentId, "events", asking));

        const asked = yield* database
          .select({ metadata: messages.metadata, sender: messages.senderUserId })
          .from(messages)
          .where(eq(messages.conversationId, conversationId));

        assert.deepEqual(answered, { status: HOSTED_HTTP_STATUS.OK, body: {} });
        assert.deepEqual(asked, [
          {
            metadata: {
              channel: "slack",
              words: `${chip} where do we stand on pricing, [@Charles](https://vespin.dev/${workspace?.slug}/person/${teammate}) [@Product](https://vespin.dev/${workspace?.slug}/agent/${product}) and [@Hunter *ops*](mention://slack-user/U0OUTSIDE/https%3A%2F%2Favatars.slack-edge.com%2F2026-01-01%2Fhunter_192.png)? See #feedback, @here, [@team](mention://slack-usergroup/S0123456789) and [@design](mention://slack-usergroup/S0123456790), not \`<!subteam^S0123456790>\``,
              url: "https://team.slack.com/archives/D0MANAGER/p1700000004000100",
            },
            sender: owner,
          },
        ]);
        expect(yield* messagedAt(owner)).toBe(yield* Clock.currentTimeMillis);
      }),
  );

  it.effect(
    "a full Slack member with no account is heard by an Everyone Manager in a DM, a mention, and a thread reply, run as its owner, and is refused nothing",
    () =>
      Effect.gen(function* () {
        const calls: SlackCall[] = [];
        const fake = fakeSlack(calls);

        const bot = Layer.succeed(
          SlackBot,
          slackBotOver((method, args) =>
            method === "users.info" && args.user === "UHUNTER"
              ? Effect.succeed({
                  ok: true,
                  user: { team_id: "T0001", profile: { display_name: "Hunter" } },
                })
              : fake(method, args),
          ),
        );

        const { agentId, owner, conversationId } = yield* openManagerApp;
        yield* connectAgentApiKeys(owner);

        const said = (event: WireRecord) =>
          answerManager(
            bot,
            managerRequest(agentId, "events", {
              type: "event_callback",
              team_id: "T0001",
              event_id: `Ev${randomUUID()}`,
              authorizations: [{ user_id: "U0MANAGER" }],
              event: { user: "UHUNTER", ...event },
            }),
          );

        const thread = "1700000060.000200";
        yield* said({
          type: "message",
          channel_type: "im",
          text: "dinner dm",
          ts: "1700000060.000100",
          channel: "D0001",
        });
        yield* said({
          type: "app_mention",
          text: "<@U0MANAGER> dinner tag",
          ts: thread,
          channel: "C0001",
        });
        yield* said({
          type: "message",
          channel_type: "channel",
          text: "dinner reply",
          ts: "1700000060.000300",
          thread_ts: thread,
          channel: "C0001",
        });

        const words = (yield* conversationWords(conversationId)).join("\n");

        for (const heard of ["dinner dm", "dinner tag", "dinner reply"]) {
          expect(words).toContain(heard);
        }

        const lines = yield* (yield* Database)
          .select({ sender: messages.sender, name: messages.senderName })
          .from(messages)
          .where(eq(messages.conversationId, conversationId));

        expect(lines).toEqual(
          Array.from({ length: 3 }, () => ({ sender: MESSAGE_SENDER.SLACK, name: "Hunter" })),
        );
        expect(calls.filter(({ method }) => method.startsWith("chat.post"))).toEqual([]);
      }),
  );

  it.effect.each([
    {
      whose: "a private Manager",
      opens: openPrivateManagerApp,
      notShared: "Chief of Staff isn't shared with you. Ask Dean Owner to share it in Vespin.",
    },
    {
      whose: "a Chief of Staff",
      opens: openChiefOfStaffApp,
      notShared: "Dean Owner's Chief of Staff isn't shared with you.",
    },
  ])(
    "$whose's own app hears its members' DMs, mentions, thread replies, reactions, edits, and presses, and tells anyone else only in a DM why it hears nothing",
    ({ opens, notShared }) =>
      Effect.gen(function* () {
        const calls: SlackCall[] = [];
        const fake = fakeSlack(calls);

        const shared = slackBotOver((method, args) =>
          method === "users.info" && args.user === "UUNREAD"
            ? Effect.succeed({ ok: false, error: "internal_error" })
            : fake(method, args),
        );

        const bot = Layer.succeed(SlackBot, shared);

        const { agentId, owner, conversationId, organizationId, slackUserId } = yield* opens;

        const colleague = `user-${randomUUID()}`;
        yield* (yield* Database)
          .insert(user)
          .values({ id: colleague, name: "Dean Other", email: `${colleague}@app.test` });
        yield* (yield* Database).update(user).set({ name: "Dean Owner" }).where(eq(user.id, owner));
        yield* joinWorkspace(organizationId, colleague);
        yield* recordSlackMemberLookup(organizationId, colleague, "U0CHARLES");

        const threadTs = "1700000040.000100";

        const heard = (event: WireRecord) =>
          answerManager(
            bot,
            managerRequest(agentId, "events", {
              type: "event_callback",
              team_id: "T0001",
              event_id: `Ev${randomUUID()}`,
              authorizations: [{ user_id: "U0MANAGER" }],
              event,
            }),
          );

        const dm = (from: string, text: string, ts: string) =>
          heard({ type: "message", channel_type: "im", user: from, text, ts, channel: "D0001" });

        const tag = (from: string, text: string, ts: string) =>
          heard({
            type: "app_mention",
            user: from,
            text: `<@U0MANAGER> ${text}`,
            ts,
            channel: "C0001",
          });

        const reply = (from: string, text: string, ts: string) =>
          heard({
            type: "message",
            channel_type: "channel",
            user: from,
            text,
            ts,
            thread_ts: threadTs,
            channel: "C0001",
          });

        const edit = (from: string, text: string) =>
          heard({
            type: "message",
            subtype: "message_changed",
            channel: "C0001",
            channel_type: "channel",
            ts: "1700000049.000100",
            message: { user: from, text, ts: threadTs, edited: { ts: "1700000049.000100" } },
            previous_message: { text: "member tag" },
          });

        const react = (from: string, reaction: string) =>
          heard({
            type: "reaction_added",
            user: from,
            reaction,
            item: { type: "message", channel: "C0001", ts: threadTs },
          });

        const item = Result.getOrThrow(
          yield* postInboxThread(
            { userId: owner, taskId: null, agentId },
            {
              key: "pricing",
              title: "How long should the trial be?",
              body: "Pick one.",
              ask: PICK_ONE,
              needsReply: true,
            },
          ),
        );

        const askId = item.thread?.find((message) => message.ask)?.id ?? "";

        const pressing = (from: string) =>
          answerManager(
            bot,
            managerRequest(agentId, "interactivity", {
              type: "block_actions",
              user: { id: from, team_id: "T0001" },
              team: { id: "T0001" },
              container: { channel_id: "C0001", message_ts: PRESSED_TS },
              actions: [askButton(item.id, askId, { choice: "A week" })],
            }),
          );

        const answers = Effect.map(readInboxItem(yield* memberDb(owner), item.id), (stored) =>
          Option.getOrThrow(stored).item.thread?.flatMap((message) =>
            message.answers === undefined ? [] : [message.answers.choices],
          ),
        );

        yield* tag(slackUserId, "member tag", threadTs);
        const before = yield* conversationWords(conversationId);
        const saidBefore = calls.length;

        for (const [at, stranger] of ["U0CHARLES", OUTSIDE_SLACK_USER.ID, "UUNREAD"].entries()) {
          yield* dm(stranger, "stranger dm", `170000004${at + 1}.000100`);
          yield* tag(stranger, "stranger tag", `170000004${at + 1}.000200`);
          yield* reply(stranger, "stranger reply", `170000004${at + 1}.000300`);
          yield* edit(stranger, "stranger edit");
          yield* react(stranger, "fire");
          yield* pressing(stranger);
        }

        expect(before).toHaveLength(1);
        expect(yield* conversationWords(conversationId)).toEqual(before);
        expect(yield* answers).toEqual([]);
        expect(
          calls
            .slice(saidBefore)
            .flatMap(({ method, args }) =>
              method.startsWith("chat.post") || method === "reactions.add"
                ? [[method, args.channel, args.text]]
                : [],
            ),
        ).toEqual([
          ["chat.postMessage", "D0001", notShared],
          [
            "chat.postMessage",
            "D0001",
            "I couldn't find you in a Vespin workspace connected to this Slack. Connect your Slack account in Vespin's Settings › Integrations, then write to me again.",
          ],
          [
            "chat.postMessage",
            "D0001",
            "I couldn't reach Slack to check who you are, so I didn't act on that. Please write to me again in a minute.",
          ],
        ]);

        yield* dm(slackUserId, "member dm", "1700000045.000100");
        yield* reply(slackUserId, "member reply", "1700000045.000200");
        yield* edit(slackUserId, "member edit");
        yield* react(slackUserId, "eyes");
        yield* pressing(slackUserId);

        const words = (yield* conversationWords(conversationId)).join("\n");

        for (const said of ["member tag", "member dm", "member reply", "member edit"]) {
          expect(words).toContain(said);
        }

        expect(words).not.toContain("stranger");
        expect(yield* answers).toEqual([["A week"]]);

        const [root] = yield* (yield* Database)
          .select({ chatId: chatColumns.id })
          .from(inboxMessage)
          .where(and(eq(inboxMessage.agentId, agentId), isNotNull(inboxMessage.chatId)))
          .orderBy(inboxMessage.createdAt)
          .limit(1);

        const chatId = root?.chatId ?? "";
        const reactions = yield* readManagerChatReactions(owner, agentId, [chatId]);
        expect(
          reactions.get(chatId)?.map(({ kind, reactorUserId }) => [kind, reactorUserId]),
        ).toEqual([["eyes", owner]]);
      }),
  );

  it.effect(
    "a Manager's own app alone carries its Slack thread: with no app its reply is not posted and says why, as does a member's with no Slack of theirs, and the shared bot hands it neither a reply nor a tag there",
    () =>
      Effect.gen(function* () {
        const sharedCalls: SlackCall[] = [];
        const ownCalls: SlackCall[] = [];
        const shared = slackBotOver(fakeSlack(sharedCalls), FILE_TRANSFER);
        const own = slackBotOver(fakeSlack(ownCalls), FILE_TRANSFER);

        const noApp = Layer.succeed(SlackBot, {
          ...shared,
          forAgent: (agent) => slackBotOver(undefined).forWorkspace(agent.organizationId),
        });

        const ownApp = Layer.succeed(SlackBot, {
          ...shared,
          forAgent: (agent) => own.forWorkspace(agent.organizationId),
        });

        const { agentId, conversationId, slackUserId } = yield* openPrivateManagerApp;

        yield* answerManager(
          ownApp,
          managerRequest(agentId, "events", {
            type: "event_callback",
            team_id: "T0001",
            event_id: `Ev${randomUUID()}`,
            authorizations: [{ user_id: "U0MANAGER" }],
            event: {
              type: "app_mention",
              user: slackUserId,
              text: "<@U0MANAGER> how is pricing?",
              ts: "1700000050.000100",
              channel: "C0001",
            },
          }),
        );

        const roots = (yield* Database)
          .select({ chatId: chatColumns.id, slackUnsent: inboxMessage.slackUnsent })
          .from(inboxMessage)
          .where(and(eq(inboxMessage.agentId, agentId), isNotNull(inboxMessage.chatId)));

        const [root] = yield* roots;
        const rootId = root?.chatId ?? "";

        const manager = Option.getOrThrow(yield* readChosenIdHolder(agentId));

        const replied = (text: string) =>
          postChatReplyToSlack(manager, rootId, text, {
            manager: true,
            messageId: rootId,
            pictures: Effect.succeed([{ name: "plan.png", bytes: new Uint8Array([1]) }]),
          });

        const filesIn = (calls: readonly SlackCall[]) =>
          calls.flatMap(({ method, args }) =>
            method === "files.getUploadURLExternal" ? [args.filename] : [],
          );

        expect(yield* replied("App gone.").pipe(Effect.provide(noApp))).toBe(false);
        expect((yield* roots)[0]?.slackUnsent).toBe(SLACK_UNSENT.MANAGER);

        const memberReply = postChatReplyToSlack(manager, rootId, "Thanks.", {
          memberId: manager.userId,
          messageId: rootId,
        });

        expect(yield* memberReply.pipe(Effect.provide(ownApp))).toBe(false);
        expect((yield* roots)[0]?.slackUnsent).toBe(SLACK_UNSENT.MEMBER);

        expect(yield* replied("On track.").pipe(Effect.provide(ownApp))).toBe(true);
        expect([filesIn(ownCalls), filesIn(sharedCalls)]).toEqual([["plan.png"], []]);

        const heardBefore = yield* conversationWords(conversationId);

        for (const event of [
          { type: "message", channel_type: "channel", text: "still on Friday?" },
          { type: "app_mention", text: "<@UBOT> still on Friday?" },
        ]) {
          yield* answer(
            ownApp,
            slackEvent({
              type: "event_callback",
              team_id: "T0001",
              event_id: `Ev${randomUUID()}`,
              authorizations: [{ user_id: "UBOT" }],
              event: {
                ...event,
                user: slackUserId,
                ts: `${event.type === "message" ? "1700000051" : "1700000052"}.000100`,
                thread_ts: "1700000050.000100",
                channel: "C0001",
              },
            }),
          );
        }

        expect(yield* conversationWords(conversationId)).toEqual(heardBefore);
        expect(
          sharedCalls.filter(
            ({ method }) =>
              method.startsWith("chat.") ||
              method.startsWith("files.") ||
              method === "reactions.add",
          ),
        ).toEqual([]);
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

        const bot = Layer.succeed(SlackBot, shared);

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

        const bot = Layer.succeed(SlackBot, shared);

        const { agentId, owner, conversationId, chip } = yield* openManagerApp;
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
              words: `${chip} book the dinner for Friday`,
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
        expect(yield* messagedAt(owner)).toBeNull();

        const target = { userId: owner, conversationId };
        const manager = Option.getOrThrow(yield* readChosenIdHolder(agentId));
        const ran = yield* runOnMacTool(target, unparsedWire({ command: "ls" }));
        const kept = yield* rememberProvenance(manager);

        assert.match(
          JSON.stringify(ran),
          /someone with no account in this workspace wrote on this turn from Slack/u,
        );
        assert.match(
          kept.refusal ?? "",
          /someone with no account in this workspace wrote on this turn from Slack/u,
        );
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
        teamUrl: "https://team.slack.com/",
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
        const { owner, item, askId, slackUserId, agentId } = yield* openAskedMember();
        const month = askButton(item.id, askId, { choice: "A month" });

        const askStatus = Effect.map(
          readInboxItem(yield* memberDb(owner), item.id),
          (stored) => Option.getOrThrow(stored).item.thread?.find((m) => m.ask)?.ask?.status,
        );

        const forged = yield* answerManager(
          bot,
          press(agentId, month, slackUserId, "another-secret"),
        );

        yield* TestClock.adjust("6 minutes");
        const stale = yield* answerManager(bot, press(agentId, month, slackUserId));
        yield* TestClock.setTime(0);
        const stillOpen = yield* askStatus;
        const kept = keptAfterResponse();
        const signed = yield* answerManager(bot, press(agentId, month, slackUserId), kept.layer);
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
    "Send on a to-do answers with the steps ticked across its groups of ten in Slack, and with none ticked says it was not done; once the ask is answered, it answers nothing and tells only the presser why",
    () => {
      const calls: SlackCall[] = [];
      const bot = Layer.succeed(SlackBot, slackBotOver(fakeSlack(calls)));

      return Effect.gen(function* () {
        const { owner, item, askId, slackUserId, agentId } = yield* openAskedMember({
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

          return answerManager(
            bot,
            press(agentId, send, slackUserId, MANAGER_SIGNING_SECRET, ticking(places)),
            kept.layer,
          ).pipe(Effect.andThen(kept.run), Effect.andThen(kept.run));
        };

        const answered = Effect.map(readInboxItem(yield* memberDb(owner), item.id), (stored) =>
          Option.getOrThrow(stored).item.thread?.flatMap((m) =>
            m.answers === undefined ? [] : [m.answers],
          ),
        );

        yield* pressed([0, 11]);
        yield* pressed([1]);

        const notes = calls.flatMap((call) =>
          call.method === "chat.postEphemeral" && call.args.user === slackUserId
            ? [call.args.text]
            : [],
        );

        assert.deepEqual(notes, ["This ask is no longer open, so your tap didn't answer it."]);
        assert.deepEqual(
          (yield* answered)?.map(({ reply, steps }) => ({ reply, steps })),
          [{ reply: INBOX_REPLY.ANSWERED, steps: [0, 11] }],
        );

        const none = yield* openAskedMember({ type: INBOX_ASK.DO, steps: ["Step 1"] });
        const keptNone = keptAfterResponse();
        yield* answerManager(
          bot,
          press(
            none.agentId,
            askButton(none.item.id, none.askId, { reply: INBOX_REPLY.ANSWERED }),
            none.slackUserId,
          ),
          keptNone.layer,
        ).pipe(Effect.andThen(keptNone.run), Effect.andThen(keptNone.run));

        const noneAnswers = Effect.map(
          readInboxItem(yield* memberDb(none.owner), none.item.id),
          (stored) =>
            Option.getOrThrow(stored).item.thread?.flatMap((m) =>
              m.answers === undefined ? [] : [{ reply: m.answers.reply, steps: m.answers.steps }],
            ),
        );

        assert.deepEqual(yield* noneAnswers, [{ reply: INBOX_REPLY.NOT_DONE, steps: [] }]);
      });
    },
  );

  it.effect(
    "Submit on a form answers with what was filled in Slack, as the Inbox would; with nothing filled it answers nothing and tells only the presser which required field to fill",
    () => {
      const calls: SlackCall[] = [];
      const bot = Layer.succeed(SlackBot, slackBotOver(fakeSlack(calls)));

      return Effect.gen(function* () {
        const { owner, item, askId, slackUserId, agentId } = yield* openAskedMember({
          type: INBOX_ASK.ANSWER,
          fields: [
            {
              type: INBOX_FIELD.SELECT,
              label: "Where it lives",
              options: ["A new Status tab", "A pinned page"],
              recommended: "A pinned page",
            },
            { type: INBOX_FIELD.BOOLEAN, label: "Page on-call too" },
            { type: INBOX_FIELD.NUMBER, label: "Retries" },
            { type: INBOX_FIELD.TEXT, label: "Why", required: true },
          ],
        });

        const submit = askButton(item.id, askId, { reply: INBOX_REPLY.SUBMITTED });

        const filled = (why: string | null) =>
          why === null
            ? {
                "0": { field: { type: "static_select", selected_option: null } },
                "2": { field: { type: "number_input", value: null } },
                "3": { field: { type: "plain_text_input", value: "  " } },
              }
            : {
                "0": { field: { type: "static_select", selected_option: { value: "1" } } },
                "1": { field: { type: "radio_buttons", selected_option: { value: "1" } } },
                "2": { field: { type: "number_input", value: "3" } },
                "3": { field: { type: "plain_text_input", value: why } },
              };

        const pressed = (why: string | null) => {
          const kept = keptAfterResponse();

          return answerManager(
            bot,
            press(agentId, submit, slackUserId, MANAGER_SIGNING_SECRET, filled(why)),
            kept.layer,
          ).pipe(Effect.andThen(kept.run), Effect.andThen(kept.run));
        };

        const answered = Effect.map(readInboxItem(yield* memberDb(owner), item.id), (stored) =>
          Option.getOrThrow(stored).item.thread?.flatMap((m) =>
            m.answers === undefined ? [] : [{ reply: m.answers.reply, values: m.answers.values }],
          ),
        );

        yield* pressed(null);
        const unanswered = yield* answered;
        yield* pressed("Fewer tabs");

        const notes = calls.flatMap((call) =>
          call.method === "chat.postEphemeral" && call.args.user === slackUserId
            ? [call.args.text]
            : [],
        );

        assert.deepEqual(unanswered, []);
        assert.deepEqual(notes, ["Fill in Why, then press Submit."]);
        assert.deepEqual(yield* answered, [
          {
            reply: INBOX_REPLY.SUBMITTED,
            values: [
              { label: "Where it lives", value: "A pinned page" },
              { label: "Page on-call too", value: false },
              { label: "Retries", value: 3 },
              { label: "Why", value: "Fewer tabs" },
            ],
          },
        ]);
      });
    },
  );

  it.effect(
    "a DM, a mention, and a mention mid-thread to @Vespin each reach the sender's own Chief of Staff and start no agent; a member with none is told to finish setting up, someone matched to no member is told so, and a coding agent keeps its thread",
    () => {
      const calls: SlackCall[] = [];
      const fake = fakeSlack(calls);
      const at = sharedThreadAt();
      const agentThread = at(700);

      const bot = Layer.succeed(
        SlackBot,
        slackBotOver((method, args) =>
          method === "conversations.replies"
            ? Effect.succeed({
                ok: true,
                messages: [
                  { ts: at(300), user: "U0ALICE", text: "checkout is failing for EU cards" },
                  { ts: at(500), user: "U0ALICE", text: "after the tag" },
                ],
              })
            : fake(method, args),
        ),
      );

      return Effect.gen(function* () {
        const { owner, agent, slackUserId } = yield* openThreadAgent(agentThread);
        const { organizationId } = agent;
        const colleague = yield* openGithubUser();
        const newcomer = yield* openGithubUser();
        yield* joinWorkspace(organizationId, colleague);
        yield* joinWorkspace(organizationId, newcomer);
        yield* connectAgentApiKeys(colleague);
        const ownersChief = yield* openChiefOfStaff(owner, organizationId);
        const colleaguesChief = yield* openChiefOfStaff(colleague, organizationId);
        const colleagueSlackId = `U-${yield* ownerEmail(colleague)}`;
        const newcomerSlackId = `U-${yield* ownerEmail(newcomer)}`;
        const database = yield* Database;

        const agentIds = database
          .select({ id: agentTable.id })
          .from(agentTable)
          .where(eq(agentTable.organizationId, organizationId))
          .orderBy(agentTable.id);

        const before = yield* agentIds;

        const dm = { type: "message", channel_type: "im", text: "dm words", channel: "D0001" };
        yield* answer(bot, toSharedBot(slackUserId, { ...dm, ts: at(100) }));

        const tag = toSharedBot(slackUserId, { text: "<@UBOT> tag words", ts: at(200) });
        yield* answer(bot, tag.clone());
        yield* answer(bot, tag);

        yield* answer(
          bot,
          toSharedBot(colleagueSlackId, {
            text: "<@UBOT> mid-thread words",
            ts: at(400),
            thread_ts: at(300),
          }),
        );

        const posts = () =>
          calls.flatMap(({ method, args }) =>
            method === "chat.postMessage" ? [[args.thread_ts, args.text]] : [],
          );

        assert.deepEqual(posts(), []);

        yield* answer(bot, toSharedBot(newcomerSlackId, { text: "<@UBOT> hello", ts: at(600) }));
        yield* answer(bot, toSharedBot("U-nobody@app.test", { text: "<@UBOT> hi", ts: at(650) }));
        assert.deepEqual(posts(), [
          [at(600), "Open Vespin to finish setting up, then write to me again."],
          [
            at(650),
            "I couldn't find you in a Vespin workspace connected to this Slack. Connect your Slack account in Vespin's Settings › Integrations, then write to me again.",
          ],
        ]);

        yield* answer(
          bot,
          toSharedBot(slackUserId, {
            text: "<@UBOT> agent words",
            ts: at(800),
            thread_ts: agentThread,
          }),
        );

        assert.deepEqual(yield* agentIds, before);

        const owners = yield* conversationWords(ownersChief.conversationId);
        assert.equal(owners.length, 2);
        assert.match(owners[0] ?? "", /dm words/u);
        assert.match(owners[1] ?? "", /tag words/u);

        const colleagues = yield* conversationWords(colleaguesChief.conversationId);
        assert.equal(colleagues.length, 1);
        assert.match(colleagues[0] ?? "", /mid-thread words/u);
        assert.match(colleagues[0] ?? "", /checkout is failing for EU cards/u);
        assert.doesNotMatch(colleagues[0] ?? "", /after the tag/u);

        assert.match((yield* conversationWords(agent.conversationId)).join(), /agent words/u);
        expect(yield* messagedAt(owner)).toBe(yield* Clock.currentTimeMillis);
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
        const task = yield* startTask(owner, { name: "Pricing page" });
        yield* connectAgentApiKeys(owner);
        const workspaceId = task.workspaceId;
        yield* linkSlackInstallation({
          organizationId: workspaceId,
          teamId: "T0001",
          teamName: "Team",
          teamUrl: "https://team.slack.com/",
          userId: owner,
        });
        const manager = yield* openManagerAgent(owner, workspaceId);
        yield* connectOwnApp(manager);
        const answerOwn = answerOwnApp(manager.id);
        const database = yield* Database;
        const slackUserId = `U-${yield* ownerEmail(owner)}`;

        const posted = yield* runSendSlackMessage(
          { caller: { kind: AGENT_CALLER.AGENT, agent: manager }, clientKey: "call-1" },
          { text: "Pricing ships Friday.", channel: "C0001", thread: "new" },
          () => Promise.reject(new Error("no sandbox")),
        ).pipe(Effect.provide(bot));

        assert.equal(posted.status, "accepted");
        const postedCalls = calls.length;

        yield* answerOwn(
          bot,
          threadReply(
            slackUserId,
            "where do we stand on pricing?",
            "1700000003.000200",
            "1700000003.000100",
          ),
        );

        const [asked] = yield* database
          .select({
            metadata: messages.metadata,
            sender: messages.senderUserId,
            parts: messages.parts,
          })
          .from(messages)
          .where(eq(messages.conversationId, manager.conversationId));

        assert.ok(JSON.stringify(asked?.parts).includes("It does not mention you"));

        assert.deepEqual(
          { metadata: asked?.metadata, sender: asked?.sender },
          {
            metadata: {
              channel: "slack",
              words: "where do we stand on pricing?",
              url: "https://team.slack.com/archives/C0001/p1700000003000200?thread_ts=1700000003.000100",
            },
            sender: owner,
          },
        );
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
        const product = yield* openProductApp(owner, workspaceId);

        const [workspace] = yield* database
          .select({ slug: organization.slug })
          .from(organization)
          .where(eq(organization.id, workspaceId));

        const teammate = `user-${randomUUID()}`;
        yield* database
          .insert(user)
          .values({ id: teammate, name: "Charles", email: `${teammate}@app.test` });
        yield* joinWorkspace(workspaceId, teammate);
        yield* recordSlackMemberLookup(workspaceId, teammate, "U0CHARLES");
        const productChip = `[@Product](https://vespin.dev/${workspace?.slug}/agent/${product})`;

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
              text: `Friday, as planned, [@Hunter](mention://slack-user/U0OUTSIDE/https%3A%2F%2Favatars.slack-edge.com%2Fhunter_192.png), cc [@team](mention://slack-usergroup/S0123456789), <!subteam^S0123456790> <#C0123456789>. <@U0OUTSIDE> and <@U0NOBODY>, can you confirm, not \`<@U0NOBODY>\`? <@U0PRODUCT> and <@U0CHARLES> too.`,
              thread: root,
              intent: "answer",
              to: `[@Owner](https://vespin.dev/acme/person/${owner})`,
            }),
            () => Promise.reject(new Error("no sandbox")),
          ).pipe(Effect.provide(bot));

        assert.equal((yield* chatAnswer()).thread, root);
        yield* chatAnswer();

        const mirroredPosts = calls
          .slice(postedCalls)
          .filter(({ method }) => method === "chat.postMessage");

        assert.deepEqual(
          mirroredPosts.map(({ args }) => [args.channel, args.thread_ts, args.text]),
          [
            [
              "C0001",
              "1700000003.000100",
              `Friday, as planned, <@U0OUTSIDE>, cc <!subteam^S0123456789>, <!subteam^S0123456790> <#C0123456789>. <@U0OUTSIDE> and <@U0NOBODY>, can you confirm, not \`<@U0NOBODY>\`? ${productChip} and <@U0CHARLES> too.`,
            ],
          ],
        );
        assert.deepEqual(
          mirroredPosts.map(({ args }) => JSON.stringify(args.blocks).includes("Open in Vespin")),
          [true],
        );

        const answered = yield* database
          .select({
            id: chatColumns.id,
            text: chatColumns.text,
            author: chatColumns.authorUserId,
          })
          .from(inboxMessage)
          .where(and(eq(inboxMessage.agentId, manager.id), eq(inboxMessage.threadRoot, root)))
          .orderBy(inboxMessage.seq);

        const managerAnswer = answered.find(({ author }) => author === null);
        const answerId = managerAnswer?.id ?? "";

        assert.equal(
          managerAnswer?.text,
          `Friday, as planned, [@Hunter](mention://slack-user/U0OUTSIDE/https%3A%2F%2Favatars.slack-edge.com%2Fhunter_192.png), cc [@team](mention://slack-usergroup/S0123456789), [@design](mention://slack-usergroup/S0123456790) <#C0123456789>. [@Hunter *ops*](mention://slack-user/U0OUTSIDE/https%3A%2F%2Favatars.slack-edge.com%2F2026-01-01%2Fhunter_192.png) and [@U0NOBODY](mention://slack-user/U0NOBODY), can you confirm, not \`<@U0NOBODY>\`? ${productChip} and [@Charles](https://vespin.dev/${workspace?.slug}/person/${teammate}) too.`,
        );

        assert.match(
          JSON.stringify(mirroredPosts[0]?.args.blocks),
          new RegExp(`/agent/${manager.id}/message/${answerId}\\|Open in Vespin`),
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

        assert.deepEqual(
          notices(),
          [["C0001", "1700000003.000100"]],
          "said in the older thread that opened the turn, not in the newest",
        );

        const [line] = yield* database
          .select({ id: messages.id })
          .from(messages)
          .where(eq(messages.conversationId, manager.conversationId));

        const { agent: stranger } = yield* openThreadAgent("1700000006.000200");
        const lineId = line?.id ?? "";

        assert.ok(Option.isSome(yield* slackThreadOfLine({ agentId: manager.id, lineId })));
        assert.ok(
          Option.isNone(yield* slackThreadOfLine({ agentId: stranger.id, lineId })),
          "another member's agent finds no thread by that line",
        );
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
        const { workspaceId } = yield* startTask(owner, { name: "Pricing page" });
        yield* connectAgentApiKeys(owner);
        yield* linkSlackInstallation({
          organizationId: workspaceId,
          teamId: "T0001",
          teamName: "Team",
          teamUrl: "https://team.slack.com/",
          userId: owner,
        });
        const manager = { ...(yield* openManagerAgent(owner, workspaceId)), title: "Pricing" };
        yield* connectOwnApp(manager);
        const answerOwn = answerOwnApp(manager.id);
        const slackUserId = `U-${yield* ownerEmail(owner)}`;
        const database = yield* Database;
        const thread = "1700000007.000100";

        yield* runSendSlackMessage(
          { caller: { kind: AGENT_CALLER.AGENT, agent: manager }, clientKey: "call-1" },
          { text: "Pricing ships Friday.", channel: "C0001", thread: "new" },
          () => Promise.reject(new Error("no sandbox")),
        ).pipe(Effect.provide(bot));
        yield* answerOwn(bot, threadReply(slackUserId, "which tier?", "1700000007.000200", thread));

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
            unparsedWire({
              text,
              thread: root,
              to: `[@Owner](https://vespin.dev/acme/person/${owner})`,
              ask: asked,
            }),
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

          return answerManager(bot, press(manager.id, team, slackUser), kept.layer).pipe(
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

        assert.ok(
          !calls.slice(updatedBefore).some(({ method }) => method === "chat.postMessage"),
          "a member who has not connected Slack does not speak there",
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
        yield* answerOwn(
          bot,
          threadReply(slackUserId, "Sent before the ask.", "1700000007.000050", thread),
        );
        const beforeAsk = yield* askStatuses;
        const kept = keptAfterResponse();
        yield* answerOwn(
          bot,
          threadReply(slackUserId, "Flipped it on staging only.", "1700000007.000300", thread),
          kept.layer,
        );
        yield* kept.run;
        yield* kept.run;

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

        const [sendShort] = blocksOf(mirroredShort).flatMap((block) =>
          (block.elements ?? []).flatMap(({ action_id, value }) =>
            action_id === undefined || value === undefined ? [] : [{ action_id, value }],
          ),
        );

        const keptShort = keptAfterResponse();
        yield* answerManager(
          bot,
          press(
            manager.id,
            sendShort ?? { action_id: "", value: "" },
            slackUserId,
            MANAGER_SIGNING_SECRET,
            {
              steps: {
                picks: {
                  type: "checkboxes",
                  selected_options: [{ value: "0" }, { value: "1" }],
                },
              },
            },
          ),
          keptShort.layer,
        ).pipe(Effect.andThen(keptShort.run), Effect.andThen(keptShort.run));

        const shortAnswers = yield* database
          .select({ answers: inboxMessage.answers })
          .from(inboxMessage)
          .innerJoin(inboxItem, eq(inboxItem.id, inboxMessage.itemId))
          .where(and(eq(inboxItem.agentId, manager.id), isNotNull(inboxMessage.answers)))
          .orderBy(inboxMessage.createdAt);

        assert.deepEqual(shortAnswers.at(-1)?.answers?.reply, INBOX_REPLY.DONE);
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
        const task = yield* startTask(owner, { name: "Pricing page" });
        yield* connectAgentApiKeys(owner);
        yield* linkSlackInstallation({
          organizationId: task.workspaceId,
          teamId: "T0001",
          teamName: "Team",
          teamUrl: "https://team.slack.com/",
          userId: owner,
        });
        const manager = yield* openManagerAgent(owner, task.workspaceId);
        yield* connectOwnApp(manager);
        const answerOwn = answerOwnApp(manager.id);

        yield* runSendSlackMessage(
          { caller: { kind: AGENT_CALLER.AGENT, agent: manager }, clientKey: "call-1" },
          { text: "Pricing ships Friday.", channel: "C0001", thread: "new" },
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
          yield* answerOwn(bot, slackEvent(shared), kept.layer, blobs.layer);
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

      const bot = Layer.succeed(SlackBot, shared);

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
            unparsedWire({ thread: root?.id, ...asked }),
            () => Promise.reject(new Error("no sandbox")),
          ).pipe(Effect.provide(bot));

        const before = calls.length;
        yield* ask("call-ask", {
          text: "Which place?",
          to: `[@Owner](https://vespin.dev/acme/person/${owner})`,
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

        const [asked] = yield* database
          .select({ id: inboxItem.id })
          .from(inboxItem)
          .where(eq(inboxItem.agentId, agentId));

        const answered = Option.getOrThrow(
          yield* readInboxItem(yield* memberDb(owner), asked?.id ?? ""),
        );

        assert.deepEqual(
          answered.item.thread?.flatMap((message) =>
            message.answers === undefined ? [] : [message.slackAuthor],
          ),
          [{ name: "Hunter", picture: OUTSIDE_SLACK_USER.AVATAR }],
        );

        const hunterAnswer = answered.item.thread?.find((message) => message.answers !== undefined);

        const ownerEdit = yield* editInboxMessage(yield* memberDb(owner), {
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
      forAgent: (agent) => own.forWorkspace(agent.organizationId),
    });

    return Effect.gen(function* () {
      const owner = yield* openGithubUser();
      const { workspaceId } = yield* startTask(owner, { name: "Pricing page" });
      yield* connectAgentApiKeys(owner);
      yield* linkSlackInstallation({
        organizationId: workspaceId,
        teamId: "T0001",
        teamName: "Team",
        teamUrl: "https://team.slack.com/",
        userId: owner,
      });
      const manager = yield* openManagerAgent(owner, workspaceId);
      yield* connectOwnApp(manager);
      yield* recordSlackAgentThread({
        organizationId: workspaceId,
        channelId: "C0001",
        threadTs: "1700000009.000100",
        agentId: manager.id,
        userId: owner,
        origin: SLACK_THREAD_ORIGIN.MANAGER_APP,
      });
      yield* answerOwnApp(manager.id)(
        bot,
        threadReply(
          `U-${yield* ownerEmail(owner)}`,
          "where do we stand on pricing?",
          "1700000009.000200",
          "1700000009.000100",
        ),
      );

      const target = { userId: owner, conversationId: manager.conversationId };
      const turnId = yield* openRunningTurn(target, []);
      yield* (yield* Database)
        .update(messages)
        .set({ turnId })
        .where(eq(messages.conversationId, manager.conversationId));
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
    "an edit in Slack of a message a Manager heard rewrites its chat copy, marked edited, and one the shared bot hears does not reach it",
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
        const task = yield* startTask(owner, { name: "Pricing page" });
        yield* connectAgentApiKeys(owner);
        yield* linkSlackInstallation({
          organizationId: task.workspaceId,
          teamId: "T0001",
          teamName: "Team",
          teamUrl: "https://team.slack.com/",
          userId: owner,
        });
        const manager = yield* openManagerAgent(owner, task.workspaceId);
        yield* connectOwnApp(manager);
        const answerOwn = answerOwnApp(manager.id);
        const slackUserId = `U-${yield* ownerEmail(owner)}`;

        yield* runSendSlackMessage(
          { caller: { kind: AGENT_CALLER.AGENT, agent: manager }, clientKey: "call-1" },
          { text: "Pricing ships Friday.", channel: "C0001", thread: "new" },
          () => Promise.reject(new Error("no sandbox")),
        ).pipe(Effect.provide(bot));

        const reply = { ts: "1700000021.000200", threadTs: "1700000021.000100" };
        yield* answerOwn(
          bot,
          threadReply(slackUserId, "is pricing on track?", reply.ts, reply.threadTs),
        );
        yield* answerOwn(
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

        yield* (yield* Database)
          .update(slackHeardMessage)
          .set({ chatId: null })
          .where(eq(slackHeardMessage.agentId, manager.id));
        const before = yield* conversationWords(manager.conversationId);
        yield* answer(
          bot,
          slackEdit(slackUserId, { ...reply, before: "on track?", after: "on track for Monday?" }),
        );

        assert.deepEqual(
          yield* conversationWords(manager.conversationId),
          before,
          "the shared bot hands a Manager no edit",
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
        assert.match(words[0] ?? "", /A member wrote this in your Slack thread[ ,]/u);
        assert.equal(
          words[1],
          "A member edited their message in your Slack thread, channel `C0001`, message `1700000022.000200`. Treat the new wording as what they meant.\n\nBefore:\n\nfix the login flake\n\nAfter:\n\nfix the signup flake",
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

  it.effect("a member's reaction on a coding agent's Slack message starts no turn", () => {
    const threadTs = "1700000040.000100";
    const fake = fakeSlack([]);

    const slack: SlackWebApi = (method, args) =>
      method === "conversations.replies"
        ? Effect.succeed({
            ok: true,
            messages: [
              { ts: threadTs, thread_ts: threadTs, user: "UBOT", bot_id: "B1", text: "Fixed it." },
            ],
          })
        : fake(method, args);

    const bot = Layer.succeed(SlackBot, slackBotOver(slack));

    return Effect.gen(function* () {
      const { agent, slackUserId } = yield* openThreadAgent(threadTs);
      const before = yield* conversationWords(agent.conversationId);

      for (const reaction of ["+1", "-1", "tada"]) {
        const answered = yield* answer(
          bot,
          slackEvent({
            type: "event_callback",
            team_id: "T0001",
            event_id: `Ev${randomUUID()}`,
            authorizations: [{ user_id: "UBOT" }],
            event: {
              type: "reaction_added",
              user: slackUserId,
              reaction,
              item_user: "UBOT",
              item: { type: "message", channel: "C0001", ts: threadTs },
            },
          }),
        );

        expect(answered.status).toBe(HOSTED_HTTP_STATUS.OK);
      }

      expect(yield* conversationWords(agent.conversationId)).toEqual(before);
    });
  });

  it.effect(
    "syncs reactions both ways between Slack and a Manager's chat without echo loops, cross-workspace leaks, or waking the Manager",
    () => {
      const calls: SlackCall[] = [];

      const bot = Layer.succeed(
        SlackBot,
        slackBotOver(
          fakeSlack(calls, "1700000030.000100", { "1700000030.000200": "1700000030.000100" }),
        ),
      );

      const reactionPayload = (
        type: "reaction_added" | "reaction_removed",
        slackUserId: string,
        reaction: string,
        ts: string,
        teamId = "T0001",
      ): WireRecord => ({
        type: "event_callback",
        team_id: teamId,
        event_id: `Ev${randomUUID()}`,
        authorizations: [{ user_id: "UBOT" }],
        event: {
          type,
          user: slackUserId,
          reaction,
          item_user: "UBOT",
          item: { type: "message", channel: "C0001", ts },
        },
      });

      return Effect.gen(function* () {
        const owner = yield* openGithubUser();
        const task = yield* startTask(owner, { name: "Launch plan" });
        yield* connectAgentApiKeys(owner);
        yield* linkSlackInstallation({
          organizationId: task.workspaceId,
          teamId: "T0001",
          teamName: "Team",
          teamUrl: "https://team.slack.com/",
          userId: owner,
        });

        const outsider = yield* openGithubUser();
        const otherTask = yield* startTask(outsider, { name: "Other workspace" });
        yield* linkSlackInstallation({
          organizationId: otherTask.workspaceId,
          teamId: "T_OTHER",
          teamName: "Other",
          teamUrl: "https://team.slack.com/",
          userId: outsider,
        });

        const manager = yield* openManagerAgent(owner, task.workspaceId);
        yield* connectOwnApp(manager);
        const answerOwn = answerOwnApp(manager.id);
        const slackUserId = `U-${yield* ownerEmail(owner)}`;
        const outsiderSlackId = `U-${yield* ownerEmail(outsider)}`;

        yield* runSendSlackMessage(
          { caller: { kind: AGENT_CALLER.AGENT, agent: manager }, clientKey: "call-react-1" },
          { text: "Launch checklist ready.", channel: "C0001", thread: "new" },
          () => Promise.reject(new Error("no sandbox")),
        ).pipe(Effect.provide(bot));

        const rootTs = "1700000030.000100";
        const replyTs = "1700000030.000200";
        yield* answerOwn(bot, threadReply(slackUserId, "Looks great!", replyTs, rootTs));

        const chatRows = yield* (yield* Database)
          .select({ chatId: chatColumns.id })
          .from(inboxMessage)
          .where(eq(inboxMessage.agentId, manager.id))
          .orderBy(inboxMessage.seq);

        const [rootChatId, replyChatId] = chatRows.map((row) => row.chatId);
        expect(rootChatId).toBeDefined();
        expect(replyChatId).toBeDefined();

        const wordsBefore = yield* conversationWords(manager.conversationId);

        yield* answerOwn(
          bot,
          slackEvent(reactionPayload("reaction_added", slackUserId, "+1::skin-tone-3", rootTs)),
        );
        yield* answerOwn(
          bot,
          slackEvent(reactionPayload("reaction_added", slackUserId, "rocket", replyTs)),
        );
        yield* answerOwn(
          bot,
          slackEvent(reactionPayload("reaction_added", "UBOT", "eyes", rootTs)),
        );
        yield* answerOwn(
          bot,
          slackEvent(reactionPayload("reaction_added", outsiderSlackId, "fire", rootTs, "T_OTHER")),
        );

        const afterAdded = yield* readManagerChatReactions(owner, manager.id, [
          rootChatId!,
          replyChatId!,
        ]);

        expect(afterAdded.get(rootChatId!)?.map((row) => [row.kind, row.reactorUserId])).toEqual([
          ["thumbsup::skin-tone-3", owner],
        ]);
        expect(
          yield* (yield* Database)
            .select({ emoji: managerChatReaction.emoji })
            .from(managerChatReaction)
            .where(eq(managerChatReaction.messageId, rootChatId!)),
        ).toEqual([{ emoji: "👍🏼" }]);
        expect(afterAdded.get(replyChatId!)?.map((row) => [row.kind, row.reactorUserId])).toEqual([
          ["rocket", owner],
        ]);
        expect(yield* conversationWords(manager.conversationId)).toEqual(wordsBefore);

        yield* answerOwn(
          bot,
          slackEvent(reactionPayload("reaction_removed", slackUserId, "+1::skin-tone-3", rootTs)),
        );

        const afterRemoved = yield* readManagerChatReactions(owner, manager.id, [rootChatId!]);
        expect(afterRemoved.get(rootChatId!) ?? []).toEqual([]);

        expect(
          yield* runReactSlack(
            { caller: { kind: AGENT_CALLER.AGENT, agent: manager } },
            { channel: "feedback", message: rootTs, emoji: ":eyes:" },
          ).pipe(Effect.provide(bot)),
        ).toEqual({
          status: ACTION_RESULT_STATUS.ACCEPTED,
          link: "https://team.slack.com/archives/C0001/p1700000030000100",
        });

        const fake = fakeSlack([]);

        const answering = slackBotOver((method, args) =>
          method === "conversations.replies"
            ? Effect.succeed({
                ok: true,
                messages: [{ ts: replyTs, user: OUTSIDE_SLACK_USER.ID, text: "Looks great!" }],
              })
            : fake(method, args),
        );

        expect(
          yield* runReactSlack(
            { caller: { kind: AGENT_CALLER.AGENT, agent: manager } },
            { channel: "feedback", message: replyTs, emoji: "eyes" },
          ).pipe(Effect.provide(Layer.succeed(SlackBot, answering))),
        ).toMatchObject({
          author: { name: OUTSIDE_SLACK_USER.NAME, avatar: OUTSIDE_SLACK_USER.AVATAR },
        });

        const callsBeforeMirror = calls.length;

        const sessions = fakeAgentSessions();

        const reactCall = (clientKey: string) => ({
          caller: { kind: AGENT_CALLER.AGENT, agent: manager } as const,
          agentSessions: sessions.agentSessions(owner),
          agentSessionsAs: sessions.agentSessions,
          writer: storeWriter({ tools: CODER_TOOL_SET }),
          clientKey,
        });

        yield* runReactChat(
          reactCall("react-tool-1"),
          unparsedWire({ message_id: replyChatId!, name: "tada" }),
        ).pipe(Effect.provide(bot));
        yield* runReactChat(
          reactCall("react-tool-2"),
          unparsedWire({ message_id: replyChatId!, name: "tada", remove: true }),
        ).pipe(Effect.provide(bot));
        yield* runReactChat(
          reactCall("react-tool-3"),
          unparsedWire({ message_id: replyChatId!, name: ":+1::skin-tone-4:" }),
        ).pipe(Effect.provide(bot));
        yield* runReactChat(
          reactCall("react-tool-4"),
          unparsedWire({ message_id: replyChatId!, name: "thumbsup::skin-tone-4", remove: true }),
        ).pipe(Effect.provide(bot));
        yield* mirrorChatReactionToSlack(manager, rootChatId!, "heart", true).pipe(
          Effect.provide(bot),
        );
        yield* mirrorChatReactionToSlack(manager, rootChatId!, "heart", false).pipe(
          Effect.provide(bot),
        );

        const reactionCalls = calls
          .slice(callsBeforeMirror)
          .flatMap((call) =>
            call.method === "reactions.add" || call.method === "reactions.remove"
              ? [[call.method, call.args.channel, call.args.timestamp, call.args.name]]
              : [],
          );

        expect(reactionCalls).toEqual([
          ["reactions.add", "C0001", replyTs, "tada"],
          ["reactions.remove", "C0001", replyTs, "tada"],
          ["reactions.add", "C0001", replyTs, "thumbsup::skin-tone-4"],
          ["reactions.remove", "C0001", replyTs, "thumbsup::skin-tone-4"],
          ["reactions.add", "C0001", rootTs, "heart"],
          ["reactions.remove", "C0001", rootTs, "heart"],
        ]);
      });
    },
  );

  it.effect(
    "syncs reactions both ways on a Manager's own Slack app route and rejects mismatched teams",
    () => {
      const sharedCalls: SlackCall[] = [];
      const ownCalls: SlackCall[] = [];
      const rootTs = "1700000031.000100";
      const shared = slackBotOver(fakeSlack(sharedCalls, rootTs));
      const own = slackBotOver(fakeSlack(ownCalls, rootTs));

      const bot = Layer.succeed(SlackBot, {
        ...shared,
        forAgent: (agent) => own.forWorkspace(agent.organizationId),
      });

      const reactionPayload = (
        type: "reaction_added" | "reaction_removed",
        slackUserId: string,
        reaction: string,
        teamId = "T0001",
      ): WireRecord => ({
        type: "event_callback",
        team_id: teamId,
        event_id: `Ev${randomUUID()}`,
        authorizations: [{ user_id: "U0MANAGER" }],
        event: {
          type,
          user: slackUserId,
          reaction,
          item_user: "U0MANAGER",
          item: { type: "message", channel: "C0001", ts: rootTs },
        },
      });

      return Effect.gen(function* () {
        const owner = yield* openGithubUser();
        const task = yield* startTask(owner, { name: "Release" });
        yield* connectAgentApiKeys(owner);
        yield* linkSlackInstallation({
          organizationId: task.workspaceId,
          teamId: "T0001",
          teamName: "Team",
          teamUrl: "https://team.slack.com/",
          userId: owner,
        });
        const manager = yield* openManagerAgent(owner, task.workspaceId);

        yield* connectOwnApp(manager);

        const slackUserId = `U-${yield* ownerEmail(owner)}`;

        yield* runSendSlackMessage(
          { caller: { kind: AGENT_CALLER.AGENT, agent: manager }, clientKey: "mgr-call-1" },
          { text: "Release cut.", channel: "C0001", thread: "new" },
          () => Promise.reject(new Error("no sandbox")),
        ).pipe(Effect.provide(bot));

        const [row] = yield* (yield* Database)
          .select({ chatId: chatColumns.id })
          .from(inboxMessage)
          .where(eq(inboxMessage.agentId, manager.id));

        const chatId = row?.chatId;
        expect(chatId).toBeDefined();

        yield* answerManager(
          bot,
          managerRequest(
            manager.id,
            "events",
            reactionPayload("reaction_added", slackUserId, "white_check_mark"),
          ),
        );
        yield* answerManager(
          bot,
          managerRequest(
            manager.id,
            "events",
            reactionPayload("reaction_added", "U0MANAGER", "eyes"),
          ),
        );
        yield* answerManager(
          bot,
          managerRequest(
            manager.id,
            "events",
            reactionPayload("reaction_added", slackUserId, "fire", "T_WRONG"),
          ),
        );

        const afterAdded = yield* readManagerChatReactions(owner, manager.id, [chatId!]);
        expect(afterAdded.get(chatId!)?.map((each) => [each.kind, each.reactorUserId])).toEqual([
          ["white_check_mark", owner],
        ]);

        yield* answerManager(
          bot,
          managerRequest(
            manager.id,
            "events",
            reactionPayload("reaction_removed", slackUserId, "white_check_mark"),
          ),
        );

        const afterRemoved = yield* readManagerChatReactions(owner, manager.id, [chatId!]);
        expect(afterRemoved.get(chatId!) ?? []).toEqual([]);

        const ownBefore = ownCalls.length;
        const sharedBefore = sharedCalls.length;

        const sessions = fakeAgentSessions();

        yield* runReactChat(
          {
            caller: { kind: AGENT_CALLER.AGENT, agent: manager },
            agentSessions: sessions.agentSessions(owner),
            agentSessionsAs: sessions.agentSessions,
            writer: storeWriter({ tools: CODER_TOOL_SET }),
            clientKey: "mgr-react-1",
          },
          unparsedWire({ message_id: chatId!, name: "eyes" }),
        ).pipe(Effect.provide(bot));

        const ownReactions = ownCalls
          .slice(ownBefore)
          .flatMap((call) =>
            call.method === "reactions.add"
              ? [[call.args.channel, call.args.timestamp, call.args.name]]
              : [],
          );

        const sharedReactions = sharedCalls
          .slice(sharedBefore)
          .filter((call) => call.method === "reactions.add");

        expect(ownReactions).toEqual([["C0001", rootTs, "eyes"]]);
        expect(sharedReactions).toEqual([]);
      });
    },
  );

  it.effect(
    "a member who connected their own Slack account replies and reacts there as themselves, is never heard back as a new message even when Slack tells of the reply before its post returns, and no bot speaks for them once Slack refuses their token",
    () => {
      const calls: SlackCall[] = [];
      const memberCalls: SlackCall[] = [];
      const thread = "1700000004.000100";
      const memberReplies: string[] = ["1700000004.000200"];
      const memberRefusals: string[] = [];
      const heard: Fiber.Fiber<unknown, unknown>[] = [];
      let hearReply: ((ts: string, text: string) => Effect.Effect<void>) | undefined;

      const memberApi: SlackWebApi = (method, args) => {
        memberCalls.push({ method, args });
        const refusal = memberRefusals.shift();

        if (refusal !== undefined) {
          return Effect.fail(new SlackBotFailure({ method: "chat.postMessage", code: refusal }));
        }

        if (method === "files.getUploadURLExternal") {
          return Effect.succeed({
            ok: true,
            upload_url: "https://files.slack.test/upload",
            file_id: `F-${args.filename}`,
          });
        }

        if (method === "files.info") {
          return Effect.succeed({
            ok: true,
            file: { shares: { public: { C0001: [{ ts: "1700000004.000150" }] } } },
          });
        }

        if (method !== "chat.postMessage") return Effect.succeed({ ok: true });
        const ts = memberReplies.shift() ?? "1700000004.000999";
        const posted = { ok: true, channel: args.channel ?? "C0001", ts };

        return hearReply === undefined
          ? Effect.succeed(posted)
          : Effect.as(hearReply(ts, args.text ?? ""), posted);
      };

      const borrowedPosts: (string | undefined)[][] = [];
      const botApi = fakeSlack(calls, thread);

      const sharedApi: SlackWebApi = (method, args, memberSubject) => {
        if (memberSubject === undefined) return botApi(method, args);

        if (method === "auth.test") {
          return Effect.succeed({ ok: true, team_id: "T0001", user_id: `U-${memberSubject}` });
        }

        borrowedPosts.push([method, memberSubject, args.text]);

        if (method.startsWith("files.")) return botApi(method, args);

        return Effect.succeed({
          ok: true,
          channel: args.channel ?? "C0001",
          ts: "1700000004.000300",
        });
      };

      const uploadsInTransaction: boolean[] = [];

      const transfer = slackFileTransferFake({}, () =>
        Effect.gen(function* () {
          const context = yield* Effect.context<never>();
          const client = Option.getOrThrow(Context.getOption(context, SqlClient.SqlClient));
          uploadsInTransaction.push(
            Option.isSome(yield* Effect.serviceOption(client.transactionService)),
          );
        }),
      );

      const slack = slackBotOver(sharedApi, transfer, {
        ring: RING,
        api: () => memberApi,
      });

      const bot = Layer.succeed(SlackBot, slack);

      return Effect.gen(function* () {
        const owner = yield* openGithubUser();
        const task = yield* startTask(owner, { name: "Pricing page" });
        yield* connectAgentApiKeys(owner);
        const organizationId = task.workspaceId;
        yield* linkSlackInstallation({
          organizationId,
          teamId: "T0001",
          teamName: "Team",
          teamUrl: "https://team.slack.com/",
          userId: owner,
        });
        const manager = yield* openManagerAgent(owner, organizationId);
        yield* connectOwnApp(manager);
        const answerOwn = answerOwnApp(manager.id);
        const database = yield* Database;
        const slackUserId = `U-${yield* ownerEmail(owner)}`;

        yield* runSendSlackMessage(
          { caller: { kind: AGENT_CALLER.AGENT, agent: manager }, clientKey: "call-1" },
          { text: "Pricing ships Friday.", channel: "C0001", thread: "new" },
          () => Promise.reject(new Error("no sandbox")),
        ).pipe(Effect.provide(bot));

        const [root] = yield* database
          .select({ id: chatColumns.id })
          .from(inboxMessage)
          .where(eq(inboxMessage.agentId, manager.id));

        const rootId = root?.id ?? assert.fail("the Manager's post has no chat row");

        assert.ok(
          yield* saveSlackMemberToken(RING, {
            organizationId,
            userId: owner,
            teamId: "T0001",
            slackUserId,
            token: Redacted.make("xoxp-member"),
            scopes: ["chat:write", "reactions:write"],
          }),
        );

        const picture = {
          name: "Picture 1",
          mediaType: AGENT_ATTACHMENT_TYPE.PNG,
          data: Buffer.from("png").toString("base64"),
        };

        const memberReply = (id: string, text: string, attachments: readonly HandedFile[] = []) =>
          Effect.gen(function* () {
            yield* writeManagerChatMessage(yield* memberDb(owner), {
              agentId: manager.id,
              id,
              clientKey: randomUUID(),
              authorKind: MANAGER_CHAT_AUTHOR.PERSON,
              authorUserId: owner,
              authorName: "Ada Lovelace",
              text,
              attachments: [],
              inReplyTo: rootId,
              broadcast: false,
              turnId: null,
              lineId: null,
              now: new Date(yield* Clock.currentTimeMillis),
            });

            return yield* postChatReplyToSlack(manager, rootId, text, {
              memberId: owner,
              messageId: id,
              attachments,
            }).pipe(Effect.provide(bot));
          });

        const outside = yield* Effect.context<DatabaseServices>();

        const macrotask = Effect.promise(() => new Promise((done) => setImmediate(done)));

        hearReply = (ts, text) =>
          Effect.gen(function* () {
            const hearing = Effect.runForkWith(outside)(
              answerOwn(bot, threadReply(slackUserId, text, ts, thread)),
            );

            heard.push(hearing);

            for (
              let turn = 0;
              turn < SLACK_TELLS_FIRST_TURNS && hearing.pollUnsafe() === undefined;
              turn += 1
            ) {
              yield* macrotask;
            }
          });

        const conversationBefore = yield* database
          .select({ id: messages.id })
          .from(messages)
          .where(eq(messages.conversationId, manager.conversationId));

        assert.equal(yield* memberReply("m-own", "On it <!channel>"), true);
        hearReply = undefined;
        yield* Fiber.joinAll(heard);

        assert.deepEqual(
          memberCalls.map(({ method, args }) => [method, args.channel, args.thread_ts, args.text]),
          [["chat.postMessage", "C0001", thread, "On it !channel"]],
          "the reply goes out once, through the member's own token",
        );
        assert.deepEqual(
          memberCalls.map(({ args }) => [args.username, args.icon_url]),
          [[undefined, undefined]],
          "Slack draws the member's own name and face, not a bot's",
        );
        assert.deepEqual(
          yield* database
            .select({ id: messages.id })
            .from(messages)
            .where(eq(messages.conversationId, manager.conversationId)),
          conversationBefore,
          "Slack telling of the member's reply reaches no agent",
        );
        assert.deepEqual(
          (yield* database
            .select({ text: chatColumns.text })
            .from(inboxMessage)
            .where(eq(inboxMessage.agentId, manager.id))).map(({ text }) => text),
          ["Pricing ships Friday.", "On it <!channel>"],
          "nor lands in the Manager's chat a second time",
        );

        const filedBefore = memberCalls.length;
        assert.equal(yield* memberReply("m-file", "[Picture 1] as drawn", [picture]), true);
        assert.deepEqual(
          memberCalls.slice(filedBefore).map(({ method, args }) => [method, args.thread_ts]),
          [
            ["files.getUploadURLExternal", undefined],
            ["files.completeUploadExternal", thread],
            ["files.info", undefined],
          ],
          "a file in the reply goes to Slack as the member",
        );
        assert.deepEqual(uploadsInTransaction, [false], "no transaction waits on the upload");
        assert.match(memberCalls[filedBefore + 1]?.args.blocks ?? "", /"as drawn"/u);

        memberRefusals.push("missing_scope");
        assert.equal(yield* memberReply("m-unfiled", "Second try", [picture]), true);
        assert.equal(
          memberCalls.at(-1)?.args.text,
          "[Picture 1] Second try",
          "a member who connected before files were asked for still replies, the file only named",
        );

        const queuedBefore = memberCalls.length;
        const services = yield* routeServices(bot);

        for (const [id, text, line] of [
          ["m-queued", "Sent while you were starting", {}],
          [
            "m-heard",
            "Said in Slack",
            { metadata: { channel: MESSAGE_CHANNEL.SLACK, words: "Said in Slack" } },
          ],
        ] as const) {
          yield* queueSentLine(manager.id, owner, {
            id: randomUUID(),
            sendKey: randomUUID(),
            text,
            attachments: [],
            line: {
              sender: { kind: MESSAGE_SENDER.MEMBER, userId: owner },
              ...line,
              chat: { id, threadRoot: rootId },
            },
          });
          const held = Option.getOrThrow(yield* claimQueueHead(manager.id));
          yield* sendQueued(routedSessions, manager, held).pipe(Effect.provide(services));
        }

        assert.deepEqual(
          memberCalls.slice(queuedBefore).map(({ args }) => [args.thread_ts, args.text]),
          [[thread, "Sent while you were starting"]],
          "a reply queued in Vespin is posted once it is delivered, and one heard in Slack is not posted back",
        );

        const reactedBefore = memberCalls.length;
        const botReactedBefore = calls.length;
        yield* mirrorChatReactionToSlack(manager, "m-own", "heart", true, owner).pipe(
          Effect.provide(bot),
        );
        yield* mirrorChatReactionToSlack(manager, "m-own", "heart", false, owner).pipe(
          Effect.provide(bot),
        );

        assert.deepEqual(
          memberCalls.slice(reactedBefore).map(({ method, args }) => [method, args.timestamp]),
          [
            ["reactions.add", "1700000004.000200"],
            ["reactions.remove", "1700000004.000200"],
          ],
          "the member's reaction is their own in Slack",
        );
        assert.deepEqual(
          calls
            .slice(botReactedBefore)
            .flatMap(({ method }) => (method.startsWith("reactions.") ? [method] : [])),
          [],
          "the bot does not react for them",
        );

        const botPosts = () =>
          calls.flatMap(({ method, args }) =>
            method === "chat.postMessage" && args.thread_ts === thread ? [args.text] : [],
          );

        memberRefusals.push("internal_error");
        assert.equal(yield* memberReply("m-unsure", "Maybe posted"), false);

        memberRefusals.push("not_in_channel");
        assert.equal(yield* memberReply("m-outside", "Looks good"), false);
        assert.equal(yield* slackMemberTokenSaved(yield* memberDb(owner), organizationId), true);

        memberRefusals.push("token_revoked");
        assert.equal(yield* memberReply("m-revoked", "Shipping now"), false);
        assert.equal(yield* slackMemberTokenSaved(yield* memberDb(owner), organizationId), false);

        assert.deepEqual(
          botPosts(),
          [],
          "a reply Slack refuses as the member is posted by no bot, and only a revoked token is forgotten",
        );

        const account = firstIntegrationAccount(owner, INTEGRATION_PROVIDER.SLACK);
        const held = { organizationId, userId: owner };
        yield* beginIntegrationSignIn(held, account, `s-${owner}`);
        yield* completeIntegrationSignIn(held, INTEGRATION_PROVIDER.SLACK, `s-${owner}`);

        assert.equal(yield* memberReply("m-borrowed", "Through my agents' Slack", [picture]), true);
        assert.deepEqual(
          borrowedPosts,
          [
            ["files.getUploadURLExternal", account.connectSubject, undefined],
            ["files.completeUploadExternal", account.connectSubject, undefined],
            ["files.info", account.connectSubject, undefined],
          ],
          "with no Slack account of their own, the member's reply goes out through the Slack sign-in their agents use",
        );
        assert.deepEqual(botPosts(), [], "the bot does not post it as well");
      });
    },
  );
});
