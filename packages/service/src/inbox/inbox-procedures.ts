import type { MemberDatabase } from "@repo/database/core/scoped-db";
import { readVisibleAgent, readVisibleAgentWorkspace } from "@repo/database/models/agent-store";
import { readManagerChatMessage } from "@repo/database/models/manager-chat-messages";
import { readThreadMessageHolder } from "@repo/database/models/message-quotes";
import { readTaskWorkspace } from "@repo/database/models/task-store";
import { withWriteReceipt, writeReceiptUndone } from "@repo/database/models/write-receipts";
import { type StoreWriter, storeWriter } from "@repo/database/models/writer";
import { CLOSE_NOTICE } from "@repo/database/storage-vocabulary";
import type { AgentAttachment } from "@repo/features/agent-wire";
import { hostedOperations } from "@repo/features/contract";
import { readersItem } from "@repo/features/inbox-list-model";
import {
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
  type InboxSetupAsk,
  inboxAnswerHeard,
  inboxAnswerMessage,
  inboxAnswersRefusal,
  inboxStartTitle,
  inboxThreadMessage,
  threadLineNoted,
} from "@repo/features/inbox-wire";
import { QUOTE_PLACE } from "@repo/features/message-preview-wire";
import { READ_MARK } from "@repo/features/read-mark";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { pressesSetup } from "@repo/settings/setup-reach";
import { THREAD_LINE_EVENT } from "@repo/wire";
import type { LanguageModel } from "ai";
import { Effect, Option } from "effect";
import { workspaceAs } from "../accounts/workspace-access.js";
import type { AccountResolving } from "../agents/agent-reach.js";
import {
  accountInboxPast,
  agentInboxPast,
  taskInboxPast,
} from "../agents/coder-host/inbox-page.js";
import { chatThreadNote } from "../agents/coder-host/manager-chat-row.js";
import { deploymentTitleModel } from "../agents/coder-host/model.js";
import { routedSessions } from "../agents/coder-host/runtime-sessions.js";
import { agentTakingMessage, steerAgent } from "../agents/coder-host/steer.js";
import { titleInboxThread } from "../agents/coder-host/title.js";
import { CODER_TOOL_SET } from "../agents/coder-host/tool-set.js";
import { keepQuotesOfSend } from "../agents/message-quotes.js";
import { memberSenderOf } from "../auth/caller-connection.js";
import type { HostedEnvironment } from "../environment.js";
import { recordServerEvent, recordServerEventIn, SERVER_EVENT } from "../events/server-events.js";
import { afterResponse } from "../http/after-response.js";
import { ownRowOfClientId } from "../http/client-id.js";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable, pathUuid } from "../http/http-effect.js";
import { logStoreFailure } from "../http/store-failure.js";
import { accountMiddleware, hosted, writeReceiptMiddleware } from "../orpc/base.js";
import { handle } from "../orpc/handle.js";
import { refreshLiveActivitiesAfterResponse } from "../push/live-activities.js";
import { closeHandedOver } from "./close-notices.js";
import { handOffAsMember } from "./hand-off.js";
import {
  acknowledgeInboxItem,
  askOfAlias,
  closeInboxItemAsMember,
  INBOX_ASK_ANSWER,
  INBOX_MESSAGE_OUTCOME,
  type InboxItemWritten,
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
import {
  agentHearing,
  answerRecorded,
  type HeardFrom,
  handedAnswer,
  type MemberAnswer,
  recordedAnswerHanded,
  replyChatOf,
  retiredRefusal,
  settledForAgent,
  slackAskRedrawn,
  threadLine,
  threadSettled,
  undeliveredUndone,
  waiterRefreshedAround,
} from "./member-answer.js";
import { confirmedSetupWrite } from "./setup-confirms.js";

type InboxTitleModelOf = () => Effect.Effect<LanguageModel | undefined, never, HostedEnvironment>;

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

const NOD: InboxReply = { reply: INBOX_REPLY.ACKNOWLEDGED };

function holdsAsk(item: InboxItem): boolean {
  return (item.thread ?? []).some((message) => message.ask?.status === INBOX_ASK_STATUS.OPEN);
}

const takenNod = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  stored: StoredInboxItem,
  asked: { readonly revision: number; readonly clientKey: string },
) {
  const { item, answerKey } = stored;
  const standing: InboxItemWritten = item;

  if (answerKey === asked.clientKey) return standing;

  if (item.status !== INBOX_STATUS.OPEN || item.revision !== asked.revision) return undefined;

  if (holdsAsk(item)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

  const nodded = yield* hostedStoreOrUnavailable(
    acknowledgeInboxItem(db, item.id, asked.revision, asked.clientKey),
  );

  return Option.getOrUndefined<InboxItemWritten>(nodded);
});

export const acknowledgeAsMember = /* @__PURE__ */ Effect.fnUntraced(function* (
  writer: Effect.Effect<StoreWriter>,
  db: MemberDatabase,
  itemId: string,
  asked: { readonly revision: number; readonly clientKey: string },
) {
  const stored = yield* hostedStoreOrUnavailable(readInboxItem(db, itemId));

  if (Option.isNone(stored)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  const { clientKey } = asked;
  const wroteNow = stored.value.answerKey !== clientKey;

  const counted = wroteNow
    ? recordServerEventIn(
        SERVER_EVENT.INBOX_ANSWER_SEND,
        db.userId,
        readVisibleAgentWorkspace(db.userId, stored.value.item.agentId),
        {},
      )
    : Effect.void;

  const written = yield* takenNod(db, stored.value, asked);

  if (written === undefined) {
    const now = yield* hostedStoreOrUnavailable(readInboxItem(db, itemId));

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
    db,
    taken,
    { text: inboxAnswerMessage(taken, NOD), clientKey, attachments: [], wroteNow },
    counted,
  );

  return { item: taken, taken: true, ...writtenIn };
});

const setupPressChecked = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  item: InboxItem,
  ask: Pick<InboxSetupAsk, "key" | "change">,
) {
  const agent = yield* hostedStoreOrUnavailable(readVisibleAgent(db.userId, item.agentId));

  if (Option.isNone(agent)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  const { workspace } = yield* workspaceAs(db, agent.value.organizationId, WORKSPACE_ROLE.MEMBER);

  if (!pressesSetup(item, ask, { userId: db.userId, role: workspace.role })) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
  }
});

export const answerAsMember = /* @__PURE__ */ Effect.fnUntraced(function* (
  writer: Effect.Effect<StoreWriter>,
  db: MemberDatabase,
  itemId: string,
  sent: MemberAnswer,
) {
  const { answers, text, attachments } = sent;
  const open = yield* hostedStoreOrUnavailable(readOpenAsk(db, itemId));

  const setup = Option.flatMap(open, ({ id, ask }) =>
    ask.type === INBOX_ASK.SETUP ? Option.some({ id, ask }) : Option.none(),
  );

  const confirming =
    Option.isSome(setup) &&
    setup.value.id === (yield* hostedStoreOrUnavailable(askOfAlias(answers.ask))) &&
    inboxAnswersRefusal(setup.value.ask, answers, text, attachments) === undefined
      ? Option.map(yield* hostedStoreOrUnavailable(readInboxItem(db, itemId)), ({ item }) => ({
          item,
          ask: setup.value.ask,
        }))
      : Option.none();

  if (Option.isSome(confirming)) {
    yield* setupPressChecked(db, confirming.value.item, confirming.value.ask);
  }

  const write = Option.isSome(confirming)
    ? yield* confirmedSetupWrite(
        db.userId,
        confirming.value.item.agentId,
        confirming.value.ask,
        answers,
      )
    : Effect.void;

  const recorded = yield* answerRecorded(db, itemId, sent);

  if (recorded.outcome === INBOX_ASK_ANSWER.TAKEN) {
    yield* Effect.tapError(write, () =>
      undeliveredUndone(
        itemId,
        withdrawInboxAnswer(db, itemId, sent.clientKey, writeReceiptUndone),
      ),
    );
  }

  return yield* recordedAnswerHanded(writer, db, itemId, sent, recorded);
});

const answeredByReply = /* @__PURE__ */ Effect.fnUntraced(function* (
  writer: Effect.Effect<StoreWriter>,
  db: MemberDatabase,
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
  const { item, outcome, ...writtenIn } = yield* answerAsMember(writer, db, itemId, sent);

  if (outcome === INBOX_ASK_ANSWER.NOT_OPEN || outcome === INBOX_ASK_ANSWER.REFUSED) {
    return Option.none();
  }

  return Option.some({ item, ...writtenIn });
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

const storedOrNotFound = (db: MemberDatabase, itemId: string) =>
  Effect.flatMap(hostedStoreOrUnavailable(readInboxItem(db, itemId)), (found) =>
    Option.match(found, {
      onNone: () => Effect.fail(HOSTED_REFUSAL.NOT_FOUND),
      onSome: (stored) => Effect.succeed(stored),
    }),
  );

export const closeAsMember = /* @__PURE__ */ Effect.fnUntraced(function* (
  writer: Effect.Effect<StoreWriter>,
  db: MemberDatabase,
  itemId: string,
  asked: {
    readonly revision: number;
    readonly clientKey: string;
    readonly text?: string | undefined;
    readonly attachments?: readonly AgentAttachment[] | undefined;
    readonly id?: string | undefined;
  },
  fromApp = false,
) {
  const stored = yield* hostedStoreOrUnavailable(readInboxItem(db, itemId));

  if (Option.isNone(stored)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  const { revision, clientKey, id } = asked;
  const words = { text: asked.text ?? "", files: asked.attachments ?? [], id };
  const noted = words.text !== "" || words.files.length > 0;
  const { item } = stored.value;

  if (id !== undefined) {
    if (!noted) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

    yield* idHeldByNoOther(db.userId, itemId, id);
  }

  const closedUnderKey = (standing: StoredInboxItem) =>
    standing.answerKey === clientKey &&
    standing.item.status === INBOX_STATUS.CLOSED &&
    standing.item.closedReason === undefined &&
    standing.item.revision === revision;

  const noticeHeld = fromApp && !noted && item.needsReply;

  const kept =
    noticeHeld &&
    Option.isSome(
      yield* hostedStoreOrUnavailable(readManagerChatMessage(db, item.agentId, item.key)),
    );

  const note = { ...words, kept, noticeHeld };
  const retried = closedUnderKey(stored.value);

  const attempted: InboxItemWritten | undefined = retried
    ? item
    : item.status !== INBOX_STATUS.OPEN || item.revision !== revision
      ? undefined
      : Option.getOrUndefined(
          yield* hostedStoreOrUnavailable(
            closeInboxItemAsMember(db, itemId, revision, clientKey, note),
          ),
        );

  const reread =
    attempted === undefined
      ? Option.some(yield* storedOrNotFound(db, itemId))
      : Option.none<StoredInboxItem>();

  const overlapping = Option.filter(reread, closedUnderKey);
  const repeated = retried || Option.isSome(overlapping);

  const written: InboxItemWritten | undefined = Option.match(overlapping, {
    onNone: () => attempted,
    onSome: (standing) => standing.item,
  });

  if (id !== undefined && (repeated || written === undefined)) {
    const holder = yield* idHeldByNoOther(db.userId, itemId, id);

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

  if (noticeHeld) {
    yield* threadSettled(itemId);

    return { item: taken, taken: true, ...writtenIn };
  }

  yield* closeHandedOver(writer, db, taken, {
    text: note.text,
    files: note.files,
    clientKey,
    inThread: noted,
  }).pipe(
    Effect.onError(() =>
      repeated
        ? Effect.void
        : undeliveredUndone(itemId, withdrawInboxClose(db, itemId, clientKey, writeReceiptUndone)),
    ),
  );

  if (noted && !retried) {
    yield* recordServerEventIn(
      SERVER_EVENT.THREAD_POST,
      db.userId,
      readVisibleAgentWorkspace(db.userId, taken.agentId),
      { answered_ask: false, has_media: note.files.length > 0 },
    );
  }

  yield* settledForAgent(taken.agentId, itemId);

  return { item: taken, taken: true, ...writtenIn };
});

function untakenOf(
  { item, answerKey, closeNotice }: StoredInboxItem,
  userId: string,
  clientKey: string,
) {
  const settledBy = item.status === INBOX_STATUS.CLOSED ? item.closedBy : item.answeredBy;

  const standing =
    item.status !== INBOX_STATUS.OPEN && answerKey === clientKey && settledBy?.userId === userId;

  if (!standing) return INBOX_TAKE_BACK.MOVED_ON;

  if (closeNotice === CLOSE_NOTICE.HELD) return undefined;

  const told =
    item.needsReply || (item.thread ?? []).some((message) => message.clientKey === clientKey);

  return told ? INBOX_TAKE_BACK.TOLD : undefined;
}

const takeBackAsMember = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  itemId: string,
  clientKey: string,
) {
  const stored = yield* storedOrNotFound(db, itemId);
  const untaken = untakenOf(stored, db.userId, clientKey);

  if (untaken !== undefined) return { item: stored.item, outcome: untaken };

  const withdrawn =
    stored.item.status === INBOX_STATUS.CLOSED
      ? withdrawInboxClose(db, itemId, clientKey)
      : withdrawInboxAnswer(db, itemId, clientKey);

  const reopened = yield* hostedStoreOrUnavailable(waiterRefreshedAround(itemId, withdrawn));

  if (Option.isNone(reopened)) {
    const now = yield* storedOrNotFound(db, itemId);

    return {
      item: now.item,
      outcome: untakenOf(now, db.userId, clientKey) ?? INBOX_TAKE_BACK.MOVED_ON,
    };
  }

  yield* slackAskRedrawn(itemId);

  return { item: reopened.value, outcome: INBOX_TAKE_BACK.TAKEN };
});

const wordsAnswerOf = /* @__PURE__ */ Effect.fnUntraced(function* (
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

const answeredInWords = /* @__PURE__ */ Effect.fnUntraced(function* (
  writer: Effect.Effect<StoreWriter>,
  db: MemberDatabase,
  itemId: string,
  said: {
    readonly text: string;
    readonly clientKey: string;
    readonly attachments: readonly AgentAttachment[];
    readonly id?: string | undefined;
  },
) {
  const answers = yield* wordsAnswerOf(db, itemId, said);

  if (answers === undefined) return Option.none();

  const { item, outcome, txid } = yield* answerAsMember(writer, db, itemId, {
    ...said,
    answers,
  });

  if (outcome === INBOX_ASK_ANSWER.NOT_OPEN || outcome === INBOX_ASK_ANSWER.REFUSED) {
    return Option.none();
  }

  return Option.some(txid === undefined ? { item } : { item, txid });
});

function holdsWordsAlone(sent: {
  readonly answers: InboxAnswers;
  readonly text: string;
  readonly attachments: readonly AgentAttachment[];
}): boolean {
  const { reply, choices = [], steps = [], values = [] } = sent.answers;

  return (
    (reply === INBOX_REPLY.ANSWERED || reply === INBOX_REPLY.NOT_DONE) &&
    choices.length + steps.length + values.length === 0 &&
    (sent.text.trim() !== "" || sent.attachments.length > 0)
  );
}

const wordsPastTheirAsk = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  itemId: string,
  sent: {
    readonly answers: InboxAnswers;
    readonly text: string;
    readonly clientKey: string;
    readonly attachments: readonly AgentAttachment[];
  },
) {
  if (!holdsWordsAlone(sent)) return false;
  const replayed = yield* hostedStoreOrUnavailable(readKeyedAnswers(itemId, sent.clientKey));

  if (Option.isSome(replayed)) return false;
  const open = yield* hostedStoreOrUnavailable(readOpenAsk(db, itemId));
  const named = yield* hostedStoreOrUnavailable(askOfAlias(sent.answers.ask));

  return Option.isNone(open) || open.value.id !== named;
});

const quotesOfThreadMessage = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  itemId: string,
  sent: { readonly clientKey: string; readonly text: string; readonly showLinked: boolean },
) {
  const holder = yield* readThreadMessageHolder({ itemId, clientKey: sent.clientKey }).pipe(
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => Option.none()),
  );

  if (Option.isNone(holder)) return;
  const { agentId, messageId } = holder.value;

  yield* keepQuotesOfSend({
    senderUserId: userId,
    holder: { agentId, messageId },
    place: { kind: QUOTE_PLACE.THREAD, agentId, itemId },
    text: sent.text,
    showLinked: sent.showLinked,
  });
});

export const messageAsMember = /* @__PURE__ */ Effect.fnUntraced(function* (
  writer: Effect.Effect<StoreWriter>,
  db: MemberDatabase,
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

    const standing = yield* hostedStoreOrUnavailable(readInboxItem(db, itemId));

    if (Option.isNone(standing)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

    yield* idHeldByNoOther(db.userId, itemId, id);
  }

  if (answers !== undefined) {
    const sent = { text, clientKey, attachments, answers, heardFrom, inSlack: asked.inSlack };
    const answered = yield* answeredByReply(writer, db, itemId, sent);

    if (Option.isSome(answered)) return answered.value;

    if (asked.inSlack === true || !(yield* wordsPastTheirAsk(db, itemId, sent))) {
      return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    }
  }

  const inWords =
    answers !== undefined || asked.answersNothing === true || revision !== undefined
      ? Option.none()
      : yield* answeredInWords(writer, db, itemId, { text, clientKey, attachments, id });

  if (Option.isSome(inWords)) return inWords.value;

  const posted = yield* hostedStoreOrUnavailable(
    postInboxMessage(db, itemId, { text, clientKey, files: attachments, revision, id }),
  );

  if (Option.isNone(posted)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  const { item, outcome, txid } = posted.value;

  if (id !== undefined && outcome !== INBOX_MESSAGE_OUTCOME.WRITTEN) {
    const holder = yield* idHeldByNoOther(db.userId, itemId, id);

    if (Option.isNone(holder)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

  if (outcome === INBOX_MESSAGE_OUTCOME.KEY_REUSED) {
    return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

  const unheard =
    outcome === INBOX_MESSAGE_OUTCOME.WRITTEN
      ? waiterRefreshedAround(itemId, withdrawInboxMessage(db, itemId, clientKey))
      : Effect.void;

  const handedOver = Effect.gen(function* () {
    const agent = yield* agentHearing(db.userId, item.agentId);

    if (Option.isNone(agent)) return yield* Effect.fail(HOSTED_REFUSAL.AGENT_RETIRED);
    const agentSessions = yield* routedSessions(db.userId);
    const note = yield* chatThreadNote(agent.value, item.key);
    const chat = yield* replyChatOf(db.userId, agent.value, item, { text, clientKey });
    yield* steerAgent(agentSessions, writer, db.userId, agent.value, {
      text: threadLineNoted(inboxThreadMessage(item, text), item.key, note),
      attachments,
      clientKey,
      sender: yield* memberSenderOf(db.userId),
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
      db.userId,
      readVisibleAgentWorkspace(db.userId, item.agentId),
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
  db: MemberDatabase,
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
  const agent = yield* hostedStoreOrUnavailable(readVisibleAgent(db.userId, agentId));

  if (Option.isNone(agent)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  const { userId: starterId, taskId } = agent.value;

  if (id !== undefined) yield* threadIdHeldByNoOther(db.userId, agent.value.id, id);

  const written = yield* hostedStoreOrUnavailable(
    startInboxThread(
      db,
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
      ? waiterRefreshedAround(item.id, withdrawInboxThread(db, item.id, clientKey))
      : Effect.void;

  const handedOver = Effect.gen(function* () {
    const hearing = yield* hostedStoreOrUnavailable(
      agentTakingMessage(db.userId, agentId, readVisibleAgent),
    );

    if (Option.isNone(hearing)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
    const agentSessions = yield* routedSessions(db.userId);
    yield* steerAgent(agentSessions, writer, db.userId, hearing.value, {
      text: inboxThreadMessage(item, text),
      attachments,
      clientKey,
      sender: yield* memberSenderOf(db.userId),
      metadata: threadLine(THREAD_LINE_EVENT.MESSAGE, item.id),
    });
  });

  yield* handedOver.pipe(
    Effect.onError(() => unheard.pipe(Effect.tapError(logStoreFailure), Effect.ignore)),
  );

  if (outcome === INBOX_MESSAGE_OUTCOME.WRITTEN) {
    yield* recordServerEvent(
      SERVER_EVENT.THREAD_POST,
      { userId: db.userId, workspaceId: agent.value.organizationId },
      { answered_ask: false, has_media: attachments.length > 0 },
    );
  }

  if (!asked.titled && outcome === INBOX_MESSAGE_OUTCOME.WRITTEN) {
    yield* afterResponse("an inbox thread's title", retitled(seams, item, text));
  }

  return { item };
});

export const markReadAsMember = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  itemId: string,
  unread: boolean,
) {
  const marked = yield* hostedStoreOrUnavailable(
    withWriteReceipt(
      unread ? markInboxItemUnread(db, itemId) : markInboxItemRead(db, itemId),
      (marked) => marked !== false,
    ),
  );

  if (marked === false) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return { id: itemId, unread, ...marked };
});

const seenAsMember = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  itemId: string,
) {
  const seen = yield* hostedStoreOrUnavailable(
    withWriteReceipt(markInboxItemSeen(db, itemId), (marked) => marked !== false),
  );

  if (seen === false) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return { id: itemId, ...seen };
});

const unreadFromAsMember = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  itemId: string,
  messageId: string,
) {
  const marked = yield* hostedStoreOrUnavailable(
    withWriteReceipt(markInboxItemUnreadFrom(db, itemId, messageId), (moved) => moved !== false),
  );

  if (marked === false) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return { id: itemId, unread: true, ...marked };
});

function readMarkMoved(db: MemberDatabase, itemId: string, request: InboxReadMarkRequest) {
  switch (request.readMark) {
    case READ_MARK.READ:
      return markReadAsMember(db, itemId, false);
    case READ_MARK.SEEN:
      return seenAsMember(db, itemId);
    case READ_MARK.UNREAD:
      return request.unreadFrom === undefined
        ? markReadAsMember(db, itemId, true)
        : unreadFromAsMember(db, itemId, request.unreadFrom);
  }
}

export const remindAsMember = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  itemId: string,
  until: number | null,
  messageId: string | null = null,
  dueAt?: number,
) {
  const marked = yield* hostedStoreOrUnavailable(
    remindInboxItem(
      db,
      itemId,
      until === null ? null : new Date(until),
      messageId,
      dueAt === undefined ? undefined : new Date(dueAt),
    ),
  );

  if (marked === false) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  yield* refreshLiveActivitiesAfterResponse([db.userId]);

  return { id: itemId, ...marked };
});

const remindOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  input: { readonly params: { readonly id: string }; readonly body: InboxItemRemindRequest },
) {
  const itemId = yield* pathUuid(input.params.id);

  return yield* remindAsMember(
    db,
    itemId,
    input.body.until,
    input.body.messageId ?? null,
    input.body.dueAt,
  );
});

export function inboxProcedures(seams: InboxProcedureSeams) {
  const writer = storeWriter({ tools: CODER_TOOL_SET });
  const signedIn = hosted.inbox.use(accountMiddleware(seams.resolveUserId));

  return signedIn.router({
    account: handle(hostedOperations["inbox.account"], function* ({ input, db }) {
      const after = input.after ?? INBOX_CURSOR_START;

      return yield* hostedStoreOrUnavailable(accountInboxPast(db, after));
    }),
    task: handle(hostedOperations["inbox.task"], function* ({ input, db }) {
      const taskId = yield* pathUuid(input.id);
      const workspace = yield* hostedStoreOrUnavailable(readTaskWorkspace(db, taskId));

      if (Option.isNone(workspace)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
      const after = input.after ?? INBOX_CURSOR_START;

      return yield* hostedStoreOrUnavailable(taskInboxPast(db, taskId, after));
    }),
    agent: handle(hostedOperations["inbox.agent"], function* ({ input, db, userId }) {
      const agentId = yield* pathUuid(input.id);
      const agent = yield* hostedStoreOrUnavailable(readVisibleAgent(userId, agentId));

      if (Option.isNone(agent)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
      const after = input.after ?? INBOX_CURSOR_START;

      return yield* hostedStoreOrUnavailable(agentInboxPast(db, agent.value.id, after));
    }),
    answer: handle(hostedOperations["inbox.answer"], function* ({ input, db }) {
      const itemId = yield* pathUuid(input.params.id);
      const { revision, clientKey } = input.body;

      return yield* acknowledgeAsMember(writer, db, itemId, {
        revision,
        clientKey,
      });
    }).use(writeReceiptMiddleware),
    message: handle(hostedOperations["inbox.message"], function* ({ input, db, userId }) {
      const itemId = yield* pathUuid(input.params.id);

      const { id, text, clientKey, attachments = [], answers, revision, showLinked } = input.body;

      const messaged = yield* messageAsMember(writer, db, itemId, {
        text,
        clientKey,
        attachments,
        answers,
        revision,
        id,
      });

      yield* quotesOfThreadMessage(userId, itemId, {
        clientKey,
        text,
        showLinked: showLinked === true,
      });

      return messaged;
    }),
    start: handle(hostedOperations["inbox.start"], function* ({ input, db }) {
      const agentId = yield* pathUuid(input.agentId);
      const { text, clientKey, attachments = [], id } = input;

      return yield* startAsMember(seams, writer, db, {
        agentId,
        title: inboxStartTitle(input),
        titled: input.title !== undefined,
        text,
        clientKey,
        attachments,
        id,
      });
    }),
    close: handle(hostedOperations["inbox.close"], function* ({ input, db }) {
      const itemId = yield* pathUuid(input.params.id);

      return yield* closeAsMember(writer, db, itemId, input.body, true);
    }).use(writeReceiptMiddleware),
    takeBack: handle(hostedOperations["inbox.takeBack"], function* ({ input, db }) {
      const itemId = yield* pathUuid(input.params.id);

      return yield* takeBackAsMember(db, itemId, input.body.clientKey);
    }).use(writeReceiptMiddleware),
    handOff: handle(hostedOperations["inbox.handOff"], function* ({ input, db }) {
      const itemId = yield* pathUuid(input.params.id);

      return yield* handOffAsMember(writer, db, itemId, input.body);
    }).use(writeReceiptMiddleware),
    home: handle(hostedOperations["inbox.home"], function* ({ input, db }) {
      const itemId = yield* pathUuid(input.id);
      const home = yield* hostedStoreOrUnavailable(readInboxItemHome(db, itemId));

      if (Option.isNone(home)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      return home.value;
    }),
    markItemRead: handle(hostedOperations["inbox.markItemRead"], function* ({ input, db }) {
      const itemId = yield* pathUuid(input.id);

      return yield* markReadAsMember(db, itemId, false);
    }).use(writeReceiptMiddleware),
    markItemUnread: handle(hostedOperations["inbox.markItemUnread"], function* ({ input, db }) {
      const itemId = yield* pathUuid(input.id);

      return yield* markReadAsMember(db, itemId, true);
    }).use(writeReceiptMiddleware),
    markItemReadMark: handle(hostedOperations["inbox.markItemReadMark"], function* ({ input, db }) {
      const itemId = yield* pathUuid(input.params.id);

      return yield* readMarkMoved(db, itemId, input.body);
    }).use(writeReceiptMiddleware),
    remindItem: handle(hostedOperations["inbox.remindItem"], function* ({ input, db }) {
      return yield* remindOf(db, input);
    }).use(writeReceiptMiddleware),
    snoozeItem: handle(hostedOperations["inbox.snoozeItem"], function* ({ input, db }) {
      return yield* remindOf(db, input);
    }).use(writeReceiptMiddleware),
    markAllRead: handle(hostedOperations["inbox.markAllRead"], function* ({ input, db }) {
      return yield* hostedStoreOrUnavailable(
        withWriteReceipt(markInboxAndThreadsRead(db, input.workspaceId)),
      );
    }).use(writeReceiptMiddleware),
    rankNow: handle(hostedOperations["inbox.rankNow"], function* () {
      return yield* Effect.succeed({ queued: false });
    }),
  });
}
