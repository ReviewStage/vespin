import type { InboxItem } from "@repo/features/inbox-wire";
import {
  SHARE_CHAT_KIND,
  type ShareChat,
  type ShareThread,
  shareThreadMessages,
} from "@repo/features/ios-share-chats";
import { chatThreadAsk } from "@repo/features/manager-chat-ask";
import { type ManagerChatReactionPress, withReactionPress } from "@repo/features/manager-chat-live";
import { CHAT_THREAD_WORDS, managerChatView } from "@repo/features/manager-chat-view";
import type { ManagerFace } from "@repo/features/manager-face";
import { PRODUCT_NAME } from "@repo/features/product-name";
import {
  AgentTranscript,
  type EmptyStateProps,
  GLYPH,
  MEDIA_PLAYERS,
  MediaPlayersProvider,
  managerChatItems,
  managerThreadItems,
  NO_TOGGLES,
  TRANSCRIPT_LOOK,
  type TranscriptItem,
  type TranscriptToggles,
  toggledAt,
  transcriptItems,
} from "@repo/ui-native/share-sheet";
import { useMemo, useState } from "react";
import type { PictureOf } from "../member-pictures.js";

const SHARE_CHAT_WORDS = {
  READING: "Loading messages",
  NOT_KEPT: `Open this chat in ${PRODUCT_NAME} to see its messages here`,
  NOTHING: "No messages yet",
} as const;

const ignore = () => undefined;

interface ShareChatManager {
  readonly name: string;
  readonly face: ManagerFace | undefined;
}

interface SharePaneProps {
  readonly manager: ShareChatManager | undefined;
  readonly readerId: string | undefined;
  readonly pictureOf: PictureOf;
  readonly presses: readonly ManagerChatReactionPress[];
  readonly onReact?: ((press: ManagerChatReactionPress) => void) | undefined;
  readonly bar: number;
}

export interface ShareChatProps extends SharePaneProps {
  readonly chat: ShareChat | undefined;
  readonly reading: boolean;
  readonly onOpenThread: (root: string) => void;
}

export interface ShareThreadProps extends SharePaneProps {
  readonly chat: ShareChat | undefined;
  readonly root: string;
  readonly thread: ShareThread | undefined;
  readonly onRetry: () => void;
}

function threadAsksOf(asks: readonly InboxItem[] | undefined) {
  return asks?.map((item) => chatThreadAsk(item, item.thread ?? []));
}

function readingAt(readerId: string | undefined, toggles: TranscriptToggles) {
  return { writing: false, readerId, toggles, now: Date.now(), pullRequests: [] };
}

function SharedTranscript({
  items,
  empty,
  agent = false,
  manager,
  pictureOf,
  bar,
  onReact,
  onOpenThread,
  onToggle,
}: Pick<SharePaneProps, "manager" | "pictureOf" | "bar" | "onReact"> & {
  readonly items: readonly TranscriptItem[];
  readonly empty: EmptyStateProps;
  readonly agent?: boolean | undefined;
  readonly onOpenThread?: ((root: string) => void) | undefined;
  readonly onToggle: (item: TranscriptItem) => void;
}) {
  const faces = useMemo(
    () => ({ manager: manager?.face, picture: pictureOf }),
    [manager?.face, pictureOf],
  );

  const writers = useMemo(() => ({ faces }), [faces]);

  return (
    <MediaPlayersProvider players={MEDIA_PLAYERS.STILL}>
      <AgentTranscript
        items={items}
        head={null}
        bar={bar}
        empty={empty}
        repository={undefined}
        look={agent ? TRANSCRIPT_LOOK.BUBBLES : TRANSCRIPT_LOOK.CHANNEL}
        onOpenLink={ignore}
        onOpenAddress={ignore}
        onOpenPage={ignore}
        mediaSource={() => undefined}
        onToggle={onToggle}
        onReact={onReact}
        onOpenChatThread={onOpenThread}
        channel={manager === undefined ? undefined : faces}
        writers={writers}
      />
    </MediaPlayersProvider>
  );
}

export function ShareChatPane({
  chat,
  reading: loading,
  manager,
  readerId,
  pictureOf,
  presses,
  onReact,
  onOpenThread,
  bar,
}: ShareChatProps) {
  const [toggles, setToggles] = useState(NO_TOGGLES);

  const items = useMemo(() => {
    if (chat === undefined) return [];
    const reading = readingAt(readerId, toggles);

    if (chat.kind === SHARE_CHAT_KIND.AGENT) return transcriptItems(chat.messages, reading);

    const drawn = presses.reduce(withReactionPress, chat.messages);

    return managerChatItems(managerChatView(drawn, [], { running: undefined }), [], {
      ...reading,
      managerName: manager?.name,
      asks: threadAsksOf(chat.asks),
    });
  }, [chat, presses, readerId, toggles, manager?.name]);

  const managers = chat?.kind === SHARE_CHAT_KIND.MANAGER;

  return (
    <SharedTranscript
      items={items}
      empty={{
        title: loading
          ? SHARE_CHAT_WORDS.READING
          : chat === undefined
            ? SHARE_CHAT_WORDS.NOT_KEPT
            : SHARE_CHAT_WORDS.NOTHING,
        symbol: GLYPH.COMMENT,
        loading,
      }}
      agent={chat?.kind === SHARE_CHAT_KIND.AGENT}
      manager={managers ? manager : undefined}
      pictureOf={pictureOf}
      bar={bar}
      onReact={managers ? onReact : undefined}
      onOpenThread={managers ? onOpenThread : undefined}
      onToggle={(item) => setToggles((held) => toggledAt(held, item))}
    />
  );
}

const NO_ITEMS: readonly TranscriptItem[] = [];

export function ShareThreadPane({
  chat,
  root,
  thread,
  manager,
  readerId,
  pictureOf,
  presses,
  onReact,
  onRetry,
  bar,
}: ShareThreadProps) {
  const [toggles, setToggles] = useState(NO_TOGGLES);
  const read = thread?.read;
  const failed = thread?.failed === true;

  const items = useMemo(() => {
    if (read === undefined) return NO_ITEMS;
    const drawn = presses.reduce(withReactionPress, shareThreadMessages(chat, read));

    return (
      managerThreadItems(managerChatView(drawn, [], { running: undefined }), root, [], {
        ...readingAt(readerId, toggles),
        managerName: manager?.name,
        asks: threadAsksOf(read.asks),
      }) ?? NO_ITEMS
    );
  }, [chat, read, root, presses, readerId, toggles, manager?.name]);

  const empty: EmptyStateProps =
    read !== undefined
      ? { title: CHAT_THREAD_WORDS.GONE, symbol: GLYPH.THREAD }
      : failed
        ? {
            title: CHAT_THREAD_WORDS.FAILED,
            symbol: GLYPH.FAILED,
            readFailed: true,
            retry: onRetry,
          }
        : { title: CHAT_THREAD_WORDS.READING, symbol: GLYPH.THREAD, loading: true };

  return (
    <SharedTranscript
      items={items}
      empty={empty}
      manager={manager}
      pictureOf={pictureOf}
      bar={bar}
      onReact={onReact}
      onToggle={(item) => setToggles((held) => toggledAt(held, item))}
    />
  );
}
