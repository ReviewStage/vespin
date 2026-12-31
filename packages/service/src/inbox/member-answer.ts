import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import type { MemberDatabase } from "@repo/database/core/scoped-db";
import {
  type Agent,
  readAgent,
  readVisibleAgentWorkspace,
} from "@repo/database/models/agent-store";
import { readAccountName } from "@repo/database/models/workspace-store";
import { withWriteReceiptUndone } from "@repo/database/models/write-receipts";
import type { LineSender, StoreWriter } from "@repo/database/models/writer";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import type { AgentAttachment } from "@repo/features/agent-wire";
import { readersItem } from "@repo/features/inbox-list-model";
import {
  chatAnswerMessage,
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_REPLY,
  type InboxAnswers,
  type InboxItem,
  type InboxReply,
  type InboxSetupAsk,
  type InboxSlackAuthor,
  inboxAnswerHeard,
  inboxAnswerMessage,
  inboxAnswersRefusal,
  inboxAnswersReply,
  inboxHeardMessage,
  inboxTodoTicks,
  threadLineNoted,
} from "@repo/features/inbox-wire";
import { setupAnsweredWords } from "@repo/features/setup-card-model";
import { MESSAGE_CHANNEL, THREAD_LINE_EVENT, type ThreadLineMetadata } from "@repo/wire";
import { Cause, Effect, Option } from "effect";
import { inboxReplyChat } from "../agents/coder-host/manager-chat-line.js";
import { chatThreadNote } from "../agents/coder-host/manager-chat-row.js";
import { routedSessions } from "../agents/coder-host/runtime-sessions.js";
import {
  agentTakingMessage,
  STEER_OUTCOME,
  type SteerChat,
  type SteerLine,
  type SteerWritten,
  steerAgent,
  steerMemberWords,
} from "../agents/coder-host/steer.js";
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
import { pushThreadSettled } from "../push/inbox-pushes.js";
import { refreshItemWaitersAfterResponse } from "../push/live-activities.js";
import type { SlackBlock } from "../slack/slack-bot.js";
import { chatAnswerBlocks } from "../slack/slack-chat-asks.js";
import { postChatAnswerToSlack, redrawChatAskInSlack } from "../slack/slack-chat-mirror.js";
import {
  answerInboxAsk,
  askRepliedTo,
  INBOX_ASK_ANSWER,
  type InboxAnswerRefusal,
  type InboxAskAnswered,
  inboxItemWaitsOn,
  readInboxItem,
  readKeyedAnswers,
  readOpenAsk,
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

export function slackAskRedrawn(itemId: string) {
  return afterResponse("an ask's Slack post", redrawChatAskInSlack(itemId));
}

export function threadSettled(itemId: string) {
  return Effect.andThen(
    afterResponse("a settled thread's push", pushThreadSettled(itemId)),
    slackAskRedrawn(itemId),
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

export function undeliveredUndone<A, R>(
  itemId: string,
  withdraw: Effect.Effect<A, StoreFailure, R>,
): Effect.Effect<void, never, R | DatabaseServices> {
  return waiterRefreshedAround(itemId, withdraw).pipe(
    Effect.tapError(logStoreFailure),
    Effect.ignore,
  );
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
  db: MemberDatabase,
  item: Pick<InboxItem, "id" | "agentId" | "key">,
  message: {
    readonly text: string;
    readonly clientKey: string;
    readonly attachments: readonly AgentAttachment[];
    readonly wroteNow: boolean;
    readonly sender?: LineSender | undefined;
    readonly pressedBy?: string | undefined;
  },
  counted: Effect.Effect<void, never, DatabaseServices>,
  asChat?: ChatSaid,
  heardFrom?: HeardFrom,
  settled: AnswerSettled = ANSWER_SETTLED.UNDONE_ON_REFUSAL,
) {
  const { text, clientKey, attachments, wroteNow } = message;
  const { id: itemId, agentId } = item;

  const handedOver = Effect.gen(function* () {
    const agent = yield* agentHearing(db.userId, agentId);

    if (Option.isNone(agent)) return yield* Effect.fail(HOSTED_REFUSAL.AGENT_RETIRED);
    const agentSessions = yield* routedSessions(db.userId);

    const heard = yield* heardAs(
      db.userId,
      agent.value,
      { text, clientKey, askKey: item.key },
      asChat,
    );

    yield* steerAgent(agentSessions, writer, db.userId, agent.value, {
      ...heard,
      ...(heardFrom === undefined ? undefined : { text: `${heardFrom.lead}\n\n${heard.text}` }),
      attachments,
      clientKey,
      sender: message.sender ?? heardFrom?.sender ?? (yield* memberSenderOf(db.userId)),
      pressedBy: message.pressedBy,
      metadata: threadLine(THREAD_LINE_EVENT.ANSWER, itemId),
    });
  });

  const handed = Effect.catchIf(handedOver, retiredRefusal, () => Effect.void);

  yield* settled === ANSWER_SETTLED.KEPT
    ? Effect.catch(handed, (refusal) =>
        Effect.logWarning("a settled setup card's agent was not woken", {
          refusal: refusal.error,
        }),
      )
    : Effect.onError(handed, () =>
        wroteNow
          ? undeliveredUndone(
              itemId,
              withdrawInboxAnswer(db, itemId, clientKey, withWriteReceiptUndone),
            )
          : Effect.void,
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
  db: MemberDatabase,
  itemId: string,
  sent: MemberAnswer,
) {
  const { text, clientKey, attachments, answers, id, refusalOf, heardFrom } = sent;
  const stored = yield* hostedStoreOrUnavailable(readInboxItem(db, itemId));

  if (Option.isNone(stored)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  yield* agentHearing(db.userId, stored.value.item.agentId);

  const answered = yield* hostedStoreOrUnavailable(
    answerInboxAsk(
      db,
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

function answerOnSlack(itemId: string) {
  return afterResponse("an answer's Slack post", postChatAnswerToSlack(itemId));
}

function answerCounted(
  db: MemberDatabase,
  agentId: string,
  attachments: readonly AgentAttachment[],
) {
  const workspace = readVisibleAgentWorkspace(db.userId, agentId);

  return Effect.andThen(
    recordServerEventIn(SERVER_EVENT.INBOX_ANSWER_SEND, db.userId, workspace, {}),
    recordServerEventIn(SERVER_EVENT.THREAD_POST, db.userId, workspace, {
      answered_ask: true,
      has_media: attachments.length > 0,
    }),
  );
}

export const recordedAnswerHanded = /* @__PURE__ */ Effect.fnUntraced(function* (
  writer: Effect.Effect<StoreWriter>,
  db: MemberDatabase,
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

  const wroteNow = outcome === INBOX_ASK_ANSWER.TAKEN;

  const counted = wroteNow ? answerCounted(db, item.agentId, attachments) : Effect.void;

  const reply = inboxAnswersReply(answers, text);
  const asked = recorded.ask;
  const setup = asked?.type === INBOX_ASK.SETUP;

  const mirrored = sent.inSlack !== true ? answerOnSlack(itemId) : Effect.void;

  if (!setup && !inboxAnswerHeard(item, reply, attachments)) {
    yield* counted;
    yield* settledForAgent(item.agentId, itemId);
    yield* mirrored;

    return { item, outcome, ...writtenIn };
  }

  if (asked?.type === INBOX_ASK.SETUP) {
    yield* handedAnswer(
      writer,
      db,
      item,
      {
        text: yield* setupHeard(db.userId, item, asked, reply),
        clientKey,
        attachments,
        wroteNow,
        sender: { kind: MESSAGE_SENDER.APP },
        pressedBy: db.userId,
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
    db,
    item,
    { text: message, clientKey, attachments, wroteNow },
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
    readAccountName(userId).pipe(
      Effect.tapError(logStoreFailure),
      Effect.orElseSucceed(() => undefined),
    ),
    (name) => inboxHeardMessage(item, setupAnsweredWords(ask, reply.reply, name ?? FORMER_MEMBER)),
  );

export const answeredAsMember = /* @__PURE__ */ Effect.fnUntraced(function* (
  writer: Effect.Effect<StoreWriter>,
  db: MemberDatabase,
  itemId: string,
  sent: MemberAnswer,
) {
  const recorded = yield* answerRecorded(db, itemId, sent);

  return yield* recordedAnswerHanded(writer, db, itemId, sent, recorded);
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

  const note = yield* chatThreadNote(agent, line.askKey);

  return { text: threadLineNoted(line.text, line.askKey, note) };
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

export const wordsAnswerOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  itemId: string,
  said: {
    readonly text: string;
    readonly clientKey: string;
    readonly attachments: readonly AgentAttachment[];
  },
) {
  const replayed = yield* hostedStoreOrUnavailable(readKeyedAnswers(itemId, said.clientKey));

  if (Option.isSome(replayed)) return replayed.value;
  const asking = yield* hostedStoreOrUnavailable(readOpenAsk(db, itemId));

  if (Option.isNone(asking)) return undefined;
  const stored = yield* hostedStoreOrUnavailable(readInboxItem(db, itemId));

  if (Option.isNone(stored) || !readersItem(stored.value.item, db.userId)) return undefined;
  const answers: InboxAnswers = { ask: asking.value.id, reply: INBOX_REPLY.ANSWERED };
  const refusal = inboxAnswersRefusal(asking.value.ask, answers, said.text, said.attachments);

  return refusal === undefined ? answers : undefined;
});

function keptThough(cause: Cause.Cause<HostedRefusal>): boolean {
  return Option.exists(Cause.findErrorOption(cause), (refusal) => refusal.messageKept === true);
}

interface ChatWordsSteered extends SteerWritten {
  readonly answer: readonly SlackBlock[] | undefined;
}

export const steerChatWords = /* @__PURE__ */ Effect.fnUntraced(function* (
  writer: Effect.Effect<StoreWriter>,
  db: MemberDatabase,
  agent: Agent,
  line: Omit<SteerLine, "sender"> & { readonly chat: SteerChat },
  retry = false,
) {
  const { chat, clientKey, text, attachments = [] } = line;
  const said = { text, clientKey, attachments };

  const plain = Effect.map(
    steerMemberWords(writer, db.userId, agent, line, retry),
    (written): ChatWordsSteered => ({ ...written, answer: undefined }),
  );

  if (chat.threadRoot === null) return yield* plain;

  const itemId = yield* hostedStoreOrUnavailable(
    askRepliedTo(
      { userId: agent.userId, agentId: agent.id },
      { threadRoot: chat.threadRoot, clientKey },
    ),
  );

  if (Option.isNone(itemId)) return yield* plain;
  const answers = yield* wordsAnswerOf(db, itemId.value, said);

  if (answers === undefined) return yield* plain;
  const { item, outcome, ask } = yield* answerRecorded(db, itemId.value, { ...said, answers });
  const kept = item.thread?.findLast((message) => message.clientKey === clientKey);

  if (
    outcome === INBOX_ASK_ANSWER.NOT_OPEN ||
    outcome === INBOX_ASK_ANSWER.REFUSED ||
    kept === undefined
  ) {
    return yield* plain;
  }

  const wroteNow = outcome === INBOX_ASK_ANSWER.TAKEN;

  const settled = Effect.andThen(
    wroteNow ? answerCounted(db, agent.id, attachments) : Effect.void,
    settledForAgent(agent.id, item.id),
  );

  const heard = chatAnswerMessage(
    item,
    inboxAnswersReply(answers, text),
    inboxTodoTicks(item, answers, ask),
  );

  const written = yield* steerMemberWords(
    writer,
    db.userId,
    agent,
    {
      ...line,
      text: heard,
      metadata: threadLine(THREAD_LINE_EVENT.ANSWER, item.id),
      chat: { ...chat, text, inboxMessageId: kept.id },
    },
    retry,
  ).pipe(
    Effect.onError((cause) => {
      if (keptThough(cause)) return settled;

      return wroteNow
        ? undeliveredUndone(
            item.id,
            withdrawInboxAnswer(db, item.id, clientKey, withWriteReceiptUndone),
          )
        : Effect.void;
    }),
  );

  yield* settled;

  if (written.outcome === STEER_OUTCOME.QUEUED) {
    yield* answerOnSlack(item.id);
  }

  const answer =
    ask === undefined
      ? undefined
      : chatAnswerBlocks({ ...ask, status: INBOX_ASK_STATUS.ANSWERED }, answers);

  return { ...written, answer } satisfies ChatWordsSteered;
});
