import type { DatabaseServices } from "@repo/database/core/query";
import {
  type Agent,
  readAgent,
  readVisibleAgent,
  readVisibleAgentWorkspace,
} from "@repo/database/models/agent-store";
import { readManagerChatMessage } from "@repo/database/models/manager-chat-messages";
import { readTaskWorkspace } from "@repo/database/models/task-store";
import { withWriteReceipt, writeReceiptUndone } from "@repo/database/models/write-receipts";
import { type LineSender, type StoreWriter, storeWriter } from "@repo/database/models/writer";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import type { AgentAttachment } from "@repo/features/agent-wire";
import { readersItem } from "@repo/features/inbox-list-model";
import {
  chatAnswerMessage,
  chatClosedMessage,
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_CURSOR_START,
  INBOX_REPLY,
  INBOX_STATUS,
  INBOX_TAKE_BACK,
  type InboxAnswers,
  type InboxItem,
  type InboxItemRemindRequest,
  type InboxReadMarkRequest,
  type InboxReply,
  type InboxSlackAuthor,
  inboxAnswerHeard,
  inboxAnswerMessage,
  inboxAnswersRefusal,
  inboxAnswersReply,
  inboxClosedMessage,
  inboxStartTitle,
  inboxThreadMessage,
  inboxTodoTicks,
} from "@repo/features/inbox-wire";
import { READ_MARK } from "@repo/features/read-mark";
import { MESSAGE_CHANNEL, THREAD_LINE_EVENT, type ThreadLineMetadata } from "@repo/wire";
import type { LanguageModel } from "ai";
import { Effect, Option } from "effect";
import type { AccountResolving } from "../agents/agent-reach.js";
import {
  accountInboxPast,
  agentInboxPast,
  taskInboxPast,
} from "../agents/coder-host/inbox-page.js";
import { inboxReplyChat } from "../agents/coder-host/manager-chat-line.js";
import { chatThreadNote } from "../agents/coder-host/manager-chat-row.js";
import { deploymentTitleModel } from "../agents/coder-host/model.js";
import { routedSessions } from "../agents/coder-host/runtime-sessions.js";
import { agentTakingMessage, steerAgent } from "../agents/coder-host/steer.js";
import { titleInboxThread } from "../agents/coder-host/title.js";
import { CODER_TOOL_SET } from "../agents/coder-host/tool-set.js";
import type { TypedTurn } from "../agents/sessions/agent-sessions.js";
import { reconsiderRunArchive } from "../automations/run-archive.js";
import type { HostedEnvironment } from "../environment.js";
import { recordServerEvent, recordServerEventIn, SERVER_EVENT } from "../events/server-events.js";
import { afterResponse } from "../http/after-response.js";
import { ownRowOfClientId } from "../http/client-id.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
  pathUuid,
} from "../http/http-effect.js";
import { logStoreFailure } from "../http/store-failure.js";
import { wordlessShownTo } from "../live/manager-chat-rows.js";
import { accountMiddleware, hosted, writeReceiptMiddleware } from "../orpc/base.js";
import { pushThreadSettled } from "../push/inbox-pushes.js";
import {
  refreshItemWaitersAfterResponse,
  refreshLiveActivitiesAfterResponse,
} from "../push/live-activities.js";
import { postChatAnswerToSlack, redrawChatAskInSlack } from "../slack/slack-chat-mirror.js";
import {
  acknowledgeInboxItem,
  answerInboxAsk,
  closeInboxItemAsMember,
  INBOX_ASK_ANSWER,
  INBOX_MESSAGE_OUTCOME,
  type InboxAnswerRefusal,
  type InboxItemWritten,
  inboxItemWaitsOn,
  markInboxItemRead,
  markInboxItemSeen,
  markInboxItemUnread,
  markInboxItemUnreadFrom,
  postInboxMessage,
  readInboxItem,
  readInboxItemHome,
  readInboxMessageHolder,
  readInboxThreadHolder,
  readKeyedAnswers,
  readOpenAsk,
  remindInboxItem,
  retitleInboxThread,
  type StoredInboxItem,
  startInboxThread,
  withdrawInboxAnswer,
  withdrawInboxClose,
  withdrawInboxMessage,
  withdrawInboxThread,
} from "./inbox-store.js";
import { markInboxAndThreadsRead } from "./manager-threads.js";

export type InboxTitleModelOf = () => Effect.Effect<
  LanguageModel | undefined,
  never,
  HostedEnvironment
>;

export type InboxProcedureSeams = AccountResolving & {
  readonly titleModel?: InboxTitleModelOf | undefined;
};

export type InboxTitleSeams = Pick<InboxProcedureSeams, "titleModel">;

const productionTitleModel: InboxTitleModelOf = () => deploymentTitleModel();

const retitled = (seams: InboxTitleSeams, item: InboxItem, text: string) =>
  Effect.gen(function* () {
    const model = yield* (seams.titleModel ?? productionTitleModel)();

    if (model === undefined) return;
    const title = yield* titleInboxThread(model, text);

    if (Option.isNone(title)) return;
    yield* retitleInboxThread(item.id, item.title, title.value);
  });

function retiredRefusal(refusal: HostedRefusal): boolean {
  return refusal.error === HOSTED_REFUSAL.AGENT_RETIRED.error;
}

const NOD: InboxReply = { reply: INBOX_REPLY.ACKNOWLEDGED };

function threadSettled(itemId: string) {
  return Effect.andThen(
    afterResponse("a settled thread's push", pushThreadSettled(itemId)),
    afterResponse("a settled ask's Slack post", redrawChatAskInSlack(itemId)),
  );
}

function settledForAgent(agentId: string, itemId: string) {
  return Effect.andThen(threadSettled(itemId), reconsiderRunArchive(agentId));
}

function waiterRefreshedAround<A, E, R>(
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

function holdsAsk(item: InboxItem): boolean {
  return (item.thread ?? []).some((message) => message.ask?.status === INBOX_ASK_STATUS.OPEN);
}

const takenNod = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  stored: StoredInboxItem,
  asked: { readonly revision: number; readonly clientKey: string },
) {
  const { item, answerKey } = stored;
  const standing: InboxItemWritten = item;

  if (answerKey === asked.clientKey) return standing;

  if (item.status !== INBOX_STATUS.OPEN || item.revision !== asked.revision) return undefined;

  if (holdsAsk(item)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

  const nodded = yield* hostedStoreOrUnavailable(
    acknowledgeInboxItem(userId, item.id, asked.revision, asked.clientKey),
  );

  return Option.getOrUndefined<InboxItemWritten>(nodded);
});

function threadLine(event: ThreadLineMetadata["event"], itemId: string): ThreadLineMetadata {
  return {
    channel: MESSAGE_CHANNEL.THREAD,
    event,
    item_id: itemId,
  };
}

function agentHearing(userId: string, agentId: string) {
  return hostedStoreOrUnavailable(agentTakingMessage(userId, agentId, readAgent));
}

export interface HeardFrom {
  readonly sender: LineSender;
  readonly lead: string;
  readonly slackAuthor: InboxSlackAuthor;
}

const handedAnswer = /* @__PURE__ */ Effect.fnUntraced(function* (
  writer: Effect.Effect<StoreWriter>,
  userId: string,
  item: Pick<InboxItem, "id" | "agentId" | "key">,
  message: {
    readonly text: string;
    readonly clientKey: string;
    readonly attachments: readonly AgentAttachment[];
  },
  counted: Effect.Effect<void, never, DatabaseServices>,
  asChat?: ChatSaid,
  heardFrom?: HeardFrom,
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

    yield* steerAgent(agentSessions, writer, userId, agent.value, {
      ...heard,
      ...(heardFrom === undefined ? undefined : { text: `${heardFrom.lead}\n\n${heard.text}` }),
      attachments,
      clientKey,
      sender: heardFrom?.sender ?? { kind: MESSAGE_SENDER.MEMBER, userId },
      metadata: threadLine(THREAD_LINE_EVENT.ANSWER, itemId),
    });
  });

  yield* handedOver.pipe(
    Effect.catchIf(retiredRefusal, () => Effect.void),
    Effect.onError(() =>
      waiterRefreshedAround(
        itemId,
        withdrawInboxAnswer(userId, itemId, clientKey, writeReceiptUndone),
      ).pipe(Effect.tapError(logStoreFailure), Effect.ignore),
    ),
  );
  yield* counted;
  yield* settledForAgent(agentId, itemId);
});

export const acknowledgeAsMember = /* @__PURE__ */ Effect.fnUntraced(function* (
  writer: Effect.Effect<StoreWriter>,
  userId: string,
  itemId: string,
  asked: { readonly revision: number; readonly clientKey: string },
) {
  const stored = yield* hostedStoreOrUnavailable(readInboxItem(userId, itemId));

  if (Option.isNone(stored)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  const { clientKey } = asked;

  const counted =
    stored.value.answerKey === clientKey
      ? Effect.void
      : recordServerEventIn(
          SERVER_EVENT.INBOX_ANSWER_SEND,
          userId,
          readVisibleAgentWorkspace(userId, stored.value.item.agentId),
          {},
        );

  const written = yield* takenNod(userId, stored.value, asked);

  if (written === undefined) {
    const now = yield* hostedStoreOrUnavailable(readInboxItem(userId, itemId));

    if (Option.isNone(now)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

    return { item: now.value.item, taken: now.value.answerKey === clientKey };
  }

  const { txid, ...taken } = written;
  const writtenIn = txid === undefined ? {} : { txid };

  if (!inboxAnswerHeard(taken, NOD)) {
    yield* counted;
    yield* settledForAgent(taken.agentId, itemId);

    return { item: taken, taken: true, ...writtenIn };
  }

  yield* handedAnswer(
    writer,
    userId,
    taken,
    { text: inboxAnswerMessage(taken, NOD), clientKey, attachments: [] },
    counted,
  );

  return { item: taken, taken: true, ...writtenIn };
});

export const answerAsMember = /* @__PURE__ */ Effect.fnUntraced(function* (
  writer: Effect.Effect<StoreWriter>,
  userId: string,
  itemId: string,
  sent: {
    readonly text: string;
    readonly clientKey: string;
    readonly attachments: readonly AgentAttachment[];
    readonly answers: InboxAnswers;
    readonly id?: string | undefined;
    readonly heardFrom?: HeardFrom | undefined;
    readonly inSlack?: boolean | undefined;
    readonly refusalOf?: InboxAnswerRefusal | undefined;
  },
) {
  const { text, clientKey, attachments, answers, id, heardFrom, refusalOf } = sent;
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
  const { item, outcome, refusal, txid } = answered.value;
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
  const asked = answered.value.ask;

  const mirrored =
    sent.inSlack !== true
      ? afterResponse("an answer's Slack post", postChatAnswerToSlack(itemId))
      : Effect.void;

  if (asked?.type !== INBOX_ASK.SETUP && !inboxAnswerHeard(item, reply, attachments)) {
    yield* counted;
    yield* settledForAgent(item.agentId, itemId);
    yield* mirrored;

    return { item, outcome, ...writtenIn };
  }

  const todo = inboxTodoTicks(item, answers, asked);
  const message = inboxAnswerMessage(item, reply, todo, asked);
  const asChat = { item, note: text, said: chatAnswerMessage(item, reply, todo, asked) };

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

const answeredByReply = /* @__PURE__ */ Effect.fnUntraced(function* (
  writer: Effect.Effect<StoreWriter>,
  userId: string,
  itemId: string,
  sent: {
    readonly text: string;
    readonly clientKey: string;
    readonly attachments: readonly AgentAttachment[];
    readonly answers: InboxAnswers;
    readonly id?: string | undefined;
    readonly heardFrom?: HeardFrom | undefined;
    readonly inSlack?: boolean | undefined;
  },
) {
  const { item, outcome, ...writtenIn } = yield* answerAsMember(writer, userId, itemId, sent);

  if (outcome === INBOX_ASK_ANSWER.NOT_OPEN || outcome === INBOX_ASK_ANSWER.REFUSED) {
    return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

  return { item, ...writtenIn };
});

const idHeldByNoOther = (userId: string, itemId: string, id: string) =>
  ownRowOfClientId(
    hostedStoreOrUnavailable(readInboxMessageHolder(id)),
    (holder) => holder.userId === userId && holder.itemId === itemId && holder.clientKey === id,
  );

const threadIdHeldByNoOther = (userId: string, agentId: string, id: string) =>
  ownRowOfClientId(
    hostedStoreOrUnavailable(readInboxThreadHolder(id)),
    (holder) => holder.agentId === agentId && holder.userId === userId,
  );

const storedOrNotFound = (userId: string, itemId: string) =>
  Effect.flatMap(hostedStoreOrUnavailable(readInboxItem(userId, itemId)), (found) =>
    Option.match(found, {
      onNone: () => Effect.fail(HOSTED_REFUSAL.NOT_FOUND),
      onSome: (stored) => Effect.succeed(stored),
    }),
  );

export const closeAsMember = /* @__PURE__ */ Effect.fnUntraced(function* (
  writer: Effect.Effect<StoreWriter>,
  userId: string,
  itemId: string,
  asked: {
    readonly revision: number;
    readonly clientKey: string;
    readonly text?: string | undefined;
    readonly attachments?: readonly AgentAttachment[] | undefined;
    readonly id?: string | undefined;
  },
  drawsWordless = false,
) {
  const stored = yield* hostedStoreOrUnavailable(readInboxItem(userId, itemId));

  if (Option.isNone(stored)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  const { revision, clientKey, id } = asked;
  const words = { text: asked.text ?? "", files: asked.attachments ?? [], id };
  const noted = words.text !== "" || words.files.length > 0;
  const { item } = stored.value;

  if (id !== undefined) {
    if (!noted) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

    yield* idHeldByNoOther(userId, itemId, id);
  }

  const closedUnderKey = (standing: StoredInboxItem) =>
    standing.answerKey === clientKey &&
    standing.item.status === INBOX_STATUS.CLOSED &&
    standing.item.closedReason === undefined &&
    standing.item.revision === revision;

  const kept =
    !noted &&
    drawsWordless &&
    item.needsReply &&
    Option.isSome(
      yield* hostedStoreOrUnavailable(readManagerChatMessage(userId, item.agentId, item.key)),
    );

  const note = { ...words, kept };
  const retried = closedUnderKey(stored.value);

  const attempted: InboxItemWritten | undefined = retried
    ? item
    : item.status !== INBOX_STATUS.OPEN || item.revision !== revision
      ? undefined
      : Option.getOrUndefined(
          yield* hostedStoreOrUnavailable(
            closeInboxItemAsMember(userId, itemId, revision, clientKey, note),
          ),
        );

  const reread =
    attempted === undefined
      ? Option.some(yield* storedOrNotFound(userId, itemId))
      : Option.none<StoredInboxItem>();

  const overlapping = Option.filter(reread, closedUnderKey);
  const repeated = retried || Option.isSome(overlapping);

  const written: InboxItemWritten | undefined = Option.match(overlapping, {
    onNone: () => attempted,
    onSome: (standing) => standing.item,
  });

  if (id !== undefined && (repeated || written === undefined)) {
    const holder = yield* idHeldByNoOther(userId, itemId, id);

    if (repeated && Option.isNone(holder)) {
      return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    }
  }

  if (written === undefined) {
    return {
      item: Option.match(reread, { onNone: () => item, onSome: (now) => now.item }),
      taken: false,
    };
  }

  const { txid, ...taken } = written;
  const writtenIn = txid === undefined ? {} : { txid };

  if (!taken.needsReply && !noted) {
    yield* settledForAgent(taken.agentId, itemId);

    return { item: taken, taken: true, ...writtenIn };
  }

  const handedOver = Effect.gen(function* () {
    const agent = yield* agentHearing(userId, taken.agentId);

    if (Option.isNone(agent)) return yield* Effect.fail(HOSTED_REFUSAL.AGENT_RETIRED);
    const agentSessions = yield* routedSessions<TypedTurn>(userId);

    const asChat =
      noted || kept
        ? { item: taken, note: note.text, said: chatClosedMessage(taken, note.text) }
        : undefined;

    const heard = yield* heardAs(
      userId,
      agent.value,
      { text: inboxClosedMessage(taken, note.text), clientKey },
      asChat,
    );

    yield* steerAgent(agentSessions, writer, userId, agent.value, {
      ...heard,
      attachments: note.files,
      clientKey,
      sender: { kind: MESSAGE_SENDER.MEMBER, userId },
      metadata: threadLine(THREAD_LINE_EVENT.CLOSE, itemId),
    });
  });

  yield* handedOver.pipe(
    Effect.catchIf(retiredRefusal, () => Effect.void),
    Effect.onError(() =>
      waiterRefreshedAround(
        itemId,
        withdrawInboxClose(userId, itemId, clientKey, writeReceiptUndone),
      ).pipe(Effect.tapError(logStoreFailure), Effect.ignore),
    ),
  );

  if (noted && !retried) {
    yield* recordServerEventIn(
      SERVER_EVENT.THREAD_POST,
      userId,
      readVisibleAgentWorkspace(userId, taken.agentId),
      { answered_ask: false, has_media: note.files.length > 0 },
    );
  }

  yield* settledForAgent(taken.agentId, itemId);

  return { item: taken, taken: true, ...writtenIn };
});

const takeBackAsMember = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  itemId: string,
  clientKey: string,
) {
  const stored = yield* hostedStoreOrUnavailable(readInboxItem(userId, itemId));

  if (Option.isNone(stored)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  const { item, answerKey } = stored.value;
  const settledBy = item.status === INBOX_STATUS.CLOSED ? item.closedBy : item.answeredBy;

  const standing =
    item.status !== INBOX_STATUS.OPEN && answerKey === clientKey && settledBy?.userId === userId;

  if (!standing) return { item, outcome: INBOX_TAKE_BACK.MOVED_ON };

  const told =
    item.needsReply || (item.thread ?? []).some((message) => message.clientKey === clientKey);

  if (told) return { item, outcome: INBOX_TAKE_BACK.TOLD };

  const withdrawn =
    item.status === INBOX_STATUS.CLOSED
      ? withdrawInboxClose(userId, itemId, clientKey)
      : withdrawInboxAnswer(userId, itemId, clientKey);

  const reopened = yield* hostedStoreOrUnavailable(waiterRefreshedAround(itemId, withdrawn));

  if (Option.isNone(reopened)) {
    const now = yield* hostedStoreOrUnavailable(readInboxItem(userId, itemId));

    if (Option.isNone(now)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

    return { item: now.value.item, outcome: INBOX_TAKE_BACK.MOVED_ON };
  }

  return { item: reopened.value, outcome: INBOX_TAKE_BACK.TAKEN };
});

interface ChatSaid {
  readonly item: InboxItem;
  readonly note: string;
  readonly said: string;
}

const heardAs = /* @__PURE__ */ Effect.fnUntraced(function* (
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

function replyChatOf(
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

const wordsAnswerOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  itemId: string,
  said: {
    readonly text: string;
    readonly clientKey: string;
    readonly attachments: readonly AgentAttachment[];
  },
) {
  const replayed = yield* hostedStoreOrUnavailable(readKeyedAnswers(itemId, said.clientKey));

  if (Option.isSome(replayed)) return replayed.value;
  const asking = yield* hostedStoreOrUnavailable(readOpenAsk(userId, itemId));

  if (Option.isNone(asking)) return undefined;
  const stored = yield* hostedStoreOrUnavailable(readInboxItem(userId, itemId));

  if (Option.isNone(stored) || !readersItem(stored.value.item, userId)) return undefined;
  const answers: InboxAnswers = { ask: asking.value.id, reply: INBOX_REPLY.ANSWERED };
  const refusal = inboxAnswersRefusal(asking.value.ask, answers, said.text, said.attachments);

  return refusal === undefined ? answers : undefined;
});

const answeredInWords = /* @__PURE__ */ Effect.fnUntraced(function* (
  writer: Effect.Effect<StoreWriter>,
  userId: string,
  itemId: string,
  said: {
    readonly text: string;
    readonly clientKey: string;
    readonly attachments: readonly AgentAttachment[];
    readonly id?: string | undefined;
  },
) {
  const answers = yield* wordsAnswerOf(userId, itemId, said);

  if (answers === undefined) return Option.none();

  const { item, outcome, txid } = yield* answerAsMember(writer, userId, itemId, {
    ...said,
    answers,
  });

  if (outcome === INBOX_ASK_ANSWER.NOT_OPEN || outcome === INBOX_ASK_ANSWER.REFUSED) {
    return Option.none();
  }

  return Option.some(txid === undefined ? { item } : { item, txid });
});

export const messageAsMember = /* @__PURE__ */ Effect.fnUntraced(function* (
  writer: Effect.Effect<StoreWriter>,
  userId: string,
  itemId: string,
  asked: {
    readonly text: string;
    readonly clientKey: string;
    readonly attachments: readonly AgentAttachment[];
    readonly answers?: InboxAnswers | undefined;
    readonly revision?: number | undefined;
    readonly id?: string | undefined;
    readonly answersNothing?: boolean | undefined;
    readonly heardFrom?: HeardFrom | undefined;
    readonly inSlack?: boolean | undefined;
  },
) {
  const { text, clientKey, attachments, answers, revision, id, heardFrom } = asked;

  if (id !== undefined) {
    if (answers !== undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

    const standing = yield* hostedStoreOrUnavailable(readInboxItem(userId, itemId));

    if (Option.isNone(standing)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

    yield* idHeldByNoOther(userId, itemId, id);
  }

  if (answers !== undefined) {
    return yield* answeredByReply(writer, userId, itemId, {
      text,
      clientKey,
      attachments,
      answers,
      heardFrom,
      inSlack: asked.inSlack,
    });
  }

  const inWords =
    asked.answersNothing === true || revision !== undefined
      ? Option.none()
      : yield* answeredInWords(writer, userId, itemId, { text, clientKey, attachments, id });

  if (Option.isSome(inWords)) return inWords.value;

  const posted = yield* hostedStoreOrUnavailable(
    postInboxMessage(userId, itemId, { text, clientKey, files: attachments, revision, id }),
  );

  if (Option.isNone(posted)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  const { item, outcome, txid } = posted.value;

  if (id !== undefined && outcome !== INBOX_MESSAGE_OUTCOME.WRITTEN) {
    const holder = yield* idHeldByNoOther(userId, itemId, id);

    if (Option.isNone(holder)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

  if (outcome === INBOX_MESSAGE_OUTCOME.KEY_REUSED) {
    return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

  const unheard =
    outcome === INBOX_MESSAGE_OUTCOME.WRITTEN
      ? waiterRefreshedAround(itemId, withdrawInboxMessage(userId, itemId, clientKey))
      : Effect.void;

  const handedOver = Effect.gen(function* () {
    const agent = yield* agentHearing(userId, item.agentId);

    if (Option.isNone(agent)) return yield* Effect.fail(HOSTED_REFUSAL.AGENT_RETIRED);
    const agentSessions = yield* routedSessions<TypedTurn>(userId);
    const note = yield* chatThreadNote(agent.value, item.key);
    const chat = yield* replyChatOf(userId, agent.value, item, { text, clientKey });
    yield* steerAgent(agentSessions, writer, userId, agent.value, {
      text: `${inboxThreadMessage(item, text)}${note}`,
      attachments,
      clientKey,
      sender: { kind: MESSAGE_SENDER.MEMBER, userId },
      metadata: threadLine(THREAD_LINE_EVENT.MESSAGE, item.id),
      ...(chat === undefined ? undefined : { chat }),
    });
  });

  yield* handedOver.pipe(
    Effect.catchIf(retiredRefusal, () => Effect.void),
    Effect.onError(() => unheard.pipe(Effect.tapError(logStoreFailure), Effect.ignore)),
  );

  if (outcome === INBOX_MESSAGE_OUTCOME.WRITTEN) {
    yield* recordServerEventIn(
      SERVER_EVENT.THREAD_POST,
      userId,
      readVisibleAgentWorkspace(userId, item.agentId),
      { answered_ask: false, has_media: attachments.length > 0 },
    );
  }

  if (revision !== undefined && item.status !== INBOX_STATUS.OPEN) {
    yield* threadSettled(item.id);
  }

  return txid === undefined ? { item } : { item, txid };
});

export const startAsMember = /* @__PURE__ */ Effect.fnUntraced(function* (
  seams: InboxTitleSeams,
  writer: Effect.Effect<StoreWriter>,
  userId: string,
  asked: {
    readonly agentId: string;
    readonly title: string;
    readonly text: string;
    readonly clientKey: string;
    readonly attachments: readonly AgentAttachment[];
    readonly titled: boolean;
    readonly id?: string | undefined;
  },
) {
  const { agentId, title, text, clientKey, attachments, id } = asked;
  const agent = yield* hostedStoreOrUnavailable(readVisibleAgent(userId, agentId));

  if (Option.isNone(agent)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  const { userId: starterId, taskId } = agent.value;

  if (id !== undefined) yield* threadIdHeldByNoOther(userId, agent.value.id, id);

  const written = yield* hostedStoreOrUnavailable(
    startInboxThread(
      userId,
      { userId: starterId, taskId, agentId: agent.value.id },
      { title, text, clientKey, files: attachments, id },
    ),
  );

  if (Option.isNone(written)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  const { item, outcome } = written.value;

  if (id !== undefined && item.id !== id) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

  if (outcome === INBOX_MESSAGE_OUTCOME.KEY_REUSED) {
    return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

  const unheard =
    outcome === INBOX_MESSAGE_OUTCOME.WRITTEN
      ? waiterRefreshedAround(item.id, withdrawInboxThread(userId, item.id, clientKey))
      : Effect.void;

  const handedOver = Effect.gen(function* () {
    const hearing = yield* hostedStoreOrUnavailable(
      agentTakingMessage(userId, agentId, readVisibleAgent),
    );

    if (Option.isNone(hearing)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
    const agentSessions = yield* routedSessions<TypedTurn>(userId);
    yield* steerAgent(agentSessions, writer, userId, hearing.value, {
      text: inboxThreadMessage(item, text),
      attachments,
      clientKey,
      sender: { kind: MESSAGE_SENDER.MEMBER, userId },
      metadata: threadLine(THREAD_LINE_EVENT.MESSAGE, item.id),
    });
  });

  yield* handedOver.pipe(
    Effect.onError(() => unheard.pipe(Effect.tapError(logStoreFailure), Effect.ignore)),
  );

  if (outcome === INBOX_MESSAGE_OUTCOME.WRITTEN) {
    yield* recordServerEvent(
      SERVER_EVENT.THREAD_POST,
      { userId, workspaceId: agent.value.organizationId },
      { answered_ask: false, has_media: attachments.length > 0 },
    );
  }

  if (!asked.titled && outcome === INBOX_MESSAGE_OUTCOME.WRITTEN) {
    yield* afterResponse("an inbox thread's title", retitled(seams, item, text));
  }

  return { item };
});

export const markReadAsMember = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  itemId: string,
  unread: boolean,
) {
  const marked = yield* hostedStoreOrUnavailable(
    withWriteReceipt(
      unread ? markInboxItemUnread(userId, itemId) : markInboxItemRead(userId, itemId),
      (marked) => marked !== false,
    ),
  );

  if (marked === false) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return { id: itemId, unread, ...marked };
});

const seenAsMember = /* @__PURE__ */ Effect.fnUntraced(function* (userId: string, itemId: string) {
  const seen = yield* hostedStoreOrUnavailable(
    withWriteReceipt(markInboxItemSeen(userId, itemId), (marked) => marked !== false),
  );

  if (seen === false) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return { id: itemId, ...seen };
});

const unreadFromAsMember = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  itemId: string,
  messageId: string,
) {
  const marked = yield* hostedStoreOrUnavailable(
    withWriteReceipt(
      markInboxItemUnreadFrom(userId, itemId, messageId),
      (moved) => moved !== false,
    ),
  );

  if (marked === false) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return { id: itemId, unread: true, ...marked };
});

function readMarkMoved(userId: string, itemId: string, request: InboxReadMarkRequest) {
  switch (request.readMark) {
    case READ_MARK.READ:
      return markReadAsMember(userId, itemId, false);
    case READ_MARK.SEEN:
      return seenAsMember(userId, itemId);
    case READ_MARK.UNREAD:
      return request.unreadFrom === undefined
        ? markReadAsMember(userId, itemId, true)
        : unreadFromAsMember(userId, itemId, request.unreadFrom);
  }
}

export const remindAsMember = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  itemId: string,
  until: number | null,
  messageId: string | null = null,
  dueAt?: number,
) {
  const marked = yield* hostedStoreOrUnavailable(
    remindInboxItem(
      userId,
      itemId,
      until === null ? null : new Date(until),
      messageId,
      dueAt === undefined ? undefined : new Date(dueAt),
    ),
  );

  if (marked === false) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  yield* refreshLiveActivitiesAfterResponse([userId]);

  return { id: itemId, ...marked };
});

const remindOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  input: { readonly params: { readonly id: string }; readonly body: InboxItemRemindRequest },
) {
  const itemId = yield* pathUuid(input.params.id);

  return yield* remindAsMember(
    userId,
    itemId,
    input.body.until,
    input.body.messageId ?? null,
    input.body.dueAt,
  );
});

export function inboxProcedures(seams: InboxProcedureSeams) {
  const writer = storeWriter({ tools: CODER_TOOL_SET });
  const signedIn = hosted.inbox.use(accountMiddleware(seams.resolveUserId));

  return {
    account: signedIn.account.effect(function* ({ input, context }) {
      const after = input.after ?? INBOX_CURSOR_START;

      return yield* hostedStoreOrUnavailable(accountInboxPast(context.userId, after));
    }),
    task: signedIn.task.effect(function* ({ input, context }) {
      const taskId = yield* pathUuid(input.id);
      const workspace = yield* hostedStoreOrUnavailable(readTaskWorkspace(context.userId, taskId));

      if (Option.isNone(workspace)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
      const after = input.after ?? INBOX_CURSOR_START;

      return yield* hostedStoreOrUnavailable(taskInboxPast(context.userId, taskId, after));
    }),
    agent: signedIn.agent.effect(function* ({ input, context }) {
      const agentId = yield* pathUuid(input.id);
      const agent = yield* hostedStoreOrUnavailable(readVisibleAgent(context.userId, agentId));

      if (Option.isNone(agent)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
      const after = input.after ?? INBOX_CURSOR_START;

      return yield* hostedStoreOrUnavailable(agentInboxPast(context.userId, agent.value.id, after));
    }),
    answer: signedIn.answer.use(writeReceiptMiddleware).effect(function* ({ input, context }) {
      const itemId = yield* pathUuid(input.params.id);
      const { revision, clientKey } = input.body;

      return yield* acknowledgeAsMember(writer, context.userId, itemId, {
        revision,
        clientKey,
      });
    }),
    message: hosted.inbox.use(accountMiddleware(seams.resolveUserId)).message.effect(function* ({
      input,
      context,
    }) {
      const itemId = yield* pathUuid(input.params.id);
      const { id, text, clientKey, attachments = [], answers, revision } = input.body;

      return yield* messageAsMember(writer, context.userId, itemId, {
        text,
        clientKey,
        attachments,
        answers,
        revision,
        id,
      });
    }),
    start: hosted.inbox.use(accountMiddleware(seams.resolveUserId)).start.effect(function* ({
      input,
      context,
    }) {
      const agentId = yield* pathUuid(input.agentId);
      const { text, clientKey, attachments = [], id } = input;

      return yield* startAsMember(seams, writer, context.userId, {
        agentId,
        title: inboxStartTitle(input),
        titled: input.title !== undefined,
        text,
        clientKey,
        attachments,
        id,
      });
    }),
    close: signedIn.close.use(writeReceiptMiddleware).effect(function* ({ input, context }) {
      const itemId = yield* pathUuid(input.params.id);

      return yield* closeAsMember(
        writer,
        context.userId,
        itemId,
        input.body,
        wordlessShownTo(context.request),
      );
    }),
    takeBack: signedIn.takeBack.use(writeReceiptMiddleware).effect(function* ({ input, context }) {
      const itemId = yield* pathUuid(input.params.id);

      return yield* takeBackAsMember(context.userId, itemId, input.body.clientKey);
    }),
    home: signedIn.home.effect(function* ({ input, context }) {
      const itemId = yield* pathUuid(input.id);
      const home = yield* hostedStoreOrUnavailable(readInboxItemHome(context.userId, itemId));

      if (Option.isNone(home)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      return home.value;
    }),
    markItemRead: signedIn.markItemRead.use(writeReceiptMiddleware).effect(function* ({
      input,
      context,
    }) {
      const itemId = yield* pathUuid(input.id);

      return yield* markReadAsMember(context.userId, itemId, false);
    }),
    markItemUnread: signedIn.markItemUnread.use(writeReceiptMiddleware).effect(function* ({
      input,
      context,
    }) {
      const itemId = yield* pathUuid(input.id);

      return yield* markReadAsMember(context.userId, itemId, true);
    }),
    markItemReadMark: signedIn.markItemReadMark.use(writeReceiptMiddleware).effect(function* ({
      input,
      context,
    }) {
      const itemId = yield* pathUuid(input.params.id);

      return yield* readMarkMoved(context.userId, itemId, input.body);
    }),
    remindItem: signedIn.remindItem.use(writeReceiptMiddleware).effect(function* ({
      input,
      context,
    }) {
      return yield* remindOf(context.userId, input);
    }),
    snoozeItem: signedIn.snoozeItem.use(writeReceiptMiddleware).effect(function* ({
      input,
      context,
    }) {
      return yield* remindOf(context.userId, input);
    }),
    markAllRead: signedIn.markAllRead.use(writeReceiptMiddleware).effect(function* ({
      input,
      context,
    }) {
      return yield* hostedStoreOrUnavailable(
        withWriteReceipt(markInboxAndThreadsRead(context.userId, input.workspaceId)),
      );
    }),
  };
}
