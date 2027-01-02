import type { ListedAgent } from "@repo/features/agent-wire";
import { PRODUCT_PICTURE_KIND } from "@repo/features/analytics";
import { waitingOnWords } from "@repo/features/inbox-feed-model";
import {
  agentHolder,
  type InboxAnyHolder,
  inboxThreadMessages,
} from "@repo/features/inbox-list-model";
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
import { holderAgentOf } from "@repo/host/app-state-reads";
import {
  type ChatAskMedia,
  type ChatInboxReply,
  type MessageParts,
  type OptionMediaDoors,
  optionMedia,
} from "@repo/ui-native";
import { useRouter } from "expo-router";
import { type ReactNode, useCallback, useMemo } from "react";
import { useThreadsMessages } from "../inbox/inbox-rows.js";
import { messagesMedia, useOpenOptionPage, useOpenThreadOnWeb } from "../inbox/message-files.js";
import { SetupItemCard } from "../inbox/setup-cards.js";
import { useChatAskRoute } from "../inbox/use-held-route.js";
import { type InboxThreadHeld, useInboxThread, useThreadsMedia } from "../inbox/use-inbox.js";
import { pendingThreadFile, useSendsDrawn } from "../inbox/use-thread-answer.js";
import {
  askCardMedia,
  heldAskShown,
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
import { useAskingRows, useManagerAskRows } from "./use-chat-thread-ask.js";

const NO_CARRIED: readonly { readonly holder: InboxAnyHolder; readonly items: InboxItem[] }[] = [];

function useCarriedThread(
  carried: InboxItem | undefined,
  holder: InboxAnyHolder | undefined,
): InboxThreadHeld | undefined {
  const groups = useMemo(
    () =>
      carried === undefined || holder === undefined ? NO_CARRIED : [{ holder, items: [carried] }],
    [carried, holder],
  );

  const [drawn] = useSendsDrawn(groups);
  const item = drawn?.items[0];

  return drawn === undefined || item === undefined ? undefined : { holder: drawn.holder, item };
}

function InPlaceThreadAsk({
  itemId,
  carried,
  holder,
  files,
  doors,
  fallback,
  frame,
  composed = false,
}: {
  readonly itemId: string;
  readonly carried: InboxItem | undefined;
  readonly holder: InboxAnyHolder | undefined;
  readonly files: RowFiles;
  readonly doors: Omit<OptionMediaDoors, "source" | "retry" | "openVideoElsewhere">;
  readonly fallback: ReactNode;
  readonly frame: (card: ReactNode) => ReactNode;
  readonly composed?: boolean | undefined;
}) {
  const { listed: fed, readerId } = useInboxThread(itemId);
  const held = useCarriedThread(carried, holder);

  const listed =
    fed !== undefined && (held === undefined || fed.item.revision >= held.item.revision)
      ? fed
      : held;

  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const chatAskRoute = useChatAskRoute();

  if (listed === undefined || chatAskOf(listed.item, readerId)?.kind !== CHAT_ASK.READER)
    return fallback;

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

type AskOptions = ReturnType<typeof optionMedia>;

const NO_OPTIONS: AskOptions = [];

export interface ChatAskDrawing {
  readonly asks: readonly ChatThreadAsk<Parameters<typeof rowMessageParts>[0]>[];
  readonly inboxReply: (reply: ChatInboxReply) => MessageParts | undefined;
  readonly chatAsk: (messageId: string, composed?: boolean) => ReactNode;
  readonly chatAskMedia: (itemId: string) => ChatAskMedia;
  readonly chatAskWaiting: (messageId: string) => string | undefined;
  readonly chatAskOptions: (messageId: string, composed?: boolean) => AskOptions;
  readonly threadAskOptions: (threadId: string) => AskOptions;
  readonly threadAsk: (
    threadId: string,
    row: ReactNode,
    frame: (card: ReactNode) => ReactNode,
  ) => ReactNode;
  readonly askingThreads: ReadonlySet<string>;
}

export function useChatAskDrawing({
  agentId,
  thread,
  threadAsks: threadItems,
  pageAsks,
  readerId,
  managerName,
  links,
  shown,
}: {
  readonly agentId: string | undefined;
  readonly thread: ReadonlySet<string> | undefined;
  readonly threadAsks?: readonly InboxItem[] | undefined;
  readonly pageAsks?: readonly InboxItem[] | undefined;
  readonly readerId: string | undefined;
  readonly managerName: string;
  readonly links: RowMessageLinks;
  readonly shown: ListedAgent | undefined;
}): ChatAskDrawing {
  const rows = useManagerAskRows(agentId);
  const workspaceId = shown?.workspaceId;

  const holder = useMemo(
    () => (shown === undefined ? undefined : agentHolder(holderAgentOf(shown))),
    [shown],
  );

  const asking = useAskingRows(agentId, readerId);

  const threadRows = useMemo(
    () =>
      thread === undefined
        ? undefined
        : new Map([...rows].filter(([messageId]) => thread.has(messageId))),
    [rows, thread],
  );

  const kept = useThreadsMessages(
    useMemo(
      () => (threadRows === undefined ? [] : [...threadRows.values()].map(({ id }) => id)),
      [threadRows],
    ),
  );

  const chatKept = useThreadsMessages(
    useMemo(
      () => (thread === undefined ? [...rows.values()].map(({ id }) => id) : []),
      [rows, thread],
    ),
  );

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

  const chatAsks = useMemo(
    () =>
      thread !== undefined || agentId === undefined
        ? []
        : mergedChatThreadAsks(rows, pageAsks, agentId, keptOf),
    [thread, rows, pageAsks, agentId, keptOf],
  );

  const mergedByMessage = useMemo(
    () =>
      mergedThreadAsks.length === 0 && chatAsks.length === 0
        ? rows
        : new Map([
            ...rows,
            ...[...mergedThreadAsks, ...chatAsks].map(
              ({ messageId, row }) => [messageId, row] as const,
            ),
          ]),
    [rows, mergedThreadAsks, chatAsks],
  );

  const mergedMessagesById = useMemo(
    () =>
      new Map(
        [...mergedThreadAsks, ...chatAsks].map(({ row, messages }) => [row.id, messages] as const),
      ),
    [mergedThreadAsks, chatAsks],
  );

  const messagesOf = useCallback(
    (itemId: string) => mergedMessagesById.get(itemId) ?? keptOf(itemId),
    [mergedMessagesById, keptOf],
  );

  const asked = useMemo(() => {
    const laid = mergedThreadAsks.map(({ row: item, messages }) => {
      const read = inboxThreadMessages({ ...item, thread: messages }, managerName, readerId);

      return { item, messages, read, itemId: item.id, media: messagesMedia(read) };
    });

    const laidIds = new Set(laid.map(({ itemId }) => itemId));

    const carded = new Map(
      (thread === undefined
        ? [...mergedByMessage.values(), ...asking.values()]
        : mergedThreadAsks.map(({ row }) => row)
      ).map((item) => [item.id, item]),
    );

    const drawn = new Set(
      (thread === undefined ? chatAsks : mergedThreadAsks).map(({ row }) => row.id),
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
  }, [
    thread,
    mergedThreadAsks,
    chatAsks,
    mergedByMessage,
    messagesOf,
    asking,
    managerName,
    readerId,
  ]);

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
        ? chatAsks.map(({ row, messages }) => chatThreadAsk(row, messages))
        : asked.laid.map(({ item, messages }) => chatThreadAsk(item, messages)),
    [asked, thread, chatAsks],
  );

  const inboxReply = useCallback(
    (reply: ChatInboxReply) => replies.get(reply.messageId),
    [replies],
  );

  const carriedById = useMemo(
    () =>
      new Map(
        [...mergedThreadAsks, ...chatAsks].map(
          ({ row, messages }) => [row.id, rowItem(row, messages)] as const,
        ),
      ),
    [mergedThreadAsks, chatAsks],
  );

  const carriedOf = useCallback((itemId: string) => carriedById.get(itemId), [carriedById]);

  const inPlace = useCallback(
    (
      itemId: string,
      fallback: ReactNode,
      frame: (card: ReactNode) => ReactNode,
      composed?: boolean,
    ) => (
      <InPlaceThreadAsk
        key={itemId}
        itemId={itemId}
        carried={carriedOf(itemId)}
        holder={holder}
        files={rowFiles(itemId)}
        doors={{ openPage, openLink: links.openLink, repository: links.repository }}
        fallback={fallback}
        frame={frame}
        composed={composed}
      />
    ),
    [carriedOf, holder, rowFiles, openPage, links],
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
      const row = mergedByMessage.get(messageId);
      const ask = row === undefined ? undefined : chatAskOf(rowItem(row), readerId);

      return ask?.kind === CHAT_ASK.OTHER ? waitingOnWords(ask.waitsOn.name) : undefined;
    },
    [mergedByMessage, readerId],
  );

  const chatAskOptions = useCallback(
    (messageId: string, composed = false) => {
      const row = mergedByMessage.get(messageId);

      if (row === undefined) return NO_OPTIONS;
      const kept = messagesOf(row.id);

      if (setupItemAsked(rowItem(row, kept)) !== undefined) return NO_OPTIONS;
      const open = chatAskOf(rowItem(row), readerId);
      const answerable = thread === undefined || composed;
      const surface = thread === undefined ? CHAT_ASK_SURFACE.CHAT : CHAT_ASK_SURFACE.THREAD;

      const ask =
        answerable && open?.kind === CHAT_ASK.READER
          ? open.ask
          : heldAskShown(row, kept, readerId, surface);

      return ask === undefined ? NO_OPTIONS : optionMedia(ask, chatAskMedia(row.id).doors);
    },
    [mergedByMessage, thread, readerId, messagesOf, chatAskMedia],
  );

  const threadAskOptions = useCallback(
    (threadId: string) => {
      const row = asking.get(threadId);
      const ask = row === undefined ? undefined : chatAskOf(rowItem(row), readerId);

      return ask?.kind === CHAT_ASK.READER
        ? optionMedia(ask.ask, chatAskMedia(threadId).doors)
        : NO_OPTIONS;
    },
    [asking, readerId, chatAskMedia],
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
    chatAskOptions,
    threadAsk,
    threadAskOptions,
    askingThreads,
  };
}
