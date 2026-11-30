// use-chat-ask-drawing.tsx -- what a Manager's chat and its threads' pages draw of the asks its messages carry, as the classic Inbox draws them: an ask waiting on another member held under its message with whom it waits on, and on a thread's page each member's message on an ask's Inbox thread laid among the thread's own, its answer's card checked at its head.

import { PRODUCT_PICTURE_KIND } from "@repo/features/analytics";
import { inboxThreadMessages } from "@repo/features/inbox-list-model";
import type { ChatThreadAsk } from "@repo/features/manager-chat-ask";
import { PICTURE_OWNER } from "@repo/features/picture-source-wire";
import type { ChatInboxReply, MessageParts } from "@repo/ui-native";
import { type ReactNode, useCallback, useMemo } from "react";
import { messagesMedia, useOpenThreadOnWeb } from "../inbox/message-files.js";
import { useThreadsMedia } from "../inbox/use-inbox.js";
import { heldChatAsk, type RowMessageLinks, rowMessageParts } from "../screens/inbox-ask.js";
import { PicturesProvider } from "../use-pictures.js";
import { useManagerAskRows } from "./use-chat-thread-ask.js";

/** What a Manager's page hands its transcript of the asks its messages carry. */
export interface ChatAskDrawing {
  /** The Inbox threads of the asks the thread's messages carry, which its items lay among its own (`managerThreadItems`); none in the chat, which draws no answer. */
  readonly asks: readonly ChatThreadAsk<Parameters<typeof rowMessageParts>[0]>[] | undefined;
  /** What a member's message laid in from one of those threads is drawn from, by its item and its id. */
  readonly inboxReply: (reply: ChatInboxReply) => MessageParts | undefined;
  /** The ask a chat message carries while it waits on another member, held under its words, by the message's id. */
  readonly chatAsk: (messageId: string) => ReactNode;
}

/**
 * What the Manager `agentId`'s page draws of the asks its chat's messages
 * carry, read off its own Inbox items as its rows hold them
 * (`useManagerAskRows`): an ask that waits on another member held under the
 * message it stands on (`heldChatAsk`), in the chat and its threads alike;
 * and, where `thread` names the messages of the thread a page stands on,
 * each member's message on those messages' asks' Inbox threads, its files
 * read under that ask's own item and its answer's card checked at its head
 * (`rowMessageParts`), as a feed's card draws them. `managerName` names the
 * Manager's own messages on those threads.
 */
export function useChatAskDrawing({
  agentId,
  thread,
  readerId,
  managerName,
  links,
  workspaceId,
}: {
  /** The Manager, or none on a page that is no Manager's. */
  readonly agentId: string | undefined;
  readonly thread: ReadonlySet<string> | undefined;
  readonly readerId: string | undefined;
  readonly managerName: string;
  readonly links: RowMessageLinks;
  /** The Manager's workspace, which a link to one of its asks' threads names. */
  readonly workspaceId: string | undefined;
}): ChatAskDrawing {
  const rows = useManagerAskRows(agentId);

  // Each ask of the thread, with its messages as its row's tail holds them and the files they draw.
  const asked = useMemo(
    () =>
      [...rows].flatMap(([messageId, item]) => {
        if (thread === undefined || !thread.has(messageId)) return [];

        const read = inboxThreadMessages(
          { ...item, thread: item.digest.tail },
          managerName,
          readerId,
        );

        return [
          { item, thread: item.digest.tail, read, itemId: item.id, media: messagesMedia(read) },
        ];
      }),
    [rows, thread, managerName, readerId],
  );

  const filesOf = useThreadsMedia(asked);

  // Note that a video the system's player cannot read opens its ask's Inbox thread on vespin.dev in Safari, which plays it, as the thread's own page does.
  const openThreadOnWeb = useOpenThreadOnWeb(workspaceId);

  const openItem = useCallback(
    (itemId: string) => openThreadOnWeb({ taskId: undefined, itemId }),
    [openThreadOnWeb],
  );

  const replies = useMemo(
    () =>
      new Map(
        asked.flatMap(({ item, read }) =>
          rowMessageParts(item, read, links, {
            files: filesOf(item.id),
            openElsewhere: () => openItem(item.id),
            scope: (drawn) => (
              <PicturesProvider
                owner={PICTURE_OWNER.INBOX}
                ownerId={item.id}
                kind={PRODUCT_PICTURE_KIND.INBOX}
              >
                {drawn}
              </PicturesProvider>
            ),
          }).map(({ message, parts }) => [message.id, parts] as const),
        ),
      ),
    [asked, links, filesOf, openItem],
  );

  const asks = useMemo(
    () =>
      thread === undefined
        ? undefined
        : asked.map(({ item, thread: tail }) => ({ item, thread: tail })),
    [asked, thread],
  );

  const inboxReply = useCallback(
    (reply: ChatInboxReply) => replies.get(reply.messageId),
    [replies],
  );

  const chatAsk = useCallback(
    (messageId: string) => heldChatAsk(rows.get(messageId), readerId, links),
    [rows, readerId, links],
  );

  return { asks, inboxReply, chatAsk };
}
