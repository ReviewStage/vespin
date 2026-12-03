/**
 * agents-app-messages.test.ts -- messaging a coding agent through the hosted router: what a message reaches, queues, refuses, and writes to the transcript, over a fake harness.
 */

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { pinAgent, readAgent } from "@repo/database/models/agent-store";
import {
  readManagerChatPage,
  writeManagerChatMessage,
} from "@repo/database/models/manager-chat-messages";
import { readManagerChatReactions } from "@repo/database/models/manager-chat-reactions";
import { createTask, readTask } from "@repo/database/models/task-store";
import { readThreadMarks } from "@repo/database/models/thread-reads";
import { agentPin } from "@repo/database/schemas";
import { agentTable } from "@repo/database/schemas/agent";
import { user } from "@repo/database/schemas/auth";
import { inboxItem } from "@repo/database/schemas/inbox";
import { managerChatMessage } from "@repo/database/schemas/manager-chat-message";
import { conversations } from "@repo/database/schemas/storage";
import { task as taskTable } from "@repo/database/schemas/task";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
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
  AGENT_BOUNDS,
  AGENT_KIND,
  AGENT_MACHINE,
  AGENT_STATUS,
  agentChatSendAnswerSchema,
  agentListAnswerSchema,
  agentMessageAnswerSchema,
  agentMessagesAnswerSchema,
  agentPageAnswerSchema,
  agentThreadRemindAnswerSchema,
  CHECK_SUMMARY,
  PULL_REQUEST_STATE,
} from "@repo/features/agent-wire";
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
import { TASK_STATUS, taskDeleteAnswerSchema } from "@repo/features/task-wire";
import { RUN_ON_MAC_OFF, workspaceToolsAnswerSchema } from "@repo/features/workspace-tools-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { eq } from "drizzle-orm";
import { Clock, Effect, Layer, Option, Queue, Result } from "effect";
import { SERVER_EVENT } from "../events/server-events.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { postInboxThread } from "../inbox/inbox-store.js";
import {
  AGENT,
  AGENT_CHAT_MESSAGES,
  AGENT_INBOX,
  AGENT_MESSAGES,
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
  refusal,
  request,
  SNAPSHOT,
  sessionCookieOf,
  startedAgentOf,
  TASK,
  TASK_AGENTS,
  text,
  userTexts,
} from "../testing/agents-app-support.js";
import { harnessFor } from "../testing/native-harness-fake.js";
import { scriptedSessionSandboxes } from "../testing/session-sandboxes-fake.js";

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
