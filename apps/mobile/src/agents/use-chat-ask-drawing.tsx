// use-chat-ask-drawing.tsx -- what a Manager's chat and its threads' pages draw of the asks its messages carry, as the classic Inbox draws them: an ask waiting on another member held under its message with whom it waits on, and on a thread's page each member's message on an ask's Inbox thread laid among the thread's own, its answer's card checked at its head.

import { PRODUCT_PICTURE_KIND } from "@repo/features/analytics";
import { inboxThreadOfRow } from "@repo/features/inbox-digest";
import { inboxThreadMessages } from "@repo/features/inbox-list-model";
import { type ChatThreadAsk, chatThreadAsk } from "@repo/features/manager-chat-ask";
import { PICTURE_OWNER } from "@repo/features/picture-source-wire";
import type { ChatInboxReply, MessageParts } from "@repo/ui-native";
import { type ReactNode, useCallback, useMemo } from "react";
import { useThreadsMessages } from "../inbox/inbox-rows.js";
import { messagesMedia, useOpenOptionPage, useOpenThreadOnWeb } from "../inbox/message-files.js";
import { useThreadsMedia } from "../inbox/use-inbox.js";
import { pendingThreadFile } from "../inbox/use-thread-answer.js";
import {
  heldChatAsk,
  openAskMedia,
  type RowFiles,
  type RowMessageLinks,
  rowItem,
  rowMessageParts,
} from "../screens/inbox-ask.js";
import { PicturesProvider } from "../use-pictures.js";
import { useManagerAskRows } from "./use-chat-thread-ask.js";

/** What a Manager's page hands its transcript of the asks its messages carry. */
export interface ChatAskDrawing {
  /** The Inbox threads of the asks the thread's messages carry, which its items lay among its own (`managerThreadItems`); in the chat, which draws no answer, every message's ask with its thread, read whole where the phone keeps it, whose answers each thread's summary counts and faces (`managerChatItems`). */
  readonly asks: readonly ChatThreadAsk<Parameters<typeof rowMessageParts>[0]>[];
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

  // The thread's asks, by their items, whose Inbox threads it lays among its own messages, each read whole where the phone keeps it, so an answer stays laid in however many messages came after it.
  const threadAsks = useMemo(
    () =>
      thread === undefined
        ? []
        : [...rows].flatMap(([messageId, item]) => (thread.has(messageId) ? [item] : [])),
    [rows, thread],
  );

  const kept = useThreadsMessages(useMemo(() => threadAsks.map(({ id }) => id), [threadAsks]));

  // Each ask's files the page draws: its laid-in messages' on its thread, and an ask held for another member's options' media, in the chat and the thread alike.
  const asked = useMemo(() => {
    const laid = threadAsks.map((item) => {
      const messages = inboxThreadOfRow(item.digest, kept.get(item.id));
      const read = inboxThreadMessages({ ...item, thread: messages }, managerName, readerId);

      return { item, messages, read, itemId: item.id, media: messagesMedia(read) };
    });

    const laidIds = new Set(laid.map(({ itemId }) => itemId));

    const held = [...rows.values()].flatMap((item) => {
      const options = openAskMedia(rowItem(item));

      return options.length === 0 ? [] : [{ itemId: item.id, media: options }];
    });

    return {
      laid,
      threads: [
        ...laid.map(({ itemId, media }) => ({
          itemId,
          media: [...media, ...(held.find((each) => each.itemId === itemId)?.media ?? [])],
        })),
        ...held.filter(({ itemId }) => !laidIds.has(itemId)),
      ],
    };
  }, [threadAsks, kept, rows, managerName, readerId]);

  // Note that a reply's files sent from the phone are drawn from their own bytes until the read carries it, as its thread draws them.
  const pending = useCallback(
    (itemId: string, attachmentId: string) =>
      pendingThreadFile(
        itemId,
        attachmentId,
        asked.laid.find((each) => each.itemId === itemId)?.messages,
      ),
    [asked],
  );

  const filesOf = useThreadsMedia(asked.threads, pending);

  // Note that a video the system's player cannot read opens its ask's Inbox thread on vespin.dev in Safari, which plays it, as the thread's own page does.
  const openThreadOnWeb = useOpenThreadOnWeb(workspaceId);
  const openPage = useOpenOptionPage(workspaceId, links.openLink);

  const rowFiles = useCallback(
    (itemId: string): RowFiles => ({
      files: filesOf(itemId),
      openElsewhere: () => openThreadOnWeb({ taskId: undefined, itemId }),
      scope: (drawn) => (
        <PicturesProvider
          owner={PICTURE_OWNER.INBOX}
          ownerId={itemId}
          kind={PRODUCT_PICTURE_KIND.INBOX}
        >
          {drawn}
        </PicturesProvider>
      ),
    }),
    [filesOf, openThreadOnWeb],
  );

  const replies = useMemo(
    () =>
      new Map(
        asked.laid.flatMap(({ item, read, messages }) =>
          rowMessageParts(item, read, links, rowFiles(item.id), messages).map(
            ({ message, parts }) => [message.id, parts] as const,
          ),
        ),
      ),
    [asked, links, rowFiles],
  );

  // Note that the chat's thread summaries count and face the answers its asks were given, each ask's Inbox thread read whole where the phone keeps it, else as much as its row carries, as the thread's page reads them.
  const chatKept = useThreadsMessages(
    useMemo(
      () => (thread === undefined ? [...rows.values()].map(({ id }) => id) : []),
      [rows, thread],
    ),
  );

  const asks = useMemo(
    () =>
      thread === undefined
        ? [...rows.values()].map((item) =>
            chatThreadAsk(item, inboxThreadOfRow(item.digest, chatKept.get(item.id))),
          )
        : asked.laid.map(({ item, messages }) => chatThreadAsk(item, messages)),
    [asked, thread, rows, chatKept],
  );

  const inboxReply = useCallback(
    (reply: ChatInboxReply) => replies.get(reply.messageId),
    [replies],
  );

  const chatAsk = useCallback(
    (messageId: string) =>
      heldChatAsk(rows.get(messageId), readerId, links, (itemId) => ({
        files: rowFiles(itemId),
        openPage,
      })),
    [rows, readerId, links, rowFiles, openPage],
  );

  return { asks, inboxReply, chatAsk };
}
