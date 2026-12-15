import { PRODUCT_PICTURE_KIND } from "@repo/features/analytics";
import { inboxThreadOfRow } from "@repo/features/inbox-digest";
import { waitingOnWords } from "@repo/features/inbox-feed-model";
import { inboxThreadMessages } from "@repo/features/inbox-list-model";
import { iosAppRouteOf } from "@repo/features/ios-app-links";
import { CHAT_ASK_FOCUS } from "@repo/features/ios-chat-ask-route";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import {
  CHAT_ASK,
  type ChatThreadAsk,
  chatAskOf,
  chatThreadAsk,
} from "@repo/features/manager-chat-ask";
import { PICTURE_OWNER } from "@repo/features/picture-source-wire";
import { setupItemAsked } from "@repo/features/setup-card-model";
import type { ChatAskMedia, ChatInboxReply, MessageParts, OptionMediaDoors } from "@repo/ui-native";
import { useRouter } from "expo-router";
import { type ReactNode, useCallback, useMemo } from "react";
import { useThreadsMessages } from "../inbox/inbox-rows.js";
import { messagesMedia, useOpenOptionPage, useOpenThreadOnWeb } from "../inbox/message-files.js";
import { SetupItemCard } from "../inbox/setup-cards.js";
import { useChatAskRoute } from "../inbox/use-held-route.js";
import { useInboxThread, useThreadsMedia } from "../inbox/use-inbox.js";
import { pendingThreadFile } from "../inbox/use-thread-answer.js";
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
import { useAskingRows, useManagerAskRows } from "./use-chat-thread-ask.js";

function InPlaceThreadAsk({
  itemId,
  files,
  doors,
  fallback,
  frame,
  composed = false,
}: {
  readonly itemId: string;
  readonly files: RowFiles;
  readonly doors: Omit<OptionMediaDoors, "source" | "retry" | "openVideoElsewhere">;
  readonly fallback: ReactNode;
  readonly frame: (card: ReactNode) => ReactNode;
  readonly composed?: boolean | undefined;
}) {
  const { listed, readerId } = useInboxThread(itemId);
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
}

export function useChatAskDrawing({
  agentId,
  thread,
  readerId,
  managerName,
  links,
  workspaceId,
}: {
  readonly agentId: string | undefined;
  readonly thread: ReadonlySet<string> | undefined;
  readonly readerId: string | undefined;
  readonly managerName: string;
  readonly links: RowMessageLinks;
  readonly workspaceId: string | undefined;
}): ChatAskDrawing {
  const rows = useManagerAskRows(agentId);
  const asking = useAskingRows(agentId, readerId);

  const threadAsks = useMemo(
    () =>
      thread === undefined
        ? []
        : [...rows].flatMap(([messageId, item]) => (thread.has(messageId) ? [item] : [])),
    [rows, thread],
  );

  const kept = useThreadsMessages(useMemo(() => threadAsks.map(({ id }) => id), [threadAsks]));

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

  const asked = useMemo(() => {
    const laid = threadAsks.map((item) => {
      const messages = inboxThreadOfRow(item.digest, kept.get(item.id));
      const read = inboxThreadMessages({ ...item, thread: messages }, managerName, readerId);

      return { item, messages, read, itemId: item.id, media: messagesMedia(read) };
    });

    const laidIds = new Set(laid.map(({ itemId }) => itemId));

    const carded = new Map([...rows.values(), ...asking.values()].map((item) => [item.id, item]));

    const drawn = new Set(
      (thread === undefined ? [...rows.values()] : threadAsks).map(({ id }) => id),
    );

    const held = [...carded.values()].flatMap((item) => {
      const options = drawn.has(item.id)
        ? askCardMedia(rowItem(item, keptOf(item.id)))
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
  }, [thread, threadAsks, kept, keptOf, rows, asking, managerName, readerId]);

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
    (
      itemId: string,
      fallback: ReactNode,
      frame: (card: ReactNode) => ReactNode,
      composed?: boolean,
    ) => (
      <InPlaceThreadAsk
        itemId={itemId}
        files={rowFiles(itemId)}
        doors={{ openPage, openLink: links.openLink, repository: links.repository }}
        fallback={fallback}
        frame={frame}
        composed={composed}
      />
    ),
    [rowFiles, openPage, links],
  );

  const chatAsk = useCallback(
    (messageId: string, composed = false) => {
      const row = rows.get(messageId);
      const answerable = thread === undefined || composed;
      const item = row === undefined ? undefined : rowItem(row, keptOf(row.id));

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
        row === undefined ? undefined : keptOf(row.id),
        readerId,
        links,
        (itemId) => ({
          files: rowFiles(itemId),
          openPage,
        }),
      );
    },
    [rows, thread, keptOf, readerId, links, rowFiles, openPage, inPlace],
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

  return { asks, inboxReply, chatAsk, chatAskMedia, chatAskWaiting, threadAsk, askingThreads };
}
