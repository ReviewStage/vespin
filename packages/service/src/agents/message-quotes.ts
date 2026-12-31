import { memberDb } from "@repo/database/core/scoped-db";
import { type Agent, readVisibleAgent } from "@repo/database/models/agent-store";
import {
  type LinkedAgentLine,
  type LinkedMessage,
  readLinkedAgentLine,
  readLinkedMessage,
} from "@repo/database/models/message-previews";
import { keepMessageQuotes, type MessageQuoteWrite } from "@repo/database/models/message-quotes";
import { readMessageById } from "@repo/database/models/message-reads";
import { coderOpenToWorkspace } from "@repo/database/models/workspace-store";
import { inboxItem } from "@repo/database/schemas/inbox";
import {
  AGENT_KIND,
  type AgentTranscriptMessage,
  agentMessageWords,
} from "@repo/features/agent-wire";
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
import { transcriptLinePreview } from "@repo/features/transcript-line-preview";
import { shownLineWords } from "@repo/features/transcript-lines";
import { isChiefOfStaff } from "@repo/features/workspace-managers-model";
import { cutText, isUuid, type Viewer } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Array as Arr, DateTime, Effect, Option } from "effect";
import { logStoreFailure } from "../http/store-failure.js";
import { type AgentViewer, agentViewer, answerableAgents, viewerDb } from "./answer-reach.js";
import { CODER_TOOL_SET } from "./coder-host/tool-set.js";
import { transcriptMessagesOf } from "./coder-host/transcript.js";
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

export const DELETED_AGENT_ID = "00000000-0000-0000-0000-000000000000";

export function agentLinePreviewOf(agent: Agent, line: LinkedAgentLine): MessagePreview {
  const words = agentLineWords(line);
  const text = cutText(words, MESSAGE_PREVIEW_BOUNDS.MAX_TEXT_CHARS);

  return {
    authorKind: MANAGER_CHAT_AUTHOR.AGENT,
    authorAgentId: line.senderAgentId ?? DELETED_AGENT_ID,
    authorName: line.senderName ?? "",
    at: line.placedAt.getTime(),
    sourceKind: MESSAGE_PREVIEW_SOURCE.CHAT,
    sourceName: agentName(agent),
    agentName: agentName(agent),
    text,
    ...(text.length < words.length ? { cut: true } : undefined),
  };
}

interface TranscriptLineRead {
  readonly preview: MessagePreview;
  readonly words: string;
}

const readCoderLine = Effect.fnUntraced(function* (source: Agent, messageId: string) {
  if (source.kind === AGENT_KIND.MANAGER || !isUuid(messageId))
    return Option.none<TranscriptLineRead>();

  const target = { userId: source.userId, conversationId: source.conversationId };

  const read = yield* readMessageById(
    target.userId,
    target.conversationId,
    CODER_TOOL_SET,
    messageId,
  );

  const [record] = read.ok ? read.value : [];

  if (record === undefined) return Option.none<TranscriptLineRead>();

  // SAFETY: every part and metadata is the JSON its row stored, which the SDK's part types only name more narrowly.
  const [line] = (yield* transcriptMessagesOf(target, [
    record,
  ])) as readonly AgentTranscriptMessage[];

  if (line === undefined) return Option.none<TranscriptLineRead>();

  return Option.map(
    Option.fromUndefinedOr(
      transcriptLinePreview(
        agentName(source),
        line,
        (record.finishedAt ?? record.placedAt).getTime(),
      ),
    ),
    (preview): TranscriptLineRead => ({ preview, words: shownLineWords(line) }),
  );
});

export const readTranscriptLine = Effect.fnUntraced(function* (
  userId: string,
  source: Agent,
  messageId: string,
) {
  const line = yield* readLinkedAgentLine(userId, { agentId: source.id, messageId });

  return Option.isSome(line)
    ? Option.some<TranscriptLineRead>({
        preview: agentLinePreviewOf(source, line.value),
        words: agentLineWords(line.value),
      })
    : yield* readCoderLine(source, messageId);
});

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
      yield* readTranscriptLine(userId, source, messageId),
      (line): MessageRead => ({ key, source, inChat: true, ...line }),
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

const forwardKeepsCopy = Effect.fnUntraced(function* (
  sender: Viewer,
  { source, inChat }: MessageRead,
  holder: Pick<Agent, "id" | "organizationId">,
) {
  if (!inChat) return false;

  if (source.id === holder.id) return true;

  if (source.kind !== AGENT_KIND.MANAGER) {
    return yield* coderOpenToWorkspace(yield* viewerDb(sender), {
      id: source.id,
      organizationId: holder.organizationId,
    });
  }

  return source.privateManagerId === null && !isChiefOfStaff(source);
});

const forwardedKept = Effect.fnUntraced(function* (
  sender: Viewer,
  holder: Pick<Agent, "id" | "organizationId">,
  messageId: string,
  forwarded: readonly MessageRead[],
) {
  const kept = yield* Effect.filter(forwarded, (message) =>
    forwardKeepsCopy(sender, message, holder),
  );

  yield* keepMessageQuotes(
    kept.map(({ key, preview }) => ({
      holder: { agentId: holder.id, messageId },
      linked: key,
      preview,
    })),
    yield* DateTime.nowAsDate,
  );
});

export function keepForwardedCopies(
  sender: Viewer,
  holder: Pick<Agent, "id" | "organizationId">,
  messageId: string,
  forwarded: readonly MessageRead[],
) {
  return forwardedKept(sender, holder, messageId, forwarded).pipe(
    Effect.tapError(logStoreFailure),
    Effect.ignore,
  );
}

const linkedKept = Effect.fnUntraced(function* (
  holder: Agent,
  messageId: string,
  text: string,
  forwarded: readonly MessageRead[],
) {
  const viewer = agentViewer(holder);
  const reader = { userId: holder.userId, workspaceId: holder.organizationId, viewer };

  const keys = messageLinksIn(text).filter(
    (linked) =>
      !forwarded.some(
        ({ key }) => key.agentId === linked.agentId && key.messageId === linked.messageId,
      ),
  );

  const read = yield* Effect.forEach(keys, (key) => readMessageAs(reader, key));

  yield* forwardedKept(viewer, holder, messageId, Arr.getSomes(read));
});

export function keepLinkedCopies(
  holder: Agent,
  messageId: string,
  text: string,
  forwarded: readonly MessageRead[],
) {
  return linkedKept(holder, messageId, text, forwarded).pipe(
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

function keepsWordsOf(holder: Option.Option<Agent>, source: Agent): boolean {
  return (
    source.privateManagerId === null ||
    Option.exists(holder, ({ privateManagerId }) => privateManagerId === source.privateManagerId)
  );
}

const coderQuoteOf = Effect.fnUntraced(function* (
  send: QuotedSend,
  holder: Option.Option<Agent>,
  source: Agent,
  key: LinkedMessageKey,
) {
  if (!send.showLinked || Option.isNone(holder)) return Option.none<MessageQuoteWrite>();

  const open = yield* coderOpenToWorkspace(yield* memberDb(send.senderUserId), {
    id: source.id,
    organizationId: holder.value.organizationId,
  });

  if (!open) return Option.none<MessageQuoteWrite>();

  return Option.map(
    yield* readTranscriptLine(send.senderUserId, source, key.messageId),
    ({ preview }): MessageQuoteWrite => ({ holder: send.holder, linked: key, preview }),
  );
});

const quoteOf = Effect.fnUntraced(function* (
  send: QuotedSend,
  holder: Option.Option<Agent>,
  key: LinkedMessageKey,
) {
  if (!isUuid(key.agentId)) return Option.none<MessageQuoteWrite>();
  const found = yield* readVisibleAgent(send.senderUserId, key.agentId);

  if (Option.isNone(found)) return Option.none<MessageQuoteWrite>();
  const source = found.value;

  const linked = yield* readLinkedMessage(send.senderUserId, {
    agentId: key.agentId,
    messageId: key.messageId,
    rowId: isUuid(key.messageId) ? key.messageId : null,
  });

  if (Option.isNone(linked)) return yield* coderQuoteOf(send, holder, source, key);

  const copyAllowed = send.showLinked && !isChiefOfStaff(source);

  if (!copyAllowed && !readByEveryReaderOfHolder(send.place, key, linked.value)) {
    return Option.none<MessageQuoteWrite>();
  }

  return keepsWordsOf(holder, source)
    ? Option.some<MessageQuoteWrite>({
        holder: send.holder,
        linked: key,
        preview: messagePreviewOf(source, linked.value),
      })
    : Option.none<MessageQuoteWrite>();
});

const quotesKept = Effect.fnUntraced(function* (send: QuotedSend) {
  const keys = messageLinksIn(send.text);

  if (keys.length === 0) return;
  const holder = yield* readVisibleAgent(send.senderUserId, send.place.agentId);
  const quotes = yield* Effect.forEach(keys, (key) => quoteOf(send, holder, key));

  yield* keepMessageQuotes(Arr.getSomes(quotes), yield* DateTime.nowAsDate);
});

export function keepQuotesOfSend(send: QuotedSend) {
  return quotesKept(send).pipe(Effect.tapError(logStoreFailure), Effect.ignore);
}
