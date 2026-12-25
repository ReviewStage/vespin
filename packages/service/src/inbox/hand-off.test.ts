import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { memberDb } from "@repo/database/core/scoped-db";
import { ensureChiefOfStaff } from "@repo/database/models/chief-of-staff";
import { readManagerChatMessageByKey } from "@repo/database/models/manager-chat-messages";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { getTestDB, joinWorkspace } from "@repo/database/testing";
import { HOSTED_API_ERROR } from "@repo/features";
import { AGENT_PERMISSION_MODE } from "@repo/features/agent-approval-wire";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_SETTLED_REASON,
  INBOX_STATUS,
  inboxAnsweredSchema,
  inboxAnswerSchema,
} from "@repo/features/inbox-wire";
import { Effect, Option, Result } from "effect";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import {
  fakeAgentSessions,
  openTask,
  readAnswer,
  refusal,
  request,
  startedAgent,
  TASK_INBOX,
} from "../testing/agents-app-support.js";
import { postInboxThread } from "./inbox-store.js";

const INBOX_HAND_OFF = "/api/inbox/{id}/hand-off";

const CHOICE = {
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
  permissionMode: AGENT_PERMISSION_MODE.FULL_ACCESS,
};

const QUESTION = {
  key: "invite-copy",
  title: "What should the invitation email say?",
  body: "The invitation goes out when a teammate is added.",
  ask: { type: INBOX_ASK.ANSWER },
} as const;

const NOTICE = {
  key: "deploy-notice",
  title: "Staging deploy finished",
  body: "Build 42 is live on staging.",
} as const;

const openHandOff = (
  agentSessions = fakeAgentSessions(),
  thread: typeof QUESTION | typeof NOTICE = QUESTION,
) =>
  Effect.gen(function* () {
    const opened = yield* openTask({ agentSessions });
    const { owner, other, task, ask } = opened;
    const { agent } = yield* startedAgent(owner, task.id, ask);

    const posted = yield* postInboxThread(
      { userId: owner, taskId: task.id, agentId: agent.id },
      thread,
    ).pipe(Effect.provide(opened.blobs.layer));

    if (Result.isFailure(posted)) return yield* Effect.die(posted.failure);

    const chief = yield* ensureChiefOfStaff(
      { userId: owner, workspaceId: task.workspaceId },
      CHOICE,
    );

    const handOff = (body: { revision: number; clientKey: string }, bearer = owner) =>
      ask(request(INBOX_HAND_OFF, bearer, { method: "POST", id: posted.success.id, body }));

    const standing = (bearer = owner) =>
      Effect.map(ask(request(TASK_INBOX, bearer, { id: task.id })), (answered) =>
        readAnswer(inboxAnswerSchema, HOSTED_HTTP_STATUS.OK, answered).items.find(
          (item) => item.id === posted.success.id,
        ),
      );

    return {
      owner,
      other,
      task,
      item: posted.success,
      chiefId: Option.getOrThrow(chief),
      handOff,
      standing,
    };
  });

it.layer(getTestDB())("handing an Inbox item to the member's Chief of Staff", (it) => {
  it.effect(
    "settles the item for the member as With Chief of Staff and posts it to their Chief of Staff's chat once, however often it is sent",
    () =>
      Effect.gen(function* () {
        const { owner, item, chiefId, handOff, standing } = yield* openHandOff();
        const clientKey = randomUUID();
        const sent = { revision: item.revision, clientKey };
        const first = readAnswer(inboxAnsweredSchema, HOSTED_HTTP_STATUS.OK, yield* handOff(sent));

        expect(first.taken).toBe(true);
        expect(first.item).toMatchObject({
          status: INBOX_STATUS.CLOSED,
          closedReason: INBOX_SETTLED_REASON.WITH_CHIEF_OF_STAFF,
          closedBy: { userId: owner },
        });
        expect(first.item.thread?.map((message) => message.ask?.status)).toEqual([
          INBOX_ASK_STATUS.WITHDRAWN,
        ]);

        const handed = yield* readManagerChatMessageByKey(
          yield* memberDb(owner),
          chiefId,
          clientKey,
        );

        expect(Option.map(handed, (message) => message.text)).toEqual(
          Option.some(expect.stringContaining(`"${QUESTION.title}"`)),
        );
        expect(Option.map(handed, (message) => message.text)).toEqual(
          Option.some(expect.stringContaining(`threadId ${item.id}`)),
        );

        const again = readAnswer(inboxAnsweredSchema, HOSTED_HTTP_STATUS.OK, yield* handOff(sent));

        expect(again.taken).toBe(true);
        expect((yield* standing())?.status).toBe(INBOX_STATUS.CLOSED);

        const stale = readAnswer(
          inboxAnsweredSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* handOff({ revision: item.revision, clientKey: randomUUID() }),
        );

        expect(stale.taken).toBe(false);
      }),
  );

  it.effect(
    "refuses a teammate who can see the item but is not the one it waits on, and answers an outsider as for an item that does not exist",
    () =>
      Effect.gen(function* () {
        const { other, task, item, handOff, standing } = yield* openHandOff();
        const sent = { revision: item.revision, clientKey: randomUUID() };

        expect(yield* handOff(sent, other)).toEqual(
          refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
        );

        yield* joinWorkspace(task.workspaceId, other);

        expect(yield* handOff(sent, other)).toEqual(
          refusal(HOSTED_HTTP_STATUS.FORBIDDEN, HOSTED_API_ERROR.NOT_PERMITTED),
        );
        expect((yield* standing())?.status).toBe(INBOX_STATUS.OPEN);
      }),
  );

  it.effect(
    "leaves the item open for the member when their Chief of Staff cannot take the hand-off",
    () =>
      Effect.gen(function* () {
        const reach = { reachable: true };
        const { item, handOff, standing } = yield* openHandOff(fakeAgentSessions(reach));
        reach.reachable = false;

        const refused = yield* handOff({ revision: item.revision, clientKey: randomUUID() });

        expect(refused.status).not.toBe(HOSTED_HTTP_STATUS.OK);
        expect(yield* standing()).toMatchObject({
          status: INBOX_STATUS.OPEN,
          thread: [{ ask: { status: INBOX_ASK_STATUS.OPEN } }],
        });
      }),
  );

  it.effect("hands off an open plain notice and delivers it to the member's Chief of Staff", () =>
    Effect.gen(function* () {
      const { owner, item, chiefId, handOff, standing } = yield* openHandOff(undefined, NOTICE);
      const clientKey = randomUUID();

      const answered = readAnswer(
        inboxAnsweredSchema,
        HOSTED_HTTP_STATUS.OK,
        yield* handOff({ revision: item.revision, clientKey }),
      );

      expect(answered.taken).toBe(true);
      expect(answered.item).toMatchObject({
        status: INBOX_STATUS.CLOSED,
        closedReason: INBOX_SETTLED_REASON.WITH_CHIEF_OF_STAFF,
        closedBy: { userId: owner },
      });
      expect((yield* standing())?.status).toBe(INBOX_STATUS.CLOSED);

      const handed = yield* readManagerChatMessageByKey(yield* memberDb(owner), chiefId, clientKey);

      expect(Option.map(handed, (message) => message.text)).toEqual(
        Option.some(expect.stringContaining(`"${NOTICE.title}"`)),
      );
    }),
  );
});
