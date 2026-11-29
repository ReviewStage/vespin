// use-chat-thread-ask.ts -- the Manager's ask standing in one of its chat's threads that waits on the reader, read as its Inbox thread, which the thread's box answers.

import { EVERYONES, INBOX_SHOW } from "@repo/features/inbox-list-model";
import { INBOX_STATUS } from "@repo/features/inbox-wire";
import { CHAT_ASK, chatAskMessage, chatAskOf } from "@repo/features/manager-chat-ask";
import { type InboxThreadHeld, useInboxListing, useInboxThread } from "../inbox/use-inbox.js";

/**
 * The open ask of the Manager `agentId` that stands on one of `messages`,
 * the thread's root and replies by id, and waits on the reader, as its Inbox
 * thread, by the rule the panel's chat reads it by (`chatAsksByMessage`,
 * `chatAskOf`): an item of the Manager's own whose key is a chat message's
 * id. None where no such ask stands open, or it waits on another member.
 * Note that the Manager's open threads are read as its own Inbox reads them,
 * addressed to anyone, so an ask is found before the reader is named its
 * holder, and the one found is then read whole for its ask.
 */
export function useChatThreadAsk(
  agentId: string,
  messages: ReadonlySet<string>,
): { readonly listed: InboxThreadHeld; readonly readerId: string | undefined } | undefined {
  const listing = useInboxListing({
    show: INBOX_SHOW.OPEN,
    search: "",
    whose: EVERYONES,
    agent: agentId,
  });

  const row = listing.listed.find(({ item }) => {
    const message = item.agentId === agentId ? chatAskMessage(item) : undefined;

    return item.status === INBOX_STATUS.OPEN && message !== undefined && messages.has(message);
  });

  const { listed, readerId } = useInboxThread(row?.item.id);

  if (row === undefined || listed === undefined) return undefined;

  return chatAskOf(listed.item, readerId)?.kind === CHAT_ASK.READER
    ? { listed, readerId }
    : undefined;
}
