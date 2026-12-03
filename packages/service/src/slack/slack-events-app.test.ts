import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { createAgent } from "@repo/database/models/agent-store";
import { claimRuntimeSession } from "@repo/database/models/recorded-session";
import {
  linkSlackInstallation,
  recordSlackAgentThread,
  recordSlackMemberLookup,
  touchSlackAgentThread,
  writeSlackChannelRepository,
} from "@repo/database/models/slack-installation-store";
import { readTask } from "@repo/database/models/task-store";
import { storeWriter } from "@repo/database/models/writer";
import { agentTable } from "@repo/database/schemas/agent";
import { user } from "@repo/database/schemas/auth";
import { inboxMessage } from "@repo/database/schemas/inbox-message";
import { managerChatMessage } from "@repo/database/schemas/manager-chat-message";
import { slackAgentThread } from "@repo/database/schemas/slack-installation";
import { messages } from "@repo/database/schemas/storage";
import { CONVERSATION_RUNTIME, SLACK_THREAD_ORIGIN } from "@repo/database/storage-vocabulary";
import { getTestDB, openManagerAgent, openRunningTurn, startTask } from "@repo/database/testing";
import { AGENT_PAYER } from "@repo/features/agent-wire";
import { INBOX_ASK, INBOX_ASK_STATUS, type INBOX_REPLY } from "@repo/features/inbox-wire";
import { AGENT_DEFAULT_CHOICE, MODEL_PROVIDER } from "@repo/features/models-wire";
import { TASK_STATUS, UNTITLED_TASK_NAME } from "@repo/features/task-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { TURN_STATUS, type WireRecord } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Clock, ConfigProvider, DateTime, Effect, Layer, Option, Result, Schema } from "effect";
import { HttpRouter } from "effect/http";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { AGENT_CALLER } from "../agents/agent-tools.js";
import { runSendToUser } from "../agents/coder-host/send-to-user-tool.js";
import { CODER_TOOL_SET } from "../agents/coder-host/tool-set.js";
import { unparsedWire } from "../core.js";
import { HostedEnvironment, type HostedEnvironmentValues } from "../environment.js";
import { type AfterResponse, keptAfterResponse } from "../http/after-response.js";
import { HOSTED_API_ERROR, HOSTED_HTTP_STATUS } from "../http/http.js";
import { postInboxThread, readInboxItem } from "../inbox/inbox-store.js";
import { modelCatalogOf } from "../providers/model-catalog.js";
import { connectAgentApiKeys } from "../testing/agent-credentials.js";
import { fakeAgentSessions } from "../testing/agents-app-support.js";
import { memoryBlobStore } from "../testing/blob-store-fake.js";
import {
  connectWorkspaceGitHub,
  githubReaching,
  type InstallationFixture,
  openGithubUser,
} from "../testing/github-app-fake.js";
import { recordingHarness } from "../testing/native-harness-fake.js";
import { postTurnToSlack } from "./slack-agent-starts.js";
import { SlackBot, type SlackWebApi, slackBotOver } from "./slack-bot.js";
import { postChatReplyToSlack } from "./slack-chat-mirror.js";
import { slackEventsApp } from "./slack-events-app.js";
import { runSendSlackMessage } from "./slack-message-tool.js";
import { SlackChoiceSchema } from "./thread-dms.js";

/** What every case runs over: the store, and sandboxes kept in memory. */
const SUITE = Layer.merge(getTestDB(), memorySandbox().layer);

/**
 * Our Slack route, answered by its group the way a function answers it,
 * over a real store, a fake Slack, and a fixture signing secret: a press of
 * a decide ask's option in the DM the bot wrote answers the ask as the
 * member it was written to, and a request whose signature is forged, or
 * whose timestamp is stale, is refused before anything of it is read; an
 * uninstall of the app deletes the team's installation and its members'
 * ids; a mention of the bot starts an agent as the member Slack's email
 * names, and starts nothing for a Slack user who is no member; and a reply
 * in a Manager's thread reaches that Manager.
 *
 * Synthetic accounts, workspaces, tokens, and Slack ids throughout.
 */

const ORIGIN = "https://app.test";
const EVENTS = "/api/slack/events";
const SIGNING_SECRET = "slack-signing-secret-fixture";

/** Slack's own request timestamp header and signature header. */
const SLACK_HEADER = {
  TIMESTAMP: "x-slack-request-timestamp",
  SIGNATURE: "x-slack-signature",
} as const;

/** One Web API call the fake Slack was handed. */
interface SlackCall {
  readonly method: string;
  readonly args: Readonly<Record<string, string>>;
}

/** A Slack that knows every member by their email, as `U-<email>`, links each message as Slack spells its link, a reply's under the thread given for its `ts`, and posts every message it is handed, each at the timestamp given. */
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

        return Effect.succeed({
          ok: true,
          user: { profile: email === undefined ? {} : { email } },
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
      default:
        return Effect.succeed({ ok: true });
    }
  };
}

/**
 * A request to our Slack route as Slack sends it, signed with the secret
 * given at the epoch the test clock starts at, worked by hand from Slack's
 * "Verifying requests from Slack" rather than through the route's own code.
 */
function slackRequest(contentType: string, body: string, secret = SIGNING_SECRET): Request {
  const timestamp = "0";
  const digest = createHmac("sha256", secret).update(`v0:${timestamp}:${body}`).digest("hex");

  return new Request(new URL(EVENTS, ORIGIN), {
    method: "POST",
    headers: {
      "content-type": contentType,
      [SLACK_HEADER.TIMESTAMP]: timestamp,
      [SLACK_HEADER.SIGNATURE]: `v0=${digest}`,
    },
    body,
  });
}

/** An event Slack sends as JSON, signed with our secret. */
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
  providerKeyEncryptionKeys: undefined,
  titleAnthropicApiKey: undefined,
  previewApiKeys: {},
};

/** The native harnesses an answer is handed to, writing down each with the account it acted for. */
const HARNESS = recordingHarness();

/** The decide ask the member is written: one option of two to pick. */
const PICK_ONE = {
  type: INBOX_ASK.DECIDE,
  options: [{ label: "A week" }, { label: "A month" }],
} as const;

/** The DM a press below is made in, as `press` names it. */
const PRESSED_DM_TS = "1700000000.000100";

/** The member's email, which the fake Slack knows them by. */
const ownerEmail = (owner: string) =>
  Effect.gen(function* () {
    const [row] = yield* (yield* Database)
      .select({ email: user.email })
      .from(user)
      .where(eq(user.id, owner));

    return row?.email ?? "";
  });

/** A button of the ask's DM as the bot drew it: the item, the ask, and an option's label or a do ask's answer, or neither for a Submit. */
function askButton(
  item: string,
  ask: string,
  picked: { readonly choice?: string; readonly reply?: typeof INBOX_REPLY.DONE },
) {
  return {
    action_id: randomUUID(),
    value: Schema.encodeSync(SlackChoiceSchema)({ item, ask, ...picked }),
  };
}

/** A member's agent at work on a task in a workspace whose bot is connected, its decide ask written to them in a Slack DM from before the bot stopped writing them, under the title DM given. */
const openAskedMember = (
  _bot: Layer.Layer<SlackBot>,
  ask: Parameters<typeof postInboxThread>[1]["ask"] = PICK_ONE,
  dmThread = "1700000000.000050",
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

    const item = Result.getOrThrow(
      yield* postInboxThread(
        { userId: owner, taskId: task.id, agentId: agent.id },
        {
          key: "invite-expiry",
          title: "How long should an invitation last?",
          body: "Pick how long an invitation stays open.",
          ask,
          needsReply: true,
        },
      ),
    );

    // A DM the bot wrote about the ask before it stopped writing them, kept on the ask's message as a reply under its title DM.
    const askId = item.thread?.find((message) => message.ask)?.id ?? "";
    const slackUserId = `U-${yield* ownerEmail(owner)}`;
    // The bot kept the member's Slack id as it wrote them that DM.
    yield* recordSlackMemberLookup(organizationId, owner, slackUserId);
    yield* (yield* Database)
      .update(inboxMessage)
      .set({ slackDm: { channel: "D0001", ts: PRESSED_DM_TS, to: owner, thread: dmThread } })
      .where(eq(inboxMessage.id, askId));

    return { owner, item, askId, slackUserId };
  });

/** The installation the mention's workspace connects, reaching the repository its channel defaults to. */
const RELAY_INSTALLATION: InstallationFixture = {
  id: 8_100,
  login: "Acme",
  repositories: [{ owner: "Acme", name: "Relay" }],
};

/** The installation the thread agent below works through, its own since an installation stands in one workspace. */
const BEACON_INSTALLATION: InstallationFixture = {
  id: 8_101,
  login: "Acme",
  repositories: [{ owner: "Acme", name: "Beacon" }],
};

/** The group over the test's store, the bot, and the verifier, answering one request; its after-response work runs in place unless kept. */
const answer = (
  bot: Layer.Layer<SlackBot>,
  request: Request,
  after: Layer.Layer<AfterResponse> | Layer.Layer<never> = Layer.empty,
) =>
  Effect.gen(function* () {
    const services = Layer.mergeAll(
      memorySandbox().layer,
      memoryBlobStore().layer,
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
      bot,
      after,
      ConfigProvider.layer(
        ConfigProvider.fromUnknown({ SLACK_APP_SIGNING_SECRET: SIGNING_SECRET }),
      ),
    );

    const { handler, dispose } = HttpRouter.toWebHandler(
      slackEventsApp.pipe(HttpRouter.provideRequest(services)),
      { disableLogger: true },
    );

    const response = yield* Effect.promise(() => handler(request));
    const body: unknown = yield* Effect.promise(() => response.json());
    yield* Effect.promise(() => dispose());

    return { status: response.status, body };
  });

/** Slack's press of the button, form-encoded as interactivity arrives, signed with the secret given, and the message's checkboxes as they stand. */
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
    container: { type: "message", channel_id: "D0001", message_ts: PRESSED_DM_TS },
    actions: [{ ...button, type: "button", block_id: "b", action_ts: "1700000001.000200" }],
    state: { values: state },
  };

  return slackRequest(
    "application/x-www-form-urlencoded",
    new URLSearchParams({ payload: JSON.stringify(payload) }).toString(),
    secret,
  );
}

/** Slack's mention of the bot in a channel by the Slack user given, as Slack sends it. */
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

/** Slack's reply in a channel's thread by the Slack user given, naming no bot, as Slack sends it. */
function threadReply(slackUserId: string, text: string, ts: string, threadTs: string): Request {
  const payload = {
    type: "event_callback",
    team_id: "T0001",
    event_id: `Ev${randomUUID()}`,
    authorizations: [{ user_id: "UBOT" }],
    event: {
      type: "message",
      channel_type: "channel",
      user: slackUserId,
      text,
      ts,
      thread_ts: threadTs,
      channel: "C0001",
    },
  };

  return slackEvent(payload);
}

it.layer(SUITE)("our Slack route", (it) => {
  it.effect(
    "a press Slack signed is acknowledged first, then answers the ask as the member it was written to, tells the agent, and says the choice in the DM; one forged or stale is refused",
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
        // Slack's press signed at the epoch, heard six minutes on.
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

        const updated = calls.filter((call) => call.method === "chat.update");

        assert.equal(updated.length, 1);
        assert.equal(
          updated[0]?.args.text,
          "How long should an invitation last? · You chose A month",
        );
      });
    },
  );

  it.effect(
    "a mention starts an agent as the member Slack's email names, on an untitled task with a blank description in its channel's repository, reacts to it with 👀 and says nothing in the thread; one from no member starts nothing",
    () => {
      const calls: SlackCall[] = [];
      const bot = Layer.succeed(SlackBot, slackBotOver(fakeSlack(calls)));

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
        yield* connectWorkspaceGitHub(task.workspaceId, RELAY_INSTALLATION);
        yield* writeSlackChannelRepository(task.workspaceId, "C0001", "Acme/Relay");

        const [row] = yield* (yield* Database)
          .select({ email: user.email })
          .from(user)
          .where(eq(user.id, owner));

        const opened = () => HARNESS.heard.filter((heard) => heard.call === "open").length;

        const replies = () =>
          calls.filter((call) => call.method === "chat.postMessage" && call.args.thread_ts);

        const before = opened();
        const stranger = yield* answer(bot, mention("U-nobody@app.test", `Ev${randomUUID()}`));
        const afterStranger = opened();
        const started = yield* answer(bot, mention(`U-${row?.email}`, `Ev${randomUUID()}`));

        assert.equal(stranger.status, HOSTED_HTTP_STATUS.OK);
        assert.equal(afterStranger, before);
        assert.equal(started.status, HOSTED_HTTP_STATUS.OK);
        assert.deepEqual(HARNESS.heard.at(-1), { call: "open", account: owner });
        const [refused, ...others] = replies();
        assert.match(refused?.args.text ?? "", /couldn't find you/u);

        const [startedAgent] = yield* (yield* Database)
          .select({
            agentId: agentTable.id,
            taskId: agentTable.taskId,
            prompt: agentTable.prompt,
            repository: agentTable.repository,
            source: agentTable.source,
            metadata: messages.metadata,
          })
          .from(slackAgentThread)
          .innerJoin(agentTable, eq(agentTable.id, slackAgentThread.agentId))
          .innerJoin(messages, eq(messages.conversationId, agentTable.conversationId))
          .where(eq(slackAgentThread.userId, owner));

        assert.equal(startedAgent?.repository, "Acme/Relay");
        // The start says nothing in the thread; the agent speaks and reacts there itself.
        assert.deepEqual(others, []);
        const made = Option.getOrThrow(yield* readTask(owner, startedAgent?.taskId ?? ""));
        assert.deepEqual(
          {
            name: made.task.name,
            assignee: made.task.assignee?.userId,
            repository: made.task.repository,
            status: made.task.status,
            plan: made.text,
          },
          {
            name: UNTITLED_TASK_NAME,
            assignee: owner,
            repository: "Acme/Relay",
            status: TASK_STATUS.IN_PROGRESS,
            plan: "",
          },
          "the agent works on a task the message made, left for its title to name and assigned to its writer",
        );
        assert.ok(
          startedAgent?.prompt?.startsWith("find the flakiest test and fix it"),
          "the message is the agent's prompt",
        );
        assert.ok(
          startedAgent?.prompt?.includes("channel `C0001`, message `1700000002.000300`"),
          "the prompt names the message as react_slack takes it",
        );
        // The agent keeps where it came from, which the lists mark it by.
        assert.deepEqual(startedAgent?.source, {
          kind: "slack",
          url: "https://team.slack.com/archives/C0001/p1700000002000300",
        });
        // The first line says Slack carried it, with the member's own words alone, for a window to draw.
        assert.deepEqual(startedAgent?.metadata, {
          channel: "slack",
          words: "find the flakiest test and fix it",
          url: "https://team.slack.com/archives/C0001/p1700000002000300",
        });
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

        // The Manager posts in a channel through its Slack tool, which keeps the thread for it.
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

        // The Manager hears the member's line as theirs, carried by Slack, with no word from the bot in the thread.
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
            id: managerChatMessage.id,
            text: managerChatMessage.text,
            author: managerChatMessage.authorUserId,
            root: managerChatMessage.threadRoot,
          })
          .from(managerChatMessage)
          .where(eq(managerChatMessage.agentId, manager.id))
          .orderBy(managerChatMessage.seq);

        // Teammates on the Manager's page read its Slack post and the member's own words under it, as one thread, never the frame around them.
        assert.deepEqual(
          chat.map(({ text, author, root }) => ({ text, author, root })),
          [
            { text: "Pricing ships Friday.", author: null, root: null },
            { text: "where do we stand on pricing?", author: owner, root: chat[0]?.id },
          ],
        );

        // The Manager answers in that chat thread, and a member replies there in the app: both are posted in the Slack thread, under their names.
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
            unparsedWire({ text: "Friday, as planned.", thread_ts: root }),
            () => Promise.reject(new Error("no sandbox")),
          ).pipe(Effect.provide(bot));

        assert.equal((yield* chatAnswer()).thread_ts, root);
        // Its harness running the call again posts nothing more.
        yield* chatAnswer();
        // A member's words never ping the channel, however they spell it.
        yield* postChatReplyToSlack(named, root, "Thanks <!channel>!", {
          member: "Ada Lovelace",
        }).pipe(Effect.provide(bot));

        assert.deepEqual(
          calls
            .slice(postedCalls)
            .flatMap(({ method, args }) =>
              method === "chat.postMessage"
                ? [[args.channel, args.thread_ts, args.username, args.text]]
                : [],
            ),
          [
            ["C0001", "1700000003.000100", "Pricing", "Friday, as planned."],
            ["C0001", "1700000003.000100", "Ada Lovelace (Vespin)", "Thanks !channel!"],
          ],
        );
        const mirrored = calls.length;

        // The turn the member's Slack line opened, as the relay takes it, fails after a member wrote to the Manager in another thread, now its current one.
        const target = { userId: owner, conversationId: manager.conversationId };

        const failedTurnOfLine = Effect.gen(function* () {
          const turnId = yield* openRunningTurn(target, []);
          yield* database
            .update(messages)
            .set({ turnId })
            .where(eq(messages.conversationId, manager.conversationId));

          return { ...target, turnId, status: TURN_STATUS.FAILED, failure: null, ranMs: 0 };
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
        yield* postTurnToSlack(yield* failedTurnOfLine).pipe(Effect.provide(bot));
        const elsewhere = notices();
        // Its next turn, the line's thread current again, fails too.
        yield* TestClock.adjust("1 minute");
        yield* touchSlackAgentThread({
          organizationId: workspaceId,
          channelId: "C0001",
          threadTs: "1700000003.000100",
        });
        yield* postTurnToSlack(yield* failedTurnOfLine).pipe(Effect.provide(bot));

        assert.deepEqual(elsewhere, [], "no word of it in the other member's thread");
        assert.deepEqual(notices(), [["C0001", "1700000003.000100"]], "said in its own");
      });
    },
  );
});
