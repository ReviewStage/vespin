import type { ShownPicture } from "@repo/features/agent-pictures-model";
import {
  type MarkedPicture,
  type PlacedWords,
  wordsWithPictures,
} from "@repo/features/chat-picture-places";
import { type KeptPicture, keptPictureSchema } from "@repo/features/conversation-picture-wire";
import { readMarkdownLink } from "@repo/features/link-grammar";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import type { MessageFileChip } from "@repo/features/message-files";
import { mediaCommentReplyOf } from "@repo/features/transcript-lines";
import { Option, Schema } from "effect";
import type { ReactNode } from "react";
import { ChatPictures, KeptFileChips, KeptPictureRow } from "./agent-pictures.js";
import { chatFileChips } from "./chat-file-chips.js";
import { MediaCommentReplyHead } from "./line-cards.js";
import { LONE_LINK, loneLinkOf } from "./lone-link.js";
import { LoneLinkCard } from "./lone-link-card.js";
import { QuoteHolder } from "./message-preview-read.js";
import { SentMessage, type SentMessageBody } from "./skill-chip.js";
import { TranscriptWords } from "./transcript-blocks.js";

function managerWords(text: string, pictureRows: boolean): ReactNode {
  const words = <TranscriptWords text={text} typed pictureRows={pictureRows} citations />;
  const link = readMarkdownLink(text);

  if (link === undefined || loneLinkOf(link.target)?.kind !== LONE_LINK.PAGE) return words;

  return <LoneLinkCard target={link.target} words={link.label} fallback={words} />;
}

const keptPictureOf = Schema.decodeUnknownOption(keptPictureSchema);

interface PlacedShown extends ShownPicture, MarkedPicture {
  readonly picture: KeptPicture;
}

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

interface AgentMessageParts {
  readonly commentReply: ReturnType<typeof mediaCommentReplyOf>;
  readonly replyText: string;
  readonly shown: readonly PlacedShown[];
  readonly files: readonly MessageFileChip[];
  readonly placed: PlacedWords<PlacedShown> | undefined;
}

export function agentMessageParts(message: ManagerChatLiveMessage): AgentMessageParts {
  const commentReply = mediaCommentReplyOf(message.text);
  const replyText = commentReply === undefined ? message.text : commentReply.words;
  const shown = shownOf(message);
  const beside = replyText === "" || shown.length === 0 || lonePageLink(replyText);

  return {
    commentReply,
    replyText,
    shown,
    files: chatFileChips(message, shown),
    placed: beside ? undefined : wordsWithPictures(replyText, shown),
  };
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
    <QuoteHolder value={{ agentId, messageId: message.id }}>
      <ChatMessageBodyOf agentId={agentId} message={message}>
        {children}
      </ChatMessageBodyOf>
    </QuoteHolder>
  );
}

function ChatMessageBodyOf({
  agentId,
  message,
  children,
}: {
  agentId: string;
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

  const { commentReply, replyText, shown, files, placed } = agentMessageParts(message);

  const replyHead =
    commentReply === undefined ? null : (
      <MediaCommentReplyHead reply={commentReply} agentId={agentId} />
    );

  if (placed === undefined) {
    const prose = replyText === "" ? null : managerWords(replyText, false);

    return children({
      files:
        shown.length === 0 && files.length === 0 ? null : (
          <div data-shown-set="">
            <KeptPictureRow shown={shown} />
            {files.length === 0 ? null : <KeptFileChips files={files} />}
          </div>
        ),
      words:
        replyHead === null ? (
          prose
        ) : (
          <div className="flex min-w-0 flex-col gap-tight-gap">
            {replyHead}
            {prose}
          </div>
        ),
    });
  }

  const prose = (
    <ChatPictures shown={placed.ordered}>{managerWords(placed.markdown, true)}</ChatPictures>
  );

  return children({
    files:
      files.length === 0 ? null : (
        <div data-shown-set="">
          <KeptFileChips files={files} />
        </div>
      ),
    words:
      replyHead === null ? (
        prose
      ) : (
        <div className="flex min-w-0 flex-col gap-tight-gap">
          {replyHead}
          {prose}
        </div>
      ),
  });
}
