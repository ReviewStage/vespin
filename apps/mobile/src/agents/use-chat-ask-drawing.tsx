// use-chat-ask-drawing.tsx -- what an agent's page, a Manager's chat and its threads' pages draw of the asks its messages and calls carry: an open ask waiting on the reader as its own card answered in place, under the chat's message or in the place of the call that posted it; an ask waiting on another member held under its message with whom it waits on; and on a thread's page each member's message on an ask's Inbox thread laid among the thread's own, its answer's card checked at its head.

import { PRODUCT_PICTURE_KIND } from "@repo/features/analytics";
import { inboxThreadOfRow } from "@repo/features/inbox-digest";
import { inboxThreadMessages } from "@repo/features/inbox-list-model";
import { iosAppRouteOf } from "@repo/features/ios-app-links";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import {
  CHAT_ASK,
  type ChatThreadAsk,
  chatAskOf,
  chatThreadAsk,
} from "@repo/features/manager-chat-ask";
import { PICTURE_OWNER } from "@repo/features/picture-source-wire";
import type { ChatInboxReply, MessageParts } from "@repo/ui-native";
import { useRouter } from "expo-router";
import { type ReactNode, useCallback, useMemo } from "react";
import { useThreadsMessages } from "../inbox/inbox-rows.js";
import { messagesMedia, useOpenOptionPage, useOpenThreadOnWeb } from "../inbox/message-files.js";
import { useInboxThread, useThreadsMedia } from "../inbox/use-inbox.js";
import { pendingThreadFile } from "../inbox/use-thread-answer.js";
import {
  heldChatAsk,
  InPlaceAsk,
  type OptionMediaDoors,
  openAskMedia,
  type RowFiles,
  type RowMessageLinks,
  rowItem,
  rowMessageParts,
} from "../screens/inbox-ask.js";
import { useOnOwnTab } from "../tab-route.js";
import { PicturesProvider } from "../use-pictures.js";
import { useAskingRows, useManagerAskRows } from "./use-chat-thread-ask.js";

/**
 * The open ask of the thread `itemId` that waits on the reader, as its own
 * card answered in place (`InPlaceAsk`), set in its place by `frame`, read
 * whole as the thread's page reads it, its options' media read under the
 * thread's own item (`files`); `fallback` while the thread or its messages
 * are still read, since an answer would go nowhere until they load, or once
 * its ask no longer waits on the reader.
 */
function InPlaceThreadAsk({
  itemId,
  files,
  doors,
  fallback,
  frame,
}: {
  readonly itemId: string;
  readonly files: RowFiles;
  readonly doors: Omit<OptionMediaDoors, "source" | "retry" | "openVideoElsewhere">;
  readonly fallback: ReactNode;
  readonly frame: (card: ReactNode) => ReactNode;
}) {
  const { listed, readerId } = useInboxThread(itemId);
  const router = useRouter();
  const onOwnTab = useOnOwnTab();

  if (
    listed === undefined ||
    listed.reading === true ||
    chatAskOf(listed.item, readerId)?.kind !== CHAT_ASK.READER
  )
    return fallback;

  const card = (
    <InPlaceAsk
      listed={listed}
      readerId={readerId}
      doors={{
        ...doors,
        source: files.files.sourceOf,
        retry: files.files.retry,
        openVideoElsewhere: files.openElsewhere,
      }}
      onOpenThread={() =>
        router.push(onOwnTab(iosAppRouteOf({ kind: LINK_DESTINATION.INBOX_ITEM, itemId })))
      }
    />
  );

  return frame(files.scope === undefined ? card : files.scope(card));
}

/** A card set as it stands, where what holds it already frames it, as a chat message's ask slot does. */
const AS_IT_STANDS = (card: ReactNode) => card;

/** What an agent's page hands its transcript of the asks its messages and calls carry. */
export interface ChatAskDrawing {
  /** The Inbox threads of the asks the thread's messages carry, which its items lay among its own (`managerThreadItems`); in the chat, which draws no answer, every message's ask with its thread, read whole where the phone keeps it, whose answers each thread's summary counts and faces (`managerChatItems`). */
  readonly asks: readonly ChatThreadAsk<Parameters<typeof rowMessageParts>[0]>[];
  /** What a member's message laid in from one of those threads is drawn from, by its item and its id. */
  readonly inboxReply: (reply: ChatInboxReply) => MessageParts | undefined;
  /** The ask a chat message carries, under its words, by the message's id: answered in place while it waits on the reader in the chat, and held while it waits on another member. */
  readonly chatAsk: (messageId: string) => ReactNode;
  /** What stands in the place of the call that posted the open ask of the Inbox thread `threadId`: its card answered in place, set by `frame`, while it waits on the reader, and the call's `row` otherwise. */
  readonly threadAsk: (
    threadId: string,
    row: ReactNode,
    frame: (card: ReactNode) => ReactNode,
  ) => ReactNode;
  /** The agent's Inbox threads whose open ask waits on the reader, by id, whose posting call's fold stands open so the card stays drawn (`askingThreads`). */
  readonly askingThreads: ReadonlySet<string>;
}

/**
 * What the agent `agentId`'s page draws of the asks its chat's messages and
 * its calls carry, read off its own Inbox items as its rows hold them
 * (`useManagerAskRows`, `useAskingRows`): an ask that waits on the reader as
 * its own card answered in place (`InPlaceAsk`), under the chat message it
 * stands on and in the place of the call that posted it, but on a thread's
 * page, whose box holds it; an ask that waits on another member held under
 * the message it stands on (`heldChatAsk`), in the chat and its threads
 * alike; and, where `thread` names the messages of the thread a page stands on,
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
  /** The agent whose page it is, a Manager's chat or thread included. */
  readonly agentId: string | undefined;
  readonly thread: ReadonlySet<string> | undefined;
  readonly readerId: string | undefined;
  readonly managerName: string;
  readonly links: RowMessageLinks;
  /** The Manager's workspace, which a link to one of its asks' threads names. */
  readonly workspaceId: string | undefined;
}): ChatAskDrawing {
  const rows = useManagerAskRows(agentId);
  const asking = useAskingRows(agentId, readerId);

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

    // Note that an ask the reader answers in place, in the chat or in a call's place, draws its options' media on its card too, read under its own item.
    const carded = new Map([...rows.values(), ...asking.values()].map((item) => [item.id, item]));

    const held = [...carded.values()].flatMap((item) => {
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
  }, [threadAsks, kept, rows, asking, managerName, readerId]);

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

  const inPlace = useCallback(
    (itemId: string, fallback: ReactNode, frame: (card: ReactNode) => ReactNode) => (
      <InPlaceThreadAsk
        itemId={itemId}
        files={rowFiles(itemId)}
        doors={{ openPage, openLink: links.openLink, repository: links.repository }}
        fallback={fallback}
        frame={frame}
      />
    ),
    [rowFiles, openPage, links],
  );

  // Note that the chat answers an ask that waits on the reader in place under its message, while a thread's page leaves it to its box.
  const chatAsk = useCallback(
    (messageId: string) => {
      const row = rows.get(messageId);

      if (
        thread === undefined &&
        row !== undefined &&
        chatAskOf(rowItem(row), readerId)?.kind === CHAT_ASK.READER
      )
        return inPlace(row.id, null, AS_IT_STANDS);

      return heldChatAsk(row, readerId, links, (itemId) => ({
        files: rowFiles(itemId),
        openPage,
      }));
    },
    [rows, thread, readerId, links, rowFiles, openPage, inPlace],
  );

  const threadAsk = useCallback(
    (threadId: string, row: ReactNode, frame: (card: ReactNode) => ReactNode) =>
      asking.has(threadId) ? inPlace(threadId, row, frame) : row,
    [asking, inPlace],
  );

  const askingThreads = useMemo(() => new Set(asking.keys()), [asking]);

  return { asks, inboxReply, chatAsk, threadAsk, askingThreads };
}
