import { SHARE_CHAT_KIND, type ShareChat } from "@repo/features/ios-share-chats";
import { type ManagerChatReactionPress, withReactionPress } from "@repo/features/manager-chat-live";
import { managerChatView } from "@repo/features/manager-chat-view";
import type { ManagerFace } from "@repo/features/manager-face";
import { PRODUCT_NAME } from "@repo/features/product-name";
import {
  AgentTranscript,
  GLYPH,
  MEDIA_PLAYERS,
  MediaPlayersProvider,
  managerChatItems,
  NO_TOGGLES,
  TRANSCRIPT_LOOK,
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

export interface ShareChatProps {
  readonly chat: ShareChat | undefined;
  readonly reading: boolean;
  readonly manager: ShareChatManager | undefined;
  readonly readerId: string | undefined;
  readonly pictureOf: PictureOf;
  readonly presses: readonly ManagerChatReactionPress[];
  readonly onReact?: ((press: ManagerChatReactionPress) => void) | undefined;
  readonly bar: number;
}

export function ShareChatPane({
  chat,
  reading: loading,
  manager,
  readerId,
  pictureOf,
  presses,
  onReact,
  bar,
}: ShareChatProps) {
  const [toggles, setToggles] = useState(NO_TOGGLES);

  const items = useMemo(() => {
    if (chat === undefined) return [];
    const reading = { writing: false, readerId, toggles, now: Date.now(), pullRequests: [] };

    if (chat.kind === SHARE_CHAT_KIND.AGENT) return transcriptItems(chat.messages, reading);

    const drawn = presses.reduce(withReactionPress, chat.messages);

    return managerChatItems(managerChatView(drawn, [], { running: undefined }), [], {
      ...reading,
      managerName: manager?.name,
    });
  }, [chat, presses, readerId, toggles, manager?.name]);

  const faces = useMemo(
    () => ({ manager: manager?.face, picture: pictureOf }),
    [manager?.face, pictureOf],
  );

  const writers = useMemo(() => ({ faces }), [faces]);

  const react = chat?.kind === SHARE_CHAT_KIND.MANAGER ? onReact : undefined;

  return (
    <MediaPlayersProvider players={MEDIA_PLAYERS.STILL}>
      <AgentTranscript
        items={items}
        head={null}
        bar={bar}
        empty={{
          title: loading
            ? SHARE_CHAT_WORDS.READING
            : chat === undefined
              ? SHARE_CHAT_WORDS.NOT_KEPT
              : SHARE_CHAT_WORDS.NOTHING,
          symbol: GLYPH.COMMENT,
          loading,
        }}
        repository={undefined}
        look={
          chat?.kind === SHARE_CHAT_KIND.AGENT ? TRANSCRIPT_LOOK.BUBBLES : TRANSCRIPT_LOOK.CHANNEL
        }
        onOpenLink={ignore}
        onOpenAddress={ignore}
        onOpenPage={ignore}
        mediaSource={() => undefined}
        onToggle={(item) => setToggles((held) => toggledAt(held, item))}
        onReact={react}
        channel={chat?.kind === SHARE_CHAT_KIND.MANAGER ? faces : undefined}
        writers={writers}
      />
    </MediaPlayersProvider>
  );
}
