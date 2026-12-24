import type { ShownPicture } from "@repo/features/agent-pictures-model";
import { type MarkedPicture, wordsWithPictures } from "@repo/features/chat-picture-places";
import { keptPictureSchema } from "@repo/features/conversation-picture-wire";
import { readMarkdownLink } from "@repo/features/link-grammar";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { Option, Schema } from "effect";
import type { ReactNode } from "react";
import { ChatPictures, KeptFileChips, KeptPictureRow } from "./agent-pictures.js";
import { chatFileChips } from "./chat-file-chips.js";
import { LONE_LINK, loneLinkOf } from "./lone-link.js";
import { LoneLinkCard } from "./lone-link-card.js";
import { QuoteHolderOf } from "./message-preview-read.js";
import { SentMessage, type SentMessageBody } from "./skill-chip.js";
import { TranscriptWords } from "./transcript-blocks.js";

function managerWords(text: string, pictureRows: boolean): ReactNode {
  const words = <TranscriptWords text={text} typed pictureRows={pictureRows} />;
  const link = readMarkdownLink(text);

  if (link === undefined || loneLinkOf(link.target)?.kind !== LONE_LINK.PAGE) return words;

  return <LoneLinkCard target={link.target} words={link.label} fallback={words} />;
}

const keptPictureOf = Schema.decodeUnknownOption(keptPictureSchema);

interface PlacedShown extends ShownPicture, MarkedPicture {}

function shownOf(message: ManagerChatLiveMessage): readonly PlacedShown[] {
  const kept = message.attachments.flatMap((file): PlacedShown[] => {
    if (!("id" in file)) return [];
    const { id, mediaType, width, height, byteCount, at, marks, comparison } = file;

    const picture = keptPictureOf({
      id,
      mediaType,
      width,
      height,
      byteCount,
      ...(marks === undefined ? undefined : { marks }),
      ...(comparison === undefined ? undefined : { comparison }),
    });

    if (Option.isNone(picture)) return [];
    const caption = file.caption ?? "";

    return [{ key: id, picture: picture.value, name: file.name ?? caption, caption, at }];
  });

  return kept.map((each, index) => ({ ...each, key: String(index) }));
}

function lonePageLink(text: string): boolean {
  const link = readMarkdownLink(text);

  return link !== undefined && loneLinkOf(link.target)?.kind === LONE_LINK.PAGE;
}

export function ChatMessageBody({
  agentId,
  message,
  children,
}: {
  agentId: string;
  message: ManagerChatLiveMessage;
  children: (body: SentMessageBody) => ReactNode;
}): ReactNode {
  return (
    <QuoteHolderOf holder={{ agentId, messageId: message.id }}>
      <ChatMessageBodyOf message={message}>{children}</ChatMessageBodyOf>
    </QuoteHolderOf>
  );
}

function ChatMessageBodyOf({
  message,
  children,
}: {
  message: ManagerChatLiveMessage;
  children: (body: SentMessageBody) => ReactNode;
}): ReactNode {
  if (message.authorKind !== MANAGER_CHAT_AUTHOR.AGENT) {
    return (
      <SentMessage files={chatFileChips(message)} words={message.text}>
        {children}
      </SentMessage>
    );
  }

  const shown = shownOf(message);
  const files = chatFileChips(message, shown);

  if (message.text === "" || shown.length === 0 || lonePageLink(message.text)) {
    return children({
      files:
        shown.length === 0 && files.length === 0 ? null : (
          <div data-shown-set="">
            <KeptPictureRow shown={shown} />
            {files.length === 0 ? null : <KeptFileChips files={files} />}
          </div>
        ),
      words: message.text === "" ? null : managerWords(message.text, false),
    });
  }

  const placed = wordsWithPictures(message.text, shown);

  return children({
    files:
      files.length === 0 ? null : (
        <div data-shown-set="">
          <KeptFileChips files={files} />
        </div>
      ),
    words: (
      <ChatPictures shown={placed.ordered}>{managerWords(placed.markdown, true)}</ChatPictures>
    ),
  });
}
