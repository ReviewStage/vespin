import type { ShownPicture } from "@repo/features/agent-pictures-model";
import { keptPictureSchema } from "@repo/features/conversation-picture-wire";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import type { MessageFileChip } from "@repo/features/message-files";
import { Option, Schema } from "effect";
import type { ReactNode } from "react";
import { KeptFileChips, KeptPictureRow } from "./agent-pictures.js";
import { LONE_LINK, loneLinkOf } from "./lone-link.js";
import { LoneLinkCard } from "./lone-link-card.js";
import { SentMessage, type SentMessageBody } from "./skill-chip.js";
import { TranscriptWords } from "./transcript-blocks.js";

const NONE_SHOWN: readonly ShownPicture[] = [];

/** A message's words that are one Markdown link and nothing else: its words and its target. */
const LINK_ALONE = /^\[([^\]\n]+)\]\(([^()\s]+)\)$/u;

/**
 * The Manager's words drawn: a page's link alone, as `show_page` writes a
 * page into the chat, as the page's card (`lone-link-card.tsx`), which opens
 * it beside the chat; any other words as the transcript draws them.
 */
function managerWords(text: string): ReactNode {
  const words = <TranscriptWords text={text} />;
  const [, label, target] = LINK_ALONE.exec(text.trim()) ?? [];

  if (label === undefined || target === undefined) return words;

  if (loneLinkOf(target)?.kind !== LONE_LINK.PAGE) return words;

  return <LoneLinkCard target={target} words={label} fallback={words} />;
}

const keptPictureOf = Schema.decodeUnknownOption(keptPictureSchema);

function shownOf(message: ManagerChatLiveMessage): readonly ShownPicture[] {
  return message.attachments.flatMap((file): ShownPicture[] => {
    if (!("id" in file)) return [];
    const { id, mediaType, width, height, byteCount } = file;
    const picture = keptPictureOf({ id, mediaType, width, height, byteCount });

    if (Option.isNone(picture)) return [];
    const caption = file.caption ?? "";

    return [{ picture: picture.value, name: file.name ?? caption, caption }];
  });
}

function fileChipsOf(
  message: ManagerChatLiveMessage,
  shown: readonly ShownPicture[],
): readonly MessageFileChip[] {
  const drawn = new Set(
    shown.flatMap((each) => (each.picture === undefined ? [] : [each.picture.id])),
  );

  return message.attachments.flatMap((file): MessageFileChip[] => {
    if (!("id" in file)) return [{ name: file.name, mediaType: file.mediaType, url: file.url }];

    if (drawn.has(file.id)) return [];
    const name = file.name ?? file.caption ?? file.mediaType;

    return [{ name, mediaType: file.mediaType, url: "", pictureId: file.id }];
  });
}

export function ChatMessageBody({
  message,
  children,
}: {
  message: ManagerChatLiveMessage;
  children: (body: SentMessageBody) => ReactNode;
}): ReactNode {
  if (message.authorKind !== MANAGER_CHAT_AUTHOR.AGENT) {
    return (
      <SentMessage files={fileChipsOf(message, NONE_SHOWN)} words={message.text}>
        {children}
      </SentMessage>
    );
  }

  const shown = shownOf(message);
  const files = fileChipsOf(message, shown);

  return children({
    files:
      shown.length === 0 && files.length === 0 ? null : (
        <div data-shown-set="">
          <KeptPictureRow shown={shown} />
          {files.length === 0 ? null : <KeptFileChips files={files} />}
        </div>
      ),
    words: message.text === "" ? null : managerWords(message.text),
  });
}
