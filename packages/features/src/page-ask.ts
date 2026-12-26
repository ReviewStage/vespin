import { type InboxRow, inboxRowOf, threadNeedsReader } from "./inbox-digest.js";
import {
  INBOX_ASK,
  type InboxItem,
  type InboxMessage,
  isOptionPage,
  knownOptionMedia,
} from "./inbox-wire.js";
import { pageOfPlace, readLink } from "./link-grammar.js";
import { chatAsksByMessage } from "./manager-chat-ask.js";
import type { ManagerThreadMessage, ManagerThreadView } from "./manager-threads-live.js";
import type { PagePlace } from "./page-wire.js";

export const PAGE_ASK_WORDS = {
  LABEL: "Ask on this page",
  OPEN: "Decide",
  CLOSE: "Hide",
  RESIZE: "Resize ask",
} as const;

const WEB_TARGET = /https?:\/\/[^\s<>()[\]"'`]+/gu;

const SENTENCE_END = /[.,;:!?]+$/u;

function ownedBy(place: PagePlace, home: PagePlace | undefined): boolean {
  if (home === undefined) return true;

  return "taskId" in home
    ? "taskId" in place && place.taskId === home.taskId
    : "agentId" in place && place.agentId === home.agentId;
}

export function textLinksPage(text: string, pageId: string, home?: PagePlace): boolean {
  return [...text.matchAll(WEB_TARGET)].some(([target]) => {
    const place = pageOfPlace(readLink(target.replace(SENTENCE_END, ""))?.place);

    return place?.pageId === pageId && ownedBy(place, home);
  });
}

function showsPage(message: InboxMessage, pageId: string): boolean {
  const { ask } = message;

  if (ask === undefined || ask.type !== INBOX_ASK.DECIDE || !("options" in ask)) return false;

  return ask.options.some((option) =>
    knownOptionMedia(option).some((media) => isOptionPage(media) && media.pageId === pageId),
  );
}

export function messageNamesPage(message: InboxMessage, pageId: string): boolean {
  return textLinksPage(message.text, pageId) || showsPage(message, pageId);
}

function rowAsksOnPage(row: InboxRow, pageId: string, readerId: string | undefined): boolean {
  return (
    threadNeedsReader(row, readerId) &&
    row.digest.openAsks.some(
      (message) => message.ask?.type !== INBOX_ASK.SETUP && messageNamesPage(message, pageId),
    )
  );
}

function chosenOrOnly<Asking>(
  asking: ReadonlyMap<string, Asking>,
  chosen: string | undefined,
): Asking | undefined {
  const named = chosen === undefined ? undefined : asking.get(chosen);

  if (named !== undefined) return named;
  const [only, ...more] = asking.values();

  return more.length === 0 ? only : undefined;
}

export function pageAskRowOf({
  rows,
  pageId,
  readerId,
  chosen,
}: {
  readonly rows: Iterable<InboxRow>;
  readonly pageId: string;
  readonly readerId: string | undefined;
  readonly chosen?: string | undefined;
}): InboxRow | undefined {
  const asking = new Map<string, InboxRow>();

  for (const row of rows) {
    if (rowAsksOnPage(row, pageId, readerId)) asking.set(row.id, row);
  }

  return chosenOrOnly(asking, chosen);
}

export function pageAskOf({
  items,
  pageId,
  readerId,
  chosen,
}: {
  readonly items: Iterable<InboxItem>;
  readonly pageId: string;
  readonly readerId: string | undefined;
  readonly chosen?: string | undefined;
}): InboxItem | undefined {
  const asking = new Map<string, InboxItem>();

  for (const item of items) {
    if (rowAsksOnPage(inboxRowOf(item), pageId, readerId)) asking.set(item.id, item);
  }

  return chosenOrOnly(asking, chosen);
}

export function threadAskOf({
  items,
  managerId,
  messageIds,
}: {
  readonly items: readonly InboxItem[];
  readonly managerId: string;
  readonly messageIds: readonly string[];
}): string | undefined {
  const byMessage = chatAsksByMessage(items, managerId);

  return messageIds
    .toReversed()
    .map((id) => byMessage.get(id))
    .find((item) => item !== undefined)?.id;
}

export function chatMessageIn(
  threads: readonly ManagerThreadView[],
  managerId: string,
  messageId: string,
): ManagerThreadMessage | undefined {
  return threads
    .filter((thread) => thread.agentId === managerId)
    .flatMap((thread) => [thread.root, ...thread.askedEarlier, ...thread.replies])
    .find((message) => message.id === messageId);
}
