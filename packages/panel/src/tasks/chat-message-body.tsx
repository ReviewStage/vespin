/**
 * chat-message-body.tsx -- a Manager chat message's files and words, as every surface draws a chat message and as the Inbox's thread draws its own: the chat, its thread's tab, and a feed card.
 */

import type { ShownPicture } from "@repo/features/agent-pictures-model";
import { keptPictureSchema } from "@repo/features/conversation-picture-wire";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import type { MessageFileChip } from "@repo/features/message-files";
import { Option, Schema } from "effect";
import type { ReactNode } from "react";
import { KeptFileChips, KeptPictureRow } from "./agent-pictures.js";
import { SentMessage, type SentMessageBody } from "./skill-chip.js";
import { TranscriptWords } from "./transcript-blocks.js";

/** No picture kept with its size, as a person's message holds. */
const NONE_SHOWN: readonly ShownPicture[] = [];

/** A kept picture as the transcript names one, where a file of a message is one kept with its size; none for any other file. */
const keptPictureOf = Schema.decodeUnknownOption(keptPictureSchema);

/** The pictures of a message kept with their size, drawn as a shown set, each under its caption. */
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

/**
 * A message's files as chips, but for the pictures `shown` draws as a set:
 * a kept picture read through the agent's pictures by its id, named by its
 * file's name, else its caption, else its type; any other file by its
 * bytes and its name.
 */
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

/**
 * A chat message's files and words, as every surface draws a chat message
 * and as the Inbox's thread draws its own (`MessageWords`): its files over
 * its words, each picture a person's words name standing where its marker
 * stands (`SentMessage`), and a Manager's pictures kept with their size as
 * the set it showed; read through the pictures it stands in
 * (`AgentPicturesProvider`).
 */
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

  // Note that the Manager's words name none of its files, so its files stand over them, its pictures side by side and its other files as chips, as the Inbox's thread stands an agent's.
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
    words: message.text === "" ? null : <TranscriptWords text={message.text} />,
  });
}
