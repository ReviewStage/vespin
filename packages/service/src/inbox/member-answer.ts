import type { DatabaseServices } from "@repo/database/core/query";
import {
  type Agent,
  readAgent,
  readVisibleAgentWorkspace,
} from "@repo/database/models/agent-store";
import { readAccountNames } from "@repo/database/models/workspace-store";
import { writeReceiptUndone } from "@repo/database/models/write-receipts";
import type { LineSender, StoreWriter } from "@repo/database/models/writer";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import type { AgentAttachment } from "@repo/features/agent-wire";
import {
  chatAnswerMessage,
  INBOX_ASK,
  type InboxAnswers,
  type InboxItem,
  type InboxReply,
  type InboxSetupAsk,
  type InboxSlackAuthor,
  inboxAnswerHeard,
  inboxAnswerMessage,
  inboxAnswersReply,
  inboxHeardMessage,
  inboxTodoTicks,
} from "@repo/features/inbox-wire";
import { setupAnsweredWords } from "@repo/features/setup-card-model";
import { MESSAGE_CHANNEL, THREAD_LINE_EVENT, type ThreadLineMetadata } from "@repo/wire";
import { Effect, Option } from "effect";
import { inboxReplyChat } from "../agents/coder-host/manager-chat-line.js";
import { chatThreadNote } from "../agents/coder-host/manager-chat-row.js";
import { routedSessions } from "../agents/coder-host/runtime-sessions.js";
import {
  agentTakingMessage,
  STEER_OUTCOME,
  type SteerChat,
  steerAgent,
} from "../agents/coder-host/steer.js";
import type { TypedTurn } from "../agents/sessions/agent-sessions.js";
import { memberSenderOf } from "../auth/caller-connection.js";
import { reconsiderRunArchive } from "../automations/run-archive.js";
import { recordServerEventIn, SERVER_EVENT } from "../events/server-events.js";
import { afterResponse } from "../http/after-response.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";
import { logStoreFailure } from "../http/store-failure.js";
import { pushChatMentions, pushThreadSettled } from "../push/inbox-pushes.js";
import { refreshItemWaitersAfterResponse } from "../push/live-activities.js";
import { postChatAnswerToSlack, redrawChatAskInSlack } from "../slack/slack-chat-mirror.js";
import {
  answerInboxAsk,
  INBOX_ASK_ANSWER,
  type InboxAnswerRefusal,
  type InboxAskAnswered,
  inboxItemWaitsOn,
  readInboxItem,
  withdrawInboxAnswer,
} from "./inbox-store.js";

const ANSWER_SETTLED = {
  UNDONE_ON_REFUSAL: "undone-on-refusal",
  KEPT: "kept",
} as const;

type AnswerSettled = (typeof ANSWER_SETTLED)[keyof typeof ANSWER_SETTLED];

export function retiredRefusal(refusal: HostedRefusal): boolean {
  return refusal.error === HOSTED_REFUSAL.AGENT_RETIRED.error;
}

export function threadSettled(itemId: string) {
  return Effect.andThen(
    afterResponse("a settled thread's push", pushThreadSettled(itemId)),
    afterResponse("a settled ask's Slack post", redrawChatAskInSlack(itemId)),
  );
}

export function replyMentionsPushed(
  userId: string,
  agentId: string,
  chat: SteerChat | undefined,
  outcome: Effect.Success<ReturnType<typeof steerAgent>>,
) {
  return chat?.text === undefined || outcome === STEER_OUTCOME.REPEATED
    ? Effect.void
    : afterResponse(
        "a chat reply's mention pushes",
        pushChatMentions(userId, agentId, { id: chat.id, text: chat.text }),
      );
}

export function settledForAgent(agentId: string, itemId: string) {
  return Effect.andThen(threadSettled(itemId), reconsiderRunArchive(agentId));
}

export function waiterRefreshedAround<A, E, R>(
  itemId: string,
  write: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R | DatabaseServices> {
  return Effect.gen(function* () {
    const waiter = yield* inboxItemWaitsOn(itemId).pipe(
      Effect.catch((failure) =>
        Effect.as(
          Effect.logWarning(`an inbox item's waiter was not read: ${failure._tag}`),
          Option.none<string>(),
        ),
      ),
    );

    const written = yield* write;
    yield* refreshItemWaitersAfterResponse(itemId, Option.getOrNull(waiter));

    return written;
  });
}

export function threadLine(event: ThreadLineMetadata["event"], itemId: string): ThreadLineMetadata {
  return {
    channel: MESSAGE_CHANNEL.THREAD,
    event,
    item_id: itemId,
  };
}

export function agentHearing(userId: string, agentId: string) {
  return hostedStoreOrUnavailable(agentTakingMessage(userId, agentId, readAgent));
}

export interface HeardFrom {
  readonly sender: LineSender;
  readonly lead: string;
  readonly slackAuthor: InboxSlackAuthor;
}

export const handedAnswer = /* @__PURE__ */ Effect.fnUntraced(function* (
  writer: Effect.Effect<StoreWriter>,
  userId: string,
  item: Pick<InboxItem, "id" | "agentId" | "key">,
  message: {
    readonly text: string;
    readonly clientKey: string;
    readonly attachments: readonly AgentAttachment[];
    readonly sender?: LineSender | undefined;
    readonly pressedBy?: string | undefined;
  },
  counted: Effect.Effect<void, never, DatabaseServices>,
  asChat?: ChatSaid,
  heardFrom?: HeardFrom,
  settled: AnswerSettled = ANSWER_SETTLED.UNDONE_ON_REFUSAL,
) {
  const { text, clientKey, attachments } = message;
  const { id: itemId, agentId } = item;

  const handedOver = Effect.gen(function* () {
    const agent = yield* agentHearing(userId, agentId);

    if (Option.isNone(agent)) return yield* Effect.fail(HOSTED_REFUSAL.AGENT_RETIRED);
    const agentSessions = yield* routedSessions<TypedTurn>(userId);

    const heard = yield* heardAs(
      userId,
      agent.value,
      { text, clientKey, askKey: item.key },
      asChat,
    );

    const outcome = yield* steerAgent(agentSessions, writer, userId, agent.value, {
      ...heard,
      ...(heardFrom === undefined ? undefined : { text: `${heardFrom.lead}\n\n${heard.text}` }),
      attachments,
      clientKey,
      sender: message.sender ?? heardFrom?.sender ?? (yield* memberSenderOf(userId)),
      pressedBy: message.pressedBy,
      metadata: threadLine(THREAD_LINE_EVENT.ANSWER, itemId),
    });

    if (heardFrom === undefined) {
      yield* replyMentionsPushed(
        userId,
        agentId,
        "chat" in heard ? heard.chat : undefined,
        outcome,
      );
    }
  });

  const handed = Effect.catchIf(handedOver, retiredRefusal, () => Effect.void);

  yield* settled === ANSWER_SETTLED.KEPT
    ? Effect.catch(handed, (refusal) =>
        Effect.logWarning("a settled setup card's agent was not woken", {
          refusal: refusal.error,
        }),
      )
    : Effect.onError(handed, () =>
        waiterRefreshedAround(
          itemId,
          withdrawInboxAnswer(userId, itemId, clientKey, writeReceiptUndone),
        ).pipe(Effect.tapError(logStoreFailure), Effect.ignore),
      );
  yield* counted;
  yield* settledForAgent(agentId, itemId);
});

export interface MemberAnswer {
  readonly text: string;
  readonly clientKey: string;
  readonly attachments: readonly AgentAttachment[];
  readonly answers: InboxAnswers;
  readonly id?: string | undefined;
  readonly heardFrom?: HeardFrom | undefined;
  readonly inSlack?: boolean | undefined;
  readonly refusalOf?: InboxAnswerRefusal | undefined;
}

export const answerRecorded = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  itemId: string,
  sent: MemberAnswer,
) {
  const { text, clientKey, attachments, answers, id, refusalOf, heardFrom } = sent;
  const stored = yield* hostedStoreOrUnavailable(readInboxItem(userId, itemId));

  if (Option.isNone(stored)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  yield* agentHearing(userId, stored.value.item.agentId);

  const answered = yield* hostedStoreOrUnavailable(
    answerInboxAsk(
      userId,
      itemId,
      {
        answers,
        text,
        clientKey,
        files: attachments,
        id,
        slackAuthor: heardFrom?.slackAuthor,
      },
      refusalOf,
    ),
  );

  if (Option.isNone(answered)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return answered.value;
});

export const recordedAnswerHanded = /* @__PURE__ */ Effect.fnUntraced(function* (
  writer: Effect.Effect<StoreWriter>,
  userId: string,
  itemId: string,
  sent: MemberAnswer,
  recorded: InboxAskAnswered,
) {
  const { text, clientKey, attachments, answers, heardFrom } = sent;
  const { item, outcome, refusal, txid } = recorded;
  const writtenIn = txid === undefined ? {} : { txid };

  if (outcome === INBOX_ASK_ANSWER.NOT_OPEN || outcome === INBOX_ASK_ANSWER.REFUSED) {
    return { item, outcome, ...(refusal === undefined ? undefined : { refusal }), ...writtenIn };
  }

  const counted =
    outcome === INBOX_ASK_ANSWER.TAKEN
      ? Effect.andThen(
          recordServerEventIn(
            SERVER_EVENT.INBOX_ANSWER_SEND,
            userId,
            readVisibleAgentWorkspace(userId, item.agentId),
            {},
          ),
          recordServerEventIn(
            SERVER_EVENT.THREAD_POST,
            userId,
            readVisibleAgentWorkspace(userId, item.agentId),
            { answered_ask: true, has_media: attachments.length > 0 },
          ),
        )
      : Effect.void;

  const reply = inboxAnswersReply(answers, text);
  const asked = recorded.ask;
  const setup = asked?.type === INBOX_ASK.SETUP;

  const mirrored =
    sent.inSlack !== true
      ? afterResponse("an answer's Slack post", postChatAnswerToSlack(itemId))
      : Effect.void;

  if (!setup && !inboxAnswerHeard(item, reply, attachments)) {
    yield* counted;
    yield* settledForAgent(item.agentId, itemId);
    yield* mirrored;

    return { item, outcome, ...writtenIn };
  }

  if (asked?.type === INBOX_ASK.SETUP) {
    yield* handedAnswer(
      writer,
      userId,
      item,
      {
        text: yield* setupHeard(userId, item, asked, reply),
        clientKey,
        attachments,
        sender: { kind: MESSAGE_SENDER.APP },
        pressedBy: userId,
      },
      counted,
      undefined,
      undefined,
      ANSWER_SETTLED.KEPT,
    );
    yield* mirrored;

    return { item, outcome, ...writtenIn };
  }

  const todo = inboxTodoTicks(item, answers, asked);
  const message = inboxAnswerMessage(item, reply, todo);
  const asChat = { item, note: text, said: chatAnswerMessage(item, reply, todo) };

  yield* handedAnswer(
    writer,
    userId,
    item,
    { text: message, clientKey, attachments },
    counted,
    asChat,
    heardFrom,
  );
  yield* mirrored;

  return { item, outcome, ...writtenIn };
});

const FORMER_MEMBER = "A former member";

const setupHeard = (
  userId: string,
  item: Pick<InboxItem, "key" | "title">,
  ask: InboxSetupAsk,
  reply: InboxReply,
) =>
  Effect.map(
    readAccountNames([userId]).pipe(
      Effect.tapError(logStoreFailure),
      Effect.orElseSucceed(() => new Map<string, string>()),
    ),
    (names) =>
      inboxHeardMessage(
        item,
        setupAnsweredWords(ask, reply.reply, names.get(userId) ?? FORMER_MEMBER),
      ),
  );

export const answeredAsMember = /* @__PURE__ */ Effect.fnUntraced(function* (
  writer: Effect.Effect<StoreWriter>,
  userId: string,
  itemId: string,
  sent: MemberAnswer,
) {
  const recorded = yield* answerRecorded(userId, itemId, sent);

  return yield* recordedAnswerHanded(writer, userId, itemId, sent, recorded);
});

interface ChatSaid {
  readonly item: InboxItem;
  readonly note: string;
  readonly said: string;
}

export const heardAs = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  agent: Agent,
  line: { readonly text: string; readonly clientKey: string; readonly askKey?: string },
  asChat: ChatSaid | undefined,
) {
  const chat =
    asChat === undefined
      ? undefined
      : yield* replyChatOf(userId, agent, asChat.item, {
          text: asChat.note,
          clientKey: line.clientKey,
        });

  if (chat !== undefined && asChat !== undefined) return { text: asChat.said, chat };

  if (line.askKey === undefined) return { text: line.text };

  return { text: `${line.text}${yield* chatThreadNote(agent, line.askKey)}` };
});

export function replyChatOf(
  userId: string,
  agent: Agent,
  item: InboxItem,
  reply: {
    readonly text: string;
    readonly clientKey: string;
  },
) {
  const written = item.thread?.findLast((message) => message.clientKey === reply.clientKey);

  return written === undefined
    ? Effect.succeed(undefined)
    : inboxReplyChat(userId, agent, item.key, {
        text: reply.text,
        inboxMessageId: written.id,
      });
}
