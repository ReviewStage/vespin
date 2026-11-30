/**
 * agents-app-messages.test.ts -- messaging a coding agent through the hosted router: what a message reaches, queues, refuses, and writes to the transcript, over a fake harness.
 */

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database, type DatabaseServices } from "@repo/database/core/query";
import { settleRunnerLostTurns } from "@repo/database/models/abandoned-turns";
import { listAgentFollowers } from "@repo/database/models/agent-follower-store";
import {
  latestTurnsOfReached,
  pinAgent,
  readAgent,
  takeAgentMentionedServers,
  updateAgentBranch,
} from "@repo/database/models/agent-store";
import { MENTIONED_HEADING } from "@repo/database/models/attached-file-parts";
import { createAutomation } from "@repo/database/models/automation-store";
import { readConversationPicture } from "@repo/database/models/conversation-pictures";
import {
  readManagerChatMessage,
  readManagerChatPage,
  writeManagerChatMessage,
} from "@repo/database/models/manager-chat-messages";
import { readManagerChatReactions } from "@repo/database/models/manager-chat-reactions";
import { sentLineStands } from "@repo/database/models/message-reads";
import { listTaskFollowers } from "@repo/database/models/task-follower-store";
import { writePage } from "@repo/database/models/task-pages";
import { createTask, readTask } from "@repo/database/models/task-store";
import { readThreadMarks } from "@repo/database/models/thread-reads";
import { agentPin, agentRead } from "@repo/database/schemas";
import { agentTable } from "@repo/database/schemas/agent";
import { attachment } from "@repo/database/schemas/attachment";
import { user } from "@repo/database/schemas/auth";
import { githubInstallation } from "@repo/database/schemas/github-installation";
import { inboxItem } from "@repo/database/schemas/inbox";
import { managerChatMessage } from "@repo/database/schemas/manager-chat-message";
import { conversations } from "@repo/database/schemas/storage";
import { task as taskTable } from "@repo/database/schemas/task";
import { CONVERSATION_RUNTIME, MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import {
  getTestDB,
  joinWorkspace,
  openedPullRequest,
  openWorkspace,
  startTask,
} from "@repo/database/testing";
import { THREAD_KIND } from "@repo/database/thread-read-vocabulary";
import { HOSTED_API_ERROR } from "@repo/features";
import {
  AGENT_ARCHIVER,
  AGENT_ATTACHMENT_TYPE,
  AGENT_BOUNDS,
  AGENT_KIND,
  AGENT_MACHINE,
  AGENT_SENDER,
  AGENT_STATUS,
  agentAnswerSchema,
  agentChatSendAnswerSchema,
  agentListAnswerSchema,
  agentMessageAnswerSchema,
  agentMessagesAnswerSchema,
  agentNewestAnswerSchema,
  agentPageAnswerSchema,
  agentThreadRemindAnswerSchema,
  CHECK_SUMMARY,
  PULL_REQUEST_STATE,
} from "@repo/features/agent-wire";
import {
  AUTOMATION_ACTION,
  AUTOMATION_DEFAULT_GUARDS,
  AUTOMATION_FIRING,
  AUTOMATION_SCOPE,
  AUTOMATION_TRIGGER,
  type AutomationFiring,
  GITHUB_TRIGGER_EVENT,
} from "@repo/features/automation-wire";
import { keptPictureIdOf } from "@repo/features/conversation-picture-wire";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { INBOX_ASK, INBOX_CURSOR_START, inboxAnswerSchema } from "@repo/features/inbox-wire";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import {
  MANAGER_CHAT_AUTHOR,
  MANAGER_CHAT_REACTION,
  type ManagerChatAuthor,
  managerChatEditAnswerSchema,
  managerChatReactAnswerSchema,
} from "@repo/features/manager-chat-live";
import { MENTION_KIND, mentionMarkdown } from "@repo/features/mention-link";
import { PAGE_SHOWER, taskPageOwner } from "@repo/features/page-wire";
import { READ_MARK } from "@repo/features/read-mark";
import {
  heldTaskListAnswerSchema,
  TASK_STATUS,
  taskDeleteAnswerSchema,
} from "@repo/features/task-wire";
import { commentLineOf, commentLineWords } from "@repo/features/transcript-lines";
import { TURN_DEADLINE } from "@repo/features/turn-deadline";
import { TURN_FAILURE } from "@repo/features/turn-run";
import { RUN_ON_MAC_OFF, workspaceToolsAnswerSchema } from "@repo/features/workspace-tools-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { TURN_ORIGIN } from "@repo/wire";
import { sentLineId } from "@repo/wire/host-ids";
import { noNetwork } from "@repo/wire/testing";
import { eq } from "drizzle-orm";
import { Clock, Duration, Effect, Layer, Option, Queue, Result } from "effect";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { AssistantMessageBuilder, isRecord, MESSAGE_ROLE, RUN_EVENT, sessionKey } from "../core.js";
import { SERVER_EVENT } from "../events/server-events.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { postInboxThread } from "../inbox/inbox-store.js";
import {
  AGENT,
  AGENT_CHAT_MESSAGES,
  AGENT_INBOX,
  AGENT_MESSAGES,
  AGENT_NEWEST,
  AGENT_PICTURE,
  AGENT_STOP,
  AGENT_WORKSPACE_TOOLS,
  agentStartedOn,
  chatMessagePath,
  chatReactionPath,
  chatThreadRemindPath,
  countedWith,
  fakeAgentSessions,
  messageAs,
  messagedAgent,
  openTask,
  RELAY_FULL_NAME,
  readAnswer,
  receiptOf,
  refusal,
  request,
  SIZED_PNG,
  SMALL_WINDOW,
  SNAPSHOT,
  SOL,
  sessionCookieOf,
  startAs,
  startedAgentOf,
  TASK,
  TASK_AGENTS,
  TASKS,
  text,
  transcriptRow,
  userTexts,
} from "../testing/agents-app-support.js";
import { openGithubUser } from "../testing/github-app-fake.js";
import { harnessFor } from "../testing/native-harness-fake.js";
import { scriptedSessionSandboxes } from "../testing/session-sandboxes-fake.js";
import { receivedMessage } from "./attached-files.js";
import { reconcileAgent } from "./coder-host/reconcile.js";
import { SESSION_SEND_OUTCOME, SESSION_TURN } from "./sessions/agent-sessions.js";

/** What every case runs over: the store, and sandboxes kept in memory. */
const SUITE = Layer.merge(getTestDB(), memorySandbox().layer);

/** What a Manager is handed ahead of Ada's chat message, its starter's as much as a teammate's: the label naming her by her link, then the chat's header. */
const adaHeading = (workspaceId: string, userId: string, id: string) =>
  text(
    `[sender: [@Ada Lovelace](https://vespin.dev/workspace-${workspaceId}/person/${userId}), a teammate]\nAda Lovelace, message ${id}:`,
  );

it.layer(SUITE)("messaging a coding agent", (it) => {
  it.effect(
    "over a browser's session cookie a message reaches the agent as one over the bearer does, its harness acting for the agent's starter",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();

        const { owner, agent, ask, sessionId } = yield* messagedAgent(agentSessions, {
          running: false,
        });

        const message = (text: string) => ({ text, clientKey: randomUUID() });

        const overCookie = yield* ask(
          request(AGENT_MESSAGES, undefined, {
            method: "POST",
            id: agent.id,
            cookie: sessionCookieOf(owner),
            body: message("Use the new table."),
          }),
        );

        const overBearer = yield* ask(messageAs(owner, agent.id, message("And drop the old one.")));

        assert.equal(
          overCookie.status,
          HOSTED_HTTP_STATUS.ACCEPTED,
          JSON.stringify(overCookie.body),
        );
        assert.equal(
          overBearer.status,
          HOSTED_HTTP_STATUS.ACCEPTED,
          JSON.stringify(overBearer.body),
        );
        assert.deepEqual(
          agentSessions.sent.map((each) => [
            each.authorization,
            each.sessionId,
            each.message.message,
          ]),
          [
            [harnessFor(owner), sessionId, "Use the new table."],
            [harnessFor(owner), sessionId, "And drop the old one."],
          ],
        );

        const counted = {
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
          machine: AGENT_MACHINE.VERCEL,
          agent_kind: AGENT_KIND.CODER,
          turn_running: false,
          queued: false,
        };

        assert.deepEqual(countedWith(owner, SERVER_EVENT.MESSAGE_SEND), [counted, counted]);
      }),
  );

  it.effect(
    "notes on a page reach the agent as the message's words and stand in its transcript as a comment line of the member's own words",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();
        const { owner, agent, ask } = yield* messagedAgent(agentSessions, { running: false });
        const text = 'Notes on elements I picked in your browser:\n\n1. "Make this primary"';
        const words = '> button "Place order"\n\nMake this primary';

        const sent = yield* ask(
          messageAs(owner, agent.id, {
            text,
            clientKey: randomUUID(),
            comment: { title: "Checkout", words },
          }),
        );

        assert.equal(sent.status, HOSTED_HTTP_STATUS.ACCEPTED, JSON.stringify(sent.body));
        assert.deepEqual(
          agentSessions.sent.map((each) => each.message.message),
          [text],
        );

        const page = readAnswer(
          agentMessagesAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* ask(request(AGENT_MESSAGES, owner, { id: agent.id })),
        );

        const line = page.messages
          .filter((message) => message.role === MESSAGE_ROLE.USER)
          .map(commentLineOf)
          .at(-1);

        assert.deepEqual(
          {
            title: line?.page_title,
            words: line === undefined ? undefined : commentLineWords(line),
          },
          { title: "Checkout", words },
        );
      }),
  );

  it.effect(
    "an image sent to an agent is kept once beside its conversation and handed to the harness with a line naming its id, which reads back as the image and by which the retired runtime's receipt takes the line; a repeat under its key hands the harness nothing, and the same image in a later message is named by the same row",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();

        const { owner, agent, ask, target, writer, turnId, blobs } = yield* messagedAgent(
          agentSessions,
          { running: true },
        );

        const shot = {
          name: "flow.png",
          mediaType: AGENT_ATTACHMENT_TYPE.PNG,
          data: Buffer.from(SIZED_PNG).toString("base64"),
        };

        const body = { text: "Match this.", attachments: [shot], clientKey: randomUUID() };

        const kept = Database.use((db) =>
          db
            .select({ id: attachment.id })
            .from(attachment)
            .where(eq(attachment.conversationId, target.conversationId)),
        );

        const sent = yield* ask(messageAs(owner, agent.id, body));
        assert.equal(sent.status, HOSTED_HTTP_STATUS.ACCEPTED, JSON.stringify(sent.body));
        const [row, ...more] = yield* kept;
        assert.ok(row !== undefined && more.length === 0, "one picture is kept");
        const handed = receiptOf(agentSessions.sent.at(-1)?.message.message);
        assert.deepEqual(
          handed.map((part) => (part.type === "text" ? part.text : part.filename)),
          ["Match this.", "flow.png", `Image flow.png is attachment ${row.id}`],
        );

        const picture = Option.getOrThrow(
          yield* readConversationPicture(target.conversationId, row.id),
        );

        assert.equal(picture.contentType, AGENT_ATTACHMENT_TYPE.PNG);
        assert.deepEqual(new Uint8Array(blobs.bytesOf(picture.body)), SIZED_PNG);

        // The retired runtime's receipt of the message, its image staged by name with no bytes, takes the line it was sent as.
        const taken = yield* writer.takeAwaitingLine(target, {
          text: receivedMessage({ message: "", parts: handed }).text,
          turnId,
        });

        assert.ok(Result.isSuccess(taken));
        assert.equal(taken.success.length, 1, "the receipt takes the one line awaiting it");

        const sends = agentSessions.sent.length;
        assert.equal(
          (yield* ask(messageAs(owner, agent.id, body))).status,
          HOSTED_HTTP_STATUS.ACCEPTED,
        );
        assert.equal(
          agentSessions.sent.length,
          sends,
          "a repeat reaches the harness no second time",
        );
        assert.deepEqual(
          countedWith(owner, SERVER_EVENT.MESSAGE_SEND),
          [
            {
              runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
              machine: AGENT_MACHINE.VERCEL,
              agent_kind: AGENT_KIND.CODER,
              turn_running: true,
              queued: false,
            },
          ],
          "a repeat is counted no second time",
        );
        yield* ask(
          messageAs(owner, agent.id, { ...body, text: "Again.", clientKey: randomUUID() }),
        );
        assert.deepEqual(receiptOf(agentSessions.sent.at(-1)?.message.message).at(-1), {
          type: "text",
          text: `Image flow.png is attachment ${row.id}`,
        });
        assert.deepEqual(yield* kept, [row]);
      }),
  );

  it.effect(
    "an image sent to an agent is kept on its row by the picture's id with no bytes, which the transcript read answers and the agent's picture route serves, a PDF beside it keeps its bytes, and the retired runtime's receipt still takes the line",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();

        const { owner, agent, ask, fetch, target, writer, turnId } = yield* messagedAgent(
          agentSessions,
          {
            running: true,
          },
        );

        const data = Buffer.from(SIZED_PNG).toString("base64");
        const pdf = Buffer.from("%PDF-1.4").toString("base64");

        const sent = yield* ask(
          messageAs(owner, agent.id, {
            text: "Match this.",
            attachments: [
              { name: "flow.png", mediaType: AGENT_ATTACHMENT_TYPE.PNG, data },
              { name: "spec.pdf", mediaType: AGENT_ATTACHMENT_TYPE.PDF, data: pdf },
            ],
            clientKey: randomUUID(),
          }),
        );

        assert.equal(sent.status, HOSTED_HTTP_STATUS.ACCEPTED, JSON.stringify(sent.body));

        const page = readAnswer(
          agentMessagesAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* ask(request(AGENT_MESSAGES, owner, { id: agent.id })),
        );

        const files = page.messages.flatMap((message) =>
          message.parts.filter((part) => isRecord(part) && part.type === "file"),
        );

        const [image, spec, ...more] = files;
        assert.ok(isRecord(image) && isRecord(spec) && more.length === 0, JSON.stringify(files));
        assert.equal(image.url, "", "the row carries no bytes of the image");
        assert.doesNotMatch(JSON.stringify(page.messages), /data:image\//u);
        assert.equal(spec.url, `data:${AGENT_ATTACHMENT_TYPE.PDF};base64,${pdf}`);
        const pictureId = keptPictureIdOf(image.providerMetadata);
        assert.ok(pictureId !== undefined, "the row names the kept picture");

        const served = yield* fetch(
          request(AGENT_PICTURE, owner, { id: agent.id, picture: pictureId, fetchMode: "cors" }),
        );

        assert.equal(served.status, HOSTED_HTTP_STATUS.OK);
        assert.deepEqual(
          new Uint8Array(yield* Effect.promise(() => served.arrayBuffer())),
          SIZED_PNG,
        );

        const taken = yield* writer.takeAwaitingLine(target, {
          text: receivedMessage({
            message: "",
            parts: receiptOf(agentSessions.sent.at(-1)?.message.message),
          }).text,
          turnId,
        });

        assert.ok(Result.isSuccess(taken));
        assert.equal(taken.success.length, 1, "the receipt takes the line its row names by id");
      }),
  );

  it.effect(
    "over a browser's session cookie a Stop, an Archive, and the task's archive each cancel the turn under way through its harness acting for the cookie's account, the Archive keeping the reason it gives",
    () =>
      Effect.gen(function* () {
        const stopped = yield* messagedAgent(fakeAgentSessions(), { running: true });
        const archived = yield* messagedAgent(fakeAgentSessions(), { running: true });
        const withTask = yield* messagedAgent(fakeAgentSessions(), { running: true });

        const stop = yield* stopped.ask(
          request(AGENT_STOP, undefined, {
            method: "POST",
            id: stopped.agent.id,
            cookie: sessionCookieOf(stopped.owner),
          }),
        );

        const archive = yield* archived.ask(
          request(AGENT, undefined, {
            method: "PATCH",
            id: archived.agent.id,
            cookie: sessionCookieOf(archived.owner),
            body: { archived: true, reason: "Superseded by the stacked change." },
          }),
        );

        const taskArchive = yield* withTask.ask(
          request(TASK(withTask.task.id), undefined, {
            method: "PATCH",
            cookie: sessionCookieOf(withTask.owner),
            body: { archived: true },
          }),
        );

        assert.deepEqual(
          [stop.status, archive.status, taskArchive.status],
          [HOSTED_HTTP_STATUS.OK, HOSTED_HTTP_STATUS.OK, HOSTED_HTTP_STATUS.OK],
        );

        for (const { agentSessions, owner, sessionId } of [stopped, archived, withTask]) {
          assert.deepEqual(agentSessions.canceled, [[sessionId, "turn_0"]]);
          assert.deepEqual(agentSessions.canceledAs, [harnessFor(owner)]);
        }

        const archivedRow = Option.getOrThrow(yield* readAgent(archived.owner, archived.agent.id));
        assert.notEqual(archivedRow.archivedAt, null);
        assert.equal(archivedRow.archivedBy?.reason, "Superseded by the stacked change.");
        assert.deepEqual(countedWith(stopped.owner, SERVER_EVENT.AGENT_STOP), [
          { agent_kind: AGENT_KIND.CODER },
        ]);
        assert.deepEqual(countedWith(archived.owner, SERVER_EVENT.AGENT_ARCHIVE), [
          { agent_kind: AGENT_KIND.CODER },
        ]);
        assert.deepEqual(
          countedWith(archived.owner, SERVER_EVENT.AGENT_STOP),
          [],
          "an archive's stop is no Stop",
        );
      }),
  );

  it.effect(
    "a task's archive, as an older build asks it, archives none of its agents, so it stops no sandbox: an unarchived agent's resumes as it did",
    () =>
      Effect.gen(function* () {
        const sandboxes = yield* scriptedSessionSandboxes();

        const { owner, task, ask } = yield* messagedAgent(
          fakeAgentSessions(),
          { running: false },
          sandboxes.layer,
        );

        const archived = yield* ask(
          request(TASK(task.id), owner, { method: "PATCH", body: { archived: true } }),
        );

        assert.equal(archived.status, HOSTED_HTTP_STATUS.OK);
        assert.deepEqual(yield* Queue.poll(sandboxes.deletes), Option.none());
      }),
  );

  it.effect(
    "a task's delete retires its agent's session with no transaction open, so no lock waits on the harness",
    () =>
      Effect.gen(function* () {
        const services = yield* Effect.context<DatabaseServices>();

        // Two statements in a row share a transaction's id where one stands open around them.
        const alone = Effect.flatMap(SqlClient.SqlClient, (sql) =>
          Effect.gen(function* () {
            const xid = sql<{ readonly xid: string }>`select txid_current()::text as xid`;
            const [first] = yield* xid;
            const [second] = yield* xid;

            return first !== undefined && second !== undefined && first.xid !== second.xid;
          }),
        ).pipe(Effect.provide(services), Effect.orDie);

        const agentSessions = fakeAgentSessions({ resetSees: alone });

        const { owner, task, ask, sessionId } = yield* messagedAgent(agentSessions, {
          running: true,
        });

        const deleted = yield* ask(request(TASK(task.id), owner, { method: "DELETE" }));

        assert.equal(
          readAnswer(taskDeleteAnswerSchema, HOSTED_HTTP_STATUS.OK, deleted).deleted,
          true,
        );
        assert.deepEqual(agentSessions.reset, [sessionId]);
        assert.deepEqual(agentSessions.resetSaw, [true]);
        assert.ok(Option.isNone(yield* readTask(owner, task.id)));
      }),
  );

  it.effect(
    "a task's delete stops its running agents at once, the harness answering no cancel until both have asked",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions({ cancelsTogether: 2 });
        const first = yield* messagedAgent(agentSessions, { running: true });
        const second = yield* agentStartedOn(first, agentSessions, { running: true });

        const deleted = yield* first.ask(
          request(TASK(first.task.id), first.owner, { method: "DELETE" }),
        );

        assert.equal(
          readAnswer(taskDeleteAnswerSchema, HOSTED_HTTP_STATUS.OK, deleted).deleted,
          true,
        );
        assert.deepEqual(
          agentSessions.canceled.toSorted(([one], [other]) => one.localeCompare(other)),
          [
            [first.sessionId, "turn_0"],
            [second.sessionId, "turn_0"],
          ].toSorted(([one], [other]) => (one ?? "").localeCompare(other ?? "")),
        );
      }),
  );

  it.effect(
    "a teammate's session cookie messages the owner's agent through its harness acting for the owner, and stops it and deletes its task through the harness acting for the teammate and never for the owner the rows name",
    () =>
      Effect.gen(function* () {
        // An idle agent of the owner's, which the teammate messages.
        const messaged = yield* messagedAgent(fakeAgentSessions(), { running: false });
        yield* joinWorkspace(messaged.task.workspaceId, messaged.other);
        // A running agent of the owner's, which the teammate stops, and then deletes its task.
        const stopped = yield* messagedAgent(fakeAgentSessions(), { running: true });
        yield* joinWorkspace(stopped.task.workspaceId, stopped.other);
        const teammate = sessionCookieOf(stopped.other);

        const sent = yield* messaged.ask(
          request(AGENT_MESSAGES, undefined, {
            method: "POST",
            id: messaged.agent.id,
            cookie: sessionCookieOf(messaged.other),
            body: { text: "Use the new table.", clientKey: randomUUID() },
          }),
        );

        const agentStop = yield* stopped.ask(
          request(AGENT_STOP, undefined, {
            method: "POST",
            id: stopped.agent.id,
            cookie: teammate,
          }),
        );

        const deleted = yield* stopped.ask(
          request(TASK(stopped.task.id), undefined, { method: "DELETE", cookie: teammate }),
        );

        assert.equal(sent.status, HOSTED_HTTP_STATUS.ACCEPTED, JSON.stringify(sent.body));
        assert.deepEqual(
          messaged.agentSessions.sent.map((each) => [each.authorization, each.sessionId]),
          [[harnessFor(messaged.owner), messaged.sessionId]],
        );
        assert.equal(agentStop.status, HOSTED_HTTP_STATUS.OK);
        assert.equal(
          readAnswer(taskDeleteAnswerSchema, HOSTED_HTTP_STATUS.OK, deleted).deleted,
          true,
        );
        assert.deepEqual(stopped.agentSessions.canceled, [[stopped.sessionId, "turn_0"]]);
        assert.deepEqual(stopped.agentSessions.canceledAs, [harnessFor(stopped.other)]);
        assert.deepEqual(stopped.agentSessions.reset, [stopped.sessionId]);
        assert.deepEqual(stopped.agentSessions.resetAs, [harnessFor(stopped.other)]);
      }),
  );

  it.effect(
    "another account's session cookie reaches none of an agent's or its task's controls, which answer as nothing there and ask the harness nothing",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();

        const { owner, other, task, agent, ask } = yield* messagedAgent(agentSessions, {
          running: true,
        });

        const cookie = sessionCookieOf(other);
        const notFound = refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND);

        for (const asked of [
          request(AGENT_MESSAGES, undefined, {
            method: "POST",
            id: agent.id,
            cookie,
            body: { text: "Push to main.", clientKey: randomUUID() },
          }),
          request(AGENT_STOP, undefined, { method: "POST", id: agent.id, cookie }),
          request(AGENT, undefined, {
            method: "PATCH",
            id: agent.id,
            cookie,
            body: { archived: true },
          }),
          request(TASK(task.id), undefined, {
            method: "PATCH",
            cookie,
            body: { archived: true },
          }),
          request(TASK(task.id), undefined, { method: "DELETE", cookie }),
        ]) {
          const { pathname } = new URL(asked.url);
          assert.deepEqual(yield* ask(asked), notFound, `${asked.method} ${pathname}`);
        }

        assert.deepEqual(
          [agentSessions.sent, agentSessions.canceled, agentSessions.reset],
          [[], [], []],
          "the owner's Start is all the harness heard",
        );
        assert.ok(Option.isSome(yield* readTask(owner, task.id)));
      }),
  );

  it.effect(
    "a teammate's delete of a running agent stops it, retires its session, and takes it with its pins and its inbox, stamping its conversation deleted",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();

        const { owner, other, task, agent, target, sessionId, ask } = yield* messagedAgent(
          agentSessions,
          {
            running: true,
          },
        );

        yield* joinWorkspace(task.workspaceId, other);
        assert.ok(Option.isSome(yield* pinAgent(owner, agent.id, true)));

        const posted = yield* postInboxThread(
          { userId: owner, taskId: task.id, agentId: agent.id },
          {
            key: "which-queue",
            title: "Which queue?",
            body: "Which queue should the jobs run on?",
            ask: { type: INBOX_ASK.ANSWER },
          },
        );

        assert.ok(Result.isSuccess(posted));
        const deleted = yield* ask(request(AGENT, other, { method: "DELETE", id: agent.id }));

        assert.equal(deleted.status, HOSTED_HTTP_STATUS.OK, JSON.stringify(deleted.body));
        assert.match(JSON.stringify(deleted.body), /^\{"deleted":true,"txid":"\d+"\}$/u);
        assert.deepEqual(agentSessions.canceled, [[sessionId, "turn_0"]]);
        assert.deepEqual(agentSessions.reset, [sessionId]);
        assert.ok(Option.isNone(yield* readAgent(owner, agent.id)));
        const db = yield* Database;
        assert.deepEqual(
          yield* db
            .select({ id: conversations.id })
            .from(conversations)
            .where(eq(conversations.id, target.conversationId)),
          [],
        );
        assert.deepEqual(
          [
            yield* db
              .select({ userId: agentPin.userId })
              .from(agentPin)
              .where(eq(agentPin.agentId, agent.id)),
            yield* db
              .select({ id: inboxItem.id })
              .from(inboxItem)
              .where(eq(inboxItem.id, posted.success.id)),
          ],
          [[], []],
          "nothing of the agent's stays",
        );
      }),
  );

  it.effect(
    "an account outside the workspace reaches no agent to delete and asks the harness nothing; the owner's delete of an idle agent on a task leaves the task, and a second delete finds nothing",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();

        const { owner, other, task, agent, sessionId, ask } = yield* messagedAgent(agentSessions, {
          running: false,
        });

        const notFound = refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND);

        const outside = yield* ask(request(AGENT, other, { method: "DELETE", id: agent.id }));
        assert.deepEqual(outside, notFound);
        assert.deepEqual([agentSessions.canceled, agentSessions.reset], [[], []]);
        assert.ok(Option.isSome(yield* readAgent(owner, agent.id)));

        const deleted = yield* ask(request(AGENT, owner, { method: "DELETE", id: agent.id }));
        const again = yield* ask(request(AGENT, owner, { method: "DELETE", id: agent.id }));

        assert.equal(deleted.status, HOSTED_HTTP_STATUS.OK, JSON.stringify(deleted.body));
        assert.deepEqual(again, notFound);
        assert.deepEqual([agentSessions.canceled, agentSessions.reset], [[], [sessionId]]);
        assert.ok(Option.isSome(yield* readTask(owner, task.id)));
      }),
  );

  it.effect(
    "an agent still starting, with no turn a Stop can name, is refused as not ready and stands, its session unretired",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();
        const { owner, agent, ask } = yield* messagedAgent(agentSessions, undefined);

        const refused = yield* ask(request(AGENT, owner, { method: "DELETE", id: agent.id }));

        assert.deepEqual(
          refused,
          refusal(HOSTED_HTTP_STATUS.CONFLICT, HOSTED_API_ERROR.AGENT_NOT_READY),
        );
        assert.deepEqual(agentSessions.reset, []);
        assert.ok(Option.isSome(yield* readAgent(owner, agent.id)));
      }),
  );

  it.effect.each([
    // Cursor keeps no goal.
    { runtime: CONVERSATION_RUNTIME.CURSOR, text: "/goal every billing test passes" },
    // Claude Code's documented /goal has no pause, and would set a goal of the word.
    { runtime: CONVERSATION_RUNTIME.CLAUDE_CODE, text: "/goal pause" },
  ])(
    "a /goal line its agent's harness cannot take ($runtime: $text) is refused, and nothing reaches its harness",
    ({ runtime, text }) =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();

        const { owner, agent, ask, target } = yield* messagedAgent(agentSessions, {
          running: false,
        });

        yield* Database.use((db) =>
          db
            .update(conversations)
            .set({ runtime })
            .where(eq(conversations.id, target.conversationId)),
        );
        const sends = agentSessions.sent.length;
        const refused = yield* ask(messageAs(owner, agent.id, { text, clientKey: randomUUID() }));

        assert.deepEqual(
          refused,
          refusal(HOSTED_HTTP_STATUS.BAD_REQUEST, HOSTED_API_ERROR.INVALID_REQUEST),
        );
        assert.equal(agentSessions.sent.length, sends, "the harness is handed nothing");
      }),
  );

  it.effect(
    "a task's archive naming an assignee who is no member is refused before any of its agents is stopped",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();
        const { owner, other, task, ask } = yield* messagedAgent(agentSessions, { running: true });

        const refused = yield* ask(
          request(TASK(task.id), owner, {
            method: "PATCH",
            body: { archived: true, assigneeId: other },
          }),
        );

        assert.deepEqual(
          refused,
          refusal(HOSTED_HTTP_STATUS.BAD_REQUEST, HOSTED_API_ERROR.INVALID_REQUEST),
        );
        assert.deepEqual(agentSessions.canceled, [], "no agent's turn was stopped");
        const standing = Option.getOrUndefined(yield* readTask(owner, task.id))?.task;
        // The agent's Start by hand assigned its starter, which the refused change leaves standing.
        assert.equal(standing?.assignee?.userId, owner);
      }),
  );

  it.effect(
    "a model change of a Claude Code agent is refused another provider's model or a context window, and takes a Claude model, its summary naming its runtime",
    () =>
      Effect.gen(function* () {
        const onClaudeCode = yield* messagedAgent(fakeAgentSessions(), undefined);

        const change = (
          started: typeof onClaudeCode,
          body: { model: string; effort: string; contextWindow?: string },
        ) =>
          started.ask(
            request(AGENT, started.owner, { method: "PATCH", id: started.agent.id, body }),
          );

        const refused = [
          yield* change(onClaudeCode, { model: SOL, effort: "low" }),
          yield* change(onClaudeCode, {
            model: SMALL_WINDOW.model,
            effort: "low",
            contextWindow: "standard",
          }),
        ];

        const taken = readAnswer(
          agentAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* change(onClaudeCode, { model: SMALL_WINDOW.model, effort: "low" }),
        ).agent;

        for (const answered of refused) {
          assert.deepEqual(
            answered,
            refusal(HOSTED_HTTP_STATUS.BAD_REQUEST, HOSTED_API_ERROR.INVALID_REQUEST),
          );
        }

        assert.deepEqual(
          [taken.model, taken.effort, taken.runtime],
          [SMALL_WINDOW.model, "low", "claude_code"],
        );
        // Each setting a change moved is counted under the member, and one it left as it was is not, nor a change refused.
        yield* change(onClaudeCode, { model: SMALL_WINDOW.model, effort: "high" });
        yield* change(onClaudeCode, { model: SMALL_WINDOW.model, effort: "high" });
        assert.deepEqual(countedWith(onClaudeCode.owner, SERVER_EVENT.AGENT_SETTINGS_CHANGE), [
          { changed: "model" },
          { changed: "effort" },
          { changed: "effort" },
        ]);
      }),
  );

  it.effect(
    "a member's Archive of a teammate's agent records the member on it, which its summary names, an Unarchive clears it, and a released desktop's read mark of it changes nothing",
    () =>
      Effect.gen(function* () {
        const { other, task, agent, ask } = yield* messagedAgent(fakeAgentSessions(), {
          running: false,
        });

        yield* joinWorkspace(task.workspaceId, other);

        const changed = (archived: boolean) =>
          Effect.map(
            ask(request(AGENT, other, { method: "PATCH", id: agent.id, body: { archived } })),
            (answered) => readAnswer(agentAnswerSchema, HOSTED_HTTP_STATUS.OK, answered).agent,
          );

        const archived = yield* changed(true);
        assert.ok(archived.archivedAt !== undefined);
        assert.equal(archived.archivedBy?.by, AGENT_ARCHIVER.MEMBER);
        assert.equal(archived.archivedBy?.member?.userId, other);
        assert.equal(archived.archivedBy?.agent, undefined);
        const back = yield* changed(false);
        assert.deepEqual([back.archivedAt, back.archivedBy], [undefined, undefined]);

        // A released desktop still moves its read mark of an agent, which is read through its task's alone, so it is answered the agent as it stands.
        const marked = readAnswer(
          agentAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* ask(
            request(AGENT, other, {
              method: "PATCH",
              id: agent.id,
              body: { readMark: READ_MARK.UNREAD },
            }),
          ),
        );

        assert.deepEqual(marked, { agent: back });
      }),
  );

  it.effect(
    "a member's archive of a plan, as an older build asks it, stops its running agent first and settles the plan instead, Canceled with no merged pull request and Done with one, stamping no archive, and its unarchive puts the plan back to work",
    () =>
      Effect.gen(function* () {
        const { owner, other, task, agent, ask, agentSessions, sessionId } = yield* messagedAgent(
          fakeAgentSessions(),
          {
            running: true,
          },
        );

        yield* joinWorkspace(task.workspaceId, other);

        const marked = (body: { archived?: boolean; status?: string }) =>
          Effect.map(
            ask(request(TASK(task.id), other, { method: "PATCH", body })),
            (answered) => answered.status,
          );

        const standing = () =>
          Effect.map(readTask(owner, task.id), (read) => {
            const { status, completedAt } = Option.getOrThrow(read).task;

            return { status, finished: completedAt !== undefined };
          });

        assert.equal(yield* marked({ archived: true }), HOSTED_HTTP_STATUS.OK);
        assert.deepEqual(agentSessions.canceled, [[sessionId, "turn_0"]]);
        assert.deepEqual(yield* standing(), {
          status: TASK_STATUS.CANCELED,
          finished: true,
        });
        assert.equal(
          Option.getOrThrow(yield* readAgent(owner, agent.id)).archivedAt,
          null,
          "the agent is stopped, not archived",
        );

        assert.equal(yield* marked({ archived: false }), HOSTED_HTTP_STATUS.OK);
        assert.deepEqual(yield* standing(), {
          status: TASK_STATUS.IN_PROGRESS,
          finished: false,
        });

        yield* openedPullRequest(owner, agent.id, {
          number: 7,
          title: "Invite teammates",
          url: "https://github.com/acme/relay/pull/7",
          state: PULL_REQUEST_STATE.MERGED,
          checks: CHECK_SUMMARY.PASSING,
          additions: 1,
          deletions: 0,
          changedFiles: 1,
          mergedAt: Date.parse("2026-10-20T12:00:00.000Z"),
        });
        assert.equal(yield* marked({ archived: true }), HOSTED_HTTP_STATUS.OK);
        assert.equal((yield* standing()).status, TASK_STATUS.DONE);
        // A status named beside the archive is the one written.
        assert.equal(
          yield* marked({ archived: true, status: TASK_STATUS.BACKLOG }),
          HOSTED_HTTP_STATUS.OK,
        );
        assert.equal((yield* standing()).status, TASK_STATUS.BACKLOG);
        assert.equal(
          (yield* ask(messageAs(owner, agent.id, { text: "Carry on.", clientKey: randomUUID() })))
            .status,
          HOSTED_HTTP_STATUS.ACCEPTED,
          "the plan stands, so a message still reaches its agent",
        );
      }),
  );

  it.effect(
    "a plan's archive is refused as not ready while one of its agents holds a message whose turn no runner has taken yet, which no Stop can name, before any Stop is sent, and leaves the plan and the agent standing",
    () =>
      Effect.gen(function* () {
        const { owner, task, agent, ask, sent, agentSessions } = yield* messagedAgent(
          fakeAgentSessions(),
          {
            running: false,
          },
        );

        yield* sent("Rename the subject line too.");

        assert.deepEqual(
          yield* ask(request(TASK(task.id), owner, { method: "PATCH", body: { archived: true } })),
          refusal(HOSTED_HTTP_STATUS.CONFLICT, HOSTED_API_ERROR.AGENT_NOT_READY),
        );
        assert.equal(Option.getOrThrow(yield* readAgent(owner, agent.id)).archivedAt, null);
        assert.deepEqual(agentSessions.canceled, []);
      }),
  );

  it.effect(
    "a message the running turn took in after its second step reads as arriving after that step of the turn's journal, which closes behind it, while the line that opened the turn names no place",
    () =>
      Effect.gen(function* () {
        const { agent, ask, owner, target, writer, turnId, sent } = yield* messagedAgent(
          fakeAgentSessions(),
          {
            running: true,
          },
        );

        const turn = { conversationId: sessionKey(target.conversationId), turnId };

        /** The turn's step begun, as the relay tells the step's start. */
        const stepBegun = (step: number) =>
          writer.consume(target, {
            ...turn,
            kind: RUN_EVENT.STEP_STARTED,
            sequence: step + 2,
            step,
          });

        yield* stepBegun(1);
        yield* stepBegun(2);
        yield* sent("Rename the subject line too.");
        yield* writer.takeAwaitingLine(target, { text: "Rename the subject line too.", turnId });
        yield* stepBegun(3);
        const answer = new AssistantMessageBuilder();

        for (const _step of [1, 2, 3]) answer.stepStart();
        answer.text("Renamed it.");
        yield* writer.consume(target, {
          ...turn,
          kind: RUN_EVENT.MESSAGE_COMPLETED,
          sequence: 6,
          message: answer.finish(randomUUID()),
        });

        const page = readAnswer(
          agentMessagesAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* ask(request(AGENT_MESSAGES, owner, { id: agent.id })),
        );

        const journal = page.messages.find((each) => each.role === MESSAGE_ROLE.ASSISTANT);
        assert.ok(journal);
        // The closed journal stands behind the line it took, so the order alone would draw the line ahead of the turn.
        assert.deepEqual(
          page.messages.map((each) => [each.role, each.arrivedIn]),
          [
            [MESSAGE_ROLE.USER, undefined],
            [MESSAGE_ROLE.USER, { journalId: journal.id, afterStep: 2 }],
            [MESSAGE_ROLE.ASSISTANT, undefined],
          ],
        );
      }),
  );

  it.effect(
    "a member of the plan's workspace lists, reads, and messages an agent a teammate started, named as its starter, the line landing in the starter's conversation",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();

        const { owner, other, task, agent, sessionId, ask, transcript } = yield* messagedAgent(
          agentSessions,
          {
            running: false,
          },
        );

        const asOther = (text: string) =>
          ask(messageAs(other, agent.id, { text, clientKey: randomUUID() }));

        assert.deepEqual(
          yield* asOther("Before I joined."),
          refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
        );
        yield* joinWorkspace(task.workspaceId, other);

        const listed = readAnswer(
          agentListAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* ask(request(TASK_AGENTS, other, { id: task.id })),
        );

        assert.deepEqual(
          listed.agents.map((each) => [each.id, each.status]),
          [[agent.id, AGENT_STATUS.COMPLETED]],
        );
        // The teammate reads whose agent it is, which the window says as "Started by".
        assert.deepEqual(
          listed.agents.map((each) => each.startedBy?.userId),
          [owner],
        );

        const read = readAnswer(
          agentMessagesAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* ask(request(AGENT_MESSAGES, other, { id: agent.id })),
        );

        assert.deepEqual(userTexts(read), [SNAPSHOT]);

        const sent = readAnswer(
          agentMessageAnswerSchema,
          HOSTED_HTTP_STATUS.ACCEPTED,
          yield* asOther("Rename the subject line too."),
        );

        assert.equal(sent.agent.status, AGENT_STATUS.RUNNING);
        assert.equal(sent.agent.startedBy?.userId, owner);
        assert.deepEqual(
          agentSessions.sent.map((each) => [each.authorization, each.sessionId]),
          [[harnessFor(owner), sessionId]],
        );
        assert.deepEqual(yield* transcript(), {
          lines: [SNAPSHOT, "Rename the subject line too."],
          status: AGENT_STATUS.RUNNING,
        });
      }),
  );

  it.effect(
    "a member who messages a teammate's agent follows its task with their machines on, and a member the message mentions does not follow it",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();

        const { owner, other, task, agent, ask } = yield* messagedAgent(agentSessions, {
          running: false,
        });

        const mentioned = yield* openGithubUser();
        yield* joinWorkspace(task.workspaceId, other);
        yield* joinWorkspace(task.workspaceId, mentioned);

        const mention = mentionMarkdown(
          { kind: MENTION_KIND.PERSON, userId: mentioned },
          "Charles",
          {
            workspace: "acme",
            repository: null,
          },
        );

        const sent = yield* ask(
          messageAs(other, agent.id, { text: `Ask ${mention} first.`, clientKey: randomUUID() }),
        );

        assert.equal(sent.status, HOSTED_HTTP_STATUS.ACCEPTED, JSON.stringify(sent.body));
        const followers = Option.getOrThrow(yield* listTaskFollowers(owner, task.id));

        assert.deepEqual(
          Object.fromEntries(followers.map((follower) => [follower.userId, follower.machines])),
          { [owner]: true, [other]: true },
        );
      }),
  );

  it.effect(
    "a line no runner ever takes reads its agent running until its turn's pickup deadline, and the agent's reconcile then fails that turn as untaken, alike on its page, in its task's list, and on its transcript",
    () =>
      Effect.gen(function* () {
        const { owner, task, agent, ask, transcript, sent, target } = yield* messagedAgent(
          fakeAgentSessions(),
          {
            running: false,
          },
        );

        // The session takes the line, but no runner ever does, so the turn its send queued never starts.
        yield* TestClock.adjust(Duration.seconds(1));
        assert.equal(
          (yield* sent("Rename the subject line too.")).agent.status,
          AGENT_STATUS.RUNNING,
        );

        const statuses = () =>
          Effect.gen(function* () {
            const page = readAnswer(
              agentPageAnswerSchema,
              HOSTED_HTTP_STATUS.OK,
              yield* ask(request(AGENT, owner, { id: agent.id })),
            );

            const listed = readAnswer(
              agentListAnswerSchema,
              HOSTED_HTTP_STATUS.OK,
              yield* ask(request(TASK_AGENTS, owner, { id: task.id })),
            );

            return {
              page: page.agent.status,
              list: listed.agents.find((each) => each.id === agent.id)?.status,
              transcript: (yield* transcript()).status,
            };
          });

        const reconciled = Effect.flatMap(readAgent(owner, agent.id), (stored) =>
          reconcileAgent(Option.getOrThrow(stored)).pipe(Effect.provide(noNetwork)),
        );

        yield* TestClock.adjust(Duration.millis(TURN_DEADLINE.PICKUP_MS));
        assert.deepEqual(yield* reconciled, [], "nothing lapses before the deadline");
        assert.deepEqual(yield* statuses(), {
          page: AGENT_STATUS.RUNNING,
          list: AGENT_STATUS.RUNNING,
          transcript: AGENT_STATUS.RUNNING,
        });
        yield* TestClock.adjust(Duration.millis(1));
        assert.equal((yield* reconciled).length, 1);
        assert.deepEqual(yield* statuses(), {
          page: AGENT_STATUS.FAILED,
          list: AGENT_STATUS.FAILED,
          transcript: AGENT_STATUS.FAILED,
        });

        const turn = (yield* latestTurnsOfReached([target.conversationId])).get(
          target.conversationId,
        );

        assert.equal(turn?.failure, TURN_FAILURE.LINE_UNTAKEN);
      }),
  );

  it.effect(
    "Try again on a turn whose launch failed before its runner read the first message hands the harness that message again, under its own line id, and writes no line of its own",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();

        const { owner, agent, ask, target, writer, transcript } = yield* messagedAgent(
          agentSessions,
          undefined,
        );

        const first = agentSessions.opened.at(-1)?.message;
        assert.ok(first !== undefined);
        // The launch fails past the Start's answer as the service writes it: a turn queued and settled failed, the line untaken.
        yield* TestClock.adjust(Duration.seconds(1));
        const turnId = randomUUID();
        yield* writer.enqueueTurn(target, {
          turnId,
          runtimeTurnId: turnId,
          origin: TURN_ORIGIN.TYPED,
        });
        yield* settleRunnerLostTurns(
          writer,
          target.conversationId,
          yield* Clock.currentTimeMillis,
          "the sandbox could not be opened",
        );
        assert.equal((yield* transcript()).status, AGENT_STATUS.FAILED);

        yield* TestClock.adjust(Duration.seconds(1));
        readAnswer(
          agentMessageAnswerSchema,
          HOSTED_HTTP_STATUS.ACCEPTED,
          yield* ask(
            messageAs(owner, agent.id, { text: "Try again", clientKey: randomUUID(), retry: true }),
          ),
        );

        assert.deepEqual(
          agentSessions.sent.map((each) => [each.message.lineId, each.message.message]),
          [[first.lineId, first.message]],
        );

        // Note that the newest page is read, since the line moved and a transcript read past a cursor reads it afresh.
        const page = readAnswer(
          agentNewestAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* ask(request(AGENT_NEWEST, owner, { id: agent.id })),
        );

        assert.deepEqual(
          { lines: userTexts(page), status: page.status },
          { lines: [SNAPSHOT], status: AGENT_STATUS.RUNNING },
        );
      }),
  );

  it.effect(
    "the plan list a teammate reads names the member who started each of the plan's agents, by the name their account holds now",
    () =>
      Effect.gen(function* () {
        const { owner, other, task, agent, ask } = yield* messagedAgent(fakeAgentSessions(), {
          running: false,
        });

        yield* joinWorkspace(task.workspaceId, other);
        yield* Database.use((db) =>
          db.update(user).set({ name: "Charles Pan" }).where(eq(user.id, owner)),
        );

        const listed = readAnswer(
          heldTaskListAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* ask(request(TASKS, other)),
        );

        assert.deepEqual(
          listed.tasks
            .find((each) => each.id === task.id)
            ?.agents?.agents.map((each) => [each.id, each.startedBy]),
          [[agent.id, { userId: owner, name: "Charles Pan" }]],
        );
      }),
  );

  it.effect(
    "an agent an automation's run started names the automation on the plan's agent list and on the plan list's line, and one started by hand names none",
    () =>
      Effect.gen(function* () {
        const { owner, task, agent, ask } = yield* messagedAgent(fakeAgentSessions(), {
          running: false,
        });

        const automationIds = () =>
          Effect.gen(function* () {
            const agents = readAnswer(
              agentListAnswerSchema,
              HOSTED_HTTP_STATUS.OK,
              yield* ask(request(TASK_AGENTS, owner, { id: task.id })),
            );

            const tasks = readAnswer(
              heldTaskListAnswerSchema,
              HOSTED_HTTP_STATUS.OK,
              yield* ask(request(TASKS, owner)),
            );

            const line = tasks.tasks.find((each) => each.id === task.id)?.agents?.agents[0];

            return [agents.agents[0]?.automationId, line?.automationId];
          });

        assert.deepEqual(yield* automationIds(), [undefined, undefined]);

        const made = yield* createAutomation(owner, {
          organizationId: task.workspaceId,
          repositories: task.repository === null ? [] : [task.repository],
          name: "Morning Sentry triage",
          scope: AUTOMATION_SCOPE.PERSONAL,
          trigger: { kind: AUTOMATION_TRIGGER.SCHEDULE, cron: "0 9 * * 1-5", timezone: "UTC" },
          action: { kind: AUTOMATION_ACTION.AGENT, prompt: "Triage Sentry." },
          guards: AUTOMATION_DEFAULT_GUARDS,
          nextRunAt: new Date("2026-10-16T09:00:00Z"),
          webhookSecretHash: null,
        });

        const automationId = Option.getOrThrow(made).id;
        yield* Database.use((db) =>
          db.update(agentTable).set({ automationId }).where(eq(agentTable.id, agent.id)),
        );

        assert.deepEqual(yield* automationIds(), [automationId, automationId]);
      }),
  );

  it.effect(
    "an agent reads as its own page by its id, its plan named, with the branch its last turn ended on, for a member of its workspace and no one else",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();

        const { owner, other, task, agent, ask } = yield* messagedAgent(agentSessions, {
          running: false,
        });

        const page = () =>
          Effect.map(ask(request(AGENT, owner, { id: agent.id })), (answered) =>
            readAnswer(agentPageAnswerSchema, HOSTED_HTTP_STATUS.OK, answered),
          );

        const onTask = yield* page();
        yield* Database.use((db) =>
          db
            .update(agentTable)
            .set({ branch: "luke/invite-links" })
            .where(eq(agentTable.id, agent.id)),
        );
        const ended = yield* page();
        const outside = yield* ask(request(AGENT, other, { id: agent.id }));

        assert.deepEqual(
          [onTask.agent.id, onTask.agent.taskId, onTask.agent.workspaceId, onTask.agent.repository],
          [agent.id, task.id, task.workspaceId, RELAY_FULL_NAME],
        );
        assert.deepEqual(
          [onTask.agent.branch, ended.agent.branch],
          [undefined, "luke/invite-links"],
        );
        assert.equal(ended.agent.status, AGENT_STATUS.COMPLETED);
        assert.deepEqual(
          outside,
          refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
        );
      }),
  );

  it.effect(
    "an automation's agent reads as its page with the run that started it: the automation's name, the prompt alone, the pull request its event named, and who asked for a run now",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();
        const { owner, agent, ask } = yield* messagedAgent(agentSessions, { running: false });

        const ranAs = (firing: AutomationFiring) =>
          Effect.gen(function* () {
            yield* Database.use((db) =>
              db
                .update(agentTable)
                .set({ automationOrigin: { name: "Code review", firing, prompt: "Review it." } })
                .where(eq(agentTable.id, agent.id)),
            );

            return readAnswer(
              agentPageAnswerSchema,
              HOSTED_HTTP_STATUS.OK,
              yield* ask(request(AGENT, owner, { id: agent.id })),
            ).agent;
          });

        const reviewed = yield* ranAs({
          kind: AUTOMATION_FIRING.GITHUB,
          event: GITHUB_TRIGGER_EVENT.PULL_REQUEST_OPENED,
          repository: RELAY_FULL_NAME,
          number: 2905,
          title: "View commands",
          url: "https://github.com/acme/relay/pull/2905",
        });

        const ranNow = yield* ranAs({ kind: AUTOMATION_FIRING.MANUAL, userId: owner });

        assert.equal(reviewed.automationName, "Code review");
        assert.deepEqual(reviewed.origin, {
          prompt: "Review it.",
          subject: {
            number: 2905,
            title: "View commands",
            url: "https://github.com/acme/relay/pull/2905",
          },
        });
        assert.equal(ranNow.origin?.runBy?.userId, owner);
        assert.equal(ranNow.origin?.subject, undefined);
      }),
  );

  it.effect(
    "an agent's inbox reads by the agent for a member of its workspace, and as not found for anyone else",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();

        const { owner, other, task, agent, ask } = yield* messagedAgent(agentSessions, {
          running: false,
        });

        const posted = yield* postInboxThread(
          { userId: owner, taskId: task.id, agentId: agent.id },
          {
            key: "which-queue",
            title: "Which queue?",
            body: "Which queue should the jobs run on?",
            ask: { type: INBOX_ASK.ANSWER },
          },
        );

        assert.ok(Result.isSuccess(posted));

        const read = readAnswer(
          inboxAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* ask(request(AGENT_INBOX, owner, { id: agent.id, after: INBOX_CURSOR_START })),
        );

        const outside = yield* ask(
          request(AGENT_INBOX, other, { id: agent.id, after: INBOX_CURSOR_START }),
        );

        assert.deepEqual(
          read.items.map((item) => [item.id, item.title]),
          [[posted.success.id, "Which queue?"]],
        );
        assert.deepEqual(
          outside,
          refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
        );
      }),
  );

  it.effect(
    "an agent's run_on_mac standing names its starter's Mac for its starter, an agent on a device's alike with the machines its default may be set to, and reads as not found for a member who reaches the agent but not its task",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();

        const { owner, other, task, agent, ask } = yield* messagedAgent(agentSessions, {
          running: false,
        });

        yield* joinWorkspace(task.workspaceId, other);
        // The task is seen on its starter's own token, which the teammate holds none of, while the agent is seen through the App.
        yield* Database.use((db) =>
          db
            .update(taskTable)
            .set({ githubAccess: GITHUB_ACCESS.TOKEN })
            .where(eq(taskTable.id, task.id)),
        );

        const read = readAnswer(
          workspaceToolsAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* ask(request(AGENT_WORKSPACE_TOOLS, owner, { id: agent.id })),
        );

        const teammate = yield* ask(request(AGENT_WORKSPACE_TOOLS, other, { id: agent.id }));

        assert.deepEqual(read.runOnMac, {
          on: false,
          reason: RUN_ON_MAC_OFF.MAC_AWAY,
          owner: { userId: owner, name: "Test User" },
        });
        // An agent on a device is offered run_on_mac too, so its panel draws its Default machine row.
        yield* Database.use((db) =>
          db
            .update(agentTable)
            .set({ machine: AGENT_MACHINE.DEVICE })
            .where(eq(agentTable.id, agent.id)),
        );
        assert.deepEqual(
          readAnswer(
            workspaceToolsAnswerSchema,
            HOSTED_HTTP_STATUS.OK,
            yield* ask(request(AGENT_WORKSPACE_TOOLS, owner, { id: agent.id })),
          ),
          { runOnMac: read.runOnMac, machines: [] },
        );
        assert.deepEqual(
          teammate,
          refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
        );
      }),
  );

  it.effect(
    "a message to an agent whose workspace holds no installation any more still reaches the agent, and GitHub is asked nothing on the way",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();
        const opened = yield* openTask({ agentSessions });

        const { owner, agent, ask } = yield* agentStartedOn(opened, agentSessions, {
          running: true,
        });

        yield* Database.use((db) =>
          db
            .delete(githubInstallation)
            .where(eq(githubInstallation.organizationId, opened.task.workspaceId)),
        );
        const asked = opened.github.sent.length;

        readAnswer(
          agentMessageAnswerSchema,
          HOSTED_HTTP_STATUS.ACCEPTED,
          yield* ask(
            messageAs(owner, agent.id, { text: "Rebase on main.", clientKey: randomUUID() }),
          ),
        );

        assert.equal(agentSessions.sent.length, 1);
        assert.deepEqual(opened.github.sent.slice(asked), []);
      }),
  );

  it.effect(
    "a member steers the running turn of an agent a teammate started: the words reach the starter's session and stand under the starter, so a repeat under the key sends nothing",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();

        const { owner, other, task, agent, target, sessionId, ask, transcript } =
          yield* messagedAgent(agentSessions, { running: true });

        yield* joinWorkspace(task.workspaceId, other);
        const clientKey = randomUUID();

        const steer = () =>
          ask(messageAs(other, agent.id, { text: "Use seven days, not five.", clientKey }));

        const first = readAnswer(
          agentMessageAnswerSchema,
          HOSTED_HTTP_STATUS.ACCEPTED,
          yield* steer(),
        );

        // The send that wrote the line answers the transaction that wrote it.
        assert.match(first.txid ?? "", /^\d+$/u);
        assert.deepEqual(
          agentSessions.sent.map((each) => [
            each.authorization,
            each.sessionId,
            each.message.conversationId,
          ]),
          [[harnessFor(owner), sessionId, target.conversationId]],
        );
        assert.equal(
          yield* sentLineStands(owner, target.conversationId, sentLineId(clientKey)),
          true,
        );
        assert.deepEqual(yield* transcript(), {
          lines: [SNAPSHOT, "Use seven days, not five."],
          status: AGENT_STATUS.RUNNING,
        });

        const again = readAnswer(
          agentMessageAnswerSchema,
          HOSTED_HTTP_STATUS.ACCEPTED,
          yield* steer(),
        );

        // A repeat wrote nothing, so there is no transaction to wait for.
        assert.equal(again.txid, undefined);
        assert.equal(agentSessions.sent.length, 1);
      }),
  );

  it.effect(
    "each member's line to an agent names them as its sender and when it was sent, by the name their account holds now, a line from before senders were kept names nobody, and a member whose account is gone reads as a former member",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();

        const { owner, other, task, agent, ask, sent, writer, target } = yield* messagedAgent(
          agentSessions,
          {
            running: true,
          },
        );

        yield* joinWorkspace(task.workspaceId, other);
        yield* Database.use((db) =>
          db.update(user).set({ name: "Dean Stratakos" }).where(eq(user.id, owner)),
        );
        yield* Database.use((db) =>
          db.update(user).set({ name: "Charles Pan" }).where(eq(user.id, other)),
        );
        // A line from before senders were kept, standing after the Start's own.
        yield* transcriptRow(target, 2, MESSAGE_ROLE.USER, [text("Sweep the flaky tests.")]);
        yield* sent("Use seven days.");
        // Charles answers a minute later, which the time each line names says.
        yield* TestClock.adjust(Duration.minutes(1));
        readAnswer(
          agentMessageAnswerSchema,
          HOSTED_HTTP_STATUS.ACCEPTED,
          yield* ask(messageAs(other, agent.id, { text: "Not five.", clientKey: randomUUID() })),
        );
        // Our line from a call, an automation's run's, and another coding agent's, written as their sends write them.
        const automationId = randomUUID();

        for (const [text, sender] of [
          ["Rebase on main.", { kind: MESSAGE_SENDER.APP }],
          [
            "Triage the failures.",
            { kind: MESSAGE_SENDER.AUTOMATION, automationId, name: "Nightly triage" },
          ],
          [
            "Take the split view.",
            {
              kind: MESSAGE_SENDER.AGENT,
              agentId: agent.id,
              name: "Add PR overview tab",
              model: agent.model,
            },
          ],
        ] as const) {
          yield* writer.writeAwaitingLine(
            target,
            { text, clientKey: randomUUID(), sender },
            Effect.succeed(true),
          );
        }

        /** Each of the developer's lines as a member reads the page, beside what sent it. */
        const sendersAs = (reader: string) =>
          Effect.map(ask(request(AGENT_MESSAGES, reader, { id: agent.id })), (answered) =>
            readAnswer(agentMessagesAnswerSchema, HOSTED_HTTP_STATUS.OK, answered)
              .messages.filter((message) => message.role === MESSAGE_ROLE.USER)
              .map((message) => [userTexts({ messages: [message] })[0], message.sentBy]),
          );

        const named = [
          // The task the Start wrote names its starter.
          [SNAPSHOT, { userId: owner, name: "Dean Stratakos", kind: AGENT_SENDER.MEMBER }],
          // A line from before senders were kept names nobody.
          ["Sweep the flaky tests.", undefined],
          ["Use seven days.", { userId: owner, name: "Dean Stratakos", kind: AGENT_SENDER.MEMBER }],
          ["Not five.", { userId: other, name: "Charles Pan", kind: AGENT_SENDER.MEMBER }],
          // The app and an automation are named by kind, so the window draws each as itself, an automation by its id too, which its card and page are read by.
          ["Rebase on main.", { name: "Vespin", kind: AGENT_SENDER.APP }],
          [
            "Triage the failures.",
            { name: "Nightly triage", kind: AGENT_SENDER.AUTOMATION, automationId },
          ],
          // Another agent is marked as one beside its name, its model, and itself, with no kind an older window would refuse.
          [
            "Take the split view.",
            { name: "Add PR overview tab", agent: true, model: agent.model, agentId: agent.id },
          ],
        ];

        assert.deepEqual(yield* sendersAs(owner), named);
        assert.deepEqual(yield* sendersAs(other), named);

        // Every line names when it was sent, a minute apart where they were.
        const sentAts = readAnswer(
          agentMessagesAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* ask(request(AGENT_MESSAGES, owner, { id: agent.id })),
        )
          .messages.filter((message) => message.role === MESSAGE_ROLE.USER)
          .map((message) => message.sentAt);

        assert.ok(sentAts.every((at) => at !== undefined));
        assert.equal((sentAts[3] ?? 0) - (sentAts[2] ?? 0), Duration.toMillis(Duration.minutes(1)));

        yield* Database.use((db) => db.delete(user).where(eq(user.id, other)));
        assert.deepEqual((yield* sendersAs(owner))[3], [
          "Not five.",
          { name: "Former member", kind: AGENT_SENDER.FORMER },
        ]);
      }),
  );

  it.effect(
    "a message while a turn runs reaches the agent's harness acting for its starter, named by its line, with no policy of its own, shows in the transcript at once as the developer's line, and leaves the agent running",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();

        const { owner, sessionId, sent, transcript } = yield* messagedAgent(agentSessions, {
          running: true,
        });

        const clientKey = randomUUID();
        const answered = yield* sent("  Use the helper.  ", clientKey);
        assert.equal(answered.agent.status, AGENT_STATUS.RUNNING);
        assert.deepEqual(
          agentSessions.sent.map((each) => [each.authorization, each.sessionId, each.message]),
          [
            [
              harnessFor(owner),
              sessionId,
              {
                conversationId: agentSessions.opened[0]?.message.conversationId,
                turn: SESSION_TURN.TYPED,
                message: "Use the helper.",
                lineId: sentLineId(clientKey),
              },
            ],
          ],
        );
        assert.deepEqual(yield* transcript(), {
          lines: [SNAPSHOT, "Use the helper."],
          status: AGENT_STATUS.RUNNING,
        });
      }),
  );

  it.effect(
    "a message mentioning a section of the agent's description hands the harness the section as it stands beside the words, and the line reads as the words alone",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();
        const { task, transcript, sent } = yield* messagedAgent(agentSessions, { running: true });
        const words = `Do what ${mentionMarkdown({ kind: MENTION_KIND.SECTION, taskId: task.id, anchor: "goal" }, "Goal", { workspace: "acme", repository: task.repository })} says.`;

        yield* sent(words);

        assert.deepEqual(agentSessions.sent.at(-1)?.message.message, [
          { type: "text", text: words },
          {
            type: "text",
            text: `${MENTIONED_HEADING}\n\nThe description's section "Goal":\n\n## Goal\n\nInvite a teammate by email.`,
          },
        ]);
        assert.deepEqual((yield* transcript()).lines, [SNAPSHOT, words]);
      }),
  );

  it.effect(
    "a message mentioning a page and another agent of the plan hands the harness the page by its id and version with how to read it, never its HTML, and the agent by its id and branch, never its conversation",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();
        const { owner, task, ask, sent } = yield* messagedAgent(agentSessions, { running: true });
        const other = yield* startedAgentOf(owner, task.id, ask);
        yield* updateAgentBranch(owner, other.agent.id, "luke/store-invitations");

        const shown = yield* writePage(
          owner,
          taskPageOwner(task.id),
          {
            title: "Invites by week",
            html: "<h1>Invites by week</h1>",
          },
          { kind: PAGE_SHOWER.AGENT, agentId: other.agent.id },
        );

        assert.ok(Option.isSome(shown));
        const place = { workspace: "acme", repository: task.repository };
        const words = `Build what ${mentionMarkdown({ kind: MENTION_KIND.PAGE, taskId: task.id, pageId: shown.value.id }, "Invites by week", place)} shows on ${mentionMarkdown({ kind: MENTION_KIND.AGENT, agentId: other.agent.id }, "Store", place)}.`;

        yield* sent(words);

        const message = agentSessions.sent.at(-1)?.message.message;
        assert.ok(Array.isArray(message));
        const [said, part] = message;
        assert.deepEqual(said, { type: "text", text: words });
        assert.ok(part?.type === "text");
        assert.ok(part.text.startsWith(MENTIONED_HEADING), part.text);
        assert.match(
          part.text,
          new RegExp(
            `the page "Invites by week" \\(id \`${shown.value.id}\`, version 1\\)[^]*with \`read_page\`, \`pageId: "${shown.value.id}"\`, and \`version: 1\``,
            "u",
          ),
        );
        assert.ok(!part.text.includes("<h1>Invites by week</h1>"), part.text);
        assert.match(
          part.text,
          new RegExp(
            `\\(id \`${other.agent.id}\`\\) working in \`${RELAY_FULL_NAME}\` on the branch \`luke/store-invitations\``,
            "u",
          ),
        );
        assert.match(part.text, /git fetch origin luke\/store-invitations/u);
      }),
  );

  it.effect(
    "a message mentioning an agent on another task of the workspace hands it by its task with how to message it, and one of another workspace the sender is also in as not found",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();

        const { owner, other, task, ask, sent } = yield* messagedAgent(agentSessions, {
          running: true,
        });

        const billing = yield* startTask(owner, { name: "Billing", repository: RELAY_FULL_NAME });
        const onBilling = yield* startedAgentOf(owner, billing.id, ask);
        const foreign = yield* startedAgentOf(owner, task.id, ask);
        // The sender is a member of a second workspace, which holds the foreign agent on a task there.
        const elsewhere = yield* openWorkspace(other);
        yield* joinWorkspace(elsewhere, owner);
        const elsewhereTask = yield* createTask(other, { organizationId: elsewhere });
        yield* Database.use((db) =>
          db
            .update(agentTable)
            .set({ taskId: elsewhereTask.id, organizationId: elsewhere })
            .where(eq(agentTable.id, foreign.agent.id)),
        );
        const place = { workspace: "acme", repository: task.repository };

        const mention = (agentId: string, name: string) =>
          mentionMarkdown({ kind: MENTION_KIND.AGENT, agentId }, name, place);

        const words = `Line up with ${mention(onBilling.agent.id, "Billing agent")} and ${mention(foreign.agent.id, "Stranger")}.`;

        yield* sent(words);

        const message = agentSessions.sent.at(-1)?.message.message;
        assert.ok(Array.isArray(message));
        const part = message[1];
        assert.ok(part?.type === "text");
        assert.match(
          part.text,
          new RegExp(
            `another agent of your workspace on the task "Billing", "[^"]+" \\(id \`${onBilling.agent.id}\`\\)`,
            "u",
          ),
        );
        assert.equal(part.text.match(/To message it, call `message_agent`/gu)?.length, 1);
        assert.match(part.text, /The agent "Stranger": not found in your workspace\./u);
        assert.ok(!part.text.includes(`id \`${foreign.agent.id}\``), part.text);
      }),
  );

  it.effect(
    "a message mentioning people hands a member of the agent's workspace by their role, never their email, and someone of another workspace the sender is also in as not a member",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();
        const { owner, other, task, sent } = yield* messagedAgent(agentSessions, { running: true });
        // The sender and the other account share a second workspace, which is not the agent's.
        const elsewhere = yield* openWorkspace(other);
        yield* joinWorkspace(elsewhere, owner);
        const place = { workspace: "acme", repository: task.repository };

        const mention = (userId: string, name: string) =>
          mentionMarkdown({ kind: MENTION_KIND.PERSON, userId }, name, place);

        const words = `Ask ${mention(owner, "Me")} and ${mention(other, "Stranger")}.`;

        yield* sent(words);

        const message = agentSessions.sent.at(-1)?.message.message;
        assert.ok(Array.isArray(message));
        const part = message[1];
        assert.ok(part?.type === "text");
        assert.match(
          part.text,
          /The developer pointed you at [^\n]+, an owner of your workspace\./u,
        );
        assert.ok(!part.text.includes("@"), part.text);
        assert.match(part.text, /The person "Stranger": not a member of your workspace\./u);
      }),
  );

  it.effect(
    "a message mentioning an MCP server that the harness does not take leaves no server for a later turn",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions({ sends: SESSION_SEND_OUTCOME.NOT_READY });

        const { owner, agent, ask, target } = yield* messagedAgent(agentSessions, {
          running: true,
        });

        const words = `Check ${mentionMarkdown({ kind: MENTION_KIND.SERVER, provider: INTEGRATION_PROVIDER.LINEAR }, "Linear", { workspace: "acme", repository: null })} first.`;

        const answered = yield* ask(
          messageAs(owner, agent.id, { text: words, clientKey: randomUUID() }),
        );

        assert.notEqual(answered.status, HOSTED_HTTP_STATUS.ACCEPTED);
        assert.deepEqual(
          yield* takeAgentMentionedServers(target.userId, target.conversationId),
          [],
        );
      }),
  );

  it.effect(
    "an agent started on a prompt mentioning a switched-off MCP server leaves the server for its first turn to take, its switch left off",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();
        const opened = yield* openTask({ agentSessions });
        const task = `Triage ${mentionMarkdown({ kind: MENTION_KIND.SERVER, provider: INTEGRATION_PROVIDER.LINEAR }, "Linear", { workspace: "acme", repository: null })} first.`;

        const agent = readAnswer(
          agentAnswerSchema,
          HOSTED_HTTP_STATUS.CREATED,
          yield* opened.ask(
            startAs(opened.owner, opened.task.id, {
              idempotencyKey: randomUUID(),
              task,
              disabledServers: [INTEGRATION_PROVIDER.LINEAR],
            }),
          ),
        ).agent;

        const stored = yield* readAgent(opened.owner, agent.id);
        assert.ok(Option.isSome(stored));
        assert.deepEqual(stored.value.disabledServers, [INTEGRATION_PROVIDER.LINEAR]);
        assert.deepEqual(
          yield* takeAgentMentionedServers(opened.owner, stored.value.conversationId),
          [INTEGRATION_PROVIDER.LINEAR],
        );
      }),
  );

  it.effect(
    "only an agent's starter switches its MCP servers, which are their own accounts; a teammate's switch is refused and changes nothing",
    () =>
      Effect.gen(function* () {
        const { agent, ask, other, owner, task } = yield* messagedAgent(
          fakeAgentSessions(),
          undefined,
        );

        yield* joinWorkspace(task.workspaceId, other);

        const switched = (as: string, disabledServers: readonly string[]) =>
          ask(request(AGENT, as, { method: "PATCH", id: agent.id, body: { disabledServers } }));

        const byStarter = yield* switched(owner, [INTEGRATION_PROVIDER.LINEAR]);
        const byTeammate = yield* switched(other, []);
        const stored = yield* readAgent(owner, agent.id);

        assert.equal(byStarter.status, HOSTED_HTTP_STATUS.OK);
        assert.deepEqual(
          byTeammate,
          refusal(HOSTED_HTTP_STATUS.FORBIDDEN, HOSTED_API_ERROR.NOT_PERMITTED),
        );
        assert.ok(Option.isSome(stored));
        assert.deepEqual(stored.value.disabledServers, [INTEGRATION_PROVIDER.LINEAR]);
      }),
  );

  it.effect(
    "a message mentioning an MCP server hands the harness a note naming its connection beside the words, and the server is left for the agent's next turn to take",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();
        const { target, sent } = yield* messagedAgent(agentSessions, { running: true });
        const words = `Check ${mentionMarkdown({ kind: MENTION_KIND.SERVER, provider: INTEGRATION_PROVIDER.LINEAR }, "Linear", { workspace: "acme", repository: null })} first.`;

        yield* sent(words);

        const handed = agentSessions.sent.at(-1)?.message.message;
        assert.ok(Array.isArray(handed), "the harness was handed parts");
        assert.deepEqual(handed[0], { type: "text", text: words });
        assert.match(
          JSON.stringify(handed[1]),
          /pointed you at the Linear MCP server \(connection `linear`\)/u,
        );
        assert.deepEqual(yield* takeAgentMentionedServers(target.userId, target.conversationId), [
          INTEGRATION_PROVIDER.LINEAR,
        ]);
      }),
  );

  it.effect(
    "a message is the owner's alone and bounded: another account and no bearer are refused by name, as are words past the bound, no words, and a key missing or past its bound, and the harness hears none of them",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();

        const { owner, other, agent, ask, transcript } = yield* messagedAgent(agentSessions, {
          running: true,
        });

        const line = { text: "Rename the helper.", clientKey: randomUUID() };
        assert.deepEqual(
          yield* ask(messageAs(other, agent.id, line)),
          refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
        );
        assert.deepEqual(
          yield* ask(messageAs(undefined, agent.id, line)),
          refusal(HOSTED_HTTP_STATUS.UNAUTHORIZED, HOSTED_API_ERROR.INVALID_TOKEN),
        );
        assert.deepEqual(
          yield* ask(
            messageAs(owner, agent.id, {
              ...line,
              text: "x".repeat(AGENT_BOUNDS.MAX_MESSAGE_CHARS + 1),
            }),
          ),
          refusal(HOSTED_HTTP_STATUS.BAD_REQUEST, HOSTED_API_ERROR.MESSAGE_TOO_LONG),
        );
        const invalid = refusal(HOSTED_HTTP_STATUS.BAD_REQUEST, HOSTED_API_ERROR.INVALID_REQUEST);
        assert.deepEqual(yield* ask(messageAs(owner, agent.id, { ...line, text: "   " })), invalid);
        assert.deepEqual(yield* ask(messageAs(owner, agent.id, { text: "Hi" })), invalid);
        assert.deepEqual(
          yield* ask(messageAs(owner, agent.id, { ...line, delivery: "queue" })),
          invalid,
        );
        assert.deepEqual(
          yield* ask(
            messageAs(owner, agent.id, {
              ...line,
              clientKey: "k".repeat(AGENT_BOUNDS.MAX_KEY_CHARS + 1),
            }),
          ),
          invalid,
        );
        assert.deepEqual(agentSessions.sent, []);
        assert.deepEqual((yield* transcript()).lines, [SNAPSHOT]);
        // The bounds themselves are taken.
        readAnswer(
          agentMessageAnswerSchema,
          HOSTED_HTTP_STATUS.ACCEPTED,
          yield* ask(
            messageAs(owner, agent.id, {
              text: "y".repeat(AGENT_BOUNDS.MAX_MESSAGE_CHARS),
              clientKey: "k".repeat(AGENT_BOUNDS.MAX_KEY_CHARS),
            }),
          ),
        );
        assert.equal(agentSessions.sent.length, 1);
      }),
  );

  it.effect(
    "Mark unread from a person's message the Manager has not answered, the sender's own last line and a teammate's alike, marks each asker's chat unread by hand just before it, until their own next open; one naming a thread moves that thread's mark alone, the chat's and the other threads' left as they stand; one naming no message of the chat, or of the thread, is not found",
    () =>
      Effect.gen(function* () {
        const { owner, other, agent, ask, task } = yield* messagedAgent(fakeAgentSessions(), {
          running: false,
        });

        yield* joinWorkspace(task.workspaceId, other);
        const db = yield* Database;

        yield* db
          .update(agentTable)
          .set({ kind: AGENT_KIND.MANAGER })
          .where(eq(agentTable.id, agent.id));

        const body = { text: "Ship the invites.", clientKey: randomUUID() };

        const sent = readAnswer(
          agentChatSendAnswerSchema,
          HOSTED_HTTP_STATUS.ACCEPTED,
          yield* ask(request(AGENT_CHAT_MESSAGES, owner, { method: "POST", id: agent.id, body })),
        );

        const marked = (
          userId: string,
          mark: { readMark: string; unreadFrom?: string; thread?: string },
        ) => ask(request(AGENT, userId, { method: "PATCH", id: agent.id, body: mark }));

        const unread = (userId: string, unreadFrom: string) =>
          marked(userId, { readMark: READ_MARK.UNREAD, unreadFrom });

        const marks = Effect.map(
          db
            .select({
              userId: agentRead.userId,
              readThrough: agentRead.readThrough,
              markedUnread: agentRead.markedUnread,
            })
            .from(agentRead)
            .where(eq(agentRead.agentId, agent.id)),
          (rows) =>
            new Map(rows.map((row) => [row.userId, [row.readThrough.getTime(), row.markedUnread]])),
        );

        const stored = Option.getOrThrow(
          yield* readManagerChatMessage(owner, agent.id, sent.messageId),
        );

        const before = stored.createdAt.getTime() - 1;

        // The owner marks their own last line unread, and their teammate the same line, a teammate's the Manager has not answered.
        assert.equal((yield* unread(owner, sent.messageId)).status, HOSTED_HTTP_STATUS.OK);
        assert.equal((yield* unread(other, sent.messageId)).status, HOSTED_HTTP_STATUS.OK);
        const asked = yield* marks;
        // Leaving the chat leaves the mark by hand standing; only the owner's own next open takes theirs back.
        yield* marked(other, { readMark: READ_MARK.SEEN });
        yield* marked(owner, { readMark: READ_MARK.READ });
        const after = yield* marks;

        assert.deepEqual(
          [asked.get(owner), asked.get(other), after.get(owner)?.[1], after.get(other)?.[1]],
          [[before, true], [before, true], false, true],
        );
        assert.deepEqual(
          yield* unread(owner, "no-such-message"),
          refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
        );

        // Two threads, each a root with a reply, then the whole chat read.
        const sendIn = (text: string, threadRoot?: string) =>
          Effect.map(
            ask(
              request(AGENT_CHAT_MESSAGES, owner, {
                method: "POST",
                id: agent.id,
                body: {
                  text,
                  clientKey: randomUUID(),
                  ...(threadRoot === undefined ? undefined : { threadRoot }),
                },
              }),
            ),
            (answered) =>
              readAnswer(agentChatSendAnswerSchema, HOSTED_HTTP_STATUS.ACCEPTED, answered)
                .messageId,
          );

        const [release, keys] = [
          yield* sendIn("Cut the release?"),
          yield* sendIn("Rotate the keys?"),
        ];

        const reply = yield* sendIn("Not yet.", release);

        yield* sendIn("Done.", keys);
        yield* marked(owner, { readMark: READ_MARK.READ });
        const chatRead = (yield* marks).get(owner);

        const threadUnread = (unreadFrom: string, thread: string) =>
          marked(owner, { readMark: READ_MARK.UNREAD, unreadFrom, thread });

        assert.equal((yield* threadUnread(reply, release)).status, HOSTED_HTTP_STATUS.OK);
        const replied = Option.getOrThrow(yield* readManagerChatMessage(owner, agent.id, reply));

        const threads = yield* readThreadMarks(
          owner,
          THREAD_KIND.MANAGER_CHAT,
          [release, keys].map((threadId) => ({ agentId: agent.id, threadId })),
        );

        assert.deepEqual(
          [
            (yield* marks).get(owner),
            threads.map((each) => [each.readThrough?.getTime(), each.markedUnread]),
          ],
          [
            chatRead,
            [
              [replied.createdAt.getTime() - 1, true],
              [undefined, false],
            ],
          ],
        );
        // A reply of one thread is no message of the other.
        assert.deepEqual(
          yield* threadUnread(reply, keys),
          refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
        );
      }),
  );

  it.effect(
    "a member's reminder on a thread of a Manager's chat stands on their own mark of it, on a message of that thread alone; an account outside the workspace sets none",
    () =>
      Effect.gen(function* () {
        const { owner, other, agent, ask } = yield* messagedAgent(fakeAgentSessions(), {
          running: false,
        });

        yield* (yield* Database)
          .update(agentTable)
          .set({ kind: AGENT_KIND.MANAGER })
          .where(eq(agentTable.id, agent.id));

        const sendIn = (text: string, threadRoot?: string) =>
          Effect.map(
            ask(
              request(AGENT_CHAT_MESSAGES, owner, {
                method: "POST",
                id: agent.id,
                body: {
                  text,
                  clientKey: randomUUID(),
                  ...(threadRoot === undefined ? undefined : { threadRoot }),
                },
              }),
            ),
            (answered) =>
              readAnswer(agentChatSendAnswerSchema, HOSTED_HTTP_STATUS.ACCEPTED, answered)
                .messageId,
          );

        const release = yield* sendIn("Cut the release?");
        const keys = yield* sendIn("Rotate the keys?");
        const reply = yield* sendIn("Not yet.", release);
        const until = (yield* Clock.currentTimeMillis) + 60 * 60_000;

        const remind = (userId: string, thread: string, messageId: string) =>
          ask(
            request(chatThreadRemindPath(thread), userId, {
              method: "PUT",
              id: agent.id,
              body: { until, messageId },
            }),
          );

        const reminders = (userId: string) =>
          Effect.map(
            readThreadMarks(userId, THREAD_KIND.MANAGER_CHAT, [
              { agentId: agent.id, threadId: release },
            ]),
            (marks) => marks.map((mark) => [mark.remindAt?.getTime(), mark.remindMessageId]),
          );

        const threadNotFound = refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND);

        assert.deepEqual(yield* remind(other, release, reply), threadNotFound);
        assert.deepEqual(yield* remind(owner, keys, reply), threadNotFound);

        const reminded = readAnswer(
          agentThreadRemindAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* remind(owner, release, reply),
        );

        assert.deepEqual(
          [reminded.remindAt, yield* reminders(owner), yield* reminders(other)],
          [until, [[until, reply]], [[undefined, null]]],
        );
      }),
  );

  it.effect(
    "a person's message to a Manager's chat lands in the chat on the line it is written beside, the line keeping their plain words while the Manager is handed them under the label naming them, its starter as much as a teammate, and a header naming them and the message; a send again under its key answers the same message and hands nothing",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();

        const { owner, agent, ask, task } = yield* messagedAgent(agentSessions, {
          running: false,
        });

        const db = yield* Database;
        yield* db.update(user).set({ name: "Ada Lovelace" }).where(eq(user.id, owner));

        yield* db
          .update(agentTable)
          .set({ kind: AGENT_KIND.MANAGER })
          .where(eq(agentTable.id, agent.id));

        const body = { text: "Ship the invites.", clientKey: randomUUID() };

        const send = () =>
          Effect.map(
            ask(request(AGENT_CHAT_MESSAGES, owner, { method: "POST", id: agent.id, body })),
            (answered) =>
              readAnswer(agentChatSendAnswerSchema, HOSTED_HTTP_STATUS.ACCEPTED, answered),
          );

        const sent = yield* send();
        const again = yield* send();

        assert.equal(again.messageId, sent.messageId);
        assert.deepEqual(
          agentSessions.sent.map((each) => each.message.message),
          [[adaHeading(task.workspaceId, owner, sent.messageId), text("Ship the invites.")]],
        );

        const page = readAnswer(
          agentMessagesAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* ask(request(AGENT_MESSAGES, owner, { id: agent.id })),
        );

        const line = page.messages.find(
          (message) =>
            message.role === MESSAGE_ROLE.USER &&
            userTexts({ messages: [message] })[0] === body.text,
        );

        assert.ok(line, "the line stands in the transcript with the person's plain words");

        const stored = Option.getOrThrow(
          yield* readManagerChatMessage(owner, agent.id, sent.messageId),
        );

        assert.deepEqual(
          {
            authorKind: stored.authorKind,
            authorUserId: stored.authorUserId,
            authorName: stored.authorName,
            text: stored.text,
            lineId: stored.lineId,
          },
          {
            authorKind: MANAGER_CHAT_AUTHOR.PERSON,
            authorUserId: owner,
            authorName: "Ada Lovelace",
            text: body.text,
            lineId: line.id,
          },
        );
      }),
  );

  it.effect("a member who messages a teammate's Manager follows it with their machines on", () =>
    Effect.gen(function* () {
      const agentSessions = fakeAgentSessions();

      const { owner, other, task, agent, ask } = yield* messagedAgent(agentSessions, {
        running: false,
      });

      yield* joinWorkspace(task.workspaceId, other);

      yield* (yield* Database)
        .update(agentTable)
        .set({ kind: AGENT_KIND.MANAGER, taskId: null })
        .where(eq(agentTable.id, agent.id));

      const body = { text: "Check my Mac's checkout.", clientKey: randomUUID() };

      const sent = yield* ask(
        request(AGENT_CHAT_MESSAGES, other, { method: "POST", id: agent.id, body }),
      );

      assert.equal(sent.status, HOSTED_HTTP_STATUS.ACCEPTED, JSON.stringify(sent.body));
      const followers = Option.getOrThrow(yield* listAgentFollowers(owner, agent.id));

      assert.deepEqual(
        Object.fromEntries(followers.map((follower) => [follower.userId, follower.machines])),
        { [owner]: true, [other]: true },
      );
    }),
  );

  it.effect(
    "a person's chat message to a Manager whose turn was lost is handed again under the same header, read from the chat, when Try again resends it",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();

        const { owner, agent, ask, target, writer, task } = yield* messagedAgent(agentSessions, {
          running: false,
        });

        const db = yield* Database;
        yield* db.update(user).set({ name: "Ada Lovelace" }).where(eq(user.id, owner));

        yield* db
          .update(agentTable)
          .set({ kind: AGENT_KIND.MANAGER })
          .where(eq(agentTable.id, agent.id));

        const sent = readAnswer(
          agentChatSendAnswerSchema,
          HOSTED_HTTP_STATUS.ACCEPTED,
          yield* ask(
            request(AGENT_CHAT_MESSAGES, owner, {
              method: "POST",
              id: agent.id,
              body: { text: "Ship the invites.", clientKey: randomUUID() },
            }),
          ),
        );

        // The turn the line queued is lost before its runner reads it, as a launch that failed leaves it.
        yield* TestClock.adjust(Duration.seconds(1));
        yield* settleRunnerLostTurns(
          writer,
          target.conversationId,
          yield* Clock.currentTimeMillis,
          "the sandbox could not be opened",
        );
        yield* TestClock.adjust(Duration.seconds(1));

        readAnswer(
          agentMessageAnswerSchema,
          HOSTED_HTTP_STATUS.ACCEPTED,
          yield* ask(
            messageAs(owner, agent.id, { text: "Try again", clientKey: randomUUID(), retry: true }),
          ),
        );

        const handed = [
          adaHeading(task.workspaceId, owner, sent.messageId),
          text("Ship the invites."),
        ];

        assert.deepEqual(
          agentSessions.sent.map((each) => each.message.message),
          [handed, handed],
        );
      }),
  );

  it.effect(
    "a person's typed message sent as any message, as released apps send a Manager's chat, lands in a Manager's chat beside its line and is handed under the chat's header, while one to an agent that is no Manager writes no chat",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();
        const opened = yield* openTask({ agentSessions });
        const { owner, ask } = opened;
        const manager = (yield* agentStartedOn(opened, agentSessions, { running: false })).agent;
        const coder = (yield* agentStartedOn(opened, agentSessions, { running: false })).agent;
        const db = yield* Database;
        yield* db.update(user).set({ name: "Ada Lovelace" }).where(eq(user.id, owner));

        yield* db
          .update(agentTable)
          .set({ kind: AGENT_KIND.MANAGER })
          .where(eq(agentTable.id, manager.id));

        const sends = agentSessions.sent.length;

        for (const agent of [manager, coder]) {
          readAnswer(
            agentMessageAnswerSchema,
            HOSTED_HTTP_STATUS.ACCEPTED,
            yield* ask(
              messageAs(owner, agent.id, { text: "Ship the invites.", clientKey: randomUUID() }),
            ),
          );
        }

        const [written] = yield* readManagerChatPage(owner, manager.id, { limit: 10 });
        assert.ok(written, "the Manager's chat holds the message");

        assert.deepEqual(
          {
            authorKind: written.authorKind,
            authorUserId: written.authorUserId,
            text: written.text,
            linked: written.lineId !== null,
          },
          {
            authorKind: MANAGER_CHAT_AUTHOR.PERSON,
            authorUserId: owner,
            text: "Ship the invites.",
            linked: true,
          },
        );

        assert.deepEqual(
          agentSessions.sent.slice(sends).map((each) => each.message.message),
          [
            [adaHeading(opened.task.workspaceId, owner, written.id), text("Ship the invites.")],
            "Ship the invites.",
          ],
        );

        assert.deepEqual(
          yield* db
            .select({ id: managerChatMessage.id })
            .from(managerChatMessage)
            .where(eq(managerChatMessage.agentId, coder.id)),
          [],
        );
      }),
  );

  it.effect(
    "every file of a person's message to a Manager lands in the chat's message under its name, by the reference its line keeps it under: a pasted text file by its bytes, a picture by the id it was kept as",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();

        const { owner, agent, ask, target } = yield* messagedAgent(agentSessions, {
          running: false,
        });

        const db = yield* Database;

        yield* db
          .update(agentTable)
          .set({ kind: AGENT_KIND.MANAGER })
          .where(eq(agentTable.id, agent.id));

        readAnswer(
          agentMessageAnswerSchema,
          HOSTED_HTTP_STATUS.ACCEPTED,
          yield* ask(
            messageAs(owner, agent.id, {
              text: "Read this.",
              clientKey: randomUUID(),
              attachments: [
                // "hello" in base64.
                { name: "notes.txt", mediaType: AGENT_ATTACHMENT_TYPE.TEXT, data: "aGVsbG8=" },
                {
                  name: "flow.png",
                  mediaType: AGENT_ATTACHMENT_TYPE.PNG,
                  data: Buffer.from(SIZED_PNG).toString("base64"),
                },
              ],
            }),
          ),
        );

        const [written] = yield* readManagerChatPage(owner, agent.id, { limit: 10 });

        const kept = yield* db
          .select({ id: attachment.id })
          .from(attachment)
          .where(eq(attachment.conversationId, target.conversationId));

        assert.deepEqual(written?.attachments, [
          { name: "notes.txt", mediaType: "text/plain", url: "data:text/plain;base64,aGVsbG8=" },
          { id: kept[0]?.id, mediaType: "image/png", name: "flow.png" },
        ]);
      }),
  );

  it.effect(
    "a file sent with a reply in one of a Manager's chat's threads lands on the reply's own row, in that thread, and a released client's broadcast is taken and ignored",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();
        const { owner, agent, ask } = yield* messagedAgent(agentSessions, { running: false });
        const db = yield* Database;

        yield* db
          .update(agentTable)
          .set({ kind: AGENT_KIND.MANAGER })
          .where(eq(agentTable.id, agent.id));

        const root = readAnswer(
          agentChatSendAnswerSchema,
          HOSTED_HTTP_STATUS.ACCEPTED,
          yield* ask(
            request(AGENT_CHAT_MESSAGES, owner, {
              method: "POST",
              id: agent.id,
              body: { text: "Ship the invites.", clientKey: randomUUID() },
            }),
          ),
        );

        readAnswer(
          agentChatSendAnswerSchema,
          HOSTED_HTTP_STATUS.ACCEPTED,
          yield* ask(
            request(AGENT_CHAT_MESSAGES, owner, {
              method: "POST",
              id: agent.id,
              body: {
                text: "Here's the list.",
                clientKey: randomUUID(),
                threadRoot: root.messageId,
                broadcast: true,
                // "hello" in base64.
                attachments: [
                  { name: "invites.txt", mediaType: AGENT_ATTACHMENT_TYPE.TEXT, data: "aGVsbG8=" },
                ],
              },
            }),
          ),
        );

        const page = yield* readManagerChatPage(owner, agent.id, { limit: 10 });
        const reply = page.find((message) => message.text === "Here's the list.");

        assert.deepEqual(
          {
            threadRoot: reply?.threadRoot,
            broadcast: reply?.broadcast,
            attachments: reply?.attachments,
          },
          {
            threadRoot: root.messageId,
            broadcast: false,
            attachments: [
              {
                name: "invites.txt",
                mediaType: "text/plain",
                url: "data:text/plain;base64,aGVsbG8=",
              },
            ],
          },
        );
      }),
  );

  it.effect(
    "no Manager's chat is written by an account outside its workspace, nor through an agent that is no Manager",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();
        const opened = yield* openTask({ agentSessions });
        const { owner, other, ask } = opened;
        const { agent } = yield* agentStartedOn(opened, agentSessions, { running: false });
        const coder = yield* agentStartedOn(opened, agentSessions, { running: false });
        const db = yield* Database;

        yield* db
          .update(agentTable)
          .set({ kind: AGENT_KIND.MANAGER })
          .where(eq(agentTable.id, agent.id));

        const sends = agentSessions.sent.length;
        const notFound = refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND);

        const chatSend = (bearer: string, agentId: string) =>
          ask(
            request(AGENT_CHAT_MESSAGES, bearer, {
              method: "POST",
              id: agentId,
              body: { text: "Ship the invites.", clientKey: randomUUID() },
            }),
          );

        assert.deepEqual(yield* chatSend(other, agent.id), notFound);
        assert.deepEqual(yield* chatSend(owner, coder.agent.id), notFound);
        assert.equal(agentSessions.sent.length, sends);
        assert.deepEqual(yield* readManagerChatPage(owner, agent.id, { limit: 10 }), []);
      }),
  );

  it.effect(
    "a member's reaction on a Manager's chat message, of any emoji by any of its Slack names, stands once however often it is given, comes off as asked, and opens no turn; none lands of a name no emoji has, from outside the workspace, or on a message the chat holds none of",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();
        const opened = yield* openTask({ agentSessions });
        const { owner, other, ask } = opened;
        const { agent } = yield* agentStartedOn(opened, agentSessions, { running: false });
        const db = yield* Database;

        yield* db
          .update(agentTable)
          .set({ kind: AGENT_KIND.MANAGER })
          .where(eq(agentTable.id, agent.id));

        yield* writeManagerChatMessage(owner, {
          agentId: agent.id,
          id: "m1",
          clientKey: randomUUID(),
          authorKind: MANAGER_CHAT_AUTHOR.AGENT,
          authorUserId: null,
          authorName: "Manager",
          text: "The invites are out.",
          attachments: [],
          inReplyTo: null,
          broadcast: false,
          turnId: null,
          lineId: null,
          now: new Date(yield* Clock.currentTimeMillis),
        });

        const sends = agentSessions.sent.length;

        const react = (
          bearer: string,
          messageId: string,
          reacted: boolean,
          kind: string = MANAGER_CHAT_REACTION.THUMBS_UP,
        ) =>
          ask(
            request(chatReactionPath(messageId), bearer, {
              method: "POST",
              id: agent.id,
              body: { kind, reacted },
            }),
          );

        const changed = (bearer: string, reacted: boolean, kind?: string) =>
          Effect.map(
            react(bearer, "m1", reacted, kind),
            (answered) =>
              readAnswer(managerChatReactAnswerSchema, HOSTED_HTTP_STATUS.OK, answered).changed,
          );

        // Note that `+1` is Slack's own name for 👍, which the reaction stands under as `thumbsup`.
        const given = [
          yield* changed(owner, true),
          yield* changed(owner, true, "+1"),
          yield* changed(owner, true, "tada"),
        ];

        const standing = yield* readManagerChatReactions(owner, agent.id, ["m1"]);
        const takenOff = [yield* changed(owner, false), yield* changed(owner, false, "tada")];
        const notFound = refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND);
        const invalid = refusal(HOSTED_HTTP_STATUS.BAD_REQUEST, HOSTED_API_ERROR.INVALID_REQUEST);

        assert.deepEqual(given, [true, false, true]);
        assert.deepEqual(
          standing.get("m1")?.map((reaction) => reaction.kind),
          ["thumbsup", "tada"],
        );
        assert.deepEqual(takenOff, [true, true]);
        assert.deepEqual(yield* react(owner, "m1", true, "no_such_emoji"), invalid);
        assert.deepEqual(yield* react(other, "m1", true), notFound);
        assert.deepEqual(yield* react(owner, "nope", true), notFound);
        assert.equal((yield* readManagerChatReactions(owner, agent.id, ["m1"])).size, 0);
        assert.equal(agentSessions.sent.length, sends);
      }),
  );

  it.effect(
    "a member's edit of their own Manager chat message changes it in place and tells the Manager its words before and after in a turn of their own, dropping nothing; none edits another's message",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();
        const opened = yield* openTask({ agentSessions });
        const { owner, other, ask } = opened;
        const { agent } = yield* agentStartedOn(opened, agentSessions, { running: false });
        const db = yield* Database;

        yield* db
          .update(agentTable)
          .set({ kind: AGENT_KIND.MANAGER })
          .where(eq(agentTable.id, agent.id));

        const now = new Date(yield* Clock.currentTimeMillis);

        const write = (id: string, author: ManagerChatAuthor, text: string) =>
          writeManagerChatMessage(owner, {
            agentId: agent.id,
            id,
            clientKey: randomUUID(),
            authorKind: author,
            authorUserId: author === MANAGER_CHAT_AUTHOR.PERSON ? owner : null,
            authorName: author === MANAGER_CHAT_AUTHOR.PERSON ? "Ada" : "Manager",
            text,
            attachments: [],
            inReplyTo: null,
            broadcast: false,
            turnId: null,
            lineId: null,
            now,
          });

        yield* write("m1", MANAGER_CHAT_AUTHOR.PERSON, "Send the invites Friday.");
        yield* write("m2", MANAGER_CHAT_AUTHOR.AGENT, "Will do.");
        const handed = () => agentSessions.sent.length;
        const before = handed();

        const edit = (bearer: string, messageId: string, text: string, clientKey = randomUUID()) =>
          ask(
            request(chatMessagePath(messageId), bearer, {
              method: "PATCH",
              id: agent.id,
              body: { text, clientKey },
            }),
          );

        const changed = (text: string) =>
          Effect.map(
            edit(owner, "m1", text),
            (answered) =>
              readAnswer(managerChatEditAnswerSchema, HOSTED_HTTP_STATUS.OK, answered).changed,
          );

        const edited = yield* changed("Send the invites Monday.");
        const told = handed();
        const again = yield* changed("Send the invites Monday.");

        assert.deepEqual([edited, again], [true, false]);
        assert.equal(told, before + 1, "the edit opens the Manager a turn");
        assert.equal(handed(), told, "words as they stand tell the Manager nothing");

        const words = JSON.stringify(agentSessions.sent.at(-1)?.message);
        assert.ok(words.includes("edited message m1"), words);
        assert.ok(words.includes("Before:\\nSend the invites Friday."), words);
        assert.ok(words.includes("After:\\nSend the invites Monday."), words);

        const chat = yield* readManagerChatPage(owner, agent.id, { limit: 10 });

        assert.deepEqual(
          chat.map((message) => [message.id, message.text, message.editedAt !== null]),
          [
            ["m2", "Will do.", false],
            ["m1", "Send the invites Monday.", true],
          ],
        );
        assert.deepEqual(
          yield* edit(owner, "m2", "Won't do."),
          refusal(HOSTED_HTTP_STATUS.FORBIDDEN, HOSTED_API_ERROR.NOT_PERMITTED),
        );
        assert.deepEqual(
          yield* edit(other, "m1", "Never mind."),
          refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
        );
      }),
  );
});
