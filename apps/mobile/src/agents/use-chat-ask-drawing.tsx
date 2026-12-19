import { PRODUCT_PICTURE_KIND } from "@repo/features/analytics";
import { inboxRowThread } from "@repo/features/inbox-digest";
import { waitingOnWords } from "@repo/features/inbox-feed-model";
import { inboxThreadMessages } from "@repo/features/inbox-list-model";
import type { InboxItem } from "@repo/features/inbox-wire";
import { iosAppRouteOf } from "@repo/features/ios-app-links";
import { CHAT_ASK_FOCUS } from "@repo/features/ios-chat-ask-route";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import {
  CHAT_ASK,
  CHAT_ASK_SURFACE,
  type ChatThreadAsk,
  chatAskOf,
  chatThreadAsk,
  mergedChatThreadAsks,
} from "@repo/features/manager-chat-ask";
import { PICTURE_OWNER } from "@repo/features/picture-source-wire";
import { setupItemAsked } from "@repo/features/setup-card-model";
import { INBOX_FEED, selectInboxFeed } from "@repo/host/app-state-reads";
import type { ChatAskMedia, ChatInboxReply, MessageParts, OptionMediaDoors } from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useThreadsMessagesRead } from "../inbox/inbox-rows.js";
import { messagesMedia, useOpenOptionPage, useOpenThreadOnWeb } from "../inbox/message-files.js";
import { SetupItemCard } from "../inbox/setup-cards.js";
import { useChatAskRoute } from "../inbox/use-held-route.js";
import { type InboxThreadHeld, useThreadsMedia } from "../inbox/use-inbox.js";
import { pendingThreadFile, useSendsDrawn } from "../inbox/use-thread-answer.js";
import {
  askCardMedia,
  heldChatAsk,
  InPlaceAsk,
  openAskMedia,
  type RowFiles,
  type RowMessageLinks,
  rowItem,
  rowMessageParts,
  ThreadAskInChat,
} from "../screens/inbox-ask.js";
import { useOnOwnTab } from "../tab-route.js";
import { PicturesProvider } from "../use-pictures.js";
import { useManagerAsksRead } from "./use-chat-thread-ask.js";

function InPlaceThreadAsk({
  listed,
  readerId,
  files,
  doors,
  fallback,
  frame,
  composed = false,
}: {
  readonly listed: InboxThreadHeld | undefined;
  readonly readerId: string | undefined;
  readonly files: RowFiles;
  readonly doors: Omit<OptionMediaDoors, "source" | "retry" | "openVideoElsewhere">;
  readonly fallback: ReactNode;
  readonly frame: (card: ReactNode) => ReactNode;
  readonly composed?: boolean | undefined;
}) {
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const chatAskRoute = useChatAskRoute();

  if (listed === undefined || chatAskOf(listed.item, readerId)?.kind !== CHAT_ASK.READER)
    return fallback;

  const itemId = listed.item.id;

  const askDoors: OptionMediaDoors = {
    ...doors,
    source: files.files.sourceOf,
    retry: files.files.retry,
    openVideoElsewhere: files.openElsewhere,
  };

  const card = composed ? (
    <ThreadAskInChat listed={listed} readerId={readerId} doors={askDoors} />
  ) : (
    <InPlaceAsk
      listed={listed}
      readerId={readerId}
      doors={askDoors}
      onOpenThread={() =>
        router.push(
          onOwnTab(
            chatAskRoute(itemId, CHAT_ASK_FOCUS.MESSAGE, listed.item) ??
              iosAppRouteOf({ kind: LINK_DESTINATION.INBOX_ITEM, itemId }),
          ),
        )
      }
    />
  );

  return frame(files.scope === undefined ? card : files.scope(card));
}

const AS_IT_STANDS = (card: ReactNode) => card;

const ASKS_READ_WAIT_MS = 1_000;

export interface ChatAskDrawing {
  readonly asks: readonly ChatThreadAsk<Parameters<typeof rowMessageParts>[0]>[];
  readonly inboxReply: (reply: ChatInboxReply) => MessageParts | undefined;
  readonly chatAsk: (messageId: string, composed?: boolean) => ReactNode;
  readonly chatAskMedia: (itemId: string) => ChatAskMedia;
  readonly chatAskWaiting: (messageId: string) => string | undefined;
  readonly threadAsk: (
    threadId: string,
    row: ReactNode,
    frame: (card: ReactNode) => ReactNode,
  ) => ReactNode;
  readonly askingThreads: ReadonlySet<string>;
  readonly read: boolean;
}

export function useChatAskDrawing({
  agentId,
  thread,
  threadAsks: threadItems,
  readerId,
  managerName,
  links,
  workspaceId,
}: {
  readonly agentId: string | undefined;
  readonly thread: ReadonlySet<string> | undefined;
  readonly threadAsks?: readonly InboxItem[] | undefined;
  readonly readerId: string | undefined;
  readonly managerName: string;
  readonly links: RowMessageLinks;
  readonly workspaceId: string | undefined;
}): ChatAskDrawing {
  const { rows, asking, holderOf, read: rowsRead } = useManagerAsksRead(agentId, readerId);

  const threadRows = useMemo(
    () =>
      thread === undefined
        ? undefined
        : new Map([...rows].filter(([messageId]) => thread.has(messageId))),
    [rows, thread],
  );

  const keptRead = useThreadsMessagesRead(
    useMemo(
      () =>
        threadRows === undefined
          ? []
          : [...new Set([...threadRows.values(), ...asking.values()].map(({ id }) => id))],
      [threadRows, asking],
    ),
  );

  const chatKeptRead = useThreadsMessagesRead(
    useMemo(
      () =>
        thread === undefined
          ? [...new Set([...rows.values(), ...asking.values()].map(({ id }) => id))]
          : [],
      [rows, asking, thread],
    ),
  );

  const kept = keptRead.byThread;
  const chatKept = chatKeptRead.byThread;
  const [stood, stand] = useState(false);

  const { data: feed } = useQuery({ ...appStateQuery, select: selectInboxFeed });
  const keptHeld = (thread === undefined ? chatKeptRead : keptRead).read;

  const [lapsed, lapse] = useState(false);

  useEffect(() => {
    if (stood) return;
    const timer = setTimeout(() => lapse(true), ASKS_READ_WAIT_MS);

    return () => clearTimeout(timer);
  }, [stood]);

  if (!stood && ((rowsRead && keptHeld) || feed === INBOX_FEED.FAILED || lapsed)) stand(true);

  const keptOf = useCallback(
    (itemId: string) => (thread === undefined ? chatKept : kept).get(itemId),
    [thread, chatKept, kept],
  );

  const mergedThreadAsks = useMemo(
    () =>
      threadRows === undefined || agentId === undefined
        ? []
        : mergedChatThreadAsks(threadRows, threadItems, agentId, keptOf),
    [threadRows, threadItems, agentId, keptOf],
  );

  const mergedByMessage = useMemo(
    () =>
      mergedThreadAsks.length === 0
        ? rows
        : new Map([
            ...rows,
            ...mergedThreadAsks.map(({ messageId, row }) => [messageId, row] as const),
          ]),
    [rows, mergedThreadAsks],
  );

  const mergedMessagesById = useMemo(
    () => new Map(mergedThreadAsks.map(({ row, messages }) => [row.id, messages] as const)),
    [mergedThreadAsks],
  );

  const messagesOf = useCallback(
    (itemId: string) => mergedMessagesById.get(itemId) ?? keptOf(itemId),
    [mergedMessagesById, keptOf],
  );

  const carded = useMemo(
    () => new Map([...mergedByMessage.values(), ...asking.values()].map((item) => [item.id, item])),
    [mergedByMessage, asking],
  );

  const cardGroups = useMemo(
    () =>
      [...carded.values()].flatMap((row) => {
        const holder = holderOf(row.id);

        return holder === undefined ? [] : [{ holder, items: [rowItem(row, messagesOf(row.id))] }];
      }),
    [carded, holderOf, messagesOf],
  );

  const cardThreads = useSendsDrawn(cardGroups);

  const listedOf = useMemo(() => {
    const byItem = new Map<string, InboxThreadHeld>();

    for (const { holder, items } of cardThreads) {
      for (const item of items) {
        byItem.set(
          item.id,
          messagesOf(item.id) === undefined ? { holder, item, reading: true } : { holder, item },
        );
      }
    }

    return (itemId: string) => byItem.get(itemId);
  }, [cardThreads, messagesOf]);

  const asked = useMemo(() => {
    const laid = mergedThreadAsks.map(({ row: item, messages }) => {
      const read = inboxThreadMessages({ ...item, thread: messages }, managerName, readerId);

      return { item, messages, read, itemId: item.id, media: messagesMedia(read) };
    });

    const laidIds = new Set(laid.map(({ itemId }) => itemId));

    const drawn = new Set(
      (thread === undefined ? [...rows.values()] : mergedThreadAsks.map(({ row }) => row)).map(
        ({ id }) => id,
      ),
    );

    const held = [...carded.values()].flatMap((item) => {
      const options = drawn.has(item.id)
        ? askCardMedia(rowItem(item, messagesOf(item.id)))
        : openAskMedia(rowItem(item));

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
  }, [thread, mergedThreadAsks, carded, messagesOf, rows, managerName, readerId]);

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

  const openThreadOnWeb = useOpenThreadOnWeb(workspaceId);
  const openPage = useOpenOptionPage(workspaceId, links.openLink);

  const rowFiles = useCallback(
    (itemId: string): RowFiles => ({
      files: filesOf(itemId),
      openElsewhere: () => openThreadOnWeb({ taskId: undefined, itemId }),
      openPage,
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
    [filesOf, openThreadOnWeb, openPage],
  );

  const chatAskMedia = useCallback(
    (itemId: string): ChatAskMedia => {
      const files = rowFiles(itemId);

      return {
        doors: {
          source: files.files.sourceOf,
          retry: files.files.retry,
          openPage,
          openLink: links.openLink,
          openVideoElsewhere: files.openElsewhere,
          repository: links.repository,
        },
        scope: files.scope,
      };
    },
    [rowFiles, openPage, links],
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

  const asks = useMemo(
    () =>
      thread === undefined
        ? [...rows.values()].map((item) =>
            chatThreadAsk(item, inboxRowThread(item.digest, chatKept.get(item.id))),
          )
        : asked.laid.map(({ item, messages }) => chatThreadAsk(item, messages)),
    [asked, thread, rows, chatKept],
  );

  const inboxReply = useCallback(
    (reply: ChatInboxReply) => replies.get(reply.messageId),
    [replies],
  );

  const inPlace = useCallback(
    (
      itemId: string,
      fallback: ReactNode,
      frame: (card: ReactNode) => ReactNode,
      composed?: boolean,
    ) => (
      <InPlaceThreadAsk
        listed={listedOf(itemId)}
        readerId={readerId}
        files={rowFiles(itemId)}
        doors={{ openPage, openLink: links.openLink, repository: links.repository }}
        fallback={fallback}
        frame={frame}
        composed={composed}
      />
    ),
    [listedOf, readerId, rowFiles, openPage, links],
  );

  const chatAsk = useCallback(
    (messageId: string, composed = false) => {
      const row = mergedByMessage.get(messageId);
      const answerable = thread === undefined || composed;
      const item = row === undefined ? undefined : rowItem(row, messagesOf(row.id));

      if (item !== undefined && setupItemAsked(item) !== undefined)
        return <SetupItemCard itemId={item.id} item={item} />;

      if (
        answerable &&
        row !== undefined &&
        chatAskOf(rowItem(row), readerId)?.kind === CHAT_ASK.READER
      )
        return inPlace(row.id, null, AS_IT_STANDS, composed);

      return heldChatAsk(
        row,
        row === undefined ? undefined : messagesOf(row.id),
        readerId,
        links,
        (itemId) => ({
          files: rowFiles(itemId),
          openPage,
        }),
        thread === undefined ? CHAT_ASK_SURFACE.CHAT : CHAT_ASK_SURFACE.THREAD,
      );
    },
    [mergedByMessage, thread, messagesOf, readerId, links, rowFiles, openPage, inPlace],
  );

  const chatAskWaiting = useCallback(
    (messageId: string) => {
      const row = rows.get(messageId);
      const ask = row === undefined ? undefined : chatAskOf(rowItem(row), readerId);

      return ask?.kind === CHAT_ASK.OTHER ? waitingOnWords(ask.waitsOn.name) : undefined;
    },
    [rows, readerId],
  );

  const threadAsk = useCallback(
    (threadId: string, row: ReactNode, frame: (card: ReactNode) => ReactNode) =>
      asking.has(threadId) ? inPlace(threadId, row, frame) : row,
    [asking, inPlace],
  );

  const askingThreads = useMemo(() => new Set(asking.keys()), [asking]);

  return {
    asks,
    inboxReply,
    chatAsk,
    chatAskMedia,
    chatAskWaiting,
    threadAsk,
    askingThreads,
    read: stood,
  };
}
