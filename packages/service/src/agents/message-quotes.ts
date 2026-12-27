import { type Agent, readVisibleAgent } from "@repo/database/models/agent-store";
import {
  type LinkedAgentLine,
  type LinkedMessage,
  readLinkedAgentLine,
  readLinkedMessage,
} from "@repo/database/models/message-previews";
import { keepMessageQuotes, type MessageQuoteWrite } from "@repo/database/models/message-quotes";
import { inboxItem } from "@repo/database/schemas/inbox";
import { AGENT_KIND, agentMessageWords } from "@repo/features/agent-wire";
import { INBOX_MESSAGE_AUTHOR } from "@repo/features/inbox-wire";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import {
  type LinkedMessageKey,
  MESSAGE_PREVIEW_BOUNDS,
  MESSAGE_PREVIEW_SOURCE,
  type MessagePreview,
  messageLinksIn,
  previewPicturesOf,
  QUOTE_PLACE,
} from "@repo/features/message-preview-wire";
import { agentName } from "@repo/features/model-label";
import { isChiefOfStaff } from "@repo/features/workspace-managers-model";
import { cutText, isUuid } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Array as Arr, DateTime, Effect, Option } from "effect";
import { logStoreFailure } from "../http/store-failure.js";
import { type AgentViewer, answerableAgents, viewerDb } from "./answer-reach.js";
import { workspaceAgent } from "./workspace-agents.js";

type QuoteHolderPlace =
  | { readonly kind: typeof QUOTE_PLACE.CHAT; readonly agentId: string }
  | { readonly kind: typeof QUOTE_PLACE.THREAD; readonly agentId: string; readonly itemId: string };

export interface QuotedSend {
  readonly senderUserId: string;
  readonly holder: LinkedMessageKey;
  readonly place: QuoteHolderPlace;
  readonly text: string;
  readonly showLinked: boolean;
}

export function messagePreviewOf(agent: Agent, linked: LinkedMessage): MessagePreview {
  const byMember = linked.author === INBOX_MESSAGE_AUTHOR.MEMBER;
  const text = cutText(linked.text, MESSAGE_PREVIEW_BOUNDS.MAX_TEXT_CHARS);
  const pictures = previewPicturesOf(linked.attachments);

  return {
    authorKind: byMember ? MANAGER_CHAT_AUTHOR.PERSON : MANAGER_CHAT_AUTHOR.AGENT,
    ...(byMember && linked.userId !== null ? { authorUserId: linked.userId } : undefined),
    authorName: linked.authorName ?? agentName(agent),
    ...(byMember && linked.authorPicture !== null
      ? { authorPicture: linked.authorPicture }
      : undefined),
    at: linked.createdAt.getTime(),
    sourceKind:
      linked.threadTitle === null ? MESSAGE_PREVIEW_SOURCE.CHAT : MESSAGE_PREVIEW_SOURCE.THREAD,
    sourceName: linked.threadTitle ?? agentName(agent),
    agentName: agentName(agent),
    ...(linked.itemId === null ? undefined : { itemId: linked.itemId }),
    text,
    ...(text.length < linked.text.length ? { cut: true } : undefined),
    ...(pictures.length === 0 ? undefined : { pictures }),
  };
}

function agentLineWords({ text }: LinkedAgentLine): string {
  return agentMessageWords(text) ?? text;
}

export function agentLinePreviewOf(agent: Agent, line: LinkedAgentLine): MessagePreview {
  const words = agentLineWords(line);
  const text = cutText(words, MESSAGE_PREVIEW_BOUNDS.MAX_TEXT_CHARS);

  return {
    authorKind: MANAGER_CHAT_AUTHOR.AGENT,
    authorAgentId: line.senderAgentId,
    authorName: line.senderName ?? "",
    at: line.placedAt.getTime(),
    sourceKind: MESSAGE_PREVIEW_SOURCE.CHAT,
    sourceName: agentName(agent),
    agentName: agentName(agent),
    text,
    ...(text.length < words.length ? { cut: true } : undefined),
  };
}

export interface MessageReader {
  readonly userId: string;
  readonly workspaceId: string;
  readonly viewer: AgentViewer | undefined;
}

export interface MessageRead {
  readonly key: LinkedMessageKey;
  readonly source: Agent;
  readonly inChat: boolean;
  readonly preview: MessagePreview;
  readonly words: string;
}

const answersItem = Effect.fnUntraced(function* (viewer: AgentViewer, itemId: string) {
  const db = yield* viewerDb(viewer);

  return (yield* db.selectInboxItems({ id: inboxItem.id }, eq(inboxItem.id, itemId))).length > 0;
});

export const readableAgent = Effect.fnUntraced(function* (
  { userId, workspaceId, viewer }: MessageReader,
  agentId: string,
) {
  if (!isUuid(agentId)) return Option.none<Agent>();
  const found = yield* workspaceAgent(userId, workspaceId, agentId, undefined);

  return Arr.head(yield* answerableAgents(viewer, Option.toArray(found)));
});

export const readMessageAs = Effect.fnUntraced(function* (
  reader: MessageReader,
  { agentId, messageId }: LinkedMessageKey,
) {
  const { userId, viewer } = reader;
  const found = yield* readableAgent(reader, agentId);

  if (Option.isNone(found)) return Option.none<MessageRead>();
  const source = found.value;
  const key = { agentId: source.id, messageId };

  const linked = yield* readLinkedMessage(userId, {
    ...key,
    rowId: isUuid(messageId) ? messageId : null,
  });

  if (Option.isNone(linked)) {
    return Option.map(
      yield* readLinkedAgentLine(userId, key),
      (line): MessageRead => ({
        key,
        source,
        inChat: true,
        preview: agentLinePreviewOf(source, line),
        words: agentLineWords(line),
      }),
    );
  }

  const { itemId, chatId } = linked.value;
  const inChat = chatId !== null;

  if (!inChat && viewer !== undefined && itemId !== null && !(yield* answersItem(viewer, itemId))) {
    return Option.none<MessageRead>();
  }

  return Option.some<MessageRead>({
    key,
    source,
    inChat,
    preview: messagePreviewOf(source, linked.value),
    words: linked.value.text,
  });
});

function forwardKeepsCopy({ source, inChat }: MessageRead, holderAgentId: string): boolean {
  if (!inChat) return false;

  if (source.id === holderAgentId) return true;

  return (
    source.kind === AGENT_KIND.MANAGER &&
    source.privateManagerId === null &&
    !isChiefOfStaff(source)
  );
}

export function keepForwardedCopies(holder: LinkedMessageKey, forwarded: readonly MessageRead[]) {
  const quotes = forwarded.flatMap((message): MessageQuoteWrite[] =>
    forwardKeepsCopy(message, holder.agentId)
      ? [{ holder, linked: message.key, preview: message.preview }]
      : [],
  );

  return DateTime.nowAsDate.pipe(
    Effect.flatMap((now) => keepMessageQuotes(quotes, now)),
    Effect.tapError(logStoreFailure),
    Effect.ignore,
  );
}

function readByEveryReaderOfHolder(
  place: QuoteHolderPlace,
  key: LinkedMessageKey,
  linked: LinkedMessage,
): boolean {
  return place.kind === QUOTE_PLACE.CHAT
    ? key.agentId === place.agentId && linked.chatId === key.messageId
    : linked.itemId === place.itemId;
}

const keepsWordsOf = Effect.fnUntraced(function* (send: QuotedSend, source: Agent) {
  if (source.privateManagerId === null) return true;
  const holder = yield* readVisibleAgent(send.senderUserId, send.place.agentId);

  return Option.exists(
    holder,
    ({ privateManagerId }) => privateManagerId === source.privateManagerId,
  );
});

const quoteOf = Effect.fnUntraced(function* (send: QuotedSend, key: LinkedMessageKey) {
  if (!isUuid(key.agentId)) return Option.none<MessageQuoteWrite>();

  const linked = yield* readLinkedMessage(send.senderUserId, {
    agentId: key.agentId,
    messageId: key.messageId,
    rowId: isUuid(key.messageId) ? key.messageId : null,
  });

  if (Option.isNone(linked)) return Option.none<MessageQuoteWrite>();

  if (!send.showLinked && !readByEveryReaderOfHolder(send.place, key, linked.value)) {
    return Option.none<MessageQuoteWrite>();
  }

  const agent = yield* readVisibleAgent(send.senderUserId, key.agentId);

  if (Option.isSome(agent) && !(yield* keepsWordsOf(send, agent.value))) {
    return Option.none<MessageQuoteWrite>();
  }

  return Option.map(agent, (source) => ({
    holder: send.holder,
    linked: key,
    preview: messagePreviewOf(source, linked.value),
  }));
});

const quotesKept = Effect.fnUntraced(function* (send: QuotedSend) {
  const keys = messageLinksIn(send.text);

  if (keys.length === 0) return;
  const quotes = yield* Effect.forEach(keys, (key) => quoteOf(send, key));

  yield* keepMessageQuotes(Arr.getSomes(quotes), yield* DateTime.nowAsDate);
});

export function keepQuotesOfSend(send: QuotedSend) {
  return quotesKept(send).pipe(Effect.tapError(logStoreFailure), Effect.ignore);
}
