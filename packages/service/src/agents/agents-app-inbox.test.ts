import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import {
  agentQueueNow,
  pauseAgentQueue,
  queueAgentMessage,
} from "@repo/database/models/agent-queue-store";
import { type Agent, readAgent } from "@repo/database/models/agent-store";
import {
  attachRunAgent,
  automationRunsOn,
  claimAutomationRun,
  createAutomation,
  failStartedRun,
  listAutomations,
  readAutomation,
  recordAutomationRun,
  settleAutomationRun,
} from "@repo/database/models/automation-store";
import { addCustomMcpServer } from "@repo/database/models/custom-mcp-server-store";
import { registerDevice, saveCommandDeviceSettings } from "@repo/database/models/device-store";
import { DUE_CHECK_KIND, type DueCheck, DueCheckListener } from "@repo/database/models/due-checks";
import { installSkill } from "@repo/database/models/installed-skill-store";
import { commandMachinesOf } from "@repo/database/models/machine-command-store";
import {
  readManagerChatThread,
  writeManagerChatMessage,
} from "@repo/database/models/manager-chat-messages";
import { listManagerMembers } from "@repo/database/models/manager-member-store";
import { linkOrigins, recordOrigin } from "@repo/database/models/origins";
import { parseKeyRing, sealProviderKey } from "@repo/database/models/provider-key-seal";
import { removeProviderKey, saveProviderKey } from "@repo/database/models/provider-key-store";
import { claimRuntimeSession } from "@repo/database/models/recorded-session";
import {
  claimSlackThreadChatRoot,
  linkSlackInstallation,
  recordSlackAgentThread,
  recordSlackChatMessage,
} from "@repo/database/models/slack-installation-store";
import { saveDescriptionText } from "@repo/database/models/task-store";
import { readAccountNames } from "@repo/database/models/workspace-store";
import { storeWriter } from "@repo/database/models/writer";
import { ORIGIN_KIND, ORIGIN_LINK_HOW, ORIGIN_SUBJECT } from "@repo/database/origin-vocabulary";
import { accountProviderKey } from "@repo/database/schemas/account-provider-key";
import { agentTable } from "@repo/database/schemas/agent";
import { account, member, organization } from "@repo/database/schemas/auth";
import { device } from "@repo/database/schemas/device";
import { inboxItem } from "@repo/database/schemas/inbox";
import { inboxMessage } from "@repo/database/schemas/inbox-message";
import { turns } from "@repo/database/schemas/storage";
import { SLACK_THREAD_ORIGIN } from "@repo/database/storage-vocabulary";
import {
  DEVICE_LAYOUT,
  getTestDB,
  joinWorkspace,
  madeChiefOfStaffInPlace,
  madeManagerInPlace,
  openRunningTurn,
  openWorkspace,
  startTask,
  type TestLineSender,
  takeChatLine,
  updateTask,
} from "@repo/database/testing";
import { HOSTED_API_ERROR, HOSTED_SERVICE_PATH } from "@repo/features";
import { accountInboxAnswerSchema } from "@repo/features/account-inbox-wire";
import { AGENT_PERMISSION_MODE } from "@repo/features/agent-approval-wire";
import { QUEUE_PAUSE } from "@repo/features/agent-queue-wire";
import {
  AGENT_MACHINE,
  AGENT_PAYER,
  agentAnswerSchema,
  agentChatSendAnswerSchema,
  agentMessagesAnswerSchema,
} from "@repo/features/agent-wire";
import { SCHEDULE_PRESET } from "@repo/features/automation-schedule";
import {
  AUTOMATION_ACTION,
  AUTOMATION_DEFAULT_GUARDS,
  AUTOMATION_FIRING,
  AUTOMATION_RUN_REASON,
  AUTOMATION_RUN_STATUS,
  AUTOMATION_SCOPE,
  AUTOMATION_TRIGGER,
  GITHUB_TRIGGER_EVENT,
} from "@repo/features/automation-wire";
import { CLIENT_HEADER, CLIENT_PLATFORM, HOSTED_API_VERSION } from "@repo/features/client-identity";
import { CUSTOM_MCP_AUTH, CUSTOM_MCP_STATUS } from "@repo/features/custom-mcp-wire";
import { EMPTY_INBOX_DRAFT, inboxItemReply } from "@repo/features/inbox-draft";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_IMAGE_TYPE,
  INBOX_MESSAGE_AUTHOR,
  INBOX_REPLY,
  INBOX_STATUS,
  INBOX_TAKE_BACK,
  type InboxAnswers,
  inboxAnswerSchema,
  inboxItemHomeSchema,
  inboxMessagedSchema,
  inboxRankNowSchema,
  inboxReadAllSchema,
  inboxReadStateSchema,
  inboxTakenBackSchema,
  SETUP_CARD,
  setupSettleRefusal,
  threadLineWords,
} from "@repo/features/inbox-wire";
import {
  INSTALLED_SKILL_SCOPE,
  INSTALLED_SKILL_SOURCE,
  SKILL_SETUP_KEY,
} from "@repo/features/installed-skill-wire";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { MACHINE_COMMAND_MODE } from "@repo/features/machine-command-wire";
import { MANAGER_CHAT_AUTHOR, managerChatEditAnswerSchema } from "@repo/features/manager-chat-live";
import { AGENT_DEFAULT_CHOICE } from "@repo/features/models-wire";
import {
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
} from "@repo/features/provider-key-wire";
import { READ_MARK } from "@repo/features/read-mark";
import {
  PROPOSAL_SETUP_KEY,
  type ProposalSetupKey,
  SETUP_PROPOSAL_KIND,
  setupProposalOf,
} from "@repo/features/setup-proposal-wire";
import { TASK_STATUS } from "@repo/features/task-wire";
import { SETUP_RESULT } from "@repo/features/tool-call-model";
import { WORKSPACE_SETUP_KEY } from "@repo/features/workspace-setup-wire";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { APP_SETTING_SCHEMA, SETTING_TIER, SOUND_WHEN, WORKING_STYLE } from "@repo/settings";
import { SETTINGS_SEARCH_ROW } from "@repo/settings/settings-anchors";
import { THREAD_LINE_EVENT, TURN_STATUS, type WireBoundaryInput, type WireValue } from "@repo/wire";
import { HTTP_STATUS, noNetwork, recordingHttpClient } from "@repo/wire/testing";
import { and, eq } from "drizzle-orm";
import {
  Cause,
  Clock,
  Context,
  DateTime,
  Duration,
  Effect,
  Layer,
  Option,
  Redacted,
  Result,
  Schema,
} from "effect";
import { HttpRouter } from "effect/http";
import { TestClock } from "effect/testing";
import { expect } from "vitest";
import { readOwnPreferences, writeOwnPreferences } from "../accounts/account-preferences.js";
import { accountProcedureSeams } from "../accounts/account-seams.js";
import { authApp } from "../auth/auth-app.js";
import { authDatabaseHooks } from "../auth/auth-counts.js";
import { ACTION_RESULT_STATUS, unparsedWire } from "../core.js";
import { DUE_CHECK_ACTED, DUE_CHECK_SETTLED } from "../due-checks/due-check-handler.js";
import { DUE_CHECK_HANDLERS } from "../due-checks/due-check-handlers.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { closeAsMember } from "../inbox/inbox-procedures.js";
import {
  answerInboxAsk,
  editInboxMessage,
  INBOX_MESSAGE_EDIT,
  postInboxThread,
  readOpenAsk,
  readOpenSetupAsks,
  undoInboxMessageEdit,
} from "../inbox/inbox-store.js";
import { answeredAsMember } from "../inbox/member-answer.js";
import { settleSetupAsks, settleWorkspaceSetupAsks } from "../inbox/setup-asks.js";
import { confirmedSetupWrite } from "../inbox/setup-confirms.js";
import { INBOX_UNDO_WINDOW } from "../inbox/undo-window.js";
import {
  beginIntegrationSignIn,
  completeIntegrationSignIn,
} from "../integrations/integration-store.js";
import { listIntegrationToolsAsMember } from "../member-mcp/integrations.js";
import type { WebServices } from "../runtime.js";
import { SlackBot, SlackBotFailure, type SlackWebApi, slackBotOver } from "../slack/slack-bot.js";
import { AGENT_KEY_RING } from "../testing/agent-credentials.js";
import { agentPaidBy } from "../testing/agent-payer.js";
import {
  ACCOUNT_INBOX,
  AGENT_CHAT_MESSAGES,
  AGENT_MESSAGES,
  chatMessagePath,
  fakeAgentSessions,
  INBOX_ATTACHMENT,
  INBOX_CLOSE,
  INBOX_ITEM,
  INBOX_ITEM_READ,
  INBOX_ITEM_READ_MARK,
  INBOX_ITEM_TAKE_BACK,
  INBOX_MESSAGES,
  INBOX_READ,
  openAskOf,
  openTask,
  PNG,
  RELAY_FULL_NAME,
  readAnswer,
  refusal,
  request,
  SAVED,
  startedAgent,
  TASK_INBOX,
  type ThreadPost,
  userTexts,
} from "../testing/agents-app-support.js";
import { openedPagePolicy, SANDBOXED_PAGE } from "../testing/content-policy.js";
import { githubReaching, openGithubUser, type SentToGitHub } from "../testing/github-app-fake.js";
import {
  CONNECTOR_ASKED_NOTHING,
  firstIntegrationAccount,
  integrationConnectOf,
} from "../testing/integration-connect.js";
import {
  LINEAR_AND_NOTION_CONNECT,
  linearServer,
  linearTokenOf,
} from "../testing/integration-mcp-fake.js";
import { AGENT_CALLER, type AgentCall } from "./agent-tools.js";
import { AUTOMATION_TOOL_REFUSAL, runSaveOrProposeAutomation } from "./automation-tools.js";
import { withdrawAsk } from "./coder-host/inbox.js";
import { runReadChatThread } from "./coder-host/manager-chat-tools.js";
import { CREATE_MANAGER_REFUSAL, runCreateOrProposeManager } from "./coder-host/manager-create.js";
import { NativeAgentSessions } from "./coder-host/runtime-sessions.js";
import { CODER_TOOL_SET } from "./coder-host/tool-set.js";
import { runSettings } from "./settings-tool.js";
import { runSkills } from "./skills-tool.js";
import { runWorkspaceSetup } from "./workspace-setup-tool.js";

const LINEAR = INTEGRATION_PROVIDER.LINEAR;

const SKILL_SOURCE = "acme/notes";

const SKILL_REPOSITORY = ({ url }: SentToGitHub): Response | undefined => {
  const { pathname } = new URL(url);
  const sha = "a".repeat(40);
  const text = "---\nname: notes\ndescription: Takes notes.\n---\n# Notes\n";
  const file = { type: "file", size: text.length, encoding: "base64" };
  const base = `/repos/${SKILL_SOURCE}`;

  if (pathname === base) {
    return Response.json({
      id: 1,
      name: "notes",
      full_name: SKILL_SOURCE,
      owner: { login: "acme" },
      default_branch: "main",
      private: false,
      updated_at: null,
    });
  }

  if (pathname.startsWith(`${base}/git/ref/`)) {
    return Response.json({ object: { type: "commit", sha } });
  }

  if (pathname.startsWith(`${base}/git/trees/`)) {
    const tree = [{ path: "SKILL.md", type: "blob", mode: "100644", size: text.length }];

    return Response.json({ sha, tree, truncated: false });
  }

  return pathname.startsWith(`${base}/contents/`)
    ? Response.json({ ...file, content: Buffer.from(text).toString("base64") })
    : undefined;
};

const readSetting = Schema.decodeUnknownSync(
  Schema.Struct({
    setting: Schema.Struct({
      value: Schema.optionalKey(Schema.Union([Schema.String, Schema.Number, Schema.Boolean])),
    }),
  }),
);

const readPlans = Schema.decodeUnknownSync(
  Schema.Struct({
    setting: Schema.Struct({
      value: Schema.Array(Schema.Record(Schema.String, Schema.Unknown)),
    }),
  }),
);

const readMade = Schema.decodeUnknownSync(
  Schema.Struct({ automation: Schema.Struct({ id: Schema.String }) }),
);

const readListed = Schema.decodeUnknownSync(
  Schema.Struct({ settings: Schema.Array(Schema.Struct({ key: Schema.String })) }),
);

const OFFERED_EVERY_ACCOUNT = integrationConnectOf(() => CONNECTOR_ASKED_NOTHING);

const OFFERED_ELSEWHERE = integrationConnectOf(() => ({
  ...CONNECTOR_ASKED_NOTHING,
  allowedAccounts: { domains: [], emails: ["elsewhere@example.com"] },
}));

const readSetup = Schema.decodeUnknownSync(
  Schema.Struct({
    setup: Schema.Struct({
      kind: Schema.String,
      key: Schema.String,
      title: Schema.String,
      change: Schema.optionalKey(
        Schema.Struct({
          from: Schema.Union([Schema.String, Schema.Number, Schema.Boolean]),
          to: Schema.Union([Schema.String, Schema.Number, Schema.Boolean]),
        }),
      ),
    }),
  }),
);

const readThreadSchema = Schema.decodeUnknownSync(
  Schema.Struct({
    messages: Schema.Array(
      Schema.Struct({ message_id: Schema.String, answer: Schema.optionalKey(Schema.String) }),
    ),
  }),
);

function managerCall(manager: Agent): AgentCall {
  const agentSessions = fakeAgentSessions().agentSessions("deployment");

  return {
    caller: { kind: AGENT_CALLER.AGENT, agent: manager },
    agentSessions,
    agentSessionsAs: () => agentSessions,
    writer: storeWriter({ tools: CODER_TOOL_SET }),
    clientKey: randomUUID(),
  };
}

it.layer(getTestDB())("the developer's inbox", (it) => {
  const openInbox = (agentSessions = fakeAgentSessions(), slack?: SlackWebApi) =>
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

  const closeNotices = DUE_CHECK_HANDLERS[DUE_CHECK_KIND.INBOX_CLOSE_NOTICE];

  const dueCloseNotice = (itemId: string) =>
    Effect.gen(function* () {
      const at = (yield* Clock.currentTimeMillis) + Duration.toMillis(INBOX_UNDO_WINDOW);

      return (yield* closeNotices.overdue(at, 0, 1_000)).find(({ id }) => id === itemId);
    });

  const undoWindowPassed = (
    { run }: Pick<Effect.Success<ReturnType<typeof openTask>>, "run">,
    itemId: string,
  ) =>
    Effect.gen(function* () {
      const due = yield* run(dueCloseNotice(itemId));
      assert.ok(due, "the resolved item holds no notice for its agent");

      return yield* run(closeNotices.handle(due.id, due.dueAt));
    });

  const QUESTION = {
    key: "invite-copy",
    title: "What should the invitation email say?",
    body: "The invitation goes out when a teammate is added.",
    ask: { type: INBOX_ASK.ANSWER },
  } as const;

  it.effect(
    "the account's inbox answers every open item across its plans with the agent that posted it, a settled plan's among them, and leaves out settled items and another account's",
    () =>
      Effect.gen(function* () {
        const { owner, other, agent, ask, post, waiting } = yield* openInbox();

        const second = yield* startTask(owner, {
          name: "Billing export",
          repository: RELAY_FULL_NAME,
        });

        yield* saveDescriptionText(yield* memberDb(owner), second.id, SAVED);
        const secondAgent = (yield* startedAgent(owner, second.id, ask)).agent;

        const onSecond = (value: ThreadPost) =>
          postInboxThread({ userId: owner, taskId: second.id, agentId: secondAgent.id }, value);

        yield* post(QUESTION);
        const settled = yield* post({ ...QUESTION, key: "settled", title: "Settled already" });
        assert.ok(Result.isSuccess(settled));
        assert.ok(
          Option.isSome(
            yield* answerInboxAsk(yield* memberDb(owner), settled.success.id, {
              answers: { ask: openAskOf(settled.success), reply: INBOX_REPLY.ANSWERED },
              text: "Done.",
              clientKey: randomUUID(),
            }),
          ),
        );
        yield* onSecond({ ...QUESTION, key: "export-format", title: "CSV or JSON?" });

        const all = yield* waiting();
        assert.deepEqual(
          all.items.map((item) => [item.title, item.taskId, item.agentId, item.agentModel]).sort(),
          [
            [QUESTION.title, agent.taskId, agent.id, agent.model],
            ["CSV or JSON?", second.id, secondAgent.id, secondAgent.model],
          ].sort(),
        );
        assert.deepEqual(
          all.items.map((item) => [item.title, item.agentTitle]).sort(),
          [
            [QUESTION.title, agent.title],
            ["CSV or JSON?", secondAgent.title],
          ].sort(),
        );

        yield* updateTask(owner, second.id, { status: TASK_STATUS.DONE });
        assert.deepEqual(
          (yield* waiting()).items.map((item) => item.title),
          [QUESTION.title],
        );
        yield* onSecond({ ...QUESTION, key: "export-format", title: "CSV or JSON?" });
        assert.deepEqual(
          (yield* waiting()).items.map((item) => item.title).sort(),
          [QUESTION.title, "CSV or JSON?"].sort(),
        );
        assert.deepEqual((yield* waiting(undefined, other)).items, []);
        assert.deepEqual(
          yield* ask(request(ACCOUNT_INBOX, undefined)),
          refusal(HOSTED_HTTP_STATUS.UNAUTHORIZED, HOSTED_API_ERROR.INVALID_TOKEN),
        );
      }),
  );

  it.effect(
    "a member finds where an item stands by its id alone, its agent, task, and workspace, and an account outside the workspace is answered as for an item that does not exist",
    () =>
      Effect.gen(function* () {
        const { owner, other, task, agent, ask, post } = yield* openInbox();
        const asked = yield* post(QUESTION);
        assert.ok(Result.isSuccess(asked));
        const { id } = asked.success;

        const home = (itemId: string, bearer = owner) =>
          ask(request(INBOX_ITEM, bearer, { method: "GET", id: itemId }));

        assert.deepEqual(readAnswer(inboxItemHomeSchema, HOSTED_HTTP_STATUS.OK, yield* home(id)), {
          agentId: agent.id,
          taskId: task.id,
          workspaceId: task.workspaceId,
        });
        const unknown = yield* home(randomUUID());
        assert.deepEqual(
          unknown,
          refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
        );
        assert.deepEqual(yield* home(id, other), unknown);
      }),
  );

  it.effect(
    "a member marks an item read and unread for themselves alone, or every item of a workspace's Inbox read, and an outsider, another method, and a malformed request are refused",
    () =>
      Effect.gen(function* () {
        const { owner, other, task, ask, post, read, waiting } = yield* openInbox();
        const asked = yield* post(QUESTION);
        assert.ok(Result.isSuccess(asked));
        const { id } = asked.success;

        const unread = () =>
          Effect.map(read(), (page) => page.items.find((item) => item.id === id)?.unread);

        const mark = (method: string, bearer = owner) =>
          ask(request(INBOX_ITEM_READ, bearer, { method, id }));

        assert.equal(yield* unread(), true, "a new item is unread");
        assert.deepEqual(
          (yield* waiting()).items.map((entry) => [entry.id, entry.unread]),
          [[id, true]],
        );

        const { txid: readIn, ...markedRead } = readAnswer(
          inboxReadStateSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* mark("PUT"),
        );

        assert.deepEqual(markedRead, { id, unread: false });
        assert.match(readIn ?? "", /^\d+$/u);
        assert.equal(yield* unread(), false);

        const { txid: unreadIn, ...markedUnread } = readAnswer(
          inboxReadStateSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* mark("DELETE"),
        );

        assert.deepEqual(markedUnread, { id, unread: true });
        assert.match(unreadIn ?? "", /^\d+$/u);
        assert.equal(yield* unread(), true);

        assert.deepEqual(
          yield* mark("PUT", other),
          refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
          "an account outside the workspace reaches no item",
        );
        assert.deepEqual(
          yield* mark("POST"),
          refusal(HOSTED_HTTP_STATUS.METHOD_NOT_ALLOWED, HOSTED_API_ERROR.METHOD_NOT_ALLOWED),
        );
        assert.deepEqual(
          yield* ask(request(INBOX_READ, owner, { method: "DELETE", body: {} })),
          refusal(HOSTED_HTTP_STATUS.METHOD_NOT_ALLOWED, HOSTED_API_ERROR.METHOD_NOT_ALLOWED),
          "nothing marks every item unread",
        );

        const all = (body: WireBoundaryInput) =>
          ask(request(INBOX_READ, owner, { method: "PUT", body }));

        assert.deepEqual(
          yield* all({ workspaceId: "" }),
          refusal(HOSTED_HTTP_STATUS.BAD_REQUEST, HOSTED_API_ERROR.INVALID_REQUEST),
        );

        const marked = readAnswer(
          inboxReadAllSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* all({ workspaceId: task.workspaceId }),
        );

        assert.equal(marked.marked, 1);
        assert.match(marked.txid ?? "", /^\d+$/u);
        assert.equal(yield* unread(), false);
        assert.deepEqual(readAnswer(inboxReadAllSchema, HOSTED_HTTP_STATUS.OK, yield* all({})), {
          marked: 0,
        });
      }),
  );

  it.effect("still answers a released client's Re-prioritize, queueing nothing", () =>
    Effect.gen(function* () {
      const { owner, task, ask } = yield* openInbox();

      const asked = yield* ask(
        request(HOSTED_SERVICE_PATH.INBOX_RANK, owner, {
          method: "PUT",
          body: { workspaceId: task.workspaceId },
        }),
      );

      expect(readAnswer(inboxRankNowSchema, HOSTED_HTTP_STATUS.OK, asked)).toEqual({
        queued: false,
      });
    }),
  );

  it.effect(
    "a member marks a thread unread from one of its messages, so it reads unread from that message on and read before it, and a message outside the thread or an outsider is refused",
    () =>
      Effect.gen(function* () {
        const { owner, other, ask, post, read, message } = yield* openInbox();
        const asked = yield* post(QUESTION);
        assert.ok(Result.isSuccess(asked));
        const elsewhere = yield* post({ ...QUESTION, key: "elsewhere", title: "Elsewhere" });
        assert.ok(Result.isSuccess(elsewhere));
        const { id } = asked.success;

        for (const text of ["First thought.", "Second thought."]) {
          yield* TestClock.adjust(Duration.minutes(1));
          yield* message(id, { text, clientKey: randomUUID(), attachments: [] });
        }

        const item = () =>
          Effect.map(
            read(),
            (page) => page.items.find((each) => each.id === id) ?? assert.fail("no item"),
          );

        const thread = (yield* item()).thread ?? [];
        const [question, first, second] = thread;
        assert.ok(question !== undefined && first !== undefined && second !== undefined);
        assert.equal((yield* item()).unread, false, "a member's own messages leave it read");

        const mark = (body: WireBoundaryInput, bearer = owner) =>
          ask(request(INBOX_ITEM_READ_MARK, bearer, { method: "PUT", id, body }));

        const { txid, ...marked } = readAnswer(
          inboxReadStateSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* mark({ readMark: READ_MARK.UNREAD, unreadFrom: first.id }),
        );

        assert.deepEqual(marked, { id, unread: true });
        assert.match(txid ?? "", /^\d+$/u);
        assert.deepEqual(
          readAnswer(
            inboxReadStateSchema,
            HOSTED_HTTP_STATUS.OK,
            yield* mark({ readMark: READ_MARK.UNREAD, unreadFrom: first.id }),
          ),
          { id, unread: true },
          "the same mark again writes nothing, so it names no transaction to wait on",
        );

        const unreadFrom = yield* item();
        const through = unreadFrom.readThrough ?? assert.fail("no read mark");
        assert.equal(unreadFrom.unread, true);
        assert.deepEqual(
          thread.filter((each) => each.createdAt > through).map((each) => each.id),
          [first.id, second.id],
        );

        assert.deepEqual(
          yield* mark({ readMark: READ_MARK.UNREAD, unreadFrom: elsewhere.success.id }),
          refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
          "a message of another thread is not this thread's",
        );
        assert.deepEqual(
          yield* mark({ readMark: READ_MARK.UNREAD, unreadFrom: first.id }, other),
          refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
          "an account outside the workspace reaches no item",
        );
        assert.equal((yield* item()).readThrough, through, "a refusal moves no mark");

        const db = yield* Database;
        yield* db
          .update(inboxItem)
          .set({ readThrough: new Date(elsewhere.success.updatedAt) })
          .where(eq(inboxItem.id, elsewhere.success.id));
        yield* ask(request(INBOX_ITEM_READ, owner, { method: "DELETE", id: elsewhere.success.id }));
        const wholeUnread = (yield* read()).items.find((each) => each.id === elsewhere.success.id);
        assert.deepEqual(
          [wholeUnread?.unread, wholeUnread?.readThrough],
          [true, undefined],
          "a thread marked unread whole carries no mark of the item's shared one",
        );

        yield* mark({ readMark: READ_MARK.SEEN });
        const seen = yield* item();
        assert.deepEqual(
          [seen.unread, seen.readThrough],
          [true, seen.updatedAt],
          "seen moves the mark past every message but keeps it marked unread",
        );

        yield* mark({ readMark: READ_MARK.READ });
        assert.equal((yield* item()).unread, false);
      }),
  );

  it.effect(
    "the inbox's refusals answer the old groups' bytes through the hosted oRPC route: the caller first, then the body's bound and shape, then the item",
    () =>
      Effect.gen(function* () {
        const { owner, task, fetch, post } = yield* openInbox();
        const posted = yield* post(QUESTION);
        assert.ok(Result.isSuccess(posted));

        const bytes = (sent: Request) =>
          Effect.gen(function* () {
            const response = yield* fetch(sent);

            return {
              status: response.status,
              contentType: response.headers.get("content-type"),
              cacheControl: response.headers.get("cache-control"),
              text: yield* Effect.promise(() => response.text()),
            };
          });

        const refused = (status: number, error: string) => ({
          status,
          contentType: "application/json",
          cacheControl: null,
          text: JSON.stringify({ error }),
        });

        const answering = (bearer: string | undefined, id: string, body: WireBoundaryInput) =>
          request(INBOX_ITEM, bearer, { method: "POST", id, body });

        assert.deepEqual(
          yield* bytes(answering(undefined, posted.success.id, { malformed: true })),
          refused(HOSTED_HTTP_STATUS.UNAUTHORIZED, HOSTED_API_ERROR.INVALID_TOKEN),
          "an unsigned caller is refused before its body is read",
        );
        const oversized = answering(owner, posted.success.id, { malformed: true });
        oversized.headers.set("content-length", String(64 * 1024 * 1024));
        assert.deepEqual(
          yield* bytes(oversized),
          refused(HOSTED_HTTP_STATUS.PAYLOAD_TOO_LARGE, HOSTED_API_ERROR.REQUEST_TOO_LARGE),
        );
        assert.deepEqual(
          yield* bytes(answering(owner, posted.success.id, { malformed: true })),
          refused(HOSTED_HTTP_STATUS.BAD_REQUEST, HOSTED_API_ERROR.INVALID_REQUEST),
        );

        const answer = {
          revision: posted.success.revision,
          clientKey: randomUUID(),
          reply: INBOX_REPLY.ACKNOWLEDGED,
        };

        assert.deepEqual(
          yield* bytes(answering(owner, posted.success.id, { ...answer, unknown: 1 })),
          refused(HOSTED_HTTP_STATUS.BAD_REQUEST, HOSTED_API_ERROR.INVALID_REQUEST),
          "a key the body does not declare is refused, as the old group refused it",
        );
        assert.deepEqual(
          yield* bytes(answering(owner, randomUUID(), answer)),
          refused(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
        );
        assert.deepEqual(
          yield* bytes(answering(owner, "not-a-uuid", answer)),
          refused(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
        );
        assert.deepEqual(
          yield* bytes(request(TASK_INBOX, owner, { id: task.id, after: "" })),
          refused(HOSTED_HTTP_STATUS.BAD_REQUEST, HOSTED_API_ERROR.INVALID_REQUEST),
          "a cursor outside its shape is refused",
        );
        assert.deepEqual(
          yield* bytes(request(TASK_INBOX, owner, { id: randomUUID() })),
          refused(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
        );
      }),
  );

  it.effect(
    "a run of the account's own automation that failed to start rides the account's inbox read and moves its cursor, as no item, and another account's read carries none, until a later run starts",
    () =>
      Effect.gen(function* () {
        const { owner, other, task, agent, ask, waiting } = yield* openInbox();

        const automation = Option.getOrThrow(
          yield* createAutomation(yield* memberDb(owner), {
            organizationId: task.workspaceId,
            repositories: task.repository === null ? [] : [task.repository],
            name: "Nightly flaky-test sweep",
            trigger: { kind: AUTOMATION_TRIGGER.WEBHOOK },
            action: { kind: AUTOMATION_ACTION.AGENT, prompt: "Fix one flaky test." },
            guards: AUTOMATION_DEFAULT_GUARDS,
            nextRunAt: null,
            webhookSecretHash: null,
          }),
        );

        const before = yield* waiting();

        const run = Option.getOrThrow(
          yield* recordAutomationRun(automation, {
            dedupeKey: randomUUID(),
            firing: { kind: AUTOMATION_FIRING.MANUAL },
            firedAt: yield* DateTime.nowAsDate,
          }),
        );

        yield* settleAutomationRun(run.id, {
          status: AUTOMATION_RUN_STATUS.FAILED,
          reason: AUTOMATION_RUN_REASON.REPOSITORY_UNREACHABLE,
        });
        const after = yield* waiting(before.cursor);

        assert.deepEqual(before.failedRuns, []);
        assert.notEqual(after.cursor, before.cursor);
        assert.deepEqual(after.items, before.items);
        assert.deepEqual(
          after.failedRuns?.map((each) => [
            each.id,
            each.automationId,
            each.automationName,
            each.workspaceId,
            each.reason,
          ]),
          [
            [
              run.id,
              automation.id,
              "Nightly flaky-test sweep",
              task.workspaceId,
              AUTOMATION_RUN_REASON.REPOSITORY_UNREACHABLE,
            ],
          ],
        );
        assert.deepEqual((yield* waiting(undefined, other)).failedRuns, []);

        const fired = Effect.gen(function* () {
          yield* TestClock.adjust("1 minute");

          return Option.getOrThrow(
            yield* recordAutomationRun(automation, {
              dedupeKey: randomUUID(),
              firing: { kind: AUTOMATION_FIRING.MANUAL },
              firedAt: yield* DateTime.nowAsDate,
            }),
          );
        });

        const claimed = yield* fired;
        assert.equal(yield* claimAutomationRun(claimed.id), true);
        assert.deepEqual(
          (yield* waiting()).failedRuns?.map((each) => each.id),
          [run.id],
          "a claimed run that has no agent yet leaves the failure shown",
        );

        const spare = (yield* startedAgent(owner, task.id, ask)).agent;
        assert.equal(yield* attachRunAgent(claimed.id, spare.id), true);
        assert.deepEqual((yield* waiting()).failedRuns, []);

        const db = yield* Database;
        yield* db.delete(agentTable).where(eq(agentTable.id, spare.id));

        assert.deepEqual(
          (yield* waiting()).failedRuns,
          [],
          "deleting the later run's agent leaves the failure cleared",
        );

        const again = yield* fired;
        yield* settleAutomationRun(again.id, {
          status: AUTOMATION_RUN_STATUS.FAILED,
          reason: AUTOMATION_RUN_REASON.REPOSITORY_UNREACHABLE,
        });

        assert.deepEqual(
          (yield* waiting()).failedRuns?.map((each) => each.id),
          [again.id],
        );

        const overtaken = yield* fired;

        const newer = yield* fired;
        assert.equal(yield* claimAutomationRun(newer.id), true);
        assert.equal(yield* attachRunAgent(newer.id, agent.id), true);

        yield* TestClock.adjust("1 minute");

        assert.equal(
          yield* failStartedRun(newer.id, agent.id, AUTOMATION_RUN_REASON.REPOSITORY_UNREACHABLE),
          true,
        );

        yield* settleAutomationRun(overtaken.id, {
          status: AUTOMATION_RUN_STATUS.FAILED,
          reason: AUTOMATION_RUN_REASON.REPOSITORY_UNREACHABLE,
        });

        assert.deepEqual(
          (yield* waiting()).failedRuns?.map((each) => each.id),
          [newer.id],
          "a run that fails after a newer run started stays cleared, even once that newer run fails",
        );
      }),
  );

  const APP_ICON_ASK = {
    key: "a1b2c3d4",
    title: "App icon: sign off?",
    body: "Here's the icon for sign-off.",
    ask: {
      type: INBOX_ASK.DECIDE,
      options: [{ label: "Approve the icon" }, { label: "Request changes" }],
    },
  } as const;

  const askedOnManagerChat = (
    agentSessions: ReturnType<typeof fakeAgentSessions>,
    slack?: SlackWebApi,
  ) =>
    Effect.gen(function* () {
      const inbox = yield* openInbox(agentSessions, slack);
      const { owner, agent, post } = inbox;
      const db = yield* Database;

      yield* madeManagerInPlace(agent.id);

      yield* writeManagerChatMessage(yield* memberDb(owner), {
        agentId: agent.id,
        id: "a1b2c3d4",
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
        now: new Date(yield* Clock.currentTimeMillis),
      });

      const posted = yield* post(APP_ICON_ASK);

      assert.ok(Result.isSuccess(posted));
      const askId = posted.success.thread?.[0]?.id ?? assert.fail("the ask was not written");

      return { ...inbox, db, item: posted.success, askId };
    });

  const managerChatAnswered = (agentSessions = fakeAgentSessions()) =>
    Effect.gen(function* () {
      const asked = yield* askedOnManagerChat(agentSessions);
      const { owner, agent, message, item, askId } = asked;

      const answered = yield* message(item.id, {
        text: "Ship it.",
        clientKey: randomUUID(),
        attachments: [],
        answers: { ask: askId, reply: INBOX_REPLY.CHOSE, choices: ["Approve the icon"] },
      });

      assert.equal(answered.status, HOSTED_HTTP_STATUS.OK);
      const thread = yield* readManagerChatThread(yield* memberDb(owner), agent.id, "a1b2c3d4");
      const said = thread.find((message) => message.authorKind === MANAGER_CHAT_AUTHOR.PERSON);
      assert.ok(said !== undefined, JSON.stringify(thread));

      return { ...asked, said };
    });

  it.effect(
    "a plain reply from the member an ask waits on answers it in their own words, though the client sent no answer",
    () =>
      Effect.gen(function* () {
        const { post, message, read } = yield* openInbox();
        const asked = yield* post(APP_ICON_ASK);
        assert.ok(Result.isSuccess(asked));
        const { id } = asked.success;
        const askId = asked.success.thread?.[0]?.id ?? assert.fail("the ask was not written");
        const clientKey = randomUUID();

        const replied = yield* message(id, {
          id: clientKey,
          text: "Make it bluer first.",
          clientKey,
          attachments: [],
        });

        assert.equal(replied.status, HOSTED_HTTP_STATUS.OK);
        const item = (yield* read()).items.find((each) => each.id === id);
        const reply = item?.thread?.find((each) => each.id === clientKey);
        assert.deepEqual(
          [item?.status, reply?.text, reply?.answers],
          [
            INBOX_STATUS.ANSWERED,
            "Make it bluer first.",
            { ask: askId, reply: INBOX_REPLY.ANSWERED },
          ],
        );
      }),
  );

  it.effect(
    "words a member sent to an ask that settled first are kept in its thread as a message, once however often they are sent again, while a pick is refused",
    () =>
      Effect.gen(function* () {
        const { owner, post, message, read, transcript } = yield* openInbox();

        const asked = yield* post({
          key: "rotate-keys",
          title: "Rotate the keys",
          body: "Two steps only you can do.",
          ask: { type: INBOX_ASK.DO, steps: ["Rotate the key", "Paste it in Settings"] },
        });

        assert.ok(Result.isSuccess(asked));
        const stale = asked.success;
        const askId = stale.thread?.[0]?.id ?? assert.fail("the ask was not written");

        const send = (reply: Pick<InboxAnswers, "reply" | "steps">, text = "") =>
          message(stale.id, {
            text,
            clientKey: randomUUID(),
            attachments: [],
            answers: { ask: askId, ...reply },
          });

        yield* TestClock.adjust("1 second");
        const done = yield* send({ reply: INBOX_REPLY.DONE, steps: [0, 1] });
        assert.equal(done.status, HOSTED_HTTP_STATUS.OK);

        const words = inboxItemReply(
          stale,
          { ...EMPTY_INBOX_DRAFT, note: "The old key still works." },
          owner,
        );

        assert.equal(
          words?.answers?.ask,
          askId,
          "a client yet to hear of the answer names the ask",
        );
        yield* TestClock.adjust("1 second");
        const late = { ...words, clientKey: randomUUID() };
        const sent = [yield* message(stale.id, late), yield* message(stale.id, late)];
        const again = yield* send({ reply: INBOX_REPLY.NOT_DONE, steps: [0] }, "Only the first.");

        assert.deepEqual(
          [...sent, again].map((each) => each.status),
          [HOSTED_HTTP_STATUS.OK, HOSTED_HTTP_STATUS.OK, HOSTED_HTTP_STATUS.BAD_REQUEST],
        );

        const item = (yield* read()).items.find((each) => each.id === stale.id);
        assert.equal(item?.status, INBOX_STATUS.ANSWERED);
        assert.deepEqual(
          item?.thread?.slice(1).map((each) => [each.text, each.answers?.reply]),
          [
            ["", INBOX_REPLY.DONE],
            ["The old key still works.", undefined],
          ],
        );
        assert.ok(
          (yield* transcript()).lines.some((line) => line?.includes("The old key still works.")),
        );
      }),
  );

  const CONNECT_GMAIL = {
    key: "connect-gmail",
    title: "Connect Gmail",
    body: "Connect Gmail so I can watch your inbox.",
    ask: { type: INBOX_ASK.SETUP, card: SETUP_CARD.CONNECT, key: "gmail", title: "Connect Gmail" },
    needsReply: false,
  } as const;

  it.effect(
    "a setup card's X declines it through the answer path and its agent hears it, though it takes no other answer from the member",
    () =>
      Effect.gen(function* () {
        const { post, message, read, transcript } = yield* openInbox();
        const asked = yield* post(CONNECT_GMAIL);
        assert.ok(Result.isSuccess(asked));
        const { id } = asked.success;
        const askId = openAskOf(asked.success);

        const sent = (reply: string) =>
          Effect.map(
            message(id, { text: "", clientKey: randomUUID(), answers: { ask: askId, reply } }),
            (answered) => answered.status,
          );

        assert.deepEqual(
          [yield* sent(INBOX_REPLY.DONE), yield* sent(INBOX_REPLY.DECLINED)],
          [HOSTED_HTTP_STATUS.BAD_REQUEST, HOSTED_HTTP_STATUS.OK],
        );
        assert.equal(
          (yield* read()).items.find((each) => each.id === id)?.status,
          INBOX_STATUS.ANSWERED,
        );
        assert.ok(
          (yield* transcript()).lines.some((line) =>
            line?.includes(" chose Not now, so nothing changed."),
          ),
        );
      }),
  );

  it.effect(
    "a setup card is pressed by its addressee alone, never an outsider or a teammate, a workspace admin included",
    () =>
      Effect.gen(function* () {
        const { owner, other, task, ask, post, read, message } = yield* openInbox();

        const asked = yield* post({
          key: "rename-workspace",
          title: "Rename the workspace",
          body: "Rename the workspace to Acme.",
          ask: {
            type: INBOX_ASK.SETUP,
            card: SETUP_CARD.CONFIRM,
            key: SETTINGS_SEARCH_ROW.WORKSPACE_RENAME,
            title: "Rename the workspace",
            change: { from: "Old", to: "Acme" },
          },
          needsReply: false,
        });

        assert.ok(Result.isSuccess(asked));
        const { id } = asked.success;
        const askId = openAskOf(asked.success);

        const press = (reply: string, bearer: string) =>
          Effect.map(
            message(
              id,
              { text: "", clientKey: randomUUID(), answers: { ask: askId, reply } },
              bearer,
            ),
            (answered) => answered.status,
          );

        const { NOT_FOUND, FORBIDDEN, OK } = HOSTED_HTTP_STATUS;
        const seen = yield* ask(request(TASK_INBOX, other, { id: task.id }));

        assert.deepEqual(
          [seen.status, yield* press(INBOX_REPLY.APPROVED, other)],
          [NOT_FOUND, NOT_FOUND],
        );

        yield* joinWorkspace(task.workspaceId, other, WORKSPACE_ROLE.ADMIN);

        assert.deepEqual(
          [
            yield* press(INBOX_REPLY.APPROVED, other),
            yield* press(INBOX_REPLY.DECLINED, other),
            (yield* read()).items.find((each) => each.id === id)?.status,
            yield* press(INBOX_REPLY.APPROVED, owner),
          ],
          [FORBIDDEN, FORBIDDEN, INBOX_STATUS.OPEN, OK],
        );
      }),
  );

  it.effect("linking GitHub to the account settles its open GitHub setup card", () =>
    Effect.gen(function* () {
      const { owner, post, read, run } = yield* openInbox();

      const asked = yield* post({
        ...CONNECT_GMAIL,
        key: "connect-github",
        ask: { ...CONNECT_GMAIL.ask, key: "github", title: "Connect GitHub" },
      });

      assert.ok(Result.isSuccess(asked));

      const linkGitHub = async () => {
        await authDatabaseHooks.account.create.after({ userId: owner, providerId: "github" });

        return new Response(null);
      };

      const noWorkspaces = {
        createOrganization: () => Effect.fail(new Cause.UnknownError("no workspace is made here")),
      };

      const services = yield* run(Effect.context<WebServices>());

      const { handler, dispose } = HttpRouter.toWebHandler(
        authApp(linkGitHub, noWorkspaces).pipe(
          HttpRouter.provideRequest(Layer.succeedContext(services)),
        ),
        { disableLogger: true },
      );

      yield* Effect.promise(() =>
        handler(new Request("https://app.test/api/auth/link-social", { method: "POST" })),
      );
      yield* Effect.promise(() => dispose());

      assert.equal(
        (yield* read()).items.find((each) => each.id === asked.success.id)?.status,
        INBOX_STATUS.ANSWERED,
      );
    }),
  );

  it.effect(
    "a connect settles the open setup card for that provider only as the member it waits on, and its agent hears it connected",
    () =>
      Effect.gen(function* () {
        const { owner, other, task, post, read, transcript, run } = yield* openInbox();
        const asked = yield* post(CONNECT_GMAIL);
        assert.ok(Result.isSuccess(asked));
        yield* joinWorkspace(task.workspaceId, other);
        yield* updateTask(owner, task.id, { assigneeId: other });

        const status = Effect.map(
          read(),
          ({ items }) => items.find((each) => each.id === asked.success.id)?.status,
        );

        yield* run(settleSetupAsks(owner, "gmail"));
        const afterOwner = yield* status;
        yield* run(settleSetupAsks(other, "gmail"));

        assert.deepEqual([afterOwner, yield* status], [INBOX_STATUS.OPEN, INBOX_STATUS.ANSWERED]);
        assert.ok((yield* transcript()).lines.some((line) => line?.includes(" connected Gmail.")));
      }),
  );

  it.effect(
    "a setup card's answer stands, sent again or not, where the agent cannot be woken from that route",
    () =>
      Effect.gen(function* () {
        const { owner, post, read, run } = yield* openInbox();
        const asked = yield* post({ ...CONNECT_GMAIL, needsReply: true });
        assert.ok(Result.isSuccess(asked));
        const itemId = asked.success.id;
        const askId = Option.getOrThrow(yield* readOpenAsk(yield* memberDb(owner), itemId)).id;
        const services = yield* run(Effect.context<WebServices>());

        const answer = {
          text: "",
          clientKey: randomUUID(),
          attachments: [],
          answers: { ask: askId, reply: INBOX_REPLY.DONE },
          refusalOf: setupSettleRefusal,
        };

        const sent = Effect.provideContext(
          answeredAsMember(
            storeWriter({ tools: CODER_TOOL_SET }),
            yield* memberDb(owner),
            itemId,
            answer,
          ).pipe(Effect.ignore),
          Context.omit(NativeAgentSessions)(services),
        );

        const status = Effect.map(
          read(),
          ({ items }) => items.find((each) => each.id === itemId)?.status,
        );

        yield* sent;
        const once = yield* status;
        yield* sent;

        assert.deepEqual([once, yield* status], [INBOX_STATUS.ANSWERED, INBOX_STATUS.ANSWERED]);
      }),
  );

  it.effect(
    "a workspace setting's write settles that workspace's open setup card and leaves another workspace's open",
    () =>
      Effect.gen(function* () {
        const { owner, task, post, read, run } = yield* openInbox();

        const asked = yield* post({
          key: "rename-workspace",
          title: "Rename the workspace",
          body: "Rename the workspace to Acme.",
          ask: {
            type: INBOX_ASK.SETUP,
            card: SETUP_CARD.CONFIRM,
            key: SETTINGS_SEARCH_ROW.WORKSPACE_RENAME,
            title: "Rename the workspace",
            change: { from: "Old", to: "Acme" },
          },
          needsReply: false,
        });

        assert.ok(Result.isSuccess(asked));

        const statusNow = () =>
          Effect.map(
            read(),
            (page) => page.items.find((each) => each.id === asked.success.id)?.status,
          );

        const elsewhere = yield* openWorkspace(owner);
        yield* run(
          settleWorkspaceSetupAsks(owner, elsewhere, SETTINGS_SEARCH_ROW.WORKSPACE_RENAME),
        );
        const afterElsewhere = yield* statusNow();
        yield* run(
          settleWorkspaceSetupAsks(owner, task.workspaceId, SETTINGS_SEARCH_ROW.WORKSPACE_RENAME),
        );

        assert.deepEqual(
          [afterElsewhere, yield* statusNow()],
          [INBOX_STATUS.OPEN, INBOX_STATUS.ANSWERED],
        );
      }),
  );

  it.effect(
    "a working style saved in one workspace settles that workspace's open setup card and leaves another workspace's open",
    () =>
      Effect.gen(function* () {
        const { owner, task, post, read, run } = yield* openInbox();

        const asked = yield* post({
          key: "working-style",
          title: "Pick a working style",
          body: "Let agents work on their own.",
          ask: {
            type: INBOX_ASK.SETUP,
            card: SETUP_CARD.CONFIRM,
            key: APP_SETTING_SCHEMA.workingStyle.field,
            title: "Pick a working style",
            change: { from: WORKING_STYLE.BALANCED, to: WORKING_STYLE.AUTONOMOUS },
          },
          needsReply: false,
        });

        assert.ok(Result.isSuccess(asked));

        const statusNow = () =>
          Effect.map(
            read(),
            (page) => page.items.find((each) => each.id === asked.success.id)?.status,
          );

        const write = (workspaceId: string) =>
          run(
            Effect.flatMap(memberDb(owner), (db) =>
              writeOwnPreferences(accountProcedureSeams(), db, {
                workspaceId,
                workingStyle: WORKING_STYLE.AUTONOMOUS,
              }),
            ),
          );

        yield* write(yield* openWorkspace(owner));
        const afterElsewhere = yield* statusNow();
        yield* write(task.workspaceId);

        assert.deepEqual(
          [afterElsewhere, yield* statusNow()],
          [INBOX_STATUS.OPEN, INBOX_STATUS.ANSWERED],
        );
      }),
  );

  it.effect(
    "approving a change card for a setting Vespin no longer has is refused and leaves the card open",
    () =>
      Effect.gen(function* () {
        const { owner, post, read, message } = yield* openInbox();

        const asked = yield* post({
          key: "pull-request-footer",
          title: "Turn off the pull request footer",
          body: "Stop adding the Vespin footer to pull requests.",
          ask: {
            type: INBOX_ASK.SETUP,
            card: SETUP_CARD.CONFIRM,
            key: "workspace-pull-requests",
            title: "Say where an agent's work started",
            change: { from: "on", to: "off" },
          },
          needsReply: false,
        });

        assert.ok(Result.isSuccess(asked));
        const itemId = asked.success.id;

        const approved = yield* message(itemId, {
          text: "",
          clientKey: randomUUID(),
          answers: {
            ask: Option.getOrThrow(yield* readOpenAsk(yield* memberDb(owner), itemId)).id,
            reply: INBOX_REPLY.APPROVED,
          },
        });

        const page = yield* read();

        expect([approved.status, page.items.find((each) => each.id === itemId)?.status]).toEqual([
          HOSTED_HTTP_STATUS.BAD_REQUEST,
          INBOX_STATUS.OPEN,
        ]);
      }),
  );

  it.effect(
    "a proposal card's Create makes the automation it proposes but refuses a webhook's, and a Manager created from the editor settles its card",
    () =>
      Effect.gen(function* () {
        const { owner, task, post, read, message, ask } = yield* openInbox();

        const automation = {
          repositories: [],
          name: "Morning triage",
          trigger: {
            kind: AUTOMATION_TRIGGER.SCHEDULE,
            cron: SCHEDULE_PRESET.WEEKDAYS,
            timezone: "America/New_York",
          },
          action: { kind: AUTOMATION_ACTION.AGENT, prompt: "Triage new issues." },
        };

        const manager = {
          name: "Release desk",
          runsOn: { machine: AGENT_MACHINE.VERCEL },
          model: AGENT_DEFAULT_CHOICE.model,
          effort: "high",
        };

        const proposals = {
          [PROPOSAL_SETUP_KEY.AUTOMATION]: {
            kind: SETUP_PROPOSAL_KIND.AUTOMATION,
            request: automation,
            runsOn: null,
          },
          [PROPOSAL_SETUP_KEY.MANAGER]: { kind: SETUP_PROPOSAL_KIND.MANAGER, request: manager },
        };

        const proposed = (
          key: ProposalSetupKey,
          subject: string,
          proposal: WireValue = proposals[key],
        ) =>
          Effect.gen(function* () {
            const asked = yield* post({
              key: `propose-${subject}`,
              title: "A proposal",
              body: "Approve it to create it.",
              ask: {
                type: INBOX_ASK.SETUP,
                card: SETUP_CARD.CONFIRM,
                key,
                title: "A proposal",
                change: { from: "", to: "created" },
                subject,
                proposal,
              },
              needsReply: false,
            });

            assert.ok(Result.isSuccess(asked));

            return asked.success.id;
          });

        const statusOf = (itemId: string) =>
          Effect.map(read(), (page) => page.items.find((each) => each.id === itemId)?.status);

        const pressedSubject = randomUUID();
        const pressedItem = yield* proposed(PROPOSAL_SETUP_KEY.AUTOMATION, pressedSubject);
        const askId = Option.getOrThrow(yield* readOpenAsk(yield* memberDb(owner), pressedItem)).id;

        const pressed = yield* message(pressedItem, {
          text: "",
          clientKey: randomUUID(),
          answers: { ask: askId, reply: INBOX_REPLY.APPROVED },
        });

        const webhookSubject = randomUUID();

        const webhookItem = yield* proposed(PROPOSAL_SETUP_KEY.AUTOMATION, webhookSubject, {
          ...proposals[PROPOSAL_SETUP_KEY.AUTOMATION],
          request: { ...automation, trigger: { kind: AUTOMATION_TRIGGER.WEBHOOK } },
        });

        const webhookPressed = yield* message(webhookItem, {
          text: "",
          clientKey: randomUUID(),
          answers: {
            ask: Option.getOrThrow(yield* readOpenAsk(yield* memberDb(owner), webhookItem)).id,
            reply: INBOX_REPLY.APPROVED,
          },
        });

        const editedSubject = randomUUID();
        const editedItem = yield* proposed(PROPOSAL_SETUP_KEY.MANAGER, editedSubject);
        const before = yield* statusOf(editedItem);

        const made = yield* ask(
          request(HOSTED_SERVICE_PATH.MANAGERS, owner, {
            method: "POST",
            body: {
              ...manager,
              idempotencyKey: randomUUID(),
              workspaceId: task.workspaceId,
              name: "Release desk, edited",
              proposal: editedSubject,
            },
          }),
        );

        const madeOnPress = yield* readAutomation(yield* memberDb(owner), pressedSubject);

        assert.deepEqual(
          {
            pressed: pressed.status,
            made: Option.map(madeOnPress, (one) => one.name),
            webhook: [
              webhookPressed.status,
              yield* statusOf(webhookItem),
              Option.isSome(yield* readAutomation(yield* memberDb(owner), webhookSubject)),
            ],
            edited: [before, made.status, yield* statusOf(editedItem)],
          },
          {
            pressed: HOSTED_HTTP_STATUS.OK,
            made: Option.some("Morning triage"),
            webhook: [HOSTED_HTTP_STATUS.BAD_REQUEST, INBOX_STATUS.OPEN, false],
            edited: [INBOX_STATUS.OPEN, HOSTED_HTTP_STATUS.CREATED, INBOX_STATUS.ANSWERED],
          },
        );
      }),
  );

  it.effect(
    "an automation created from a proposal's editor runs on the machine the proposal named, when the member owns it and only one open card names it",
    () =>
      Effect.gen(function* () {
        const { owner, task, post, ask } = yield* openInbox();
        const studio = randomUUID();
        yield* registerDevice(owner, { id: studio, name: "Studio", ...DEVICE_LAYOUT });

        const automation = {
          repositories: [],
          name: "Morning triage",
          trigger: {
            kind: AUTOMATION_TRIGGER.SCHEDULE,
            cron: SCHEDULE_PRESET.WEEKDAYS,
            timezone: "America/New_York",
          },
          action: { kind: AUTOMATION_ACTION.AGENT, prompt: "Triage new issues." },
        };

        const editedOn = (deviceId: string, cards = 1) =>
          Effect.gen(function* () {
            const subject = randomUUID();

            for (const copy of Array.from({ length: cards }, (_, index) => index)) {
              const posted = yield* post({
                key: `propose-${subject}-${copy}`,
                title: "A proposal",
                body: "Approve it to create it.",
                ask: {
                  type: INBOX_ASK.SETUP,
                  card: SETUP_CARD.CONFIRM,
                  key: PROPOSAL_SETUP_KEY.AUTOMATION,
                  title: "A proposal",
                  change: { from: "", to: "created" },
                  subject,
                  proposal: {
                    kind: SETUP_PROPOSAL_KIND.AUTOMATION,
                    request: automation,
                    runsOn: { machine: AGENT_MACHINE.DEVICE, deviceId },
                  },
                },
                needsReply: false,
              });

              assert.ok(Result.isSuccess(posted));
            }

            const made = yield* ask(
              request(HOSTED_SERVICE_PATH.AUTOMATIONS, owner, {
                method: "POST",
                body: {
                  ...automation,
                  workspaceId: task.workspaceId,
                  name: "Morning triage, edited",
                  proposal: subject,
                },
              }),
            );

            return Option.map(
              yield* readAutomation(yield* memberDb(owner), readMade(made.body).automation.id),
              automationRunsOn,
            );
          });

        assert.deepEqual(
          {
            owned: yield* editedOn(studio),
            unowned: yield* editedOn(randomUUID()),
            twoCards: yield* editedOn(studio, 2),
          },
          {
            owned: Option.some({ machine: AGENT_MACHINE.DEVICE, deviceId: studio }),
            unowned: Option.some(null),
            twoCards: Option.some(null),
          },
        );
      }),
  );

  it.effect("a Manager's chat ask reads back the chat thread it was asked in", () =>
    Effect.gen(function* () {
      const asked = yield* askedOnManagerChat(fakeAgentSessions());
      const { owner, agent, post, read } = asked;

      yield* writeManagerChatMessage(yield* memberDb(owner), {
        agentId: agent.id,
        id: "b2c3d4e5",
        clientKey: randomUUID(),
        authorKind: MANAGER_CHAT_AUTHOR.AGENT,
        authorUserId: null,
        authorName: "Chief of Staff",
        text: "One more thing on the icon.",
        attachments: [],
        inReplyTo: "a1b2c3d4",
        broadcast: false,
        turnId: null,
        lineId: null,
        now: new Date(yield* Clock.currentTimeMillis),
      });

      const inThread = yield* post({ ...APP_ICON_ASK, key: "b2c3d4e5", title: "Dark mode too?" });

      assert.ok(Result.isSuccess(inThread));
      const items = (yield* read()).items;

      assert.deepEqual(
        [asked.item.id, inThread.success.id].map(
          (id) => items.find((each) => each.id === id)?.chatThread,
        ),
        ["a1b2c3d4", "a1b2c3d4"],
      );
    }),
  );

  it.effect(
    "a member's answer on a Manager's chat ask is their message in the ask's thread, with an id of its own the Manager hears it by",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();
        const { said } = yield* managerChatAnswered(agentSessions);

        const heard = JSON.stringify(agentSessions.sent.at(-1)?.message);

        assert.deepEqual(
          { text: said.text, inThread: said.threadRoot, fromInbox: said.inboxMessageId !== null },
          { text: "Ship it.", inThread: "a1b2c3d4", fromInbox: true },
        );
        assert.ok(heard.includes(`message ${said.id} in thread a1b2c3d4:`), heard);
        assert.ok(heard.includes('Answering your ask \\"App icon: sign off?\\": Chose'), heard);
      }),
  );

  it.effect(
    "a plain chat reply in an ask's thread from the member it waits on answers the ask once however often it is sent, while a teammate's leaves it open and an outsider's is refused",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();
        const asked = yield* askedOnManagerChat(agentSessions);
        const { owner, other, task, agent, ask, askId, item, post, read } = asked;

        const send = (userId: string, text: string, clientKey: string = randomUUID()) =>
          ask(
            request(AGENT_CHAT_MESSAGES, userId, {
              method: "POST",
              id: agent.id,
              body: { id: clientKey, text, clientKey, threadRoot: "a1b2c3d4" },
            }),
          );

        const reply = (...said: Parameters<typeof send>) =>
          Effect.map(
            send(...said),
            (answered) =>
              readAnswer(agentChatSendAnswerSchema, HOSTED_HTTP_STATUS.ACCEPTED, answered)
                .messageId,
          );

        const standing = Effect.map(read(), ({ items }) => items.find(({ id }) => id === item.id));

        assert.deepEqual(
          yield* send(other, "Ship it."),
          refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
          "an account outside the workspace",
        );
        assert.equal((yield* standing)?.status, INBOX_STATUS.OPEN);
        yield* joinWorkspace(task.workspaceId, other);

        yield* TestClock.adjust("1 second");
        yield* reply(other, "I like it.");
        assert.equal((yield* standing)?.status, INBOX_STATUS.OPEN, "a teammate's words");

        yield* TestClock.adjust("1 second");
        const clientKey = randomUUID();
        const landed = yield* reply(owner, "Make it bluer first.", clientKey);
        const sends = agentSessions.sent.length;
        const again = yield* reply(owner, "Make it bluer first.", clientKey);

        assert.deepEqual([landed, again], [clientKey, clientKey]);
        assert.equal(agentSessions.sent.length, sends, "the retry is not heard twice");

        const answered = yield* standing;
        assert.equal(answered?.status, INBOX_STATUS.ANSWERED);
        assert.deepEqual(
          answered?.thread?.slice(1).map(({ text, answers }) => ({ text, answers })),
          [
            {
              text: "Make it bluer first.",
              answers: { ask: askId, reply: INBOX_REPLY.ANSWERED },
            },
          ],
        );

        const chat = yield* readManagerChatThread(yield* memberDb(owner), agent.id, "a1b2c3d4");
        assert.deepEqual(
          chat.map(({ id, text }) => (id === clientKey ? [id, text] : text)),
          ["Here's the icon for sign-off.", "I like it.", [clientKey, "Make it bluer first."]],
        );

        const heard = JSON.stringify(agentSessions.sent.at(-1)?.message);
        assert.ok(heard.includes('Answering your ask \\"App icon: sign off?\\"'), heard);

        const later = randomUUID();
        yield* reply(owner, "Thanks.", later);
        yield* TestClock.adjust("1 second");
        assert.ok(Result.isSuccess(yield* post(APP_ICON_ASK)));
        yield* reply(owner, "Thanks.", later);
        assert.equal((yield* standing)?.status, INBOX_STATUS.OPEN, "words sent before the ask");
      }),
  );

  it.effect(
    "a Manager hears which chat message an ask stands on in the header of its answer and of a reply, never among the member's words",
    () =>
      Effect.gen(function* () {
        const { post, message, transcript } = yield* askedOnManagerChat(fakeAgentSessions());
        const { key } = APP_ICON_ASK;
        const asked = yield* post({ ...CONNECT_GMAIL, key });
        assert.ok(Result.isSuccess(asked));
        const { id } = asked.success;

        yield* message(id, {
          text: "",
          clientKey: randomUUID(),
          answers: { ask: openAskOf(asked.success), reply: INBOX_REPLY.DECLINED },
        });
        yield* message(id, { text: "Maybe later.", clientKey: randomUUID() });

        const { lines } = yield* transcript();
        const answer = lines.find((line) => line?.includes("Thread answer on")) ?? "";
        const reply = lines.find((line) => line?.includes("Thread message on")) ?? "";
        const noted = `(key ${key}; this ask stands on your chat message ${key}: reply with chat_send in thread ${key}):`;

        assert.ok(answer.includes(noted), answer);
        assert.ok(reply.includes(noted), reply);
        assert.match(
          threadLineWords(answer, THREAD_LINE_EVENT.ANSWER),
          /^[^:]+ chose Not now, so nothing changed\.$/u,
        );
        assert.equal(threadLineWords(reply, THREAD_LINE_EVENT.MESSAGE), "Maybe later.");
      }),
  );

  it.effect(
    "a member's edit of their own chat answer changes its picks in place, keeps the answer it replaced, and tells the Manager both; a pick the ask never offered is refused",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();
        const { owner, agent, ask, db, askId, said } = yield* managerChatAnswered(agentSessions);

        const edit = (choices: readonly string[]) =>
          ask(
            request(chatMessagePath(said.id), owner, {
              method: "PATCH",
              id: agent.id,
              body: {
                text: "Ship it.",
                clientKey: randomUUID(),
                answers: { ask: askId, reply: INBOX_REPLY.CHOSE, choices },
              },
            }),
          );

        const changed = (choices: readonly string[]) =>
          Effect.map(
            edit(choices),
            (answered) =>
              readAnswer(managerChatEditAnswerSchema, HOSTED_HTTP_STATUS.OK, answered).changed,
          );

        assert.equal(yield* changed(["Request changes"]), true);
        const heard = JSON.stringify(agentSessions.sent.at(-1)?.message);
        const told = agentSessions.sent.length;

        assert.equal(yield* changed(["Request changes"]), false);
        assert.equal(agentSessions.sent.length, told, "the answer as it stands tells nothing");
        assert.ok(heard.includes('edited their answer to \\"App icon: sign off?\\"'), heard);
        assert.ok(heard.includes(`(message ${said.id} in thread a1b2c3d4)`), heard);
        assert.ok(heard.includes('Before:\\nChose \\"Approve the icon\\".'), heard);
        assert.ok(heard.includes('After:\\nChose \\"Request changes\\".'), heard);

        const [row] = yield* db
          .select({ answers: inboxMessage.answers })
          .from(inboxMessage)
          .where(eq(inboxMessage.id, said.inboxMessageId ?? ""));

        assert.deepEqual(row?.answers?.choices, ["Request changes"]);
        assert.deepEqual(
          yield* edit(["Ship it anyway"]),
          refusal(HOSTED_HTTP_STATUS.BAD_REQUEST, HOSTED_API_ERROR.INVALID_REQUEST),
        );

        const manager = Option.getOrThrow(yield* readAgent(owner, agent.id));

        const history = yield* runReadChatThread(
          managerCall(manager),
          unparsedWire({ message_id: "a1b2c3d4" }),
        );

        assert.deepEqual(
          readThreadSchema(history).messages.find((shown) => shown.message_id === said.id)?.answer,
          'Chose "Request changes".',
        );
      }),
  );

  it.effect(
    "a member's words-only edit of their chat answer names the ask and restates the pick that still stands",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();
        const { owner, agent, ask, said } = yield* managerChatAnswered(agentSessions);

        const edited = yield* ask(
          request(chatMessagePath(said.id), owner, {
            method: "PATCH",
            id: agent.id,
            body: { text: "Hold off, I'll look again tomorrow.", clientKey: randomUUID() },
          }),
        );

        assert.equal(
          readAnswer(managerChatEditAnswerSchema, HOSTED_HTTP_STATUS.OK, edited).changed,
          true,
        );
        const heard = JSON.stringify(agentSessions.sent.at(-1)?.message);

        assert.ok(heard.includes('edited their answer to \\"App icon: sign off?\\"'), heard);
        assert.ok(
          heard.includes(
            'Before:\\nChose \\"Approve the icon\\".\\n\\nShip it.\\n\\nAfter:\\nChose \\"Approve the icon\\".\\n\\nHold off',
          ),
          heard,
        );
      }),
  );

  it.effect(
    "a member's resolve without a word on a Manager's chat ask from the app is their message in the ask's thread the Manager hears by its id, gone once the ask is asked again",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();
        const { owner, agent, ask, item, post, run } = yield* askedOnManagerChat(agentSessions);

        const closing = request(INBOX_CLOSE, owner, {
          method: "POST",
          id: item.id,
          body: { revision: item.revision, clientKey: randomUUID() },
        });

        const headers = new Headers(closing.headers);
        headers.set(CLIENT_HEADER.CLIENT, `${CLIENT_PLATFORM.IOS}/0.1.9`);
        headers.set(CLIENT_HEADER.API_VERSION, String(HOSTED_API_VERSION));

        const closed = yield* ask(new Request(closing, { headers }));

        assert.equal(closed.status, HOSTED_HTTP_STATUS.OK, JSON.stringify(closed.body));
        yield* undoWindowPassed({ run }, item.id);
        const thread = yield* readManagerChatThread(yield* memberDb(owner), agent.id, "a1b2c3d4");
        const said = thread.find((message) => message.authorKind === MANAGER_CHAT_AUTHOR.PERSON);
        assert.ok(said !== undefined, JSON.stringify(thread));

        const heard = JSON.stringify(agentSessions.sent.at(-1)?.message);

        assert.deepEqual(
          { text: said.text, inThread: said.threadRoot, fromInbox: said.inboxMessageId !== null },
          { text: "", inThread: "a1b2c3d4", fromInbox: true },
        );
        assert.ok(heard.includes(`message ${said.id} in thread a1b2c3d4:`), heard);
        assert.ok(
          heard.includes('Resolved your ask \\"App icon: sign off?\\" without an answer.'),
          heard,
        );

        yield* post(APP_ICON_ASK);
        const asked = yield* readManagerChatThread(yield* memberDb(owner), agent.id, "a1b2c3d4");
        assert.deepEqual(
          asked.filter((message) => message.id === said.id),
          [],
          "a resolve the ask was asked again after leaves no empty row behind",
        );
      }),
  );

  it.effect(
    "a member's edit of their resolve without an answer to a pick answers the ask, and tells the Manager; an edit undone leaves the resolve as it stood",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();

        const { owner, agent, ask, item, askId, db, read, run } =
          yield* askedOnManagerChat(agentSessions);

        const closing = request(INBOX_CLOSE, owner, {
          method: "POST",
          id: item.id,
          body: { revision: item.revision, clientKey: randomUUID() },
        });

        const headers = new Headers(closing.headers);
        headers.set(CLIENT_HEADER.CLIENT, `${CLIENT_PLATFORM.IOS}/0.1.9`);
        headers.set(CLIENT_HEADER.API_VERSION, String(HOSTED_API_VERSION));
        yield* ask(new Request(closing, { headers }));
        yield* undoWindowPassed({ run }, item.id);

        const thread = yield* readManagerChatThread(yield* memberDb(owner), agent.id, "a1b2c3d4");
        const said = thread.find((message) => message.authorKind === MANAGER_CHAT_AUTHOR.PERSON);
        assert.ok(said !== undefined, JSON.stringify(thread));

        const standing = Effect.gen(function* () {
          const [row] = yield* db
            .select({ answers: inboxMessage.answers })
            .from(inboxMessage)
            .where(eq(inboxMessage.id, said.inboxMessageId ?? ""));

          const found = (yield* read()).items.find((each) => each.id === item.id);

          return {
            item: found?.status,
            settledAt: found?.settledAt,
            ask: found?.thread?.find((each) => each.id === askId)?.ask,
            choices: row?.answers?.choices,
          };
        });

        const answers = { ask: askId, reply: INBOX_REPLY.CHOSE, choices: ["Approve the icon"] };
        const resolved = yield* standing;

        const undone = yield* editInboxMessage(yield* memberDb(owner), {
          agentId: agent.id,
          messageId: said.inboxMessageId ?? "",
          text: "",
          answers,
        });

        assert.ok(Option.isSome(undone) && undone.value.outcome === INBOX_MESSAGE_EDIT.CHANGED);
        yield* undoInboxMessageEdit(undone.value);
        assert.deepEqual(yield* standing, resolved);

        const edited = yield* ask(
          request(chatMessagePath(said.id), owner, {
            method: "PATCH",
            id: agent.id,
            body: {
              text: "",
              clientKey: randomUUID(),
              answers,
            },
          }),
        );

        assert.equal(
          readAnswer(managerChatEditAnswerSchema, HOSTED_HTTP_STATUS.OK, edited).changed,
          true,
        );

        const answered = yield* standing;

        assert.deepEqual(
          [answered.item, answered.ask?.status, answered.choices],
          [INBOX_STATUS.ANSWERED, INBOX_ASK_STATUS.ANSWERED, ["Approve the icon"]],
        );

        const heard = JSON.stringify(agentSessions.sent.at(-1)?.message);
        assert.ok(heard.includes('edited their answer to \\"App icon: sign off?\\"'), heard);
        assert.ok(heard.includes("Before:\\nResolved without an answer."), heard);
        assert.ok(heard.includes('After:\\nChose \\"Approve the icon\\".'), heard);
      }),
  );

  it.effect(
    "a resolve edited to a pick posts the answer, as the member who connected Slack, to the ask's Slack thread",
    () =>
      Effect.gen(function* () {
        const posted: Readonly<Record<string, string>>[] = [];

        const slack: SlackWebApi = (method, args) => {
          if (method === "chat.postMessage") posted.push(args);

          return Effect.succeed({
            ok: true,
            team_id: "T0001",
            user_id: "U0OWNER",
            channel: "C0001",
            ts: "1700000000.000300",
          });
        };

        const { owner, agent, ask, close, item, askId, db } = yield* askedOnManagerChat(
          fakeAgentSessions(),
          slack,
        );

        const { organizationId } = Option.getOrThrow(yield* readAgent(owner, agent.id));
        const thread = { organizationId, channelId: "C0001", threadTs: "1700000000.000100" };
        yield* writeManagerChatMessage(yield* memberDb(owner), {
          agentId: agent.id,
          id: "f0f0f0f0",
          clientKey: randomUUID(),
          authorKind: MANAGER_CHAT_AUTHOR.PERSON,
          authorUserId: owner,
          authorName: "Ada Lovelace",
          text: "Draw the icon.",
          attachments: [],
          inReplyTo: null,
          broadcast: false,
          turnId: null,
          lineId: null,
          now: new Date(yield* Clock.currentTimeMillis),
        });
        yield* linkSlackInstallation({
          organizationId,
          teamId: "T0001",
          teamName: "Team",
          teamUrl: "https://team.slack.com/",
          userId: owner,
        });

        const slackSignIn = { organizationId, userId: owner };
        yield* beginIntegrationSignIn(
          slackSignIn,
          firstIntegrationAccount(owner, INTEGRATION_PROVIDER.SLACK),
          `s-${owner}`,
        );
        yield* completeIntegrationSignIn(slackSignIn, INTEGRATION_PROVIDER.SLACK, `s-${owner}`);
        yield* recordSlackAgentThread({
          ...thread,
          agentId: agent.id,
          userId: owner,
          origin: SLACK_THREAD_ORIGIN.START,
        });
        yield* claimSlackThreadChatRoot({ ...thread, agentId: agent.id, root: "f0f0f0f0" });
        yield* recordSlackChatMessage({
          organizationId,
          agentId: agent.id,
          chatId: "a1b2c3d4",
          channelId: thread.channelId,
          ts: "1700000000.000200",
          direct: false,
        });
        yield* db
          .update(inboxMessage)
          .set({ threadRoot: "f0f0f0f0" })
          .where(and(eq(inboxMessage.agentId, agent.id), eq(inboxMessage.chatId, "a1b2c3d4")));

        yield* close(item.id, {
          revision: item.revision,
          clientKey: randomUUID(),
          text: "Handled it myself.",
        });

        const [note] = yield* db
          .select({ id: inboxMessage.id })
          .from(inboxMessage)
          .where(
            and(
              eq(inboxMessage.itemId, item.id),
              eq(inboxMessage.author, INBOX_MESSAGE_AUTHOR.MEMBER),
            ),
          );

        expect(posted).toEqual([]);

        yield* ask(
          request(chatMessagePath(note?.id ?? ""), owner, {
            method: "PATCH",
            id: agent.id,
            body: {
              text: "Handled it myself.",
              clientKey: randomUUID(),
              answers: { ask: askId, reply: INBOX_REPLY.CHOSE, choices: ["Approve the icon"] },
            },
          }),
        );

        expect(posted).toHaveLength(1);
        expect(posted[0]).toMatchObject({ channel: "C0001", thread_ts: thread.threadTs });
        expect(posted[0]?.blocks).toContain("✓ *Approve the icon*");
      }),
  );

  it.effect(
    "a member edits their own answer and reply on a coding agent's Inbox item by the message's row id, and the agent hears each before and after; another account's edit of it is not found",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();
        const { owner, other, agent, ask, post, message } = yield* openInbox(agentSessions);
        const db = yield* Database;

        const posted = yield* post({
          key: "checklist",
          title: "Ready to cut the release?",
          body: "Check the release steps.",
          ask: { type: INBOX_ASK.DO, steps: ["Bump the version", "Tag the commit"] },
        });

        assert.ok(Result.isSuccess(posted));
        const itemId = posted.success.id;
        const askId = openAskOf(posted.success);

        yield* message(itemId, {
          text: "",
          clientKey: randomUUID(),
          attachments: [],
          answers: { ask: askId, reply: INBOX_REPLY.ANSWERED, steps: [0] },
        });

        yield* message(itemId, {
          text: "Tagging after lunch.",
          clientKey: randomUUID(),
          attachments: [],
        });

        const rows = yield* db
          .select({ id: inboxMessage.id, answers: inboxMessage.answers })
          .from(inboxMessage)
          .where(eq(inboxMessage.itemId, itemId));

        const answerId = rows.find((row) => row.answers !== null)?.id ?? assert.fail("no answer");

        const replyId =
          rows.find((row) => row.answers === null && row.id !== askId)?.id ??
          assert.fail("no reply");

        const edit = (
          messageId: string,
          body: Readonly<Record<string, WireBoundaryInput>>,
          bearer = owner,
        ) =>
          ask(
            request(chatMessagePath(messageId), bearer, {
              method: "PATCH",
              id: agent.id,
              body: { clientKey: randomUUID(), ...body },
            }),
          );

        const heardAfter = (answered: Parameters<typeof readAnswer>[2]) =>
          Effect.sync(() => {
            const changed = readAnswer(
              managerChatEditAnswerSchema,
              HOSTED_HTTP_STATUS.OK,
              answered,
            );

            assert.equal(changed.changed, true);

            return JSON.stringify(agentSessions.sent.at(-1)?.message);
          });

        const ticked = yield* heardAfter(
          yield* edit(answerId, {
            text: "",
            answers: { ask: askId, reply: INBOX_REPLY.ANSWERED, steps: [1] },
          }),
        );

        assert.ok(
          ticked.includes('edited their answer to \\"Ready to cut the release?\\"'),
          ticked,
        );
        assert.ok(ticked.includes("(Inbox item checklist)"), ticked);
        assert.ok(
          ticked.includes("Before:\\nTicked 1 of 2 steps.\\n\\n- [x] Bump the version"),
          ticked,
        );
        assert.ok(
          ticked.includes("After:\\nTicked 1 of 2 steps.\\n\\n- [ ] Bump the version"),
          ticked,
        );

        const reworded = yield* heardAfter(yield* edit(replyId, { text: "Tagging now." }));

        assert.ok(
          reworded.includes('edited their reply on \\"Ready to cut the release?\\"'),
          reworded,
        );
        assert.ok(
          reworded.includes("Before:\\nTagging after lunch.\\n\\nAfter:\\nTagging now."),
          reworded,
        );
        assert.deepEqual(
          yield* edit(answerId, { text: "Mine now." }, other),
          refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
        );

        const [answer] = yield* db
          .select({ answers: inboxMessage.answers })
          .from(inboxMessage)
          .where(eq(inboxMessage.id, answerId));

        assert.deepEqual(answer?.answers?.steps, [1]);
      }),
  );

  it.effect(
    "a Manager's withdraw of its chat ask is its own message, its reason, in the ask's thread",
    () =>
      Effect.gen(function* () {
        const { owner, task, agent } = yield* askedOnManagerChat(fakeAgentSessions());
        const reason = "Went with the current icon.";

        const withdrawn = yield* withdrawAsk(
          { userId: owner, taskId: task.id, agentId: agent.id },
          { key: APP_ICON_ASK.key, reason },
        );

        assert.equal(withdrawn.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(withdrawn));

        const thread = yield* readManagerChatThread(
          yield* memberDb(owner),
          agent.id,
          APP_ICON_ASK.key,
        );

        assert.deepEqual(
          thread.map((message) => ({
            author: message.authorKind,
            name: message.authorName,
            text: message.text,
            inThread: message.threadRoot,
          })),
          [
            {
              author: MANAGER_CHAT_AUTHOR.AGENT,
              name: "Chief of Staff",
              text: APP_ICON_ASK.body,
              inThread: null,
            },
            {
              author: MANAGER_CHAT_AUTHOR.AGENT,
              name: "Chief of Staff",
              text: reason,
              inThread: APP_ICON_ASK.key,
            },
          ],
        );

        const said = thread[1];
        assert.ok(said);
        const db = yield* Database;

        const [note] = yield* db
          .select({ id: inboxMessage.id, itemId: inboxMessage.itemId })
          .from(inboxMessage)
          .where(and(eq(inboxMessage.agentId, agent.id), eq(inboxMessage.chatId, said.id)));

        assert.ok(note?.itemId);

        const asked = (yield* db
          .select({ ask: inboxMessage.ask })
          .from(inboxMessage)
          .where(eq(inboxMessage.itemId, note.itemId))).find((row) => row.ask !== null);

        assert.deepEqual(asked?.ask?.withdrawnNote, { id: note.id, chatId: said.id });
      }),
  );

  it.effect(
    "an item's attachment is served as its bytes under the type the service kept, not to be sniffed, not to be cached, and never to run as a page, to the item's account alone: another account, no bearer, another item, and a name that is no attachment are refused",
    () =>
      Effect.gen(function* () {
        const { owner, other, fetch, ask, post, read } = yield* openInbox();
        yield* post(
          {
            key: "landing",
            title: "Does the landing page read right?",
            body: "![The landing page](shots/landing.png)",
            ask: {
              type: INBOX_ASK.DECIDE,
              options: [{ label: "Approve" }, { label: "Decline" }],
            },
          },
          [
            {
              path: "shots/landing.png",
              name: "landing.png",
              contentType: INBOX_IMAGE_TYPE.PNG,
              bytes: PNG,
            },
          ],
        );
        const item = (yield* read()).items.find((each) => each.key === "landing");
        const file = item?.thread?.[0]?.files?.[0];
        assert.ok(item && file);

        const at = (bearer: string | undefined, id = item.id, attachment = file.attachmentId) =>
          request(INBOX_ATTACHMENT, bearer, { id, attachment, fetchMode: "cors" });

        const served = yield* fetch(at(owner));
        assert.equal(served.status, HOSTED_HTTP_STATUS.OK);
        assert.equal(served.headers.get("content-type"), INBOX_IMAGE_TYPE.PNG);
        assert.equal(served.headers.get("x-content-type-options"), "nosniff");
        assert.equal(served.headers.get("cache-control"), "private, no-store");
        assert.deepEqual(openedPagePolicy(served.headers), SANDBOXED_PAGE);
        assert.deepEqual(new Uint8Array(yield* Effect.promise(() => served.arrayBuffer())), PNG);

        assert.deepEqual(
          yield* ask(at(other)),
          refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
        );
        assert.deepEqual(
          yield* ask(at(undefined)),
          refusal(HOSTED_HTTP_STATUS.UNAUTHORIZED, HOSTED_API_ERROR.INVALID_TOKEN),
        );
        assert.deepEqual(
          yield* ask(at(owner, randomUUID())),
          refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
        );
        assert.deepEqual(
          yield* ask(at(owner, item.id, "landing.png")),
          refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
        );
        assert.deepEqual(
          yield* ask(
            request(INBOX_ATTACHMENT, owner, {
              method: "POST",
              id: item.id,
              attachment: file.attachmentId,
            }),
          ),
          refusal(HOSTED_HTTP_STATUS.METHOD_NOT_ALLOWED, HOSTED_API_ERROR.METHOD_NOT_ALLOWED),
        );
      }),
  );

  it.effect(
    "a member's thread message naming its own id lands under it once however often it is sent, and the id must be its key",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();
        const { post, message, transcript } = yield* openInbox(agentSessions);
        const thread = yield* post(QUESTION);

        assert.ok(Result.isSuccess(thread));
        const id = randomUUID();

        const send = (asked: { readonly text: string; readonly clientKey: string }) =>
          message(thread.success.id, { id, ...asked, attachments: [] });

        const sent = [
          yield* send({ text: "Keep it short.", clientKey: id }),
          yield* send({ text: "Keep it short.", clientKey: id }),
          yield* send({ text: "Keep it short.", clientKey: randomUUID() }),
        ];

        assert.deepEqual(
          sent.map((answered) => answered.status),
          [HOSTED_HTTP_STATUS.OK, HOSTED_HTTP_STATUS.OK, HOSTED_HTTP_STATUS.BAD_REQUEST],
        );

        const heard = (yield* transcript()).lines.filter((line) =>
          line?.includes("Keep it short."),
        );

        assert.equal(heard.length, 1, JSON.stringify(heard));
      }),
  );

  it.effect(
    "a thread message's id held on another thread or by a teammate is refused as taken, and an account outside the workspace finds nothing",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();
        const { owner, other, task, post, message } = yield* openInbox(agentSessions);
        const first = yield* post(QUESTION);
        const second = yield* post({ ...QUESTION, key: "invite-subject" });

        assert.ok(Result.isSuccess(first) && Result.isSuccess(second));
        const id = randomUUID();

        const send = (itemId: string, bearer: string) =>
          message(itemId, { id, text: "Keep it short.", clientKey: id, attachments: [] }, bearer);

        assert.equal((yield* send(first.success.id, owner)).status, HOSTED_HTTP_STATUS.OK);

        const taken = refusal(HOSTED_HTTP_STATUS.CONFLICT, HOSTED_API_ERROR.ID_TAKEN);

        assert.deepEqual(yield* send(second.success.id, owner), taken);
        assert.deepEqual(
          yield* send(first.success.id, other),
          refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
        );
        yield* joinWorkspace(task.workspaceId, other);
        assert.deepEqual(yield* send(first.success.id, other), taken);
      }),
  );
  it.effect(
    "a thread started under an id its starter chose answers the starter's retry with that thread, and refuses a teammate as taken",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();
        const { owner, other, task, agent, ask } = yield* openInbox(agentSessions);
        const id = randomUUID();

        const start = (bearer: string) =>
          ask(
            request(HOSTED_SERVICE_PATH.INBOX, bearer, {
              method: "POST",
              body: { agentId: agent.id, text: "Check the invite copy.", clientKey: id, id },
            }),
          );

        const started = readAnswer(inboxMessagedSchema, HOSTED_HTTP_STATUS.OK, yield* start(owner));
        const again = readAnswer(inboxMessagedSchema, HOSTED_HTTP_STATUS.OK, yield* start(owner));

        assert.deepEqual([started.item.id, again.item.id], [id, id]);
        yield* joinWorkspace(task.workspaceId, other);
        assert.deepEqual(
          yield* start(other),
          refusal(HOSTED_HTTP_STATUS.CONFLICT, HOSTED_API_ERROR.ID_TAKEN),
        );
      }),
  );

  it.effect(
    "a close's words under an id its closer chose answer the closer's retry, and the id held on another thread or by a teammate's close is refused as taken",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();
        const { owner, other, task, post, close } = yield* openInbox(agentSessions);
        const first = yield* post(QUESTION);
        const second = yield* post({ ...QUESTION, key: "invite-subject" });

        assert.ok(Result.isSuccess(first) && Result.isSuccess(second));
        const id = randomUUID();

        const closing = (thread: typeof first.success, bearer: string) =>
          close(
            thread.id,
            { id, clientKey: id, revision: thread.revision, text: "Not needed now." },
            bearer,
          );

        const closed = yield* closing(first.success, owner);
        const again = yield* closing(first.success, owner);

        assert.deepEqual(
          [closed.status, again.status],
          [HOSTED_HTTP_STATUS.OK, HOSTED_HTTP_STATUS.OK],
        );

        const taken = refusal(HOSTED_HTTP_STATUS.CONFLICT, HOSTED_API_ERROR.ID_TAKEN);

        assert.deepEqual(yield* closing(second.success, owner), taken);
        yield* joinWorkspace(task.workspaceId, other);
        assert.deepEqual(yield* closing(first.success, other), taken);
      }),
  );

  it.effect(
    "a resolve undone in its window opens the item again and tells the agent nothing, and one left standing tells the agent once, past undoing",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();
        const { owner, post, read, close, takeBack, run } = yield* openInbox(agentSessions);
        const posted = yield* post(QUESTION);
        assert.ok(Result.isSuccess(posted));
        const { id, revision } = posted.success;
        const before = agentSessions.sent.length;
        const armed: DueCheck[] = [];

        const standing = Effect.map(read(), ({ items }) => {
          const item = items.find((each) => each.id === id);

          return [item?.status, item?.thread?.[0]?.ask?.status];
        });

        const undoneKey = randomUUID();
        assert.equal(
          (yield* close(id, { revision, clientKey: undoneKey })).status,
          HOSTED_HTTP_STATUS.OK,
        );
        assert.equal((yield* standing)[0], INBOX_STATUS.CLOSED);
        const undone = yield* run(dueCloseNotice(id));

        assert.equal((yield* takeBack(id, undoneKey)).outcome, INBOX_TAKE_BACK.TAKEN);
        assert.ok(undone);
        assert.deepEqual(yield* standing, [INBOX_STATUS.OPEN, INBOX_ASK_STATUS.OPEN]);
        assert.deepEqual(
          yield* run(closeNotices.handle(undone.id, undone.dueAt)),
          DUE_CHECK_SETTLED,
        );
        assert.equal(agentSessions.sent.length, before, "an undone resolve told the agent");

        const keptKey = randomUUID();
        yield* TestClock.adjust(Duration.seconds(1));
        yield* run(
          closeAsMember(
            storeWriter({ tools: CODER_TOOL_SET }),
            yield* memberDb(owner),
            id,
            { revision, clientKey: keptKey },
            true,
          ).pipe(
            Effect.provideService(DueCheckListener, {
              heard: (check) => Effect.sync(() => void armed.push(check)),
            }),
          ),
        );
        assert.equal(agentSessions.sent.length, before, "a resolve told the agent at once");
        const kept = yield* run(dueCloseNotice(id));
        assert.ok(kept);
        assert.deepEqual(
          armed.filter(({ kind }) => kind === DUE_CHECK_KIND.INBOX_CLOSE_NOTICE),
          [{ kind: DUE_CHECK_KIND.INBOX_CLOSE_NOTICE, ...kept }],
        );
        assert.deepEqual(yield* run(closeNotices.handle(kept.id, kept.dueAt)), DUE_CHECK_ACTED);
        assert.deepEqual(yield* run(closeNotices.handle(kept.id, kept.dueAt)), DUE_CHECK_SETTLED);
        assert.equal(agentSessions.sent.length, before + 1);
        assert.equal((yield* takeBack(id, keptKey)).outcome, INBOX_TAKE_BACK.TOLD);
        assert.equal((yield* standing)[0], INBOX_STATUS.CLOSED);
      }),
  );

  it.effect("a delivered close stays closed when its retry cannot reach the agent", () =>
    Effect.gen(function* () {
      const { owner, task, agent, post, read, close } = yield* openInbox();
      const posted = yield* post(QUESTION);
      assert.ok(Result.isSuccess(posted));
      const { id, revision } = posted.success;
      const sent = { revision, clientKey: randomUUID(), text: "Not needed now." };

      const delivered = yield* close(id, sent);
      yield* agentPaidBy(agent.id, AGENT_PAYER.API_KEY, null);
      yield* removeProviderKey(
        yield* memberDb(owner),
        task.workspaceId,
        PROVIDER_KEY_PROVIDER.ANTHROPIC,
        PROVIDER_KEY_KIND.API_KEY,
      );
      const retried = yield* close(id, sent);

      assert.equal(delivered.status, HOSTED_HTTP_STATUS.OK);
      assert.equal(retried.status, HOSTED_HTTP_STATUS.CONFLICT);
      const standing = (yield* read()).items.find((item) => item.id === id);
      assert.equal(standing?.status, INBOX_STATUS.CLOSED);
    }),
  );

  const managerOpened = Effect.gen(function* () {
    const inbox = yield* openInbox();
    const db = yield* Database;
    yield* madeManagerInPlace(inbox.agent.id);
    const manager = Option.getOrThrow(yield* readAgent(inbox.owner, inbox.agent.id));

    const settings = (input: WireBoundaryInput, offered = OFFERED_EVERY_ACCOUNT) =>
      inbox.run(
        runSettings(managerCall(manager), unparsedWire(input), () =>
          assert.fail("the sandbox was opened"),
        ).pipe(Effect.provide(offered)),
      );

    const settingNow = (key: string) =>
      Effect.map(
        settings({ action: "get", key }),
        (answered) => readSetting(answered).setting.value,
      );

    return { ...inbox, db, manager, settings, settingNow };
  });

  it.effect("a just-do setting the Manager sets is changed at once and answered done", () =>
    Effect.gen(function* () {
      const { settings, settingNow } = yield* managerOpened;
      const set = yield* settings({ action: "set", key: "soundWhen", value: SOUND_WHEN.ALWAYS });

      assert.deepEqual(readSetup(set).setup, {
        kind: SETUP_RESULT.DONE,
        key: "soundWhen",
        title: "Sounds",
        change: { from: SOUND_WHEN.BACKGROUND, to: SOUND_WHEN.ALWAYS },
      });
      assert.equal(yield* settingNow("soundWhen"), SOUND_WHEN.ALWAYS);
    }),
  );

  it.effect.each([
    {
      outcome: "their Change applies it",
      key: "agentPermissionMode",
      to: AGENT_PERMISSION_MODE.AUTO,
      taken: false,
    },
    {
      outcome: "their Change sets the default effort new agents start on",
      key: SETTINGS_SEARCH_ROW.AGENT_EFFORT,
      to: "low",
      taken: false,
    },
    {
      outcome:
        "a Change whose write fails reopens the card, and the Manager never hears it changed",
      key: SETTINGS_SEARCH_ROW.WORKSPACE_SLUG,
      to: `taken-${randomUUID().slice(0, 8)}`,
      taken: true,
    },
  ])("an ask-tier setting waits on the member's Change in the card it posts: $outcome", (row) =>
    Effect.gen(function* () {
      const { owner, manager, db, message, transcript, settings, settingNow } =
        yield* managerOpened;

      const before = yield* settingNow(row.key);
      const set = yield* settings({ action: "set", key: row.key, value: row.to });
      assert.equal(set.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(set));
      assert.equal(yield* settingNow(row.key), before);

      if (row.taken) {
        const other = yield* openWorkspace(owner);
        yield* db
          .update(organization)
          .set({ slug: String(row.to) })
          .where(eq(organization.id, other));
      }

      const items = yield* db
        .select({ id: inboxItem.id })
        .from(inboxItem)
        .where(eq(inboxItem.agentId, manager.id));

      const itemId = items[0]?.id ?? assert.fail("no card was posted");
      const askId = Option.getOrThrow(yield* readOpenAsk(yield* memberDb(owner), itemId)).id;

      const pressed = yield* message(itemId, {
        text: "",
        clientKey: randomUUID(),
        answers: { ask: askId, reply: INBOX_REPLY.APPROVED },
      });

      const heard = (yield* transcript()).lines.some((line) => line?.includes(" (was ") === true);

      assert.deepEqual(
        {
          pressed: pressed.status === HOSTED_HTTP_STATUS.OK,
          value: yield* settingNow(row.key),
          open: Option.isSome(yield* readOpenAsk(yield* memberDb(owner), itemId)),
          heard,
        },
        row.taken
          ? { pressed: false, value: before, open: true, heard: false }
          : { pressed: true, value: row.to, open: false, heard: true },
      );
    }),
  );

  it.effect(
    "a turn with several causes still posts a setting's card, which names none to pick",
    () =>
      Effect.gen(function* () {
        const { owner, manager, db, settings } = yield* managerOpened;

        const turnId = yield* openRunningTurn(
          { userId: owner, conversationId: manager.conversationId },
          [],
        );

        yield* takeChatLine(manager, { member: owner, chatId: "a1a1a1a1", turnId });
        yield* takeChatLine(manager, { member: owner, chatId: "b2b2b2b2", turnId });

        const set = yield* settings({
          action: "set",
          key: "agentPermissionMode",
          value: AGENT_PERMISSION_MODE.AUTO,
        });

        const cards = yield* db
          .select({ id: inboxItem.id })
          .from(inboxItem)
          .where(eq(inboxItem.agentId, manager.id));

        expect(set.status, JSON.stringify(set)).toBe(ACTION_RESULT_STATUS.ACCEPTED);
        expect(cards.length).toBe(1);
      }),
  );

  it.effect("machine commands read each of the member's own machines at its mode now", () =>
    Effect.gen(function* () {
      const { owner, other, task, settings } = yield* managerOpened;
      yield* joinWorkspace(task.workspaceId, other);
      const id = randomUUID();
      yield* registerDevice(owner, { id, name: "Laptop", ...DEVICE_LAYOUT });
      yield* registerDevice(other, { id: randomUUID(), name: "Theirs", ...DEVICE_LAYOUT });

      for (const commandMode of [MACHINE_COMMAND_MODE.ASK, MACHINE_COMMAND_MODE.ALWAYS]) {
        yield* saveCommandDeviceSettings(yield* memberDb(owner), id, {
          commandMode,
          alwaysAllowedApps: [],
        });

        expect(
          yield* settings({ action: "get", key: SETTINGS_SEARCH_ROW.MACHINE_COMMANDS }),
        ).toMatchObject({ setting: { machines: [{ id, name: "Laptop", commandMode }] } });
      }
    }),
  );

  it.effect(
    "Machine commands changes on one Mac, by its owner's Change alone, and another account neither reads nor changes it",
    () =>
      Effect.gen(function* () {
        const { owner, other, task, manager, db, message, settings, run, ask } =
          yield* managerOpened;

        const key = SETTINGS_SEARCH_ROW.MACHINE_COMMANDS;
        const { ASK, ALWAYS, NEVER } = MACHINE_COMMAND_MODE;
        yield* joinWorkspace(task.workspaceId, other);

        const machineOf = (userId: string, name: string, model?: string) =>
          Effect.gen(function* () {
            const id = randomUUID();
            yield* registerDevice(userId, { id, name, ...DEVICE_LAYOUT });
            yield* db
              .update(device)
              .set({ model: model ?? null })
              .where(eq(device.id, id));
            yield* saveCommandDeviceSettings(yield* memberDb(userId), id, {
              commandMode: ASK,
              alwaysAllowedApps: [],
            });

            return id;
          });

        const set = (machine?: string, value: string = ALWAYS) =>
          settings(
            machine === undefined
              ? { action: "set", key, value }
              : { action: "set", key, value, machine },
          );

        const without = yield* set();
        const studio = yield* machineOf(owner, "Studio");
        const theirs = yield* machineOf(other, "Theirs");
        const already = yield* set(undefined, ASK);
        const laptop = yield* machineOf(owner, "Laptop");
        const unnamed = yield* set();
        const reached = yield* set(theirs);
        const untaken = yield* set(studio, "sometimes");

        for (const refused of [without, unnamed, reached, untaken]) {
          assert.equal(refused.status, ACTION_RESULT_STATUS.REJECTED, JSON.stringify(refused));
        }

        assert.ok(
          JSON.stringify(already).includes("Terminal commands on Studio is Ask every time"),
        );
        assert.ok(JSON.stringify(unnamed).includes(laptop));
        assert.ok(!JSON.stringify([unnamed, reached]).includes("Theirs"));

        const modes = Effect.map(commandMachinesOf([owner, other]), (machines) =>
          Object.fromEntries(machines.map((each) => [each.name, each.commandMode])),
        );

        const openAsks = Effect.gen(function* () {
          const items = yield* db
            .select({ id: inboxItem.id })
            .from(inboxItem)
            .where(eq(inboxItem.agentId, manager.id));

          const asks = yield* Effect.forEach(items, ({ id }) =>
            Effect.map(
              Effect.flatMap(memberDb(owner), (own) => readOpenAsk(own, id)),
              (found) =>
                Option.toArray(found).flatMap(({ id: askId, ask }) =>
                  ask.type === INBOX_ASK.SETUP ? [{ itemId: id, askId, ask }] : [],
                ),
            ),
          );

          return asks.flat();
        });

        yield* set("studio");
        yield* set(laptop);
        const posted = yield* openAsks;
        const card = posted.find(({ ask }) => ask.subject === studio) ?? assert.fail("no card");

        assert.equal(posted.length, 2);
        assert.equal(card.ask.title, "Terminal commands on Studio");
        assert.deepEqual(card.ask.change, { from: ASK, to: ALWAYS });
        assert.deepEqual(yield* modes, { Studio: ASK, Laptop: ASK, Theirs: ASK });

        const press = (bearer: string) =>
          message(
            card.itemId,
            {
              text: "",
              clientKey: randomUUID(),
              answers: { ask: card.askId, reply: INBOX_REPLY.APPROVED },
            },
            bearer,
          );

        const pressedByOther = yield* press(other);
        assert.notEqual(pressedByOther.status, HOSTED_HTTP_STATUS.OK);
        assert.deepEqual(yield* modes, { Studio: ASK, Laptop: ASK, Theirs: ASK });

        const confirmedByOther = yield* Effect.result(
          run(
            Effect.flatten(
              confirmedSetupWrite(other, manager.id, card.ask, {
                ask: card.askId,
                reply: INBOX_REPLY.APPROVED,
              }),
            ),
          ),
        );

        assert.ok(Result.isFailure(confirmedByOther));
        assert.equal(confirmedByOther.failure.error, HOSTED_API_ERROR.NOT_FOUND);
        assert.deepEqual(yield* modes, { Studio: ASK, Laptop: ASK, Theirs: ASK });

        yield* set(studio, ALWAYS);
        yield* set(studio, NEVER);
        assert.equal((yield* press(owner)).status, HOSTED_HTTP_STATUS.OK);
        assert.deepEqual(yield* modes, { Studio: ALWAYS, Laptop: ASK, Theirs: ASK });
        assert.deepEqual(
          new Set((yield* openAsks).map(({ ask }) => `${ask.subject} ${ask.change?.to}`)),
          new Set([`${laptop} ${ALWAYS}`, `${studio} ${NEVER}`]),
          "the applied mode's cards settle; the other Mac's and the other mode's still wait",
        );

        const changed = yield* ask(
          request(HOSTED_SERVICE_PATH.MACHINE_CHANGE, owner, {
            method: "POST",
            body: { id: laptop, commandMode: ALWAYS },
          }),
        );

        assert.equal(changed.status, HOSTED_HTTP_STATUS.OK);
        assert.deepEqual(
          (yield* openAsks).map(({ ask: open }) => open.subject),
          [studio],
          "a change in Settings settles that Mac's card alone",
        );

        const synced = yield* ask(
          request(HOSTED_SERVICE_PATH.MACHINE_COMMAND_DEVICE_SETTINGS, owner, {
            method: "POST",
            body: { deviceId: studio, settings: { commandMode: NEVER, alwaysAllowedApps: [] } },
          }),
        );

        assert.equal(synced.status, HOSTED_HTTP_STATUS.OK, "the Mac syncs a mode picked on it");
        assert.deepEqual(yield* openAsks, []);

        const twin = yield* machineOf(owner, "Laptop", "MacBook Air");
        assert.equal((yield* set("laptop")).status, ACTION_RESULT_STATUS.REJECTED);
        yield* set("Laptop · MacBook Air");
        assert.equal(
          (yield* openAsks).find(({ ask }) => ask.subject === twin)?.ask.title,
          "Terminal commands on Laptop · MacBook Air",
          "Macs of one name are told apart by model",
        );
      }),
  );

  it.effect("a hand-off card names the Settings place it opens and the Manager's workspace", () =>
    Effect.gen(function* () {
      const { owner, manager, db, settings } = yield* managerOpened;

      yield* settings({ action: "set", key: SETTINGS_SEARCH_ROW.ENVIRONMENT_VARIABLES });

      const items = yield* db
        .select({ id: inboxItem.id })
        .from(inboxItem)
        .where(eq(inboxItem.agentId, manager.id));

      const itemId = items[0]?.id ?? assert.fail("no card was posted");
      const { ask } = Option.getOrThrow(yield* readOpenAsk(yield* memberDb(owner), itemId));

      assert.deepEqual(ask.type === INBOX_ASK.SETUP ? ask.destination : undefined, {
        page: "environment",
        anchor: "environment-variables",
        workspaceId: manager.organizationId,
      });
    }),
  );

  it.effect("a skill the Manager removes stays until the member presses Remove on its card", () =>
    Effect.gen(function* () {
      const { owner, manager, db, message, run, transcript } = yield* managerOpened;

      const installed = yield* installSkill(yield* memberDb(owner), {
        owner: { scope: INSTALLED_SKILL_SCOPE.PERSONAL },
        name: "release-notes",
        description: "Does release notes.",
        userInvocable: true,
        source: { type: INSTALLED_SKILL_SOURCE.TEXT },
        files: [
          {
            path: "SKILL.md",
            bytes: new TextEncoder().encode("---\nname: release-notes\n---\n# Notes\n"),
          },
        ],
      });

      const id = Option.getOrThrow(installed).id;

      const skills = (input: WireBoundaryInput) =>
        run(
          runSkills(managerCall(manager), unparsedWire(input), () =>
            assert.fail("the sandbox was opened"),
          ),
        );

      const listedNames = Effect.map(skills({ action: "list" }), (answered) =>
        JSON.stringify(answered).includes(id),
      );

      const asked = yield* skills({ action: "remove", id });
      assert.equal(asked.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(asked));
      const before = yield* listedNames;

      const items = yield* db
        .select({ id: inboxItem.id })
        .from(inboxItem)
        .where(eq(inboxItem.agentId, manager.id));

      const itemId = items[0]?.id ?? assert.fail("no card was posted");
      const askId = Option.getOrThrow(yield* readOpenAsk(yield* memberDb(owner), itemId)).id;
      yield* queueAgentMessage(owner, manager.id, { id: randomUUID(), text: "Then tidy up." });
      yield* pauseAgentQueue(manager.id, QUEUE_PAUSE.STOPPED);
      const pausedBefore = (yield* agentQueueNow(manager.id)).paused?.because;

      yield* message(itemId, {
        text: "",
        clientKey: randomUUID(),
        answers: { ask: askId, reply: INBOX_REPLY.APPROVED },
      });

      const heard = (yield* transcript()).lines;

      assert.deepEqual(
        {
          listed: [before, yield* listedNames],
          heard: heard.some((line) => line?.includes(" removed release-notes.") === true),
          rawKey: heard.some((line) => line?.includes(SKILL_SETUP_KEY.REMOVE) === true),
          paused: [pausedBefore, (yield* agentQueueNow(manager.id)).paused?.because],
        },
        {
          listed: [true, false],
          heard: true,
          rawKey: false,
          paused: [QUEUE_PAUSE.STOPPED, undefined],
        },
      );
    }),
  );

  it.effect(
    "saving an automation on Slack channels is refused until the workspace connects Slack, and saving or resuming one joins the bot to a public one and says which need an invite",
    () =>
      Effect.gen(function* () {
        const { owner, manager, run } = yield* managerOpened;
        const joined: (string | undefined)[] = [];

        const slack: SlackWebApi = (method, args) => {
          if (method === "conversations.join") {
            joined.push(args.channel);

            return Effect.succeed({ ok: true });
          }

          return method === "conversations.list"
            ? Effect.succeed({
                ok: true,
                channels: [
                  { id: "C0001", name: "release", is_member: true },
                  { id: "C0002", name: "feedback", is_member: false },
                  { id: "G0001", name: "founders", is_member: true, is_private: true },
                ],
              })
            : Effect.fail(new SlackBotFailure({ method }));
        };

        const save = run(
          runSaveOrProposeAutomation(
            { ...managerCall(manager), clientKey: randomUUID() },
            unparsedWire({
              name: "Feedback triage",
              prompt: "Triage the post.",
              trigger: {
                kind: AUTOMATION_TRIGGER.INTEGRATION,
                provider: "slack",
                event: "message-posted",
                filters: { channel: ["#release", "#Feedback", "founders", "elsewhere"] },
              },
              repositories: [],
              model: AGENT_DEFAULT_CHOICE.model,
              effort: AGENT_DEFAULT_CHOICE.effort,
              scope: AUTOMATION_SCOPE.PERSONAL,
              archiveSuccessful: false,
              runsOn: { machine: AGENT_MACHINE.VERCEL },
            }),
            () => assert.fail("the sandbox was opened"),
          ).pipe(Effect.provideService(SlackBot, slackBotOver(slack))),
        );

        expect(yield* save).toEqual({
          status: ACTION_RESULT_STATUS.REJECTED,
          reason: AUTOMATION_TOOL_REFUSAL.SLACK_TRIGGER_NOT_CONNECTED,
        });

        yield* linkSlackInstallation({
          organizationId: manager.organizationId,
          teamId: "T0001",
          teamName: "Team",
          teamUrl: "https://team.slack.com/",
          userId: owner,
        });

        const saved = yield* save;

        expect(saved).toMatchObject({
          status: ACTION_RESULT_STATUS.ACCEPTED,
          slackChannels: [
            { channel: "#release", status: "joined" },
            { channel: "#Feedback", status: "joined" },
            { channel: "founders", status: "needs-invite" },
            { channel: "elsewhere", status: "needs-invite" },
          ],
        });
        expect(joined).toEqual(["C0002"]);

        yield* run(
          runSaveOrProposeAutomation(
            { ...managerCall(manager), clientKey: randomUUID() },
            unparsedWire({ automationId: readMade(saved).automation.id, enabled: true }),
            () => assert.fail("the sandbox was opened"),
          ).pipe(Effect.provideService(SlackBot, slackBotOver(slack))),
        );
        expect(joined).toEqual(["C0002", "C0002"]);
      }),
  );

  it.effect(
    "an automation the Manager proposes is made only when the member presses Create on its card, as its card's one line named it, one creation would refuse posts no card, and a proposed Manager's card stays a title alone",
    () =>
      Effect.gen(function* () {
        const { owner, manager, db, message, run } = yield* managerOpened;

        const triage = {
          name: "Morning triage",
          prompt: "Triage the issues opened overnight.",
          trigger: {
            kind: AUTOMATION_TRIGGER.SCHEDULE,
            cron: SCHEDULE_PRESET.WEEKDAYS,
            timezone: "UTC",
          },
          repositories: [],
          model: AGENT_DEFAULT_CHOICE.model,
          effort: AGENT_DEFAULT_CHOICE.effort,
          scope: AUTOMATION_SCOPE.PERSONAL,
          archiveSuccessful: false,
          runsOn: { machine: AGENT_MACHINE.VERCEL },
        };

        const propose = (input: WireBoundaryInput) =>
          run(
            runSaveOrProposeAutomation(
              { ...managerCall(manager), clientKey: randomUUID() },
              unparsedWire(input),
              () => assert.fail("the sandbox was opened"),
            ),
          );

        const refused = [
          yield* propose({
            ...triage,
            trigger: {
              kind: AUTOMATION_TRIGGER.GITHUB,
              event: GITHUB_TRIGGER_EVENT.ISSUE_OPENED,
              senders: ["people"],
            },
            propose: true,
          }),
          yield* propose({ ...triage, propose: "true" }),
        ];

        const cardsBefore = yield* db
          .select({ id: inboxItem.id })
          .from(inboxItem)
          .where(eq(inboxItem.agentId, manager.id));

        assert.deepEqual(
          {
            refused: refused.map((answer) => answer.status),
            cards: cardsBefore.length,
            made: (yield* listAutomations(yield* memberDb(owner))).length,
          },
          {
            refused: [ACTION_RESULT_STATUS.REJECTED, ACTION_RESULT_STATUS.REJECTED],
            cards: 0,
            made: 0,
          },
        );

        const proposed = yield* propose({ ...triage, propose: true });

        assert.equal(proposed.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(proposed));

        const items = yield* db
          .select({ id: inboxItem.id })
          .from(inboxItem)
          .where(eq(inboxItem.agentId, manager.id));

        const itemId = items[0]?.id ?? assert.fail("no card was posted");
        const open = Option.getOrThrow(yield* readOpenAsk(yield* memberDb(owner), itemId));
        assert.ok(open.ask.type === INBOX_ASK.SETUP && open.ask.subject !== undefined);
        const subject = open.ask.subject;
        const before = Option.isSome(yield* readAutomation(yield* memberDb(owner), subject));

        const pressed = yield* message(itemId, {
          text: "",
          clientKey: randomUUID(),
          answers: { ask: open.id, reply: INBOX_REPLY.APPROVED },
        });

        assert.deepEqual(
          {
            key: open.ask.key,
            title: open.ask.title,
            detail: open.ask.detail,
            facts: open.ask.facts,
            before,
            pressed: pressed.status,
            made: Option.map(
              yield* readAutomation(yield* memberDb(owner), subject),
              (one) => one.name,
            ),
          },
          {
            key: PROPOSAL_SETUP_KEY.AUTOMATION,
            title: "New automation: Morning triage",
            detail: "Weekdays at 9:00 AM",
            facts: undefined,
            before: false,
            pressed: HOSTED_HTTP_STATUS.OK,
            made: Option.some("Morning triage"),
          },
        );

        const studio = randomUUID();
        yield* registerDevice(owner, { id: studio, name: "Studio", ...DEVICE_LAYOUT });

        const proposedOn = (deviceId: string) =>
          run(
            runCreateOrProposeManager(
              { ...managerCall(manager), clientKey: randomUUID() },
              unparsedWire({
                name: "Release desk",
                personalName: "Ada",
                instructions: "Own the desktop and iOS releases.",
                model: AGENT_DEFAULT_CHOICE.model,
                effort: AGENT_DEFAULT_CHOICE.effort,
                runsOn: { machine: AGENT_MACHINE.DEVICE, deviceId },
                propose: true,
              }),
              () => assert.fail("the sandbox was opened"),
            ),
          );

        assert.equal(
          (yield* proposedOn(randomUUID())).reason,
          CREATE_MANAGER_REFUSAL.NOT_OWN_DEVICE,
        );

        const managerProposed = yield* proposedOn(studio);

        assert.equal(
          managerProposed.status,
          ACTION_RESULT_STATUS.ACCEPTED,
          JSON.stringify(managerProposed),
        );

        const cards = yield* db
          .select({ id: inboxItem.id })
          .from(inboxItem)
          .where(eq(inboxItem.agentId, manager.id));

        const managerCard = cards.find((card) => card.id !== itemId) ?? assert.fail("no card");

        const asked = Option.getOrThrow(
          yield* readOpenAsk(yield* memberDb(owner), managerCard.id),
        ).ask;

        assert.ok(asked.type === INBOX_ASK.SETUP);

        const proposal = setupProposalOf(asked);
        assert.ok(proposal?.kind === SETUP_PROPOSAL_KIND.MANAGER);

        assert.deepEqual(
          [asked.key, asked.title, asked.detail, proposal.request.personalName],
          [PROPOSAL_SETUP_KEY.MANAGER, "New Manager: Release desk", undefined, "Ada"],
        );
        assert.deepEqual(proposal.request.runsOn, {
          machine: AGENT_MACHINE.DEVICE,
          deviceId: studio,
        });
      }),
  );

  it.effect(
    "a private Manager a Chief of Staff proposes says who it is for, and stays private to them when the member creates it, but not when they make it public",
    () =>
      Effect.gen(function* () {
        const { owner, other, manager, db, ask, message, run } = yield* managerOpened;
        yield* joinWorkspace(manager.organizationId, other);

        yield* madeChiefOfStaffInPlace(manager.id);
        const chief = Option.getOrThrow(yield* readAgent(owner, manager.id));

        const choice = { model: AGENT_DEFAULT_CHOICE.model, effort: AGENT_DEFAULT_CHOICE.effort };

        const proposed = (name: string) =>
          Effect.gen(function* () {
            const answered = yield* run(
              runCreateOrProposeManager(
                { ...managerCall(chief), clientKey: randomUUID() },
                unparsedWire({ name, ...choice, sharedWith: [other], propose: true }),
                () => assert.fail("the sandbox was opened"),
              ),
            );

            assert.equal(answered.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(answered));

            const cards = yield* db
              .select({ id: inboxItem.id })
              .from(inboxItem)
              .where(
                and(eq(inboxItem.agentId, manager.id), eq(inboxItem.title, `New Manager: ${name}`)),
              );

            const itemId = cards[0]?.id ?? assert.fail("no card was posted");
            const open = Option.getOrThrow(yield* readOpenAsk(yield* memberDb(owner), itemId));
            assert.ok(open.ask.type === INBOX_ASK.SETUP && open.ask.subject !== undefined);

            return { itemId, askId: open.id, subject: open.ask.subject, asked: open.ask };
          });

        const membersOf = (agentId: string) =>
          Effect.map(listManagerMembers(agentId), (members) =>
            members.map(({ userId }) => userId).sort(),
          );

        const both = [owner, other].sort();
        const pressed = yield* proposed("Fundraise");
        const names = yield* readAccountNames([other]);
        assert.equal(pressed.asked.detail, `Only you and ${names.get(other)}`);

        const approved = yield* message(pressed.itemId, {
          text: "",
          clientKey: randomUUID(),
          answers: { ask: pressed.askId, reply: INBOX_REPLY.APPROVED },
        });

        assert.equal(approved.status, HOSTED_HTTP_STATUS.OK, JSON.stringify(approved.body));
        assert.deepEqual(yield* membersOf(pressed.subject), both);

        const createdFrom = (name: string, subject: string) => {
          const creating = request(HOSTED_SERVICE_PATH.MANAGERS, owner, {
            method: "POST",
            body: {
              ...choice,
              name,
              runsOn: { machine: AGENT_MACHINE.VERCEL },
              idempotencyKey: randomUUID(),
              workspaceId: manager.organizationId,
              proposal: subject,
            },
          });

          const headers = new Headers(creating.headers);
          headers.set(CLIENT_HEADER.CLIENT, `${CLIENT_PLATFORM.DESKTOP}/0.24.0`);
          headers.set(CLIENT_HEADER.API_VERSION, String(HOSTED_API_VERSION));

          return ask(new Request(creating, { headers }));
        };

        const edited = (name: string) =>
          Effect.gen(function* () {
            const { subject } = yield* proposed(name);
            const made = yield* createdFrom(name, subject);
            const { agent } = readAnswer(agentAnswerSchema, HOSTED_HTTP_STATUS.CREATED, made);

            return yield* membersOf(agent.id);
          });

        assert.deepEqual(yield* edited("Hiring"), []);
      }),
  );

  it.effect(
    "the setup tool's remove member posts a card, and only the owner's press removes them",
    () =>
      Effect.gen(function* () {
        const { owner, other, manager, db, message, transcript, run } = yield* managerOpened;
        yield* joinWorkspace(manager.organizationId, other);

        const memberNow = Effect.map(
          db
            .select({ id: member.id })
            .from(member)
            .where(
              and(eq(member.userId, other), eq(member.organizationId, manager.organizationId)),
            ),
          (rows) => rows.length === 1,
        );

        const posted = yield* run(
          runWorkspaceSetup(
            managerCall(manager),
            unparsedWire({ action: "remove", subject: "members", id: other }),
            () => assert.fail("the sandbox was opened"),
          ),
        );

        assert.equal(posted.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(posted));
        const before = yield* memberNow;

        const items = yield* db
          .select({ id: inboxItem.id })
          .from(inboxItem)
          .where(eq(inboxItem.agentId, manager.id));

        const itemId = items[0]?.id ?? assert.fail("no card was posted");
        const askId = Option.getOrThrow(yield* readOpenAsk(yield* memberDb(owner), itemId)).id;

        const pressed = yield* message(itemId, {
          text: "",
          clientKey: randomUUID(),
          answers: { ask: askId, reply: INBOX_REPLY.APPROVED },
        });

        assert.deepEqual(
          {
            before,
            pressed: pressed.status,
            after: yield* memberNow,
            heard: (yield* transcript()).lines.some((line) => line?.includes(" removed ")),
          },
          { before: true, pressed: HOSTED_HTTP_STATUS.OK, after: false, heard: true },
        );
      }),
  );

  it.effect(
    "a setup card a member asks for is built from their own account and applies to it, and an admin-only one goes to an admin",
    () =>
      Effect.gen(function* () {
        const { owner, other, manager, db, message, run, settings } = yield* managerOpened;
        const { organizationId } = manager;
        yield* joinWorkspace(organizationId, other);

        const turnId = yield* openRunningTurn(
          { userId: owner, conversationId: manager.conversationId },
          [],
        );

        const newest = new Date((yield* Clock.currentTimeMillis) + 1_000);
        yield* db
          .update(turns)
          .set({ queuedAt: newest, startedAt: newest })
          .where(eq(turns.id, turnId));
        yield* takeChatLine(manager, { member: other, chatId: "a1a1a1a1", turnId });

        const unopened = () => assert.fail("the sandbox was opened");

        const skills = (input: WireBoundaryInput) =>
          run(
            runSkills(managerCall(manager), unparsedWire(input), unopened).pipe(
              Effect.provide(githubReaching([], undefined, {}, SKILL_REPOSITORY).layer),
            ),
          );

        const setup = (input: WireBoundaryInput) =>
          run(runWorkspaceSetup(managerCall(manager), unparsedWire(input), unopened));

        const openTo = (key: string) =>
          Effect.gen(function* () {
            const theirs = yield* readOpenSetupAsks(other, key, organizationId);
            const owners = yield* readOpenSetupAsks(owner, key, organizationId);

            return { asker: theirs.length, owner: owners.length };
          });

        const accepted = (answer: { readonly status?: WireValue }) =>
          assert.equal(answer.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(answer));

        const key = "agentPermissionMode";
        accepted(yield* settings({ action: "set", key, value: AGENT_PERMISSION_MODE.AUTO }));
        expect(yield* openTo(key)).toEqual({ asker: 1, owner: 0 });

        const [card] = yield* readOpenSetupAsks(other, key, organizationId);
        assert.ok(card !== undefined);

        const pressed = yield* message(
          card.itemId,
          {
            text: "",
            clientKey: randomUUID(),
            answers: { ask: card.askId, reply: INBOX_REPLY.APPROVED },
          },
          other,
        );

        assert.equal(pressed.status, HOSTED_HTTP_STATUS.OK, JSON.stringify(pressed.body));

        const modeOf = (userId: string) =>
          Effect.map(
            Effect.flatMap(memberDb(userId), (own) =>
              run(readOwnPreferences(accountProcedureSeams(), own, organizationId)),
            ),
            ({ agentPermissionMode }) => agentPermissionMode,
          );

        expect(yield* modeOf(other)).toBe(AGENT_PERMISSION_MODE.AUTO);
        expect(yield* modeOf(owner)).not.toBe(AGENT_PERMISSION_MODE.AUTO);

        const source = `https://github.com/${SKILL_SOURCE}/tree/main/skills/notes`;
        accepted(yield* skills({ action: "install", source }));
        expect(yield* openTo(SKILL_SETUP_KEY.INSTALL_PERSONAL)).toEqual({ asker: 1, owner: 0 });

        const forAll = yield* skills({
          action: "install",
          source,
          scope: INSTALLED_SKILL_SCOPE.WORKSPACE,
        });

        accepted(forAll);
        expect(forAll).toMatchObject({ to: expect.stringContaining(owner) });

        const skillOf = (
          name: string,
          scope: typeof INSTALLED_SKILL_SCOPE.PERSONAL | "workspace",
        ) =>
          Effect.gen(function* () {
            const installed = yield* installSkill(yield* memberDb(owner), {
              owner:
                scope === INSTALLED_SKILL_SCOPE.PERSONAL ? { scope } : { scope, organizationId },
              name,
              description: "Does it.",
              userInvocable: true,
              source: { type: INSTALLED_SKILL_SOURCE.TEXT },
              files: [{ path: "SKILL.md", bytes: new TextEncoder().encode(`# ${name}\n`) }],
            });

            return Option.getOrThrow(installed).id;
          });

        const owners = yield* skillOf("owners-own", INSTALLED_SKILL_SCOPE.PERSONAL);
        const refused = yield* skills({ action: "remove", id: owners });
        assert.equal(refused.status, ACTION_RESULT_STATUS.REJECTED, JSON.stringify(refused));

        const shared = yield* skillOf("team-style", INSTALLED_SKILL_SCOPE.WORKSPACE);
        accepted(yield* skills({ action: "remove", id: shared }));

        accepted(yield* setup({ action: "add", subject: "environment" }));
        accepted(
          yield* setup({
            action: "change",
            subject: "members",
            id: other,
            role: WORKSPACE_ROLE.ADMIN,
          }),
        );
        accepted(yield* setup({ action: "remove", subject: "members", id: other }));
        accepted(
          yield* settings({
            action: "set",
            key: SETTINGS_SEARCH_ROW.WORKSPACE_RENAME,
            value: "Renamed",
          }),
        );

        for (const adminOnly of [
          SKILL_SETUP_KEY.INSTALL_WORKSPACE,
          SKILL_SETUP_KEY.REMOVE,
          SETTINGS_SEARCH_ROW.ENVIRONMENT_VARIABLES,
          WORKSPACE_SETUP_KEY.MEMBER_ROLE,
          WORKSPACE_SETUP_KEY.MEMBER_REMOVE,
          SETTINGS_SEARCH_ROW.WORKSPACE_RENAME,
        ]) {
          expect(yield* openTo(adminOnly), adminOnly).toEqual({ asker: 0, owner: 1 });
        }

        yield* db.delete(account).where(eq(account.userId, other));

        for (const scope of Object.values(INSTALLED_SKILL_SCOPE)) {
          expect(
            yield* skills({ action: "install", source, scope }),
            "a source only the owner reads makes no card for the member who asked",
          ).toMatchObject({ reason: expect.stringContaining("the source could not be read") });
        }

        expect(yield* openTo(SKILL_SETUP_KEY.INSTALL_PERSONAL)).toEqual({ asker: 1, owner: 0 });
        expect(yield* openTo(SKILL_SETUP_KEY.INSTALL_WORKSPACE)).toEqual({ asker: 0, owner: 1 });

        yield* db
          .update(member)
          .set({ role: WORKSPACE_ROLE.ADMIN })
          .where(and(eq(member.userId, other), eq(member.organizationId, organizationId)));

        accepted(yield* setup({ action: "add", subject: "environment" }));
        expect(yield* openTo(SETTINGS_SEARCH_ROW.ENVIRONMENT_VARIABLES)).toEqual({
          asker: 1,
          owner: 1,
        });

        yield* db
          .update(member)
          .set({ role: WORKSPACE_ROLE.MEMBER })
          .where(and(eq(member.userId, owner), eq(member.organizationId, organizationId)));

        const unasked = yield* setup({
          action: "add",
          subject: "environment",
          fromMessage: "none",
        });

        accepted(unasked);
        expect(unasked).toMatchObject({ to: expect.stringContaining(other) });
      }),
  );

  it.effect("the setup tool answers the integration tools the member's own MCP already read", () =>
    Effect.gen(function* () {
      const { owner, manager, run } = yield* managerOpened;
      const account = { organizationId: manager.organizationId, userId: owner };
      const state = randomUUID();
      yield* beginIntegrationSignIn(account, firstIntegrationAccount(owner, LINEAR), state);
      yield* completeIntegrationSignIn(account, LINEAR, state);

      const read = yield* run(
        listIntegrationToolsAsMember(account, LINEAR, LINEAR).pipe(
          Effect.provide([
            LINEAR_AND_NOTION_CONNECT,
            linearServer(linearTokenOf(owner), { calls: [], bearers: [] }),
          ]),
        ),
      );

      const listed = yield* run(
        runWorkspaceSetup(
          managerCall(manager),
          unparsedWire({ action: "list", subject: "integration-tools", id: LINEAR }),
          () => assert.fail("the sandbox was opened"),
        ).pipe(Effect.provide([LINEAR_AND_NOTION_CONNECT, noNetwork])),
      );

      expect(read).toHaveProperty("tools.0.name");
      expect(listed).toMatchObject(read);
    }),
  );

  it.effect("the setup tool's server list never hands the model a server's address", () =>
    Effect.gen(function* () {
      const { owner, manager, run } = yield* managerOpened;

      yield* addCustomMcpServer(
        { organizationId: manager.organizationId, userId: owner },
        {
          id: randomUUID(),
          name: "Docs",
          url: "https://mcp.example.com/sse?key=held-in-the-address",
          auth: CUSTOM_MCP_AUTH.NONE,
          status: CUSTOM_MCP_STATUS.CONNECTED,
          sealed: undefined,
          tools: [],
          at: new Date(0),
        },
      );

      const listed = JSON.stringify(
        yield* run(
          runWorkspaceSetup(
            managerCall(manager),
            unparsedWire({ action: "list", subject: "mcp-servers" }),
            () => assert.fail("the sandbox was opened"),
          ),
        ),
      );

      assert.deepEqual(
        [listed.includes("Docs"), listed.includes("mcp.example.com")],
        [true, false],
      );
    }),
  );

  it.effect(
    "an integration not offered to the member's account is left out of list, and its set posts no Connect card",
    () =>
      Effect.gen(function* () {
        const { manager, db, settings } = yield* managerOpened;
        const listed = readListed(yield* settings({ action: "list" }, OFFERED_ELSEWHERE));
        const set = yield* settings({ action: "set", key: "gmail" }, OFFERED_ELSEWHERE);

        const cards = yield* db
          .select({ id: inboxItem.id })
          .from(inboxItem)
          .where(eq(inboxItem.agentId, manager.id));

        assert.deepEqual(
          {
            listed: listed.settings.some((setting) => setting.key === "gmail"),
            set: readSetup(set).setup.kind,
            cards: cards.length,
          },
          { listed: false, set: SETUP_RESULT.CANT, cards: 0 },
        );
      }),
  );

  it.effect(
    "a Connect card's reason that names its integration replaces the generic line, and one that does not is refused",
    () =>
      Effect.gen(function* () {
        const { manager, db, settings } = yield* managerOpened;
        const reason = "Connect Gmail and I'll watch your inbox for the invite replies.";
        const unnamed = yield* settings({ action: "set", key: "gmail", reason: "  " });
        assert.equal(unnamed.status, ACTION_RESULT_STATUS.REJECTED, JSON.stringify(unnamed));
        const set = yield* settings({ action: "set", key: "gmail", reason });
        assert.equal(set.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(set));

        const posted = yield* db
          .select({ text: inboxMessage.text, ask: inboxMessage.ask })
          .from(inboxMessage)
          .innerJoin(inboxItem, eq(inboxItem.id, inboxMessage.itemId))
          .where(eq(inboxItem.agentId, manager.id));

        assert.deepEqual(
          posted.map(({ text, ask }) => ({ text, ask: { ...ask, destination: undefined } })),
          [
            {
              text: reason,
              ask: {
                type: INBOX_ASK.SETUP,
                card: SETUP_CARD.CONNECT,
                key: "gmail",
                title: "Connect Gmail",
                status: INBOX_ASK_STATUS.OPEN,
                destination: undefined,
              },
            },
          ],
        );
      }),
  );

  it.effect(
    "a second Connect card for an integration whose card the same Manager still has open posts nothing, while another integration's, or one only another agent's card asks for, still posts",
    () =>
      Effect.gen(function* () {
        const { owner, task, ask, manager, db, settings } = yield* managerOpened;
        yield* settings({ action: "set", key: "linear" });
        const again = yield* settings({ action: "set", key: "linear" });
        yield* settings({ action: "set", key: "sentry" });
        const other = (yield* startedAgent(owner, task.id, ask)).agent;

        yield* db
          .update(inboxItem)
          .set({ agentId: other.id })
          .where(eq(inboxItem.agentId, manager.id));

        yield* settings({ action: "set", key: "linear" });

        const posted = yield* db
          .select({ agentId: inboxItem.agentId, ask: inboxMessage.ask })
          .from(inboxMessage)
          .innerJoin(inboxItem, eq(inboxItem.id, inboxMessage.itemId));

        const keysOf = (agentId: string) =>
          posted
            .filter((row) => row.agentId === agentId)
            .map(({ ask }) => (ask !== null && "key" in ask ? ask.key : null))
            .toSorted();

        expect({
          again: again.status,
          other: keysOf(other.id),
          manager: keysOf(manager.id),
        }).toEqual({
          again: ACTION_RESULT_STATUS.ACCEPTED,
          other: ["linear", "sentry"],
          manager: ["linear"],
        });
      }),
  );

  it.effect("a never-tier setting, or one above the member's role, is answered can't-here", () =>
    Effect.gen(function* () {
      const { owner, manager, db, settings } = yield* managerOpened;
      const never = yield* settings({ action: "set", key: SETTINGS_SEARCH_ROW.DELETE_ACCOUNT });

      yield* db
        .update(member)
        .set({ role: WORKSPACE_ROLE.MEMBER })
        .where(and(eq(member.userId, owner), eq(member.organizationId, manager.organizationId)));

      const above = yield* settings({
        action: "set",
        key: SETTINGS_SEARCH_ROW.WORKSPACE_RENAME,
        value: "Renamed",
      });

      assert.deepEqual(
        [readSetup(never).setup.kind, readSetup(above).setup.kind],
        [SETUP_RESULT.CANT, SETUP_RESULT.CANT],
      );
    }),
  );

  it.effect(
    "plan usage answers a Manager and a coding agent the member's own plans, refreshed where it can be, and nothing of their credentials",
    () =>
      Effect.gen(function* () {
        const inbox = yield* openInbox();
        const { owner } = inbox;
        const agent = Option.getOrThrow(yield* readAgent(owner, inbox.agent.id));
        const workspaceId = agent.organizationId;
        const db = yield* Database;
        const other = yield* openGithubUser();
        yield* joinWorkspace(workspaceId, other);
        const ring = Result.getOrThrow(parseKeyRing(AGENT_KEY_RING));
        const now = yield* Clock.currentTimeMillis;
        const resetsAt = now + Duration.toMillis(Duration.hours(2));
        const heardAt = new Date(now - Duration.toMillis(Duration.hours(1)));

        const savePlan = (userId: string, label: string, forAgents = true) =>
          Effect.gen(function* () {
            const provider = PROVIDER_KEY_PROVIDER.ANTHROPIC;
            const kind = PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN;
            const key = Redacted.make(`sk-ant-oat01-${label}-secret`);
            yield* saveProviderKey({
              userId,
              workspaceId,
              provider,
              kind,
              sealed: sealProviderKey(ring, { userId, provider, kind }, key),
              hint: `hint-of-${label}`,
              fastAccess: null,
              now: heardAt,
              placement: { add: true, label },
            });
            yield* db
              .update(accountProviderKey)
              .set({
                accountEmail: `${label}@plans.test`,
                forAgents,
                usageWindows: [{ usedPercent: 40, windowMins: 300, resetsAt }],
                usageHeardAt: heardAt,
                stopAtPercent: 80,
                resetCredits: { count: 2, credits: [{ id: `credit-of-${label}` }] },
              })
              .where(
                and(eq(accountProviderKey.userId, userId), eq(accountProviderKey.label, label)),
              );
          });

        yield* savePlan(owner, "answered");
        yield* savePlan(owner, "unreachable");
        yield* savePlan(owner, "withheld", false);
        yield* savePlan(other, "theirs");

        const network = recordingHttpClient((request) =>
          request.authorization?.includes("-unreachable-") === false
            ? new Response("{}", {
                status: HTTP_STATUS.OK,
                headers: {
                  "anthropic-ratelimit-unified-5h-utilization": "0.5",
                  "anthropic-ratelimit-unified-5h-reset": String(resetsAt / 1000),
                },
              })
            : new Response("", { status: HTTP_STATUS.SERVER_ERROR }),
        );

        const settings = (caller: Agent, input: WireBoundaryInput) =>
          inbox.run(
            runSettings(managerCall(caller), unparsedWire(input), () =>
              assert.fail("the sandbox was opened"),
            ).pipe(Effect.provide([OFFERED_EVERY_ACCOUNT, network.layer])),
          );

        const key = SETTINGS_SEARCH_ROW.PLAN_USAGE;
        const row = { key, label: "Plan usage", page: "Agents", tier: SETTING_TIER.NEVER };
        const got = yield* settings(agent, { action: "get", key });
        const { value } = readPlans(got).setting;

        const plan = (label: string, usedPercent: number, usageHeardAt: number) => ({
          provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
          kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
          label,
          accountEmail: `${label}@plans.test`,
          status: PROVIDER_KEY_STATUS.VERIFIED,
          forAgents: true,
          stopAtPercent: 80,
          usageWindows: [
            { usedPercent, windowMins: 300, resetsAt: new Date(resetsAt).toISOString() },
          ],
          usageHeardAt: new Date(usageHeardAt).toISOString(),
          resetCredits: 2,
        });

        expect(
          value.filter((each) => each.kind === PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN),
        ).toStrictEqual([
          plan("answered", 50, now),
          { ...plan("unreachable", 40, heardAt.getTime()), status: PROVIDER_KEY_STATUS.UNVERIFIED },
          {
            ...plan("withheld", 40, heardAt.getTime()),
            status: PROVIDER_KEY_STATUS.UNVERIFIED,
            forAgents: false,
          },
        ]);

        const said = JSON.stringify(got);

        const rows = yield* db
          .select()
          .from(accountProviderKey)
          .where(eq(accountProviderKey.organizationId, workspaceId));

        const secrets = rows.flatMap((each) => [each.sealedKey, each.sealedDataKey, each.hint]);
        expect(secrets.filter((secret) => said.includes(secret))).toEqual([]);
        expect(said).not.toMatch(/sealed|keyVersion|hint|secret|credit-of-|theirs/u);

        assert.deepEqual(yield* settings(agent, { action: "list" }), {
          status: ACTION_RESULT_STATUS.ACCEPTED,
          settings: [row],
        });

        const refused = yield* settings(agent, { action: "get", key: "soundWhen" });
        assert.equal(refused.status, ACTION_RESULT_STATUS.REJECTED);
        const unset = yield* settings(agent, { action: "set", key: "soundWhen", value: "always" });
        assert.equal(unset.status, ACTION_RESULT_STATUS.REJECTED);

        yield* madeManagerInPlace(agent.id);
        const manager = Option.getOrThrow(yield* readAgent(owner, agent.id));
        assert.deepEqual(
          readPlans(yield* settings(manager, { action: "get", key })).setting.value,
          value,
        );
        expect(yield* settings(manager, { action: "list" })).toMatchObject({
          settings: expect.arrayContaining([row, expect.objectContaining({ key: "soundWhen" })]),
        });

        const seenIn = (caller: Agent, askers: readonly TestLineSender[]) =>
          Effect.gen(function* () {
            yield* db
              .update(turns)
              .set({ status: TURN_STATUS.SETTLED, startedAt: new Date(0), queuedAt: new Date(0) })
              .where(eq(turns.conversationId, caller.conversationId));
            yield* openRunningTurn(
              { userId: caller.userId, conversationId: caller.conversationId },
              askers,
            );
            const answered = yield* settings(caller, { action: "get", key });

            return answered.status === ACTION_RESULT_STATUS.ACCEPTED
              ? readPlans(answered).setting.value.flatMap((each) => each.label ?? [])
              : answered.status;
          });

        const theirs = { member: other };
        const own = { member: owner };

        for (const caller of [agent, manager]) {
          expect({
            teammate: yield* seenIn(caller, [theirs]),
            owner: yield* seenIn(caller, [own, own]),
            joined: yield* seenIn(caller, [own, theirs]),
            slackGuest: yield* seenIn(caller, [{ slack: "Hunter" }]),
            nobody: yield* seenIn(caller, []),
          }).toEqual({
            teammate: ["theirs"],
            owner: ["answered", "unreachable", "withheld"],
            joined: ACTION_RESULT_STATUS.REJECTED,
            slackGuest: ACTION_RESULT_STATUS.REJECTED,
            nobody: ["answered", "unreachable", "withheld"],
          });
        }

        const seenWithNextQueued = (asker: readonly TestLineSender[]) =>
          Effect.gen(function* () {
            yield* seenIn(manager, asker);

            const next = yield* openRunningTurn(
              { userId: manager.userId, conversationId: manager.conversationId },
              [theirs],
            );

            yield* db
              .update(turns)
              .set({ status: TURN_STATUS.QUEUED, startedAt: null })
              .where(eq(turns.id, next));

            return (yield* settings(manager, { action: "get", key })).status;
          });

        expect([
          yield* seenWithNextQueued([own]),
          yield* seenWithNextQueued([]),
          yield* seenWithNextQueued([theirs]),
        ]).toEqual([
          ACTION_RESULT_STATUS.REJECTED,
          ACTION_RESULT_STATUS.REJECTED,
          ACTION_RESULT_STATUS.ACCEPTED,
        ]);

        yield* takeChatLine(manager, { member: other, chatId: "a1a1a1a1", turnId: null });

        const asked = yield* recordOrigin({
          source: { kind: ORIGIN_KIND.MEMBER_MESSAGE, managerId: manager.id, chatId: "a1a1a1a1" },
          requesterUserId: other,
        });

        yield* linkOrigins({ kind: ORIGIN_SUBJECT.AGENT, agentId: agent.id }, [
          { originId: asked, how: ORIGIN_LINK_HOW.INHERITED },
        ]);
        expect(yield* seenIn(agent, [{ agent: manager.id }])).toEqual(["theirs"]);

        for (const caller of [agent, manager]) {
          const set = yield* settings(caller, { action: "set", key, value: true });
          assert.equal(set.status, ACTION_RESULT_STATUS.REJECTED);
          assert.equal(readSetup(set).setup.kind, SETUP_RESULT.CANT);
          expect(set).toMatchObject({ reason: expect.stringContaining("Settings › Agents") });
        }
      }),
  );

  it.effect(
    "loosening workingStyle posts a confirm card, while tightening applies at once with Done",
    () =>
      Effect.gen(function* () {
        const { owner, manager, db, message, settings, settingNow } = yield* managerOpened;

        assert.equal(yield* settingNow("workingStyle"), WORKING_STYLE.CHECK_WITH_ME);

        const loosen = yield* settings({
          action: "set",
          key: "workingStyle",
          value: WORKING_STYLE.AUTONOMOUS,
        });

        assert.equal(loosen.status, ACTION_RESULT_STATUS.ACCEPTED);
        assert.equal(yield* settingNow("workingStyle"), WORKING_STYLE.CHECK_WITH_ME);

        const items = yield* db
          .select({ id: inboxItem.id })
          .from(inboxItem)
          .where(eq(inboxItem.agentId, manager.id));

        const itemId = items[0]?.id ?? assert.fail("no confirm card was posted");
        const askId = Option.getOrThrow(yield* readOpenAsk(yield* memberDb(owner), itemId)).id;

        const approved = yield* message(itemId, {
          text: "",
          clientKey: randomUUID(),
          answers: { ask: askId, reply: INBOX_REPLY.APPROVED },
        });

        assert.equal(approved.status, HOSTED_HTTP_STATUS.OK);
        assert.equal(yield* settingNow("workingStyle"), WORKING_STYLE.AUTONOMOUS);

        const tighten = yield* settings({
          action: "set",
          key: "workingStyle",
          value: WORKING_STYLE.BALANCED,
        });

        assert.deepEqual(readSetup(tighten).setup, {
          kind: SETUP_RESULT.DONE,
          key: "workingStyle",
          title: "Working style",
          change: { from: WORKING_STYLE.AUTONOMOUS, to: WORKING_STYLE.BALANCED },
        });
        assert.equal(yield* settingNow("workingStyle"), WORKING_STYLE.BALANCED);

        const tightenMore = yield* settings({
          action: "set",
          key: "workingStyle",
          value: WORKING_STYLE.CHECK_WITH_ME,
        });

        assert.deepEqual(readSetup(tightenMore).setup, {
          kind: SETUP_RESULT.DONE,
          key: "workingStyle",
          title: "Working style",
          change: { from: WORKING_STYLE.BALANCED, to: WORKING_STYLE.CHECK_WITH_ME },
        });
        assert.equal(yield* settingNow("workingStyle"), WORKING_STYLE.CHECK_WITH_ME);
      }),
  );
});
