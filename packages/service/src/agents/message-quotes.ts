import { type Agent, readVisibleAgent } from "@repo/database/models/agent-store";
import { type LinkedMessage, readLinkedMessage } from "@repo/database/models/message-previews";
import { keepMessageQuotes, type MessageQuoteWrite } from "@repo/database/models/message-quotes";
import { INBOX_MESSAGE_AUTHOR } from "@repo/features/inbox-wire";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import {
  type LinkedMessageKey,
  MESSAGE_PREVIEW_BOUNDS,
  MESSAGE_PREVIEW_SOURCE,
  type MessagePreview,
  messageLinksIn,
  QUOTE_PLACE,
} from "@repo/features/message-preview-wire";
import { agentName } from "@repo/features/model-label";
import { cutText, isUuid } from "@repo/wire";
import { Array as Arr, DateTime, Effect, Option } from "effect";
import { logStoreFailure } from "../http/store-failure.js";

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

  return {
    authorKind: byMember ? MANAGER_CHAT_AUTHOR.PERSON : MANAGER_CHAT_AUTHOR.AGENT,
    ...(byMember && linked.userId !== null ? { authorUserId: linked.userId } : undefined),
    authorName: linked.authorName ?? agentName(agent),
    at: linked.createdAt.getTime(),
    sourceKind:
      linked.threadTitle === null ? MESSAGE_PREVIEW_SOURCE.CHAT : MESSAGE_PREVIEW_SOURCE.THREAD,
    sourceName: linked.threadTitle ?? agentName(agent),
    agentName: agentName(agent),
    ...(linked.itemId === null ? undefined : { itemId: linked.itemId }),
    ...(linked.taskId === null || linked.taskName === null
      ? undefined
      : { task: { id: linked.taskId, name: linked.taskName } }),
    ...(linked.addresseeId === null || linked.addresseeName === null
      ? undefined
      : { addressee: { userId: linked.addresseeId, name: linked.addresseeName } }),
    text,
    ...(text.length < linked.text.length ? { cut: true } : undefined),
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
