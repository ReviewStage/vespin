import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import { inboxRowOf, threadNeedsReader } from "@repo/features/inbox-digest";
import {
  INBOX_ASK,
  INBOX_OPTION_MEDIA,
  type InboxItem,
  type InboxMessage,
  knownOptionMedia,
} from "@repo/features/inbox-wire";
import { LINK_DESTINATION, readLink } from "@repo/features/link-grammar";
import { chatAsksByMessage } from "@repo/features/manager-chat-ask";
import type { ManagerThreadMessage, ManagerThreadView } from "@repo/features/manager-threads-live";
import type { AppInboxItems } from "@repo/host/app-state";

const WEB_TARGET = /https?:\/\/[^\s<>()[\]"'`]+/gu;

const SENTENCE_END = /[.,;:!?]+$/u;

function linksPage(text: string, pageId: string): boolean {
  return [...text.matchAll(WEB_TARGET)].some(([target]) => {
    const place = readLink(target.replace(SENTENCE_END, ""))?.place;

    return place?.kind === LINK_DESTINATION.PAGE && place.pageId === pageId;
  });
}

function showsPage(message: InboxMessage, pageId: string): boolean {
  const { ask } = message;

  if (ask === undefined || ask.type !== INBOX_ASK.DECIDE || !("options" in ask)) return false;

  return ask.options.some((option) =>
    knownOptionMedia(option).some(
      (media) => media.type === INBOX_OPTION_MEDIA.PAGE && media.pageId === pageId,
    ),
  );
}

export function messageNamesPage(message: InboxMessage, pageId: string): boolean {
  return linksPage(message.text, pageId) || showsPage(message, pageId);
}

function asksOnPage(item: InboxItem, pageId: string, readerId: string | undefined): boolean {
  const row = inboxRowOf(item);

  return (
    threadNeedsReader(row, readerId) &&
    row.digest.openAsks.some(
      (message) => message.ask?.type !== INBOX_ASK.SETUP && messageNamesPage(message, pageId),
    )
  );
}

export function pageAskOf({
  items,
  pageId,
  readerId,
  chosen,
}: {
  items: Iterable<InboxItem>;
  pageId: string;
  readerId: string | undefined;
  chosen?: string | undefined;
}): InboxItem | undefined {
  const asking = new Map<string, InboxItem>();

  for (const item of items) {
    if (asksOnPage(item, pageId, readerId)) asking.set(item.id, item);
  }

  const named = chosen === undefined ? undefined : asking.get(chosen);

  if (named !== undefined) return named;
  const [only, ...more] = asking.values();

  return more.length === 0 ? only : undefined;
}

export interface PlacedPageAsk {
  readonly item: InboxItem;
  readonly taskId: string | undefined;
}

export function placedPageAskOf({
  held,
  pageId,
  readerId,
  chosen,
}: {
  held: AppInboxItems;
  pageId: string;
  readerId: string | undefined;
  chosen?: string | undefined;
}): PlacedPageAsk | undefined {
  const tasks = new Map<string, string>();

  for (const [taskId, items] of Object.entries(held[INBOX_SCOPE_KIND.TASK])) {
    for (const each of items) tasks.set(each.id, taskId);
  }

  const item = pageAskOf({ items: heldItems(held), pageId, readerId, chosen });

  return item === undefined ? undefined : { item, taskId: tasks.get(item.id) };
}

export function heldItems(held: AppInboxItems): readonly InboxItem[] {
  return [
    ...Object.values(held[INBOX_SCOPE_KIND.TASK]).flat(),
    ...Object.values(held.agents ?? {}).flat(),
  ];
}

export function threadAskOf({
  items,
  managerId,
  messageIds,
}: {
  items: readonly InboxItem[];
  managerId: string;
  messageIds: readonly string[];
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
