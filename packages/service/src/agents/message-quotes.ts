import { type Agent, readVisibleAgent } from "@repo/database/models/agent-store";
import {
  type LinkedAgentLine,
  type LinkedMessage,
  readLinkedMessage,
} from "@repo/database/models/message-previews";
import { keepMessageQuotes, type MessageQuoteWrite } from "@repo/database/models/message-quotes";
import { agentMessageWords } from "@repo/features/agent-wire";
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
import { cutText, isUuid } from "@repo/wire";
import { Array as Arr, DateTime, Effect, Option } from "effect";
import { logStoreFailure } from "../http/store-failure.js";
import { onPrivateSide } from "./answer-reach.js";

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

export function agentLinePreviewOf(agent: Agent, line: LinkedAgentLine): MessagePreview {
  const words = agentMessageWords(line.text) ?? line.text;
  const text = cutText(words, MESSAGE_PREVIEW_BOUNDS.MAX_TEXT_CHARS);

  return {
    authorKind: MANAGER_CHAT_AUTHOR.AGENT,
    ...(line.senderAgentId === null ? undefined : { authorAgentId: line.senderAgentId }),
    authorName: line.senderName ?? "",
    at: line.placedAt.getTime(),
    sourceKind: MESSAGE_PREVIEW_SOURCE.CHAT,
    sourceName: agentName(agent),
    agentName: agentName(agent),
    text,
    ...(text.length < words.length ? { cut: true } : undefined),
  };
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
  if (!onPrivateSide(source)) return true;
  const holder = yield* readVisibleAgent(send.senderUserId, send.place.agentId);

  return Option.exists(
    holder,
    ({ privateManagerId }) =>
      privateManagerId !== null && privateManagerId === source.privateManagerId,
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
