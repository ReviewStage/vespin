import { middlewareGen } from "@orpc/experimental-effect";
import { ORPCError } from "@orpc/server";
import type { MemberDatabase } from "@repo/database/core/scoped-db";
import { readQueuedSendKeyHolder } from "@repo/database/models/agent-queue-store";
import { type Agent, readAgent, readVisibleAgent } from "@repo/database/models/agent-store";
import { childTitlesOf } from "@repo/database/models/child-titles";
import { readRewoundRevision } from "@repo/database/models/conversation-rewind";
import { childConversationId } from "@repo/database/models/ids";
import { readInboxMessageVersions } from "@repo/database/models/inbox-message-versions";
import {
  deleteOwnManagerChatThread,
  editManagerChatMessage,
  type ManagerChatMessage,
  readManagerChatMessage,
  readManagerChatMessageByKey,
} from "@repo/database/models/manager-chat-messages";
import {
  MANAGER_CHAT_PIN_OUTCOME,
  pinManagerChat,
  pinMessage,
} from "@repo/database/models/manager-chat-pins";
import {
  MANAGER_CHAT_REACTION_OUTCOME,
  reactManagerChat,
  reactMessage,
} from "@repo/database/models/manager-chat-reactions";
import { readLinkedAgentLine, readLinkedMessage } from "@repo/database/models/message-previews";
import { readMessageQuote } from "@repo/database/models/message-quotes";
import { listProviderKeyRows } from "@repo/database/models/provider-key-store";
import {
  type ConversationTarget,
  STORE_WRITE_REFUSAL,
  type StoreWriter,
  storeWriter,
} from "@repo/database/models/writer";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import {
  AGENT_BOUNDS,
  AGENT_CURSOR_START,
  AGENT_KIND,
  AGENT_STATUS,
  type AgentMessagesAnswer,
  type AgentNewestAnswer,
  type AgentOlderAnswer,
  type AgentPartAnswer,
  type AgentTranscriptMessage,
  agentBeforeSchema,
  agentCallIdSchema,
  agentCursorSchema,
  QUEUE_CHANGE,
  TRANSCRIPT_PARTS_QUERY,
} from "@repo/features/agent-wire";
import { presentedClient } from "@repo/features/client-identity";
import type { InboxAnswers } from "@repo/features/inbox-wire";
import { TRANSCRIPT_NOW_QUERY } from "@repo/features/live-wire";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { managerChatReadingAskedOf } from "@repo/features/manager-chat-reading-wire";
import { AGENT_LINE_PREVIEW_API_VERSION, QUOTE_PLACE } from "@repo/features/message-preview-wire";
import { PROVIDER_KEY_KIND } from "@repo/features/provider-key-wire";
import { failureKind } from "@repo/runtime/effect";
import { isRecord } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { DateTime, Effect, Option, Result, Schema } from "effect";
import { clearSentDraft } from "../composer-drafts/sent-draft.js";
import { unparsedWire, wireUuidSchema } from "../core.js";
import { afterResponse } from "../http/after-response.js";
import { ownRowOfClientId } from "../http/client-id.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
  pathUuid,
  type UserIdResolver,
} from "../http/http-effect.js";
import { logStoreFailure } from "../http/store-failure.js";
import {
  closeInboxItem,
  editInboxMessage,
  INBOX_MESSAGE_EDIT,
  readInboxMessageHolder,
  undoInboxMessageEdit,
} from "../inbox/inbox-store.js";
import { accountMiddleware, type HostedContext, heldReadMiddleware, hosted } from "../orpc/base.js";
import { pushThreadSettled } from "../push/inbox-pushes.js";
import {
  editChatAnswerInSlack,
  editMemberMessageInSlack,
  mirrorChatReactionToSlack,
  postChatAnswerToSlack,
  postMemberChatReplyToSlack,
  redrawChatAskInSlack,
} from "../slack/slack-chat-mirror.js";
import { presignClientUpload } from "../storage/client-uploads.js";
import { commentLineMetadata } from "../tasks/comment-ask.js";
import { queueOnPage } from "./coder-host/agent-queue-page.js";
import {
  chatEditLine,
  chatOfLine,
  chatThreadDeleteLine,
  inboxEditLine,
} from "./coder-host/manager-chat-line.js";
import { cutMessage, wholePartOf } from "./coder-host/part-cut.js";
import { changeAgentQueue } from "./coder-host/queue-change.js";
import { sentTurn } from "./coder-host/sent-turn.js";
import { spokenLineMetadata } from "./coder-host/spoken-line.js";
import { agentStartOf, startedBlank } from "./coder-host/status.js";
import { STEER_OUTCOME, type SteerWritten, steerMemberWords } from "./coder-host/steer.js";
import { summaryOf } from "./coder-host/stop.js";
import { startThreadSuggestion } from "./coder-host/suggestion.js";
import { CODER_TOOL_SET } from "./coder-host/tool-set.js";
import {
  cursorOfWire,
  cursorToWire,
  delegationNow,
  delegationPast,
  NO_TITLE_AWAITED,
  NO_TITLE_EDGE,
  type ReadGate,
  type TitleAwaited,
  type TitleEdge,
  type TranscriptNewest,
  type TranscriptOlder,
  type TranscriptPage,
  titleMayLand,
  titleWindowEdge,
  transcriptBefore,
  transcriptNewest,
  transcriptNow,
  transcriptPast,
} from "./coder-host/transcript.js";
import { readManagerChatAsMember } from "./manager-chat-reading.js";
import { agentLinePreviewOf, keepQuotesOfSend, messagePreviewOf } from "./message-quotes.js";
import { reactionNamed } from "./reaction-emoji.js";
import { agentBesideOf, pageSeenBy, transcriptHeadOfPage } from "./transcript-head.js";
import { handedFilesOrNone } from "./uploaded-files.js";

const ORPC_BAD_REQUEST = "BAD_REQUEST";

const THREAD_DELETED_REASON = "The thread this was asked in was deleted.";

export interface MessagesProcedureSeams {
  resolveUserId: UserIdResolver;
}

const reachedAgent = /* @__PURE__ */ Effect.fnUntraced(function* (userId: string, id: string) {
  const agentId = yield* pathUuid(id);
  const agent = yield* hostedStoreOrUnavailable(readVisibleAgent(userId, agentId));

  if (Option.isNone(agent)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  const target: ConversationTarget = {
    userId: agent.value.userId,
    conversationId: agent.value.conversationId,
  };

  return { agent: agent.value, target };
});

const callNamed = /* @__PURE__ */ Effect.fnUntraced(function* (
  call: string,
): Effect.fn.Return<string, HostedRefusal> {
  const read = readEither(agentCallIdSchema)(unparsedWire(call));

  if (Result.isFailure(read)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return read.success;
});

const cursorNamed = /* @__PURE__ */ Effect.fnUntraced(function* (
  after: string | undefined,
): Effect.fn.Return<string | undefined, HostedRefusal> {
  if (after === undefined) return undefined;
  const read = readEither(agentCursorSchema)(unparsedWire(after));

  if (Result.isFailure(read)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

  return read.success;
});

const beforeNamed = /* @__PURE__ */ Effect.fnUntraced(function* (
  before: string | undefined,
): Effect.fn.Return<number | undefined, HostedRefusal> {
  if (before === undefined) return undefined;
  const read = readEither(agentBeforeSchema)(unparsedWire(before));
  const seq = Result.isFailure(read) ? Number.NaN : Number(read.success);

  if (!Number.isSafeInteger(seq)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

  return seq;
});

const titledByModel = (parent: ConversationTarget, workspaceId: string) =>
  Effect.map(listProviderKeyRows(parent.userId, workspaceId, PROVIDER_KEY_KIND.API_KEY), (rows) =>
    rows.some((row) => row.baseUrl === null),
  );

function titleAwaitedOf(
  parent: ConversationTarget,
  workspaceId: string,
  childConversationId?: string,
): TitleAwaited {
  return Effect.flatMap(titledByModel(parent, workspaceId), (byModel) =>
    byModel ? titleMayLand(parent, childConversationId) : NO_TITLE_AWAITED,
  );
}

function wireMessages(
  messages: TranscriptPage["messages"] | readonly AgentTranscriptMessage[],
  cut: boolean,
): AgentMessagesAnswer["messages"] {
  // SAFETY: every part and metadata is the JSON its row stored (`storedObjectSchema`), which the SDK's part types only name more narrowly.
  const stored = messages as AgentMessagesAnswer["messages"];

  return cut ? stored.map(cutMessage) : stored;
}

function readsCut(parts: string | undefined): boolean {
  return parts === TRANSCRIPT_PARTS_QUERY.CUT;
}

const indexNamed = /* @__PURE__ */ Effect.fnUntraced(function* (
  index: string,
): Effect.fn.Return<number, HostedRefusal> {
  if (!/^\d{1,6}$/u.test(index)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return Number(index);
});

const partAnswer = /* @__PURE__ */ Effect.fnUntraced(function* (
  target: ConversationTarget,
  message: string,
  index: string,
) {
  const messageId = yield* pathUuid(message);
  const at = yield* indexNamed(index);
  const part = yield* hostedStoreOrUnavailable(wholePartOf(target, CODER_TOOL_SET, messageId, at));

  if (Option.isNone(part) || !isRecord(part.value)) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  }

  const answer: AgentPartAnswer = { part: part.value };

  return answer;
});

function titleEdgeOf(
  parent: ConversationTarget,
  workspaceId: string,
  childConversationId?: string,
): TitleEdge {
  return Effect.flatMap(titledByModel(parent, workspaceId), (byModel) =>
    byModel ? titleWindowEdge(parent, childConversationId) : NO_TITLE_EDGE,
  );
}

function readsNow(wait: string | undefined): boolean {
  return wait === TRANSCRIPT_NOW_QUERY.NONE;
}

function seenBy<P extends { readonly page: TranscriptPage }>(
  read: P,
  reader: string,
  agent: Pick<Agent, "userId">,
): P {
  return { ...read, page: pageSeenBy(read.page, reader, agent.userId) };
}

function transcriptAnswer(
  page: TranscriptPage,
  title: string | null,
  cut: boolean,
  holds?: boolean,
  wakeIn?: number,
): AgentMessagesAnswer & { readonly holds?: boolean; readonly wakeIn?: number } {
  return {
    ...(holds === undefined ? undefined : { holds }),
    ...(wakeIn === undefined ? undefined : { wakeIn }),
    messages: wireMessages(page.messages, cut),
    cursor: cursorToWire(page.cursor),
    ...transcriptHeadOfPage(page, title),
  };
}

function newestAnswer(
  newest: TranscriptNewest,
  title: string | null,
  cut: boolean,
): AgentNewestAnswer {
  return {
    ...transcriptAnswer(newest.page, title, cut),
    ...(newest.before === undefined ? undefined : { before: String(newest.before) }),
  };
}

function olderAnswer(older: TranscriptOlder, cut: boolean): AgentOlderAnswer {
  return {
    messages: wireMessages(older.messages, cut),
    ...(older.before === undefined ? undefined : { before: String(older.before) }),
  };
}

const chatMessageIdOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  agentId: string,
  clientKey: string,
  sent: { readonly outcome: SteerWritten["outcome"]; readonly minted: string },
) {
  if (sent.outcome !== STEER_OUTCOME.REPEATED) return sent.minted;

  const landed = yield* hostedStoreOrUnavailable(
    readManagerChatMessageByKey(db, agentId, clientKey),
  );

  if (Option.isNone(landed)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

  return landed.value.id;
});

const chatIdHeldByNoOther = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  agentId: string,
  id: string,
) {
  const sentBy = (message: ManagerChatMessage) =>
    message.authorKind === MANAGER_CHAT_AUTHOR.PERSON && message.authorUserId === db.userId;

  yield* ownRowOfClientId(
    hostedStoreOrUnavailable(readQueuedSendKeyHolder(agentId, id)),
    (queued) => queued.userId === db.userId && queued.chatId === id,
  );
  yield* ownRowOfClientId(
    hostedStoreOrUnavailable(readManagerChatMessage(db, agentId, id)),
    sentBy,
  );
  yield* ownRowOfClientId(
    hostedStoreOrUnavailable(readManagerChatMessageByKey(db, agentId, id)),
    (message) => sentBy(message) && message.id === id,
  );
  yield* ownRowOfClientId(hostedStoreOrUnavailable(readInboxMessageHolder(id)), () => false);
});

function readsAgentLinePreview(request: Request): boolean {
  const client = presentedClient(request.headers);

  return client !== undefined && client.apiVersion >= AGENT_LINE_PREVIEW_API_VERSION;
}

const isRowId = Schema.is(wireUuidSchema);

const markedByChatThenRow = <Outcome extends { readonly status: string }, E, R>(
  agent: Agent,
  named: string,
  byChat: Effect.Effect<Outcome, E, R>,
  byRow: Effect.Effect<Outcome, E, R>,
  noMessage: Outcome["status"],
) =>
  Effect.gen(function* () {
    if (agent.kind !== AGENT_KIND.MANAGER) return yield* byRow;

    const chatOutcome = yield* byChat;

    if (chatOutcome.status !== noMessage || !isRowId(named)) return chatOutcome;

    return yield* byRow;
  });

const itemMessageEdit = /* @__PURE__ */ Effect.fnUntraced(function* (
  writer: Effect.Effect<StoreWriter>,
  db: MemberDatabase,
  agent: Agent,
  edit: {
    readonly messageId: string;
    readonly text: string;
    readonly answers: InboxAnswers | undefined;
    readonly clientKey: string;
  },
) {
  const { messageId, text, answers, clientKey } = edit;

  const found = yield* hostedStoreOrUnavailable(
    editInboxMessage(db, { agentId: agent.id, messageId, text, answers }),
  );

  if (Option.isNone(found)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  const edited = found.value;

  switch (edited.outcome) {
    case INBOX_MESSAGE_EDIT.REFUSED:
      return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    case INBOX_MESSAGE_EDIT.SAME:
      return { changed: false };
    case INBOX_MESSAGE_EDIT.CHANGED:
      yield* steerMemberWords(writer, db.userId, agent, inboxEditLine(edited, clientKey)).pipe(
        Effect.onError(() =>
          undoInboxMessageEdit(edited).pipe(Effect.tapError(logStoreFailure), Effect.ignore),
        ),
      );
      yield* afterResponse("an answer's Slack edit", editChatAnswerInSlack(messageId));

      if (edited.resolve !== undefined) {
        yield* afterResponse(
          "an edited resolve's Slack post",
          redrawChatAskInSlack(edited.resolve.itemId),
        );
        yield* afterResponse(
          "an edited resolve's Slack answer",
          postChatAnswerToSlack(edited.resolve.itemId),
        );
      }

      return { changed: true };
  }
});

const isTooLong = Schema.is(
  Schema.Struct({
    body: Schema.Struct({
      text: Schema.String.check(
        Schema.makeFilter((text: string) => text.trim().length > AGENT_BOUNDS.MAX_MESSAGE_CHARS),
      ),
    }),
  }),
);

const tooLongMiddleware = middlewareGen<HostedContext>(function* ({ next }, input) {
  return yield* next().pipe(
    Effect.catchIf(
      (failure) =>
        failure instanceof ORPCError && failure.code === ORPC_BAD_REQUEST && isTooLong(input),
      () => Effect.fail(HOSTED_REFUSAL.MESSAGE_TOO_LONG),
    ),
  );
});

const signedInMessages = (seams: MessagesProcedureSeams) =>
  hosted.messages.use(accountMiddleware(seams.resolveUserId));

const heldMessages = (seams: MessagesProcedureSeams) =>
  hosted.messages.use(heldReadMiddleware).use(accountMiddleware(seams.resolveUserId));

interface MessagesProcedureDeps {
  readonly seams: MessagesProcedureSeams;
  readonly signedIn: ReturnType<typeof signedInMessages>;
  readonly held: ReturnType<typeof heldMessages>;
  readonly writer: Effect.Effect<StoreWriter>;
}

const agentProcedure = (deps: MessagesProcedureDeps) =>
  deps.held.agent.effect(function* ({ input, context }) {
    const after = (yield* cursorNamed(input.after)) ?? AGENT_CURSOR_START;
    const { agent, target } = yield* reachedAgent(context.userId, input.id);
    const titleAwaited = titleAwaitedOf(target, agent.organizationId);
    const cursor = cursorOfWire(after);
    const standing = { createdAt: agent.createdAt, blank: startedBlank(agent) };
    const rewound = yield* hostedStoreOrUnavailable(readRewoundRevision(target));
    const stale = rewound !== undefined && cursor.revision < rewound;

    const { page, holds, wakeIn } =
      readsNow(input.wait) || stale
        ? yield* hostedStoreOrUnavailable(
            transcriptNow(
              target,
              CODER_TOOL_SET,
              cursor,
              standing,
              agent,
              titleAwaited,
              titleEdgeOf(target, agent.organizationId),
            ),
          )
        : {
            page: yield* hostedStoreOrUnavailable(
              transcriptPast(
                target,
                CODER_TOOL_SET,
                cursor,
                standing,
                agent,
                titleAwaited,
                titleEdgeOf(target, agent.organizationId),
              ),
            ),
            holds: undefined,
            wakeIn: undefined,
          };

    const titled = yield* hostedStoreOrUnavailable(readAgent(context.userId, agent.id));
    const calls = yield* hostedStoreOrUnavailable(agentBesideOf(context.userId, agent.id));

    return {
      ...transcriptAnswer(
        seenBy({ page }, context.userId, agent).page,
        Option.match(titled, {
          onNone: () => agent.title,
          onSome: (now: Agent) => now.title,
        }),
        readsCut(input.parts),
        holds,
        wakeIn,
      ),
      ...calls,
      ...(rewound === undefined ? undefined : { rewound }),
    };
  });

const sendProcedure = (deps: MessagesProcedureDeps) =>
  hosted.messages
    .use(accountMiddleware(deps.seams.resolveUserId))
    .use(tooLongMiddleware)
    .send.effect(function* ({ input, context }) {
      const { agent, target } = yield* reachedAgent(context.userId, input.params.id);

      const { retry, channel, delegationId, lines, comment, attachments, clearsDraft, ...typed } =
        input.body;

      const handed = yield* handedFilesOrNone(context.userId, target, attachments);
      const words = handed === undefined ? typed : { ...typed, attachments: handed };

      const metadata =
        comment === undefined
          ? spokenLineMetadata({ channel, delegationId })
          : commentLineMetadata({
              threadId: words.clientKey,
              page: { title: comment.title },
              words: comment.words,
            });

      const said = comment === undefined ? words : { ...words, serverWords: comment.words };
      const spoken = metadata === undefined ? said : { ...said, metadata };
      const line = lines === undefined ? spoken : { ...spoken, adopts: lines };

      const { txid, outcome } = yield* steerMemberWords(
        deps.writer,
        context.userId,
        agent,
        line,
        retry === true,
      );

      yield* clearSentDraft(context.userId, agent.organizationId, clearsDraft);

      const summary = yield* summaryOf(context.userId, agent);

      if (outcome === STEER_OUTCOME.QUEUED) {
        return { agent: summary, queued: yield* hostedStoreOrUnavailable(queueOnPage(agent.id)) };
      }

      return txid === undefined ? { agent: summary } : { agent: summary, txid };
    });

const attachmentUploadProcedure = (deps: MessagesProcedureDeps) =>
  deps.signedIn.attachmentUpload.effect(function* ({ input, context }) {
    const presigned = yield* hostedStoreOrUnavailable(
      presignClientUpload(context.userId, input).pipe(
        Effect.map(Option.some),
        Effect.catchTag("ClientUploadUnkeyed", () =>
          Effect.as(
            Effect.logError("A client upload needs the session secret to sign its owner."),
            Option.none(),
          ),
        ),
      ),
    );

    if (Option.isNone(presigned)) return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);

    return presigned.value;
  });

const chatSendProcedure = (deps: MessagesProcedureDeps) =>
  hosted.messages
    .use(accountMiddleware(deps.seams.resolveUserId))
    .use(tooLongMiddleware)
    .chatSend.effect(function* ({ input, context }) {
      const { agent, target } = yield* reachedAgent(context.userId, input.params.id);

      const {
        id,
        retry,
        threadRoot,
        broadcast: _broadcast,
        showLinked,
        attachments,
        clearsDraft,
        ...typed
      } = input.body;

      const handed = yield* handedFilesOrNone(context.userId, target, attachments);
      const words = handed === undefined ? typed : { ...typed, attachments: handed };
      const sender = { kind: MESSAGE_SENDER.MEMBER, userId: context.userId } as const;

      if (id !== undefined) yield* chatIdHeldByNoOther(context.db, agent.id, id);

      const chat = yield* chatOfLine(context.userId, agent, { sender }, threadRoot, id);

      if (chat === undefined) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      const { txid, outcome } = yield* steerMemberWords(
        deps.writer,
        context.userId,
        agent,
        { ...words, chat },
        retry === true,
      );

      if (id !== undefined) yield* chatIdHeldByNoOther(context.db, agent.id, id);

      yield* clearSentDraft(context.userId, agent.organizationId, clearsDraft);

      const messageId = yield* chatMessageIdOf(context.db, agent.id, words.clientKey, {
        outcome,
        minted: chat.id,
      });

      if (outcome !== STEER_OUTCOME.REPEATED) {
        yield* keepQuotesOfSend({
          senderUserId: context.userId,
          holder: { agentId: agent.id, messageId },
          place: { kind: QUOTE_PLACE.CHAT, agentId: agent.id },
          text: words.text,
          showLinked: showLinked === true,
        });
      }

      if (chat.threadRoot !== null && outcome !== STEER_OUTCOME.REPEATED) {
        yield* afterResponse(
          "a chat reply's Slack post",
          postMemberChatReplyToSlack(
            context.userId,
            agent,
            chat.threadRoot,
            outcome === STEER_OUTCOME.QUEUED ? undefined : messageId,
            words,
          ),
        );
      }

      const summary = yield* summaryOf(context.userId, agent);

      if (outcome === STEER_OUTCOME.QUEUED) {
        const queued = yield* hostedStoreOrUnavailable(queueOnPage(agent.id));

        return { agent: summary, queued, messageId };
      }

      return txid === undefined
        ? { agent: summary, messageId }
        : { agent: summary, txid, messageId };
    });

const chatReadProcedure = (deps: MessagesProcedureDeps) =>
  deps.signedIn.chatRead.effect(function* ({ input, context }) {
    const { id, ...query } = input;
    const asked = managerChatReadingAskedOf(query);

    if (asked === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

    const reading = yield* hostedStoreOrUnavailable(
      readManagerChatAsMember(context.userId, id, asked),
    );

    if ("refused" in reading) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

    return reading.read;
  });

const chatReactProcedure = (deps: MessagesProcedureDeps) =>
  hosted.messages.use(accountMiddleware(deps.seams.resolveUserId)).chatReact.effect(function* ({
    input,
    context,
  }) {
    const { agent } = yield* reachedAgent(context.userId, input.params.id);
    const named = input.params.message;

    if (!isRowId(named) && agent.kind !== AGENT_KIND.MANAGER) {
      return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
    }

    const reaction = reactionNamed(input.body.kind);

    if (reaction === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

    const write = {
      agentId: agent.id,
      messageId: named,
      by: MANAGER_CHAT_AUTHOR.PERSON,
      kind: reaction.name,
      emoji: reaction.emoji,
      reacted: input.body.reacted,
      now: yield* DateTime.nowAsDate,
    };

    const outcome = yield* hostedStoreOrUnavailable(
      markedByChatThenRow(
        agent,
        named,
        reactManagerChat(context.userId, write),
        reactMessage(context.userId, write),
        MANAGER_CHAT_REACTION_OUTCOME.NO_MESSAGE,
      ),
    );

    if (outcome.status === MANAGER_CHAT_REACTION_OUTCOME.NO_MESSAGE) {
      return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
    }

    if (outcome.changed && agent.kind === AGENT_KIND.MANAGER) {
      yield* afterResponse(
        "a chat reaction's Slack mirror",
        mirrorChatReactionToSlack(agent, named, reaction.name, input.body.reacted, context.userId),
      );
    }

    return { changed: outcome.changed };
  });

const chatPinProcedure = (deps: MessagesProcedureDeps) =>
  hosted.messages.use(accountMiddleware(deps.seams.resolveUserId)).chatPin.effect(function* ({
    input,
    context,
  }) {
    const { agent } = yield* reachedAgent(context.userId, input.params.id);
    const named = input.params.message;

    if (!isRowId(named) && agent.kind !== AGENT_KIND.MANAGER) {
      return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
    }

    const write = {
      agentId: agent.id,
      messageId: named,
      by: MANAGER_CHAT_AUTHOR.PERSON,
      pinned: input.body.pinned,
      now: yield* DateTime.nowAsDate,
    };

    const outcome = yield* hostedStoreOrUnavailable(
      markedByChatThenRow(
        agent,
        named,
        pinManagerChat(context.userId, write),
        pinMessage(context.userId, write),
        MANAGER_CHAT_PIN_OUTCOME.NO_MESSAGE,
      ),
    );

    if (outcome.status === MANAGER_CHAT_PIN_OUTCOME.NO_MESSAGE) {
      return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
    }

    return outcome.txid === undefined
      ? { changed: outcome.changed }
      : { changed: outcome.changed, txid: outcome.txid };
  });

const chatSuggestProcedure = (deps: MessagesProcedureDeps) =>
  hosted.messages.use(accountMiddleware(deps.seams.resolveUserId)).chatSuggest.effect(function* ({
    input,
    context,
  }) {
    const { agent } = yield* reachedAgent(context.userId, input.params.id);

    if (agent.kind !== AGENT_KIND.MANAGER) {
      return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
    }

    const started = yield* hostedStoreOrUnavailable(
      startThreadSuggestion(context.userId, agent, input.params.message),
    );

    if (Option.isNone(started)) return { started: false };
    yield* afterResponse("a thread reply's suggestion", started.value);

    return { started: true };
  });

const chatVersionsProcedure = (deps: MessagesProcedureDeps) =>
  deps.signedIn.chatVersions.effect(function* ({ input, context }) {
    const { agent } = yield* reachedAgent(context.userId, input.id);
    const named = input.message;

    const versions = yield* hostedStoreOrUnavailable(
      readInboxMessageVersions(context.userId, {
        agentId: agent.id,
        messageId: named,
        rowId: isRowId(named) ? named : null,
      }),
    );

    return {
      versions: versions.map(({ text, writtenAt }) => ({
        text,
        writtenAt: writtenAt.getTime(),
      })),
    };
  });

const chatSentProcedure = (deps: MessagesProcedureDeps) =>
  deps.signedIn.chatSent.effect(function* ({ input, context }) {
    const { agent } = yield* reachedAgent(context.userId, input.id);

    if (agent.userId !== context.userId) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

    const answer = yield* hostedStoreOrUnavailable(sentTurn(context.userId, agent, input.message));

    if (Option.isNone(answer)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

    return answer.value;
  });

const previewProcedure = (deps: MessagesProcedureDeps) =>
  deps.signedIn.preview.effect(function* ({ input, context }) {
    const { holderAgent, holder } = input;

    if (holderAgent !== undefined && holder !== undefined) {
      const quoted = yield* hostedStoreOrUnavailable(
        readMessageQuote(context.userId, {
          holder: { agentId: yield* pathUuid(holderAgent), messageId: holder },
          linked: { agentId: yield* pathUuid(input.id), messageId: input.message },
        }),
      );

      if (Option.isNone(quoted)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      return { preview: quoted.value };
    }

    const { agent } = yield* reachedAgent(context.userId, input.id);
    const named = input.message;

    const linked = yield* hostedStoreOrUnavailable(
      readLinkedMessage(context.userId, {
        agentId: agent.id,
        messageId: named,
        rowId: isRowId(named) ? named : null,
      }),
    );

    if (Option.isSome(linked)) return { preview: messagePreviewOf(agent, linked.value) };

    if (!readsAgentLinePreview(context.request)) {
      return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
    }

    const line = yield* hostedStoreOrUnavailable(
      readLinkedAgentLine(context.userId, { agentId: agent.id, messageId: named }),
    );

    if (Option.isNone(line)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

    return { preview: agentLinePreviewOf(agent, line.value) };
  });

const chatEditProcedure = (deps: MessagesProcedureDeps) =>
  hosted.messages
    .use(accountMiddleware(deps.seams.resolveUserId))
    .use(tooLongMiddleware)
    .chatEdit.effect(function* ({ input, context }) {
      const { userId, db } = context;
      const { agent } = yield* reachedAgent(userId, input.params.id);
      const { text, clientKey, answers } = input.body;
      const named = input.params.message;

      const standing =
        agent.kind === AGENT_KIND.MANAGER
          ? Option.getOrUndefined(
              yield* hostedStoreOrUnavailable(readManagerChatMessage(db, agent.id, named)),
            )
          : undefined;

      if (standing === undefined && isRowId(named)) {
        return yield* itemMessageEdit(deps.writer, db, agent, {
          messageId: named,
          text,
          answers,
          clientKey,
        });
      }

      if (standing === undefined) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      if (standing.authorKind !== MANAGER_CHAT_AUTHOR.PERSON || standing.authorUserId !== userId) {
        return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
      }

      if (standing.inboxMessageId !== null) {
        return yield* itemMessageEdit(deps.writer, db, agent, {
          messageId: standing.inboxMessageId,
          text,
          answers,
          clientKey,
        });
      }

      if (answers !== undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

      if (standing.text === text) return { changed: false };

      yield* steerMemberWords(deps.writer, userId, agent, chatEditLine(standing, text, clientKey));

      const edited = yield* hostedStoreOrUnavailable(
        editManagerChatMessage(db, {
          agentId: agent.id,
          messageId: standing.id,
          text,
          now: yield* DateTime.nowAsDate,
        }),
      );

      if (Option.isNone(edited)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      const { id: chatId, ...message } = edited.value;
      yield* afterResponse(
        "a chat message's Slack edit",
        editMemberMessageInSlack(agent, { chatId, ...message }),
      );

      return { changed: true };
    });

const chatThreadDeleteProcedure = (deps: MessagesProcedureDeps) =>
  hosted.messages
    .use(accountMiddleware(deps.seams.resolveUserId))
    .chatThreadDelete.effect(function* ({ input, context }) {
      const { userId, db } = context;
      const { agent } = yield* reachedAgent(userId, input.params.id);

      if (agent.kind !== AGENT_KIND.MANAGER) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      const root = yield* hostedStoreOrUnavailable(
        readManagerChatMessage(db, agent.id, input.params.message),
      );

      if (Option.isNone(root) || root.value.threadRoot !== null) {
        return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
      }

      if (
        root.value.authorKind !== MANAGER_CHAT_AUTHOR.PERSON ||
        root.value.authorUserId !== userId ||
        root.value.inboxMessageId !== null
      ) {
        return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
      }

      const deleted = yield* hostedStoreOrUnavailable(
        deleteOwnManagerChatThread(db, agent.id, root.value.id),
      );

      if (Option.isNone(deleted)) return { deleted: false };

      yield* Effect.forEach(deleted.value.itemKeys, (key) =>
        closeInboxItem(
          { userId: agent.userId, agentId: agent.id },
          key,
          THREAD_DELETED_REASON,
        ).pipe(
          Effect.flatMap((closed) =>
            Option.isNone(closed)
              ? Effect.void
              : afterResponse("a deleted thread's push", pushThreadSettled(closed.value.id)),
          ),
          Effect.tapError(logStoreFailure),
          Effect.ignore,
        ),
      );
      yield* steerMemberWords(
        deps.writer,
        userId,
        agent,
        chatThreadDeleteLine(root.value, input.body.clientKey),
      ).pipe(
        Effect.catch((failure) =>
          Effect.logWarning(
            `an agent was not told its chat thread was deleted: ${failureKind(failure)}`,
          ).pipe(Effect.annotateLogs({ agentId: agent.id })),
        ),
      );

      return { deleted: true };
    });

const recordVoiceLineProcedure = (deps: MessagesProcedureDeps) =>
  hosted.messages
    .use(accountMiddleware(deps.seams.resolveUserId))
    .recordVoiceLine.effect(function* ({ input, context }) {
      const { target } = yield* reachedAgent(context.userId, input.params.id);

      const { id, callId, speaker, text } = input.body;

      const written = yield* hostedStoreOrUnavailable(
        Effect.flatMap(deps.writer, (write) =>
          write.recordVoiceLine(target, {
            key: id,
            callId,
            speaker,
            text,
            sender: { kind: MESSAGE_SENDER.MEMBER, userId: context.userId },
          }),
        ),
      );

      if (Result.isFailure(written)) {
        return yield* Effect.fail(
          written.failure.refusal === STORE_WRITE_REFUSAL.NO_CONVERSATION
            ? HOSTED_REFUSAL.NOT_FOUND
            : HOSTED_REFUSAL.INVALID_REQUEST,
        );
      }

      const { txid } = written.success;

      return txid === undefined ? {} : { txid };
    });

const queueProcedure = (deps: MessagesProcedureDeps) =>
  hosted.messages.use(accountMiddleware(deps.seams.resolveUserId)).queue.effect(function* ({
    input,
    context,
  }) {
    const { agent } = yield* reachedAgent(context.userId, input.params.id);

    const queue = yield* changeAgentQueue(context.userId, agent, input.body);

    if (input.body.change === QUEUE_CHANGE.ADD) {
      yield* clearSentDraft(context.userId, agent.organizationId, input.body.clearsDraft);
    }

    return { queue };
  });

const agentWorkerProcedure = (deps: MessagesProcedureDeps) =>
  deps.held.agentWorker.effect(function* ({ input, context }) {
    const after = (yield* cursorNamed(input.after)) ?? AGENT_CURSOR_START;
    const callId = yield* callNamed(input.call);
    const now = readsNow(input.wait);
    const { agent, target } = yield* reachedAgent(context.userId, input.id);
    const conversationId = childConversationId(agent.conversationId, callId);

    const read = yield* hostedStoreOrUnavailable(
      (now ? delegationNow : delegationPast)(target, conversationId, agentStartOf(agent)),
    );

    if (read.delegation === undefined) {
      if (!read.agentRuns) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      return transcriptAnswer(
        { messages: [], cursor: cursorOfWire(after), status: AGENT_STATUS.STARTING },
        null,
        false,
        now ? true : undefined,
      );
    }

    const titleAwaited = titleAwaitedOf(target, agent.organizationId, conversationId);
    const worker = { userId: agent.userId, conversationId };
    const cursor = cursorOfWire(after);
    const started = { createdAt: read.delegation.createdAt };

    const { page, holds, wakeIn } = now
      ? yield* hostedStoreOrUnavailable(
          transcriptNow(
            worker,
            CODER_TOOL_SET,
            cursor,
            started,
            undefined,
            titleAwaited,
            titleEdgeOf(target, agent.organizationId, conversationId),
          ),
        )
      : {
          page: yield* hostedStoreOrUnavailable(
            transcriptPast(
              worker,
              CODER_TOOL_SET,
              cursor,
              started,
              undefined,
              titleAwaited,
              titleEdgeOf(target, agent.organizationId, conversationId),
            ),
          ),
          holds: undefined,
          wakeIn: undefined,
        };

    const titles = yield* hostedStoreOrUnavailable(childTitlesOf(target, [conversationId]));

    return transcriptAnswer(
      page,
      titles.get(conversationId) ?? null,
      readsCut(input.parts),
      holds,
      wakeIn,
    );
  });

const agentPartProcedure = (deps: MessagesProcedureDeps) =>
  deps.signedIn.agentPart.effect(function* ({ input, context }) {
    const { target } = yield* reachedAgent(context.userId, input.id);

    return yield* partAnswer(target, input.message, input.index);
  });

const agentWorkerPartProcedure = (deps: MessagesProcedureDeps) =>
  deps.signedIn.agentWorkerPart.effect(function* ({ input, context }) {
    const callId = yield* callNamed(input.call);
    const { agent } = yield* reachedAgent(context.userId, input.id);

    const worker = {
      userId: agent.userId,
      conversationId: childConversationId(agent.conversationId, callId),
    };

    return yield* partAnswer(worker, input.message, input.index);
  });

const agentNewestProcedure = (deps: MessagesProcedureDeps) =>
  deps.signedIn.agentNewest.effect(function* ({ input, context }) {
    const before = yield* beforeNamed(input.before);
    const { agent, target } = yield* reachedAgent(context.userId, input.id);

    if (before !== undefined) {
      return olderAnswer(
        yield* hostedStoreOrUnavailable(transcriptBefore(target, CODER_TOOL_SET, before)),
        readsCut(input.parts),
      );
    }

    const standing = { createdAt: agent.createdAt, blank: startedBlank(agent) };

    const afterRows = (gate: ReadGate) =>
      Effect.all(
        {
          titled: gate(readAgent(context.userId, agent.id)),
          calls: gate(agentBesideOf(context.userId, agent.id)),
        },
        { concurrency: "unbounded" },
      );

    const newest = seenBy(
      yield* hostedStoreOrUnavailable(
        transcriptNewest(target, CODER_TOOL_SET, standing, afterRows, agent),
      ),
      context.userId,
      agent,
    );

    const { rewound } = newest;
    const { titled, calls } = newest.afterRows;

    return {
      ...newestAnswer(
        newest,
        Option.match(titled, { onNone: () => agent.title, onSome: (now) => now.title }),
        readsCut(input.parts),
      ),
      ...calls,
      ...(rewound === undefined ? undefined : { rewound }),
    };
  });

const agentWorkerNewestProcedure = (deps: MessagesProcedureDeps) =>
  deps.signedIn.agentWorkerNewest.effect(function* ({ input, context }) {
    const before = yield* beforeNamed(input.before);
    const callId = yield* callNamed(input.call);
    const { agent, target } = yield* reachedAgent(context.userId, input.id);
    const conversationId = childConversationId(agent.conversationId, callId);

    const read = yield* hostedStoreOrUnavailable(
      delegationNow(target, conversationId, agentStartOf(agent)),
    );

    if (read.delegation === undefined) {
      if (!read.agentRuns) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      if (before !== undefined) return olderAnswer({ messages: [] }, false);

      return newestAnswer(
        {
          page: {
            messages: [],
            cursor: cursorOfWire(AGENT_CURSOR_START),
            status: AGENT_STATUS.STARTING,
          },
        },
        null,
        false,
      );
    }

    const worker = { userId: agent.userId, conversationId };

    if (before !== undefined) {
      return olderAnswer(
        yield* hostedStoreOrUnavailable(transcriptBefore(worker, CODER_TOOL_SET, before)),
        readsCut(input.parts),
      );
    }

    const started = { createdAt: read.delegation.createdAt };

    const newest = yield* hostedStoreOrUnavailable(
      transcriptNewest(worker, CODER_TOOL_SET, started, (gate) =>
        gate(childTitlesOf(target, [conversationId])),
      ),
    );

    const title = newest.afterRows.get(conversationId) ?? null;

    return newestAnswer(newest, title, readsCut(input.parts));
  });

export function messagesProcedures(seams: MessagesProcedureSeams) {
  const deps: MessagesProcedureDeps = {
    seams,
    signedIn: signedInMessages(seams),
    held: heldMessages(seams),
    writer: storeWriter({ tools: CODER_TOOL_SET }),
  };

  return {
    agent: agentProcedure(deps),
    send: sendProcedure(deps),
    attachmentUpload: attachmentUploadProcedure(deps),
    chatSend: chatSendProcedure(deps),
    chatRead: chatReadProcedure(deps),
    chatReact: chatReactProcedure(deps),
    chatPin: chatPinProcedure(deps),
    chatSuggest: chatSuggestProcedure(deps),
    chatVersions: chatVersionsProcedure(deps),
    chatSent: chatSentProcedure(deps),
    preview: previewProcedure(deps),
    chatEdit: chatEditProcedure(deps),
    chatThreadDelete: chatThreadDeleteProcedure(deps),
    recordVoiceLine: recordVoiceLineProcedure(deps),
    queue: queueProcedure(deps),
    agentWorker: agentWorkerProcedure(deps),
    agentPart: agentPartProcedure(deps),
    agentWorkerPart: agentWorkerPartProcedure(deps),
    agentNewest: agentNewestProcedure(deps),
    agentWorkerNewest: agentWorkerNewestProcedure(deps),
  };
}
