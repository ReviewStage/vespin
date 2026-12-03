/**
 * agents-app-inbox.test.ts -- the developer's inbox through the hosted router, over a fake harness.
 */

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import {
  createAutomation,
  recordAutomationRun,
  settleAutomationRun,
} from "@repo/database/models/automation-store";
import { readMessageByClientId } from "@repo/database/models/message-reads";
import { claimRuntimeSession } from "@repo/database/models/recorded-session";
import { saveDescriptionText, updateTask } from "@repo/database/models/task-store";
import { getTestDB, startTask } from "@repo/database/testing";
import { HOSTED_API_ERROR } from "@repo/features";
import {
  ACCOUNT_INBOX_ARCHIVED,
  accountInboxAnswerSchema,
} from "@repo/features/account-inbox-wire";
import { agentMessagesAnswerSchema } from "@repo/features/agent-wire";
import {
  AUTOMATION_ACTION,
  AUTOMATION_DEFAULT_GUARDS,
  AUTOMATION_FIRING,
  AUTOMATION_RUN_REASON,
  AUTOMATION_RUN_STATUS,
  AUTOMATION_TRIGGER,
} from "@repo/features/automation-wire";
import {
  INBOX_APPROVAL_OPTION,
  INBOX_ASK,
  INBOX_IMAGE_TYPE,
  INBOX_REPLY,
  inboxAnswerSchema,
  inboxItemHomeSchema,
  inboxReadAllSchema,
  inboxReadStateSchema,
  inboxTakenBackSchema,
} from "@repo/features/inbox-wire";
import { TASK_STATUS } from "@repo/features/task-wire";
import type { WireBoundaryInput } from "@repo/wire";
import { sentLineId } from "@repo/wire/host-ids";
import { DateTime, Effect, Option, Result } from "effect";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import type { InboxTitleModelOf } from "../inbox/inbox-procedures.js";
import { answerInboxAsk, postInboxThread } from "../inbox/inbox-store.js";
import {
  ACCOUNT_INBOX,
  AGENT_MESSAGES,
  fakeAgentSessions,
  INBOX_ATTACHMENT,
  INBOX_CLOSE,
  INBOX_ITEM,
  INBOX_ITEM_READ,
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
  sessionCookieOf,
  startedAgent,
  TASK_INBOX,
  type ThreadPost,
  userTexts,
} from "../testing/agents-app-support.js";
import { openedPagePolicy, SANDBOXED_PAGE } from "../testing/content-policy.js";
import { harnessFor } from "../testing/native-harness-fake.js";

it.layer(getTestDB())("the developer's inbox", (it) => {
  /** The owner's task with one agent started on it, its session claimed so a message reaches it, and the inbox as each side sees it. */
  const openInbox = (agentSessions = fakeAgentSessions(), titleModel?: InboxTitleModelOf) =>
    Effect.gen(function* () {
      const opened = yield* openTask({
        agentSessions,
        ...(titleModel === undefined ? undefined : { titleModel }),
      });

      const { agent, target } = yield* startedAgent(opened.owner, opened.task.id, opened.ask);
      const sessionId = agentSessions.opened[0]?.sessionId ?? "";
      assert.equal(yield* claimRuntimeSession(target, sessionId, yield* DateTime.nowAsDate), true);
      const owned = { userId: opened.owner, taskId: opened.task.id, agentId: agent.id };

      /** A thread posted for the agent, as its tool posts one, with the pictures its words name read. */
      const post = (value: ThreadPost, pictures?: Parameters<typeof postInboxThread>[2]) =>
        postInboxThread(owned, value, pictures).pipe(Effect.provide(opened.blobs.layer));

      /** The task's inbox as the owner reads it past the cursor. */
      const read = (after?: string) =>
        Effect.map(
          opened.ask(
            request(TASK_INBOX, opened.owner, {
              id: opened.task.id,
              ...(after === undefined ? undefined : { after }),
            }),
          ),
          (answered) => readAnswer(inboxAnswerSchema, HOSTED_HTTP_STATUS.OK, answered),
        );

      /** The owner's nod on a notice, Got it, as the route answers it. */
      const answer = (itemId: string, body: WireBoundaryInput, bearer = opened.owner) =>
        opened.ask(request(INBOX_ITEM, bearer, { method: "POST", id: itemId, body }));

      /** A member's close of an item without an answer, as the route answers it. */
      const close = (itemId: string, body: WireBoundaryInput, bearer = opened.owner) =>
        opened.ask(request(INBOX_CLOSE, bearer, { method: "POST", id: itemId, body }));

      /** A member's own nod or close taken back by its key, as the route answers it. */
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

      /** What waits across the account, as the bearer reads it past the cursor. */
      const waiting = (after?: string, bearer = opened.owner) =>
        Effect.map(
          opened.ask(request(ACCOUNT_INBOX, bearer, after === undefined ? undefined : { after })),
          (answered) => readAnswer(accountInboxAnswerSchema, HOSTED_HTTP_STATUS.OK, answered),
        );

      /** A member's message on an item's thread, as the route answers it. */
      const message = (itemId: string, body: WireBoundaryInput, bearer = opened.owner) =>
        opened.ask(request(INBOX_MESSAGES, bearer, { method: "POST", id: itemId, body }));

      /** The agent's transcript as the owner reads it: the developer's lines, and where it stands. */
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
        target,
        sessionId,
        post,
        read,
        answer,
        close,
        takeBack,
        waiting,
        message,
        transcript,
      };
    });

  const QUESTION = {
    key: "invite-copy",
    title: "What should the invitation email say?",
    body: "The invitation goes out when a teammate is added.",
    ask: { type: INBOX_ASK.ANSWER },
  } as const;

  it.effect(
    "over a browser's session cookie an answer to an item and a message on its thread reach its agent through its harness acting for its starter, each line kept as the thread's",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();
        const { owner, ask, post, sessionId, target } = yield* openInbox(agentSessions);
        const posted = yield* post(QUESTION);
        assert.ok(Result.isSuccess(posted));
        const cookie = sessionCookieOf(owner);
        const keys = { answer: randomUUID(), message: randomUUID() };

        const answered = yield* ask(
          request(INBOX_MESSAGES, undefined, {
            method: "POST",
            id: posted.success.id,
            cookie,
            body: {
              text: "Keep it short.",
              clientKey: keys.answer,
              answers: { ask: openAskOf(posted.success), reply: INBOX_REPLY.ANSWERED },
            },
          }),
        );

        const messaged = yield* ask(
          request(INBOX_MESSAGES, undefined, {
            method: "POST",
            id: posted.success.id,
            cookie,
            body: { text: "Say when it expires, too.", clientKey: keys.message },
          }),
        );

        assert.equal(answered.status, HOSTED_HTTP_STATUS.OK, JSON.stringify(answered.body));
        assert.equal(messaged.status, HOSTED_HTTP_STATUS.OK, JSON.stringify(messaged.body));
        assert.deepEqual(
          agentSessions.sent.map((each) => [each.authorization, each.sessionId]),
          [
            [harnessFor(owner), sessionId],
            [harnessFor(owner), sessionId],
          ],
        );

        const metadataOf = (clientKey: string) =>
          Effect.map(
            readMessageByClientId(owner, target.conversationId, {}, sentLineId(clientKey)),
            (read) => {
              const line = read.ok ? read.value[0]?.message : undefined;

              return line !== undefined && "metadata" in line ? line.metadata : undefined;
            },
          );

        assert.deepEqual(
          [yield* metadataOf(keys.answer), yield* metadataOf(keys.message)],
          [
            { channel: "thread", event: "answer", item_id: posted.success.id },
            {
              channel: "thread",
              event: "message",
              item_id: posted.success.id,
            },
          ],
        );
      }),
  );

  it.effect(
    "the account's inbox answers every open item across its plans with the agent that posted it, a settled plan's among them, and leaves out settled items and another account's",
    () =>
      Effect.gen(function* () {
        const { owner, other, agent, ask, post, waiting } = yield* openInbox();

        const second = yield* startTask(owner, {
          name: "Billing export",
          repository: RELAY_FULL_NAME,
        });

        yield* saveDescriptionText(owner, second.id, SAVED);
        const secondAgent = (yield* startedAgent(owner, second.id, ask)).agent;

        const onSecond = (value: ThreadPost) =>
          postInboxThread({ userId: owner, taskId: second.id, agentId: secondAgent.id }, value);

        yield* post(QUESTION);
        const settled = yield* post({ ...QUESTION, key: "settled", title: "Settled already" });
        assert.ok(Result.isSuccess(settled));
        assert.ok(
          Option.isSome(
            yield* answerInboxAsk(owner, settled.success.id, {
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
        // Each item names its agent as the agent goes by, its title.
        assert.deepEqual(
          all.items.map((item) => [item.title, item.agentTitle]).sort(),
          [
            [QUESTION.title, agent.title],
            ["CSV or JSON?", secondAgent.title],
          ].sort(),
        );

        // Done, the plan settles its open item; one its agent asks on it after waits like any other.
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
    "an older build's archive of a plan settles it and puts nothing away: an item asked on it after still waits and takes an answer, and its archived=include on the account's inbox is taken and changes nothing",
    () =>
      Effect.gen(function* () {
        const { owner, task, ask, post, message, waiting } = yield* openInbox();

        const archivedToo = () =>
          Effect.map(
            ask(request(ACCOUNT_INBOX, owner, { archived: ACCOUNT_INBOX_ARCHIVED.INCLUDE })),
            (answered) => readAnswer(accountInboxAnswerSchema, HOSTED_HTTP_STATUS.OK, answered),
          );

        yield* updateTask(owner, task.id, { status: TASK_STATUS.DONE });
        const posted = yield* post(QUESTION);
        assert.ok(Result.isSuccess(posted));
        const standing = yield* waiting();
        assert.deepEqual(
          standing.items.map((item) => [item.id, item.revision]),
          [[posted.success.id, posted.success.revision]],
        );
        assert.deepEqual(
          standing.tasks.map((each) => [each.taskId, each.items]),
          [[task.id, 1]],
        );
        const included = yield* archivedToo();
        assert.deepEqual(
          { ...included, cursor: standing.cursor, readAt: standing.readAt },
          standing,
        );
        assert.equal(
          (yield* message(posted.success.id, {
            text: "Keep it short.",
            clientKey: randomUUID(),
            answers: { ask: openAskOf(posted.success), reply: INBOX_REPLY.ANSWERED },
          })).status,
          HOSTED_HTTP_STATUS.OK,
        );
        assert.deepEqual((yield* waiting()).items, []);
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

        // Each mark answers the transaction it was written in, which a window following the inbox waits for.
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
    "a run of the account's own automation that failed to start rides the account's inbox read and moves its cursor, as no item, and another account's read carries none",
    () =>
      Effect.gen(function* () {
        const { owner, other, task, waiting } = yield* openInbox();

        const automation = Option.getOrThrow(
          yield* createAutomation(owner, {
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
              options: [
                { label: INBOX_APPROVAL_OPTION.APPROVE },
                { label: INBOX_APPROVAL_OPTION.DECLINE },
              ],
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

        // Note that each read is a browser's, which is piped the bytes, since a native reader is sent to the store.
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
});
