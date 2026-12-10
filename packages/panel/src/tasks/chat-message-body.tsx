import type { ShownPicture } from "@repo/features/agent-pictures-model";
import { CHAT_PIECE, chatPieces } from "@repo/features/chat-picture-places";
import { keptPictureSchema } from "@repo/features/conversation-picture-wire";
import { readMarkdownLink } from "@repo/features/link-grammar";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import type { MessageFileChip } from "@repo/features/message-files";
import { Option, Schema } from "effect";
import type { ReactNode } from "react";
import { ChatPictures, KeptFileChips, KeptPictureRow } from "./agent-pictures.js";
import { LONE_LINK, loneLinkOf } from "./lone-link.js";
import { LoneLinkCard } from "./lone-link-card.js";
import { SentMessage, type SentMessageBody } from "./skill-chip.js";
import { TranscriptWords } from "./transcript-blocks.js";

const NONE_SHOWN: readonly ShownPicture[] = [];

function managerWords(text: string, pictureRows: boolean): ReactNode {
  const words = <TranscriptWords text={text} pictureRows={pictureRows} />;
  const link = readMarkdownLink(text);

  if (link === undefined || loneLinkOf(link.target)?.kind !== LONE_LINK.PAGE) return words;

  return <LoneLinkCard target={link.target} words={link.label} fallback={words} />;
}

const keptPictureOf = Schema.decodeUnknownOption(keptPictureSchema);

interface PlacedShown extends ShownPicture {
  readonly at: number | undefined;
}

function shownOf(message: ManagerChatLiveMessage): readonly PlacedShown[] {
  return message.attachments.flatMap((file): PlacedShown[] => {
    if (!("id" in file)) return [];
    const { id, mediaType, width, height, byteCount, at } = file;
    const picture = keptPictureOf({ id, mediaType, width, height, byteCount });

    if (Option.isNone(picture)) return [];
    const caption = file.caption ?? "";

    return [{ picture: picture.value, name: file.name ?? caption, caption, at }];
  });
}

function markdownMarker(shown: PlacedShown): string {
  const alt = (shown.caption === "" ? shown.name : shown.caption).replaceAll(/[\\[\]]/gu, "\\$&");
  const title = shown.caption.replaceAll(/["\\]/gu, "\\$&");
  const id = shown.picture?.id ?? "";

  return title === "" ? `![${alt}](<${id}>)` : `![${alt}](<${id}> "${title}")`;
}

function wordsWithPictures(text: string, shown: readonly PlacedShown[]): string {
  return chatPieces(text, shown, (each) => each.at)
    .map((piece) =>
      piece.kind === CHAT_PIECE.WORDS
        ? piece.text.trim()
        : piece.pictures.map(markdownMarker).join("\n"),
    )
    .join("\n\n");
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

  if (message.text === "" || shown.length === 0) {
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

  return children({
    files:
      files.length === 0 ? null : (
        <div data-shown-set="">
          <KeptFileChips files={files} />
        </div>
      ),
    words: (
      <ChatPictures shown={shown}>
        {managerWords(wordsWithPictures(message.text, shown), true)}
      </ChatPictures>
    ),
  });
}
